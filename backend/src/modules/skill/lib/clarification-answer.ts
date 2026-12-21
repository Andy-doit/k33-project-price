import type { Prisma } from '@prisma/client';
import { assertPlausibleRate } from '@domain/fx-sanity';
import { SkillContext, AnswerInterpretation } from './context';
import { randomUUID as uuidv4 } from 'crypto';
import { NotFoundException, BadRequestException, ConflictException } from '@nestjs/common';
import { vnShortTime } from '../../candidate/expected-values';
import { safeJsonParse } from './shared';
import { SuggestedOption, SkillQaEntry, SkillAutoApplyResult } from '../skill.types';
import { inferActionFromCategory, buildAnswerScope } from './skill-generate';
import { computeViolationReasons, syncAndListClarifications } from './clarification-sync';
import { hasPricedTiers } from '@domain/rule-tiers';
import { answerMemoryKey } from '../answer-memory';
import { applyPricingRuleAnswer, RULE_ACTIONS, RULE_CATEGORY } from './pricing-rules';

export function putPreview(ctx: SkillContext, batchId: string, questionId: string, text: string, interpreted: AnswerInterpretation): string {
  const now = Date.now();
  for (const [key, value] of ctx.previews) if (value.exp < now) ctx.previews.delete(key);
  const token = uuidv4();
  ctx.previews.set(token, { exp: now + 10 * 60_000, batchId, questionId, text, interpreted });
  return token;
}

export function takePreview(ctx: SkillContext, token: string, batchId: string, questionId: string, text: string): AnswerInterpretation | null {
  const hit = ctx.previews.get(token);
  ctx.previews.delete(token);
  if (!hit || hit.exp < Date.now() || hit.batchId !== batchId || hit.questionId !== questionId || hit.text !== text) return null;
  return hit.interpreted;
}

/** Đơn vị gõ tay được cho một khoản phụ phí. */
const SURCHARGE_UNITS = ['PER_SHIPMENT', 'PER_KG', 'PER_PACKAGE'];

/** "Cộng thêm %" phải có mức, trong khoảng 0–100. */
function assertPercent(status: string, rate: number | null) {
  if (status !== 'EXCL') return;
  if (rate === null || !Number.isFinite(rate) || rate < 0 || rate > 100) {
    throw new BadRequestException('Mức % phải là số từ 0 đến 100.');
  }
}

export async function answerClarification(ctx: SkillContext, 
  batchId: string,
  questionId: string,
  dto: {
    selected_option_value?: string;
    free_text_answer?: string;
    payload?: Record<string, unknown>;
    save_to_skill?: boolean;
    is_simulation?: boolean;
    apply_to_all_same_category?: boolean;
    editor_name?: string;
    /** true: chỉ cho xem hệ thống hiểu câu gõ tay thế nào, chưa ghi gì */
    preview?: boolean;
    /** mã của lần xem trước; dùng đúng cách hiểu đã cho người dùng xem, không hỏi AI lần nữa */
    preview_token?: string;
    /** answered_at người trả lời đang thấy (null = chưa ai trả lời); khác trên máy chủ thì không lưu (409) */
    expected_answered_at?: string | null;
  },
  /** sync: false khi trả lời nhiều câu liền nhau: chỉ đọc lại danh sách một lần ở cuối */
  opts: { sync?: boolean } = {},
) {
  const batch = await ctx.prisma.candidateBatch.findUnique({
    where: { id: batchId },
  });
  if (!batch) {
    throw new NotFoundException('Không tìm thấy đợt bảng giá!');
  }
  const question = await ctx.prisma.clarificationQuestion.findFirst({
    where: { id: questionId, batchId },
  });
  if (!question) {
    throw new NotFoundException('Không tìm thấy câu hỏi làm rõ!');
  }
  // Quy tắc tính giá chờ đại lý trả lời vẫn chốt được sau khi duyệt, để mở khóa sheet đang bị khóa
  const lateRuleAnswer = question.category === RULE_CATEGORY && ['APPROVED', 'ACTIVE'].includes(batch.batchStatus || '');
  if (batch.batchStatus !== 'PENDING_REVIEW' && !lateRuleAnswer) {
    throw new BadRequestException(
      `Chỉ có thể trả lời bổ sung khi bảng giá ở trạng thái PENDING_REVIEW (hiện tại: ${batch.batchStatus}).`,
    );
  }
  if (dto.expected_answered_at !== undefined && (dto.expected_answered_at ?? null) !== (question.answeredAt ?? null)) {
    const by = question.answeredBy ? `${question.answeredBy} ` : '';
    const at = question.answeredAt ? ` lúc ${vnShortTime(question.answeredAt)}` : '';
    throw new ConflictException({
      statusCode: 409,
      code: 'EDIT_CONFLICT',
      message: question.answeredAt
        ? `Câu này vừa được ${by}trả lời${at}: "${question.answerRaw ?? ''}". Chưa lưu câu trả lời của bạn. Tải lại để xem trước khi trả lời tiếp.`
        : 'Câu trả lời trước của câu này vừa được bỏ. Chưa lưu câu trả lời của bạn. Tải lại để xem trước khi trả lời tiếp.',
    });
  }

  const options = safeJsonParse<SuggestedOption[]>(question.suggestedOptionsJson, []);
  let actionType: string | null = null;
  let payload: Record<string, unknown> = {};
  let answerDisplay = dto.free_text_answer?.trim() || '';

  // Quy tắc tính giá chỉ nhận đúng lựa chọn có sẵn: câu chữ tự do không được đổi cách làm tròn hay mở khóa
  if (question.category === RULE_CATEGORY && !dto.selected_option_value) {
    throw new BadRequestException('Hãy chọn một trong các lựa chọn của câu này.');
  }

  if (dto.selected_option_value) {
    const matched = options.find((o) => o.value === dto.selected_option_value);
    if (!matched) {
      throw new BadRequestException('Đáp án chọn không hợp lệ!');
    }
    actionType = matched.action;
    payload = matched.payload;
    answerDisplay = matched.label;
  } else if (dto.payload && typeof dto.payload === 'object') {
    payload = dto.payload;
    actionType =
      question.questionKey === 'BATCH_FOREIGN_CURRENCY' ? 'SET_FX_RATES' : inferActionFromCategory(ctx, question.category);
    if (!answerDisplay) answerDisplay = JSON.stringify(payload);
  } else if (dto.free_text_answer && dto.free_text_answer.trim()) {
    const text = dto.free_text_answer.trim();
    const confirmed = dto.preview_token ? takePreview(ctx, dto.preview_token, batchId, questionId, text) : null;
    if (dto.preview_token && !confirmed) {
      throw new BadRequestException('Bản xem trước đã hết hạn hoặc không khớp. Hãy bấm Gửi để xem lại.');
    }
    const interpreted =
      confirmed ??
      (await ctx.aiGateway.interpretClarificationAnswer({
        category: question.category,
        questionVi: question.questionVi,
        contextVi: question.contextVi || '',
        freeTextAnswer: text,
      }));
    if (interpreted.action === 'UNRESOLVED') {
      throw new BadRequestException(interpreted.summary_vi);
    }
    if (dto.preview) {
      return {
        preview: true as const,
        preview_token: putPreview(ctx, batchId, questionId, text, interpreted),
        summary_vi: interpreted.summary_vi,
        action: interpreted.action,
        scope_sheet: question.targetSheet,
      };
    }
    actionType = interpreted.action;
    payload = {
      effective_from: interpreted.effective_from,
      fuel_status: interpreted.fuel_status,
      fuel_rate_percent: interpreted.fuel_rate_percent,
      vat_status: interpreted.vat_status,
      vat_rate_percent: interpreted.vat_rate_percent,
      surcharge_amount: interpreted.surcharge_amount,
      surcharge_unit: interpreted.surcharge_unit,
      rule_status: interpreted.rule_status,
      note: interpreted.note,
    };
    answerDisplay = `${dto.free_text_answer.trim()} → ${interpreted.summary_vi}`;
  } else {
    throw new BadRequestException('Vui lòng chọn đáp án hoặc nhập câu trả lời!');
  }

  const isSimulation = Boolean(dto.is_simulation);
  if (isSimulation) {
    answerDisplay = `${answerDisplay} [GIẢ LẬP — KHÔNG LƯU SKILL]`.trim();
  }
  const editor = isSimulation ? 'SIMULATION_TEST' : dto.editor_name?.trim() || 'Ops Manager';
  const nowIso = new Date().toISOString();
  const saveToSkill = isSimulation || dto.save_to_skill === false ? 0 : 1;

  const filledSheets = new Set<string>();

  await ctx.prisma.$transaction(async (tx) => {
    // Ô chưa đọc mà người duyệt nói là cần dùng: giữ thành một khoản chưa tính để báo giá nhắc. Trả lời lại thì thay thế.
    if (/^UNREAD_(CELLS|TEXT):/.test(question.questionKey)) {
      const ruleId = `unread:${batchId}:${question.questionKey}`;
      await tx.surchargeRule.deleteMany({ where: { id: ruleId } });
      // Dòng giá trọn gói tạo từ lần trả lời trước của câu này: trả lời lại thì làm lại từ đầu
      const flatIds = { startsWith: flatItemPrefix(batchId, question.targetSheet || '') };
      await tx.candidateEditLog.deleteMany({ where: { batchId, itemId: flatIds } });
      await tx.candidateItem.deleteMany({ where: { batchId, id: flatIds } });
      if (actionType === 'ADD_FLAT_BANDS') {
        await addFlatBandItems(tx, batchId, question.targetSheet || '', payload.bands);
      }
      if (actionType === 'HOLD_UNREAD') {
        const receipt = await tx.sourceReceipt.findUnique({ where: { id: batch.receiptId || '' } });
        if (!receipt) throw new NotFoundException('Không tìm thấy file gốc của đợt này!');
        await tx.surchargeRule.create({
          data: {
            id: ruleId,
            receiptId: receipt.id,
            partnerId: receipt.partnerId,
            ruleCategory: 'UNSUPPORTED_RULE',
            chargeScope: 'SHIPMENT_CONDITIONAL',
            targetRegion: 'ALL',
            commodityCode: 'UNREAD',
            commodityNameVi: 'Ô chưa tự tính',
            surchargeAmount: 0,
            surchargeUnit: 'PER_SHIPMENT',
            ruleStatus: 'HOLD',
            sourceSheetName: question.targetSheet,
            notes: question.contextVi,
          },
        });
      }
    }

    if (actionType === 'SET_EFFECTIVE_DATE') {
      const effFrom = typeof payload.effective_from === 'string' ? payload.effective_from.trim() : '';
      const parsedDate = new Date(`${effFrom}T00:00:00Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(effFrom) || Number.isNaN(parsedDate.getTime())
        || parsedDate.toISOString().slice(0, 10) !== effFrom) {
        throw new BadRequestException('Thiếu ngày hiệu lực hợp lệ (YYYY-MM-DD)!');
      }
      await tx.candidateBatch.update({
        where: { id: batchId },
        data: { effectiveFrom: effFrom },
      });
    } else if (actionType === 'DROP_PRICE_CELL') {
      // Chỉ nhận từ lựa chọn có sẵn của đúng câu hỏi này, không nhận ô bất kỳ do client gửi
      if (!dto.selected_option_value) {
        throw new BadRequestException('Hãy chọn một trong các đáp án có sẵn.');
      }
      const where = {
        batchId,
        sourceSheetName: String(payload.sheet_name),
        sourceCellAddress: String(payload.cell_address),
      };
      const dropped = await tx.candidateItem.findMany({ where, select: { id: true } });
      await tx.candidateEditLog.deleteMany({ where: { itemId: { in: dropped.map((d) => d.id) } } });
      await tx.candidateItem.deleteMany({ where });
      await tx.candidateBatch.update({
        where: { id: batchId },
        data: { totalRowsExtracted: await tx.candidateItem.count({ where: { batchId } }) },
      });
    } else if (actionType === 'DROP_SHEET') {
      // Chỉ nhận từ lựa chọn có sẵn của đúng câu hỏi sheet ẩn này
      if (!dto.selected_option_value || !question.questionKey.startsWith('HIDDEN_SHEET:')) {
        throw new BadRequestException('Hãy chọn một trong các đáp án có sẵn.');
      }
      const where = { batchId, sourceSheetName: String(payload.sheet_name) };
      const dropped = await tx.candidateItem.findMany({ where, select: { id: true } });
      await tx.candidateEditLog.deleteMany({ where: { itemId: { in: dropped.map((d) => d.id) } } });
      await tx.candidateItem.deleteMany({ where });
      await tx.candidateBatch.update({
        where: { id: batchId },
        data: { totalRowsExtracted: await tx.candidateItem.count({ where: { batchId } }) },
      });
    } else if (actionType === 'SET_SHEET_CURRENCY') {
      // Chỉ nhận từ lựa chọn có sẵn của đúng câu hỏi này; chỉ đổi các dòng đang chưa rõ tiền tệ
      if (!dto.selected_option_value) {
        throw new BadRequestException('Hãy chọn một trong các đáp án có sẵn.');
      }
      const currency = String(payload.currency || '');
      if (!['USD', 'VND', 'EUR', 'AUD', 'GBP', 'CAD'].includes(currency)) {
        throw new BadRequestException('Đơn vị tiền không hợp lệ!');
      }
      const sheet = String(payload.sheet_name || '');
      const unknownItems = await tx.candidateItem.findMany({
        where: { batchId, sourceSheetName: sheet, currency: 'UNKNOWN' },
        select: { id: true },
      });
      if (unknownItems.length === 0) {
        throw new BadRequestException(`Sheet "${sheet}" không còn dòng nào chưa rõ tiền tệ.`);
      }
      await tx.candidateItem.updateMany({
        where: { id: { in: unknownItems.map((i) => i.id) } },
        data: { currency },
      });
      const stamp = new Date().toISOString();
      await tx.candidateEditLog.createMany({
        data: unknownItems.map((item) => ({
          id: uuidv4(),
          itemId: item.id,
          batchId,
          editedBy: editor,
          fieldName: 'currency',
          oldValue: 'UNKNOWN',
          newValue: currency,
          reason: `Ops xác nhận giá ghi bằng ${currency} (sheet ${sheet})`,
          editedAt: stamp,
        })),
      });
    } else if (actionType === 'SET_SHEET_DIM') {
      // Chỉ nhận từ lựa chọn có sẵn; đổi các dòng đang dùng hệ số mặc định 5000 của sheet đó
      if (!dto.selected_option_value) {
        throw new BadRequestException('Hãy chọn một trong các đáp án có sẵn.');
      }
      const divisor = Number(payload.dim_divisor);
      if (![4000, 5000, 5500, 6000].includes(divisor)) {
        throw new BadRequestException('Hệ số DIM không hợp lệ!');
      }
      const sheet = String(payload.sheet_name || '');
      const targets = await tx.candidateItem.findMany({
        where: { batchId, sourceSheetName: sheet, dimDivisor: 5000 },
        select: { id: true },
      });
      if (targets.length > 0 && divisor !== 5000) {
        await tx.candidateItem.updateMany({
          where: { id: { in: targets.map((i) => i.id) } },
          data: { dimDivisor: divisor },
        });
        const stamp = new Date().toISOString();
        await tx.candidateEditLog.createMany({
          data: targets.map((item) => ({
            id: uuidv4(),
            itemId: item.id,
            batchId,
            editedBy: editor,
            fieldName: 'dim_divisor',
            oldValue: '5000',
            newValue: String(divisor),
            reason: `Ops xác nhận hệ số DIM ${divisor} (sheet ${sheet})`,
            editedAt: stamp,
          })),
        });
      }
    } else if (actionType === 'SET_FX_RATES') {
      const ratesRaw = payload.rates as Record<string, unknown> | undefined;
      if (!ratesRaw || typeof ratesRaw !== 'object') {
        throw new BadRequestException('Thiếu dữ liệu tỷ giá FX hợp lệ!');
      }
      const rateValues = Object.values(ratesRaw).map(Number);
      if (rateValues.length === 0 || rateValues.some((v) => !Number.isFinite(v) || v <= 0)) {
        throw new BadRequestException('Tỷ giá phải là số lớn hơn 0.');
      }
      for (const [cur, rate] of Object.entries(ratesRaw)) {
        assertPlausibleRate(cur, Number(rate), payload.confirm_unusual === true);
      }
      const nowFx = new Date().toISOString().replace('T', ' ').slice(0, 19);
      for (const [rawCur, rawRate] of Object.entries(ratesRaw)) {
        const cur = rawCur.trim().toUpperCase();
        const rateNum = Number(rawRate);
        if (!cur || !Number.isFinite(rateNum) || rateNum <= 0) continue;
        await tx.fxRateConfig.upsert({
          where: { currency: cur },
          update: { rateToVnd: rateNum, isActive: 1, updatedBy: editor, updatedAt: nowFx },
          create: {
            id: `fx-${cur.toLowerCase()}`,
            currency: cur,
            rateToVnd: rateNum,
            isActive: 1,
            updatedBy: editor,
            updatedAt: nowFx,
          },
        });
      }
    } else if (actionType === 'SET_FUEL') {
      const nextFuel = String(payload.fuel_status || '');
      if (!['INCLUDED', 'EXCL', 'UNKNOWN'].includes(nextFuel)) {
        throw new BadRequestException('Trạng thái PPXD không hợp lệ!');
      }
      const nextFuelPct =
        nextFuel === 'INCLUDED'
          ? 0
          : typeof payload.fuel_rate_percent === 'number'
            ? payload.fuel_rate_percent
            : null;
      assertPercent(nextFuel, nextFuelPct);

      // "Chưa biết" chỉ ghi nhận quyết định giữ khóa: không đụng vào số nào đã đọc được
      const targetItems = nextFuel === 'UNKNOWN' ? [] : await tx.candidateItem.findMany({
        // Trả lời cho đúng một sheet được ghi đè sheet đó; áp rộng hơn chỉ điền dòng còn thiếu
        where: buildAnswerScope(ctx, batchId, question.targetSheet, Boolean(dto.apply_to_all_same_category), [
          { fuelStatus: 'UNKNOWN' },
          { fuelStatus: 'EXCL', fuelRatePercent: null },
        ]),
        select: {
          id: true,
          sourceSheetName: true,
          baseRate: true,
          currency: true,
          fuelStatus: true,
          fuelRatePercent: true,
          vatStatus: true,
          vatRatePercent: true,
        },
      });
      for (const item of targetItems) filledSheets.add(item.sourceSheetName);
      const editLogs: Array<{
        id: string;
        itemId: string;
        batchId: string;
        editedBy: string;
        fieldName: string;
        oldValue: string;
        newValue: string;
        reason: string;
        editedAt: string;
      }> = [];
      const CHUNK = 50;
      for (let i = 0; i < targetItems.length; i += CHUNK) {
        const slice = targetItems.slice(i, i + CHUNK);
        await Promise.all(
          slice.map((item) => {
            const { reasons, ruleCheckStatus } = computeViolationReasons(
              nextFuel,
              item.vatStatus || 'UNKNOWN',
              nextFuelPct,
              item.vatRatePercent,
            );
            let nextBaseline: number | null = null;
            if (nextFuel === 'INCLUDED') {
              nextBaseline = item.baseRate;
            } else if (nextFuel === 'EXCL' && nextFuelPct !== null) {
              const raw = item.baseRate * (1 + nextFuelPct / 100);
              nextBaseline =
                item.currency && item.currency !== 'VND'
                  ? Number(raw.toFixed(2))
                  : Math.round(raw);
            }
            editLogs.push({
              id: uuidv4(),
              itemId: item.id,
              batchId,
              editedBy: editor,
              fieldName: 'fuel_status',
              oldValue: `${item.fuelStatus} (${item.fuelRatePercent ?? 'null'}%)`,
              newValue: `${nextFuel} (${nextFuelPct ?? 'null'}%)`,
              reason: `AI Checklist: ${answerDisplay}`,
              editedAt: nowIso,
            });
            return tx.candidateItem.update({
              where: { id: item.id },
              data: {
                fuelStatus: nextFuel,
                fuelRatePercent: nextFuelPct,
                baselineAllinRate: nextBaseline,
                ruleViolationReasons: JSON.stringify(reasons),
                ruleCheckStatus,
              },
            });
          }),
        );
      }
      for (let i = 0; i < editLogs.length; i += 500) {
        await tx.candidateEditLog.createMany({ data: editLogs.slice(i, i + 500) });
      }
    } else if (actionType === 'SET_VAT') {
      const nextVat = String(payload.vat_status || '');
      if (!['INCLUDED', 'EXCL', 'UNKNOWN'].includes(nextVat)) {
        throw new BadRequestException('Trạng thái VAT không hợp lệ!');
      }
      const nextVatPct =
        nextVat === 'INCLUDED'
          ? 0
          : typeof payload.vat_rate_percent === 'number'
            ? payload.vat_rate_percent
            : null;
      assertPercent(nextVat, nextVatPct);

      // "Chưa rõ" chỉ ghi nhận quyết định giữ khóa: không đụng vào số nào đã đọc được
      const targetItems = nextVat === 'UNKNOWN' ? [] : await tx.candidateItem.findMany({
        // Trả lời cho đúng một sheet được ghi đè sheet đó; áp rộng hơn chỉ điền dòng còn thiếu
        where: buildAnswerScope(ctx, batchId, question.targetSheet, Boolean(dto.apply_to_all_same_category), [
          { vatStatus: 'UNKNOWN' },
          { vatStatus: 'EXCL', vatRatePercent: null },
        ]),
        select: {
          id: true,
          sourceSheetName: true,
          fuelStatus: true,
          fuelRatePercent: true,
          vatStatus: true,
          vatRatePercent: true,
        },
      });
      for (const item of targetItems) filledSheets.add(item.sourceSheetName);
      const editLogs: Array<{
        id: string;
        itemId: string;
        batchId: string;
        editedBy: string;
        fieldName: string;
        oldValue: string;
        newValue: string;
        reason: string;
        editedAt: string;
      }> = [];
      const groups = new Map<
        string,
        { ids: string[]; ruleCheckStatus: 'VALID' | 'WARNING'; reasonsStr: string }
      >();
      for (const item of targetItems) {
        const { reasons, ruleCheckStatus } = computeViolationReasons(
          item.fuelStatus || 'UNKNOWN',
          nextVat,
          item.fuelRatePercent,
          nextVatPct,
        );
        const reasonsStr = JSON.stringify(reasons);
        const gKey = `${ruleCheckStatus}::${reasonsStr}`;
        const grp = groups.get(gKey) || { ids: [], ruleCheckStatus, reasonsStr };
        grp.ids.push(item.id);
        groups.set(gKey, grp);
        editLogs.push({
          id: uuidv4(),
          itemId: item.id,
          batchId,
          editedBy: editor,
          fieldName: 'vat_status',
          oldValue: `${item.vatStatus} (${item.vatRatePercent ?? 'null'}%)`,
          newValue: `${nextVat} (${nextVatPct ?? 'null'}%)`,
          reason: `AI Checklist: ${answerDisplay}`,
          editedAt: nowIso,
        });
      }
      for (const grp of groups.values()) {
        for (let i = 0; i < grp.ids.length; i += 500) {
          await tx.candidateItem.updateMany({
            where: { id: { in: grp.ids.slice(i, i + 500) } },
            data: {
              vatStatus: nextVat,
              vatRatePercent: nextVatPct,
              ruleViolationReasons: grp.reasonsStr,
              ruleCheckStatus: grp.ruleCheckStatus,
            },
          });
        }
      }
      for (let i = 0; i < editLogs.length; i += 500) {
        await tx.candidateEditLog.createMany({ data: editLogs.slice(i, i + 500) });
      }
    } else if (actionType === 'SET_SURCHARGE_AMOUNT' || actionType === 'REVIEW_RULE') {
      const ruleStatus =
        payload.rule_status === 'HOLD' ? 'HOLD' : 'APPROVED';
      const nextAmt =
        typeof payload.surcharge_amount === 'number' ? payload.surcharge_amount : undefined;
      const nextUnit =
        typeof payload.surcharge_unit === 'string' ? payload.surcharge_unit : undefined;
      const nextCurrency =
        typeof payload.currency === 'string' ? payload.currency.toUpperCase() : undefined;
      if (nextAmt !== undefined && !(Number.isFinite(nextAmt) && nextAmt > 0)) {
        throw new BadRequestException('Mức phí phải là số lớn hơn 0.');
      }
      if (nextUnit !== undefined && !SURCHARGE_UNITS.includes(nextUnit)) {
        throw new BadRequestException('Đơn vị tính phí không hợp lệ.');
      }
      if (nextCurrency !== undefined && !/^[A-Z]{3}$/.test(nextCurrency)) {
        throw new BadRequestException('Loại tiền không hợp lệ.');
      }

      if (question.questionKey.startsWith('REMOTE_ZIP_GROUP:')) {
        const parts = question.questionKey.split(':');
        const sheetName = parts[1] || question.targetSheet || undefined;
        const zoneType = parts.slice(2).join(':') || undefined;
        await tx.surchargeRule.updateMany({
          where: {
            receiptId: batch.receiptId,
            ruleCategory: 'REMOTE_ZIPCODE',
            // 'DEFAULT' và 'REMOTE' là tên nhóm đặt cho dòng không ghi sheet / loại vùng
            sourceSheetName: sheetName === 'DEFAULT' ? null : sheetName,
            ...(zoneType === 'REMOTE' ? { OR: [{ zoneType: 'REMOTE' }, { zoneType: null }] } : { zoneType }),
          },
          data: {
            ruleStatus,
            ...(nextAmt !== undefined ? { surchargeAmount: nextAmt } : {}),
            ...(nextUnit !== undefined ? { surchargeUnit: nextUnit } : {}),
            ...(nextCurrency !== undefined ? { currency: nextCurrency } : {}),
            evidenceNotes: answerDisplay,
            verifiedBy: editor,
            verifiedAt: nowIso,
          },
        });
      } else if (question.questionKey.startsWith('UNSUPPORTED_SHEET:')) {
        const sheetName = question.questionKey.slice('UNSUPPORTED_SHEET:'.length) || question.targetSheet || undefined;
        await tx.surchargeRule.updateMany({
          where: {
            receiptId: batch.receiptId,
            ruleCategory: 'UNSUPPORTED_RULE',
            ...(sheetName && sheetName !== 'DEFAULT' ? { sourceSheetName: sheetName } : {}),
          },
          data: {
            ruleStatus,
            evidenceNotes: answerDisplay,
            verifiedBy: editor,
            verifiedAt: nowIso,
          },
        });
      } else {
        if (!question.relatedRuleId) {
          throw new BadRequestException('Câu hỏi không gắn với quy tắc phụ phí cụ thể!');
        }
        if (nextAmt !== undefined) {
          const target = await tx.surchargeRule.findUnique({
            where: { id: question.relatedRuleId },
            select: { tiersJson: true, surchargeAmount: true },
          });
          if (target && hasPricedTiers(target.tiersJson) && target.surchargeAmount !== nextAmt) {
            throw new BadRequestException(
              'Phụ phí này tính theo nhiều bậc/khoảng giá. Hãy sửa số từng bậc ở bảng Chính sách & Phụ phí.',
            );
          }
        }
        await tx.surchargeRule.update({
          where: { id: question.relatedRuleId },
          data: {
            ruleStatus,
            ...(nextAmt !== undefined ? { surchargeAmount: nextAmt } : {}),
            ...(nextUnit !== undefined ? { surchargeUnit: nextUnit } : {}),
            ...(nextCurrency !== undefined ? { currency: nextCurrency } : {}),
            evidenceNotes: answerDisplay,
            verifiedBy: editor,
            verifiedAt: nowIso,
          },
        });
      }
    } else if (actionType && (RULE_ACTIONS as readonly string[]).includes(actionType)) {
      await applyPricingRuleAnswer(tx, {
        batchId,
        receiptId: batch.receiptId,
        sheet: question.targetSheet,
        action: actionType,
        payload,
        editor,
        answer: answerDisplay,
        nowIso,
      });
    }

    // Recalculate batch counts
    const [validCount, warningCount, errorCount] = await Promise.all([
      tx.candidateItem.count({ where: { batchId, ruleCheckStatus: 'VALID' } }),
      tx.candidateItem.count({ where: { batchId, ruleCheckStatus: 'WARNING' } }),
      tx.candidateItem.count({ where: { batchId, ruleCheckStatus: 'ERROR' } }),
    ]);
    await tx.candidateBatch.update({
      where: { id: batchId },
      data: {
        validRowsCount: validCount,
        warningRowsCount: warningCount,
        errorRowsCount: errorCount,
      },
    });

    const nextQStatus = payload.status === 'SKIPPED' ? 'SKIPPED' : 'ANSWERED';
    if (
      dto.apply_to_all_same_category &&
      // Giữ khóa phải chọn từng sheet một
      payload.fuel_status !== 'UNKNOWN' &&
      (question.category === 'FUEL' || question.category === 'VAT')
    ) {
      await tx.clarificationQuestion.updateMany({
        // Chỉ đóng câu hỏi của những sheet thực sự được điền
        where: {
          batchId,
          category: question.category,
          status: 'OPEN',
          OR: [{ id: question.id }, { targetSheet: { in: Array.from(filledSheets) } }],
        },
        data: {
          status: nextQStatus,
          answerRaw: `${answerDisplay} (Áp dụng cho các sheet còn thiếu)`,
          answerPayloadJson: JSON.stringify({ action: actionType, ...payload, ...(dto.selected_option_value ? { option_value: dto.selected_option_value } : {}) }),
          answeredBy: editor,
          answeredAt: nowIso,
          saveToSkill,
        },
      });
    } else {
      await tx.clarificationQuestion.update({
        where: { id: question.id },
        data: {
          status: nextQStatus,
          answerRaw: answerDisplay,
          answerPayloadJson: JSON.stringify({ action: actionType, ...payload, ...(dto.selected_option_value ? { option_value: dto.selected_option_value } : {}) }),
          answeredBy: editor,
          answeredAt: nowIso,
          saveToSkill,
        },
      });
    }
  }, { timeout: 30000, maxWait: 10000 });

  if (opts.sync === false) return null;
  return syncAndListClarifications(ctx, batchId);
}

/** Trả lời hộ các câu trùng khít câu đã trả lời ở file trước; đi đúng đường của người trả lời. */
export async function replayAnswers(ctx: SkillContext, batchId: string, skillId: string): Promise<number> {
  const skill = await ctx.prisma.partnerSkill.findUnique({ where: { id: skillId } });
  if (!skill || skill.status !== 'ACTIVE') return 0;
  const memory = new Map(
    safeJsonParse<SkillQaEntry[]>(skill.qaHistoryJson, []).flatMap((e) => (e.memoryKey ? [[e.memoryKey, e] as const] : [])),
  );
  if (memory.size === 0) return 0;
  const open = await ctx.prisma.clarificationQuestion.findMany({ where: { batchId, status: 'OPEN' } });
  let replayed = 0;
  for (const question of open) {
    for (const option of safeJsonParse<SuggestedOption[]>(question.suggestedOptionsJson, [])) {
      const key = answerMemoryKey(question, option.value);
      const entry = key ? memory.get(key) : undefined;
      if (!entry || entry.optionLabel !== option.label) continue;
      try {
        await answerClarification(ctx, batchId, question.id, {
          selected_option_value: option.value,
          editor_name: `${entry.answeredBy} · theo ${skill.skillCode}`,
        });
        replayed += 1;
      } catch (err) {
        // Không áp được thì để nguyên cho người trả lời
        ctx.logger.warn(`Skill không trả lời được ${question.questionKey}: ${err instanceof Error ? err.message : 'lỗi'}`);
      }
      break;
    }
  }
  return replayed;
}

export async function recordAutoResolvedQuestions(ctx: SkillContext, 
  batchId: string,
  entries: SkillAutoApplyResult['autoResolvedEntries'],
) {
  if (entries.length === 0) return;
  const nowIso = new Date().toISOString();
  await ctx.prisma.$transaction(
    entries.map((entry) =>
      ctx.prisma.clarificationQuestion.upsert({
        where: { batchId_questionKey: { batchId, questionKey: entry.questionKey } },
        create: {
          id: uuidv4(),
          batchId,
          questionKey: entry.questionKey,
          category: entry.category,
          severity: 'BLOCKER',
          targetSheet: entry.targetSheet,
          questionVi: entry.questionVi,
          suggestedOptionsJson: '[]',
          status: 'AUTO_RESOLVED_BY_SKILL',
          answerRaw: entry.answerSummary,
          answerPayloadJson: JSON.stringify(entry.payload),
          answeredBy: 'PARTNER_SKILL',
          answeredAt: nowIso,
          saveToSkill: 1,
          createdAt: nowIso,
        },
        update: {
          status: 'AUTO_RESOLVED_BY_SKILL',
          answerRaw: entry.answerSummary,
          answerPayloadJson: JSON.stringify(entry.payload),
          answeredBy: 'PARTNER_SKILL',
          answeredAt: nowIso,
        },
      }),
    ),
  );
}

const flatItemPrefix = (batchId: string, sheet: string) => `flat:${batchId}:${sheet}:`;

interface FlatBand {
  cellAddress: string;
  from: number;
  to: number;
  label: string;
  row: number;
  col: number;
  amount: number;
}

/**
 * Người duyệt xác nhận ô chưa đọc ở dòng "< 3KG" là giá trọn gói cả lô: thêm dòng giá theo lô cho đúng mức cân đó,
 * lấy dịch vụ, tiền tệ, PPXD, VAT của các ô đã đọc cùng cột. Cột không có ô đã đọc thì không tạo gì (không đoán dịch vụ).
 */
async function addFlatBandItems(tx: Prisma.TransactionClient, batchId: string, sheet: string, raw: unknown) {
  const bands = (Array.isArray(raw) ? raw : []) as FlatBand[];
  const last = await tx.candidateItem.aggregate({ where: { batchId }, _max: { rowSequence: true } });
  let sequence = last._max.rowSequence ?? 0;
  for (const band of bands) {
    if (!(band.amount > 0) || !(band.to > band.from)) continue;
    const sibling = await tx.candidateItem.findFirst({
      where: { batchId, sourceSheetName: sheet, sourceColIndex: band.col, NOT: { id: { startsWith: flatItemPrefix(batchId, sheet) } } },
      orderBy: { weightFrom: 'asc' },
    });
    if (!sibling) continue;
    sequence += 1;
    const footnote = (sibling.footnoteText || '').replace(/\s*\[(?:PRICE_FLOOR(?:_OK)?|TIER_CLIFF):[^\]]*\]/g, '').trim();
    await tx.candidateItem.create({
      data: {
        ...sibling,
        id: `${flatItemPrefix(batchId, sheet)}${band.cellAddress}`,
        rowSequence: sequence,
        weightFrom: band.from,
        weightTo: band.to,
        minBillableWeight: null,
        rateUnit: 'PER_SHIPMENT',
        baseRate: band.amount,
        baselineAllinRate: null,
        sourceCellAddress: band.cellAddress,
        sourceRowIndex: band.row,
        sourceColIndex: band.col,
        rawTextValue: String(band.amount),
        footnoteText: `${footnote} [FLAT_BAND:${band.label}] Giá trọn gói cả lô ${band.label}, người duyệt xác nhận`.trim(),
        ruleViolationReasons: null,
      },
    });
  }
}
