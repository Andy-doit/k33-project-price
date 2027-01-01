import type { Prisma } from '@prisma/client';
import { ANSWER_REASON } from '@domain/edit-reason';
import { withCarrySuffix } from '@domain/carry-label';
import { assertCurrencyCode, assertPlausibleRate } from '@domain/fx-sanity';
import { SkillContext, AnswerInterpretation } from './context';
import { randomUUID as uuidv4 } from 'crypto';
import { NotFoundException, BadRequestException, ConflictException } from '@nestjs/common';
import { vnShortTime } from '../../candidate/expected-values';
import { safeJsonParse } from './shared';
import { batchStatusLabel } from '@domain/batch-status-label';
import { SuggestedOption, SkillQaEntry, SkillAutoApplyResult } from '../skill.types';
import { inferActionFromCategory, buildAnswerScope } from './skill-generate';
import { computeViolationReasons, syncAndListClarifications } from './clarification-sync';
import { hasPricedTiers } from '@domain/rule-tiers';
import { answerMemoryKey } from '../answer-memory';
import { applyPricingRuleAnswer, RULE_ACTIONS, RULE_CATEGORY } from './pricing-rules';
import { AI_AUDIT_PREFIX, optionFromText } from './ai-audit-options';
import { parseFxText } from './fx-text';
import { AI_NUMERIC_ACTIONS, revertAiAnswer } from './ai-audit-revert';
import { addPercent, moneyDecimals } from '@domain/percent';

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

/**
 * Đáp án gửi bằng ô nhập (PPXD / VAT / tỷ giá): ghi bằng chữ thay vì JSON (F172).
 * Cố ý không trùng nhãn lựa chọn có sẵn, để không bị coi là "đã chọn lựa chọn đó" và tự ghi nhớ cho file sau.
 */
export function payloadAnswerText(payload: Record<string, unknown>): string {
  for (const [key, name] of [['fuel', 'PPXD'], ['vat', 'VAT']] as const) {
    const status = payload[`${key}_status`];
    const rate = payload[`${key}_rate_percent`];
    if (status === 'INCLUDED') return `Đã nhập: giá đã gồm ${name}`;
    if (status === 'EXCL' && typeof rate === 'number') return `Đã nhập: cộng ${name} ${rate.toLocaleString('vi-VN')}%`;
    if (status === 'UNKNOWN') return `Đã nhập: chưa biết ${name}, giữ khóa`;
  }
  const rates = payload.rates;
  if (rates && typeof rates === 'object' && Object.values(rates).every((r) => typeof r === 'number')) {
    const list = Object.entries(rates as Record<string, number>).map(([c, r]) => `1 ${c} = ${r.toLocaleString('vi-VN')} VND`);
    if (list.length) return `Đã nhập tỷ giá: ${list.join(', ')}`;
  }
  return JSON.stringify(payload);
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
  /**
   * sync: false khi trả lời nhiều câu liền nhau: chỉ đọc lại danh sách một lần ở cuối.
   * carriedFx: trả lời lại sau khi đọc lại file: tỷ giá câu cũ đã đặt (loại tiền → lúc ghi), chỉ máy chủ truyền.
   */
  opts: { sync?: boolean; carriedFx?: Record<string, unknown> } = {},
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
  // Câu AI hỏi cũng sửa được sau khi duyệt: chọn lại thì áp lại vào bảng (hoặc mở/khóa báo giá), có ghi lịch sử
  const aiAudit = question.questionKey.startsWith(AI_AUDIT_PREFIX);
  const lateAiAnswer = aiAudit && ['APPROVED', 'SCHEDULED', 'ACTIVE'].includes(batch.batchStatus || '');
  if (batch.batchStatus !== 'PENDING_REVIEW' && !lateRuleAnswer && !lateAiAnswer) {
    throw new BadRequestException(
      `Chỉ trả lời bổ sung được khi bảng giá đang ${batchStatusLabel('PENDING_REVIEW')} (hiện tại: ${batchStatusLabel(batch.batchStatus)}).`,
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
  /** Đáp án lấy từ một lựa chọn có sẵn (bấm, hoặc câu gõ tay đã được hiểu thành lựa chọn đó) */
  let fromOption = false;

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
    fromOption = true;
    if (question.questionKey === 'BATCH_FOREIGN_CURRENCY' && matched.value === 'FX_KEEP_FOREIGN') {
      // Tỷ giá là cấu hình chung cho mọi đại lý: đã có thì bảng này vẫn quy đổi theo nó, không thể "giữ khóa" riêng.
      // Không tự xoá tỷ giá chung (sẽ đổi giá của đại lý khác); nói rõ để người dùng sửa ở chỗ cấu hình tỷ giá
      const currencies = (question.targetCellOrRef || '').split(',').map((c) => c.trim().toUpperCase()).filter(Boolean);
      const set = await ctx.prisma.fxRateConfig.findMany({ where: { currency: { in: currencies }, isActive: 1 }, select: { currency: true } });
      if (set.length > 0) {
        throw new BadRequestException(
          `Tỷ giá ${set.map((r) => r.currency).join(', ')} đã có trong cấu hình chung (dùng cho mọi đại lý), nên bảng này vẫn quy đổi theo tỷ giá đó, không khóa riêng được. Muốn đổi tỷ giá thì sửa ở phần cấu hình tỷ giá.`,
        );
      }
    }
  } else if (dto.payload && typeof dto.payload === 'object') {
    // Câu AI hỏi chỉ áp theo lựa chọn có sẵn (số đã kiểm), không nhận dữ liệu tự gửi
    if (aiAudit) throw new BadRequestException('Hãy chọn một trong các đáp án có sẵn, hoặc trả lời bằng lời.');
    payload = dto.payload;
    actionType =
      question.questionKey === 'BATCH_FOREIGN_CURRENCY' ? 'SET_FX_RATES' : inferActionFromCategory(ctx, question.category);
    if (!answerDisplay) answerDisplay = payloadAnswerText(payload);
  } else if (dto.free_text_answer && dto.free_text_answer.trim()) {
    const text = dto.free_text_answer.trim();
    const fxRates = question.questionKey === 'BATCH_FOREIGN_CURRENCY' ? parseFxText(text, question.targetCellOrRef || '') : null;
    if (fxRates) {
      // Tỷ giá gõ tay ("USD 25.400"): đọc bằng code, kiểm mức hợp lý như nhập ở ô tỷ giá
      for (const [cur, rate] of Object.entries(fxRates)) assertPlausibleRate(cur, rate, false);
      await assertFxStillMissing(ctx.prisma, question, fxRates);
      const summary = `Đặt tỷ giá ${Object.entries(fxRates).map(([c, r]) => `1 ${c} = ${r.toLocaleString('vi-VN')} VND`).join(', ')}`;
      if (dto.preview) {
        return {
          preview: true as const,
          preview_token: putPreview(ctx, batchId, questionId, text, { action: 'ACK_ALERT', interpreted_by: 'RULE_FALLBACK', summary_vi: summary }),
          summary_vi: summary,
          action: 'SET_FX_RATES',
          scope_sheet: null,
        };
      }
      if (dto.preview_token) takePreview(ctx, dto.preview_token, batchId, questionId, text);
      actionType = 'SET_FX_RATES';
      payload = { rates: fxRates };
      answerDisplay = `${text} → ${summary}`;
    } else if (aiAudit) {
      // Câu AI hỏi: câu gõ tay chỉ được hiểu thành một trong các lựa chọn có sẵn, rồi áp như khi bấm lựa chọn đó
      const confirmed = dto.preview_token ? takePreview(ctx, dto.preview_token, batchId, questionId, text) : null;
      if (dto.preview_token && !confirmed) {
        throw new BadRequestException('Bản xem trước đã hết hạn hoặc không khớp. Hãy bấm Gửi để xem lại.');
      }
      const byText = optionFromText(text, options);
      const interpreted =
        confirmed ??
        (byText
          ? { action: 'ACK_ALERT' as const, option_value: byText.value, interpreted_by: 'RULE_FALLBACK' as const, summary_vi: byText.label }
          : await ctx.aiGateway.interpretClarificationAnswer({
              category: question.category,
              questionVi: question.questionVi,
              contextVi: question.contextVi || '',
              freeTextAnswer: text,
              options: options.map((o) => ({ value: o.value, label: o.label })),
            }));
      const picked = options.find((o) => o.value === interpreted.option_value);
      if (!picked) {
        throw new BadRequestException(
          'Chưa hiểu câu trả lời này ứng với lựa chọn nào, nên chưa áp gì vào bảng giá. Hãy bấm một lựa chọn có sẵn, hoặc viết rõ hơn (ví dụ "DIM 6000", "chưa gồm VAT 8%").',
        );
      }
      if (dto.preview) {
        return {
          preview: true as const,
          preview_token: putPreview(ctx, batchId, questionId, text, interpreted),
          summary_vi: picked.label,
          action: picked.action,
          scope_sheet: question.targetSheet,
        };
      }
      actionType = picked.action;
      payload = { ...picked.payload, option_value: picked.value };
      fromOption = true;
      answerDisplay = `${text} → ${picked.label}`;
    } else {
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
    }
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
  // Tỷ giá chung câu này thật sự đặt (loại tiền → lúc ghi): lưu kèm câu trả lời để sau này chỉ câu này sửa lại được số đó
  const fxWritten: Record<string, string> = {};

  await ctx.prisma.$transaction(async (tx) => {
    // Trạng thái bảng kiểm ở trên là lúc đọc; trong lúc hiểu câu trả lời (có thể chờ AI vài giây) bảng có thể vừa được duyệt.
    // Ghi có điều kiện để giữ chỗ: bảng đã đổi trạng thái thì không áp câu trả lời vào giá đã duyệt.
    const unchanged = await tx.candidateBatch.updateMany({
      where: { id: batchId, batchStatus: batch.batchStatus },
      data: { batchStatus: batch.batchStatus },
    });
    if (unchanged.count === 0) {
      throw new ConflictException({
        statusCode: 409,
        code: 'EDIT_CONFLICT',
        message: 'Bảng giá vừa được đổi trạng thái (duyệt, hủy hoặc áp dụng) trong lúc lưu câu trả lời. Chưa lưu câu trả lời của bạn. Tải lại để xem trước khi trả lời tiếp.',
      });
    }
    // Đổi ý ở câu AI hỏi: trả các số câu trả lời trước đã đổi về như cũ, rồi mới áp câu trả lời mới
    if (aiAudit && question.status === 'ANSWERED' && question.answeredAt) {
      const previous = safeJsonParse<{ action?: string }>(question.answerPayloadJson, {});
      if (AI_NUMERIC_ACTIONS.includes(String(previous.action))) {
        await revertAiAnswer(tx, {
          batchId,
          previousAnsweredAt: question.answeredAt,
          editor,
          nowIso,
          question: question.questionVi,
        });
      }
    }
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
            createdAt: new Date().toISOString().replace('T', ' ').slice(0, 19),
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
          reason: `${ANSWER_REASON.currency} ${currency} (sheet ${sheet})`,
          editedAt: stamp,
        })),
      });
    } else if (actionType === 'SET_SHEET_DIM') {
      // Chỉ nhận từ lựa chọn có sẵn; đổi các dòng đang dùng hệ số mặc định 5000 của sheet đó.
      // Câu AI hỏi (override): người duyệt chốt hệ số của cả sheet, đổi mọi dòng đang khác hệ số đó.
      if (!fromOption) {
        throw new BadRequestException('Hãy chọn một trong các đáp án có sẵn.');
      }
      const divisor = Number(payload.dim_divisor);
      if (![4000, 5000, 5500, 6000].includes(divisor)) {
        throw new BadRequestException('Hệ số DIM không hợp lệ!');
      }
      const sheet = String(payload.sheet_name || '');
      const override = payload.override === true;
      const targets = await tx.candidateItem.findMany({
        where: { batchId, sourceSheetName: sheet, ...(override ? { NOT: { dimDivisor: divisor } } : { dimDivisor: 5000 }) },
        select: { id: true, dimDivisor: true },
      });
      if (targets.length > 0 && (override || divisor !== 5000)) {
        await tx.candidateItem.updateMany({
          where: { id: { in: targets.map((i) => i.id) } },
          data: { dimDivisor: divisor },
        });
        await tx.candidateEditLog.createMany({
          data: targets.map((item) => ({
            id: uuidv4(),
            itemId: item.id,
            batchId,
            editedBy: editor,
            fieldName: 'dim_divisor',
            oldValue: String(item.dimDivisor ?? 'null'),
            newValue: String(divisor),
            reason: `${ANSWER_REASON.dim} ${divisor} (sheet ${sheet})`,
            editedAt: nowIso,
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
        assertCurrencyCode(cur);
        assertPlausibleRate(cur, Number(rate), payload.confirm_unusual === true);
      }
      if (question.questionKey === 'BATCH_FOREIGN_CURRENCY') await assertFxStillMissing(tx, question, ratesRaw);
      const nowFx = new Date().toISOString().replace('T', ' ').slice(0, 19);
      // Cùng số với tỷ giá chung đang dùng thì không ghi lại: giữ người và lúc thật sự đặt số
      // Số câu này (hoặc câu cũ trước lần đọc lại) đã đặt mà chưa ai ghi lại thì câu vẫn giữ quyền sửa số đó
      const prior = safeJsonParse<{ action?: string; fx_written?: Record<string, unknown> }>(question.answerPayloadJson, {});
      const priorFx: Record<string, unknown> = {
        ...(opts.carriedFx ?? {}),
        ...(prior.action === 'SET_FX_RATES' && prior.fx_written && typeof prior.fx_written === 'object' ? prior.fx_written : {}),
      };
      const activeFx = new Map(
        (await tx.fxRateConfig.findMany({ where: { isActive: 1 }, select: { currency: true, rateToVnd: true, updatedAt: true, updatedBy: true } })).map((r) => [r.currency, r]),
      );
      for (const [rawCur, rawRate] of Object.entries(ratesRaw)) {
        const cur = rawCur.trim().toUpperCase();
        const rateNum = Number(rawRate);
        if (!cur || !Number.isFinite(rateNum) || rateNum <= 0) continue;
        const current = activeFx.get(cur);
        if (current && Math.abs(current.rateToVnd - rateNum) <= 1e-9) {
          const carried = priorFx[cur];
          if (typeof carried === 'string' && carried === fxStamp(current.updatedAt, current.updatedBy)) fxWritten[cur] = carried;
          continue;
        }
        fxWritten[cur] = fxStamp(nowFx, editor)!;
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

      // "Chưa biết" chỉ ghi nhận quyết định giữ khóa: không đụng vào số nào đã đọc được.
      // Riêng khi đổi từ câu trả lời trước (đã gồm / cộng %) sang giữ khóa: các dòng câu đó đã ghi đè phải về lại chưa rõ, không thì vẫn ra giá
      const revertFuel = nextFuel === 'UNKNOWN' ? previousTaxAnswer(question, 'fuel') : null;
      const targetItems = nextFuel === 'UNKNOWN' ? (revertFuel ? await tx.candidateItem.findMany({
        where: { batchId, sourceSheetName: revertFuel.sheet, ...(revertFuel.fromFile ? { NOT: { fuelStatus: 'UNKNOWN' } } : { fuelStatus: revertFuel.status, fuelRatePercent: revertFuel.percent }) },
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
      }) : []) : await tx.candidateItem.findMany({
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
              nextBaseline = addPercent(item.baseRate, nextFuelPct, moneyDecimals(item.currency));
            }
            editLogs.push({
              id: uuidv4(),
              itemId: item.id,
              batchId,
              editedBy: editor,
              fieldName: 'fuel_status',
              oldValue: `${item.fuelStatus} (${item.fuelRatePercent ?? 'null'}%)`,
              newValue: `${nextFuel} (${nextFuelPct ?? 'null'}%)`,
              reason: `${ANSWER_REASON.checklist} ${answerDisplay}`,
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

      // "Chưa rõ" chỉ ghi nhận quyết định giữ khóa: không đụng vào số nào đã đọc được (đổi từ câu trả lời trước thì trả các dòng đó về chưa rõ, như PPXD)
      const revertVat = nextVat === 'UNKNOWN' ? previousTaxAnswer(question, 'vat') : null;
      const targetItems = nextVat === 'UNKNOWN' ? (revertVat ? await tx.candidateItem.findMany({
        where: { batchId, sourceSheetName: revertVat.sheet, ...(revertVat.fromFile ? { NOT: { vatStatus: 'UNKNOWN' } } : { vatStatus: revertVat.status, vatRatePercent: revertVat.percent }) },
        select: {
          id: true,
          sourceSheetName: true,
          fuelStatus: true,
          fuelRatePercent: true,
          vatStatus: true,
          vatRatePercent: true,
        },
      }) : []) : await tx.candidateItem.findMany({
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
          reason: `${ANSWER_REASON.checklist} ${answerDisplay}`,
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
          answerPayloadJson: JSON.stringify({
            action: actionType,
            ...payload,
            ...(actionType === 'SET_FX_RATES' ? { fx_written: fxWritten } : {}),
            ...(dto.selected_option_value ? { option_value: dto.selected_option_value } : {}),
          }),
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
          answerPayloadJson: JSON.stringify({
            action: actionType,
            ...payload,
            ...(actionType === 'SET_FX_RATES' ? { fx_written: fxWritten } : {}),
            ...(dto.selected_option_value ? { option_value: dto.selected_option_value } : {}),
          }),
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

/** Câu đã trả lời, giữ lại trước khi đọc lại file (đọc lại thì câu hỏi bị tạo lại từ đầu) */
export interface PreviousAnswer {
  questionKey: string;
  questionVi: string;
  answeredBy: string;
  /** Trả lời bằng một lựa chọn có sẵn */
  option?: { value: string; label: string };
  /** Số gõ tay của câu chỉ mang giá trị (VAT %, PPXD %, ngày hiệu lực, tỷ giá) */
  payload?: Record<string, unknown>;
  answerRaw?: string;
}

/** Dấu một lần ghi tỷ giá chung: lúc ghi (tới giây) + người ghi, để lần ghi khác cùng giây không bị nhận là của câu này */
const fxStamp = (at: string | null, by: string | null): string | null => (at ? `${at}|${by ?? ''}` : null);

/** Loại câu mà số gõ tay chỉ là giá trị, không trỏ vào dòng/khoản cũ: áp lại lên dữ liệu đọc lại vẫn đúng */
const VALUE_ONLY_ACTIONS = new Set(['SET_VAT', 'SET_FUEL', 'SET_EFFECTIVE_DATE', 'SET_FX_RATES']);

export async function previousAnswers(ctx: SkillContext, batchId: string): Promise<PreviousAnswer[]> {
  const rows = await ctx.prisma.clarificationQuestion.findMany({
    where: { batchId, status: { notIn: ['OPEN', 'AUTO_RESOLVED_BY_SKILL'] }, answerPayloadJson: { not: null } },
    orderBy: { answeredAt: 'asc' },
  });
  return rows.flatMap((q): PreviousAnswer[] => {
    const stored = safeJsonParse<Record<string, unknown>>(q.answerPayloadJson, {});
    const base = { questionKey: q.questionKey, questionVi: q.questionVi, answeredBy: q.answeredBy || 'Không rõ' };
    const option = safeJsonParse<SuggestedOption[]>(q.suggestedOptionsJson, []).find((o) => o.value === stored.option_value);
    if (option) return [{ ...base, option: { value: option.value, label: option.label } }];
    const { action, option_value: _ignored, ...payload } = stored;
    // Câu AI chỉ nhận lựa chọn có sẵn; trả lời bằng lời đã diễn giải thì để người dùng xem lại
    if (q.questionKey.startsWith(AI_AUDIT_PREFIX) || typeof action !== 'string' || !VALUE_ONLY_ACTIONS.has(action)) return [];
    if (Object.keys(payload).length === 0) return [];
    return [{ ...base, payload, answerRaw: q.answerRaw ?? undefined }];
  });
}

/**
 * Sau khi đọc lại file: câu nào trùng khít câu cũ (cùng mã, cùng nội dung; lựa chọn cũ còn nguyên nhãn) thì trả lời lại
 * đúng đường người dùng đã bấm, để các thay đổi (DIM, VAT, khóa báo giá...) áp lại lên dữ liệu mới. Câu khác đi thì để mở.
 */
export async function replayPreviousAnswers(ctx: SkillContext, batchId: string, previous: PreviousAnswer[]): Promise<number> {
  if (previous.length === 0) return 0;
  const open = await ctx.prisma.clarificationQuestion.findMany({
    where: { batchId, status: 'OPEN', questionKey: { in: previous.map((p) => p.questionKey) } },
  });
  let replayed = 0;
  // Theo thứ tự đã trả lời lần trước
  for (const prev of previous) {
    const question = open.find((q) => q.questionKey === prev.questionKey && q.questionVi === prev.questionVi);
    if (!question) continue;
    let dto: { selected_option_value?: string; payload?: Record<string, unknown>; free_text_answer?: string } | null = null;
    if (prev.option) {
      const option = safeJsonParse<SuggestedOption[]>(question.suggestedOptionsJson, []).find((o) => o.value === prev.option!.value);
      if (option && option.label === prev.option.label) dto = { selected_option_value: option.value };
    } else if (prev.payload) {
      dto = { payload: prev.payload, ...(prev.answerRaw ? { free_text_answer: prev.answerRaw.slice(0, 1000) } : {}) };
    }
    if (!dto) continue;
    try {
      const carriedFx = prev.payload?.fx_written;
      await answerClarification(ctx, batchId, question.id, { ...dto, editor_name: withCarrySuffix(prev.answeredBy).slice(0, 100) }, {
        sync: false,
        ...(carriedFx && typeof carriedFx === 'object' ? { carriedFx: carriedFx as Record<string, unknown> } : {}),
      });
      replayed += 1;
    } catch (err) {
      ctx.logger.warn(`Không trả lời lại được ${question.questionKey}: ${err instanceof Error ? err.message : 'lỗi'}`);
    }
  }
  if (replayed > 0) await syncAndListClarifications(ctx, batchId);
  replayed += await relabelKeptEffectiveDate(ctx, batchId, previous);
  return replayed;
}

/**
 * Đọc lại giữ ngày hiệu lực người dùng đã chọn, nên câu ngày hiệu lực tự đóng như thể ngày lấy từ file.
 * Ghi lại đúng người đã chọn ngày đó — chỉ khi ngày đang dùng trùng ngày họ chọn.
 */
async function relabelKeptEffectiveDate(ctx: SkillContext, batchId: string, previous: PreviousAnswer[]): Promise<number> {
  const prev = [...previous].reverse().find((p) => p.questionKey === 'BATCH_EFFECTIVE_FROM');
  if (!prev) return 0;
  const chosen = prev.option?.value.startsWith('DATE_') ? prev.option.value.slice(5) : prev.payload?.effective_from;
  if (typeof chosen !== 'string') return 0;
  const [question, batch] = await Promise.all([
    ctx.prisma.clarificationQuestion.findFirst({ where: { batchId, questionKey: 'BATCH_EFFECTIVE_FROM' } }),
    ctx.prisma.candidateBatch.findUnique({ where: { id: batchId }, select: { effectiveFrom: true } }),
  ]);
  if (!question || question.answeredBy !== 'SYSTEM_EXTRACTOR' || batch?.effectiveFrom !== chosen) return 0;
  await ctx.prisma.clarificationQuestion.update({
    where: { id: question.id },
    data: {
      answerRaw: `Ngày hiệu lực ${chosen} (đã chọn ở lần đọc trước)`,
      answeredBy: withCarrySuffix(prev.answeredBy).slice(0, 100),
      answerPayloadJson: JSON.stringify({ action: 'SET_EFFECTIVE_DATE', effective_from: chosen }),
    },
  });
  return 1;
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
/**
 * Câu "chưa có tỷ giá" chỉ đặt tỷ giá của ngoại tệ câu đang hỏi, và không đè tỷ giá chung người khác vừa nhập
 * trong lúc màn này chưa tải lại (tỷ giá chung đổi giá của mọi đại lý). Cùng số thì cho qua; tỷ giá chung còn đúng số
 * chính câu này đặt lần trước (chưa ai đổi) thì người trả lời sửa lại được.
 */
async function assertFxStillMissing(
  db: Pick<Prisma.TransactionClient, 'fxRateConfig'>,
  question: { targetCellOrRef: string | null; answerPayloadJson: string | null },
  rates: Record<string, unknown>,
) {
  const asked = question.targetCellOrRef || '';
  const before = safeJsonParse<{ action?: string; rates?: Record<string, unknown>; fx_written?: Record<string, unknown> }>(
    question.answerPayloadJson,
    {},
  );
  const own = new Map(
    before.action === 'SET_FX_RATES' && before.rates ? Object.entries(before.rates).map(([c, r]) => [c.trim().toUpperCase(), Number(r)] as const) : [],
  );
  // Câu này đã ghi tỷ giá đó và từ đó chưa ai ghi lại (cùng lúc ghi, cùng số) thì sửa lại được; chỉ trùng số với người khác thì không
  const written = before.action === 'SET_FX_RATES' && before.fx_written && typeof before.fx_written === 'object' ? before.fx_written : {};
  const ownRate = (r: { currency: string; rateToVnd: number; updatedAt: string | null; updatedBy: string | null }) =>
    own.has(r.currency) &&
    Math.abs(r.rateToVnd - own.get(r.currency)!) <= 1e-9 &&
    typeof written[r.currency] === 'string' &&
    written[r.currency] === fxStamp(r.updatedAt, r.updatedBy);
  const wanted = new Set((asked.toUpperCase().match(/\b[A-Z]{3}\b/g) ?? []).filter((c) => c !== 'VND'));
  const sent = new Map(Object.entries(rates).map(([c, r]) => [c.trim().toUpperCase(), Number(r)] as const));
  const extra = [...sent.keys()].filter((c) => wanted.size > 0 && !wanted.has(c));
  if (extra.length > 0) {
    throw new BadRequestException(
      `Câu này chỉ hỏi tỷ giá ${[...wanted].join(', ')}, không đặt tỷ giá ${extra.join(', ')} ở đây. Muốn đổi tỷ giá chung thì sửa ở phần cấu hình tỷ giá.`,
    );
  }
  const taken = (await db.fxRateConfig.findMany({ where: { currency: { in: [...sent.keys()] }, isActive: 1 } })).filter(
    (r) => Math.abs(r.rateToVnd - (sent.get(r.currency) ?? r.rateToVnd)) > 1e-9 && !ownRate(r),
  );
  if (taken.length === 0) return;
  const who = (r: (typeof taken)[number]) =>
    `${r.updatedBy ? ` bởi ${r.updatedBy}` : ''}${r.updatedAt ? ` lúc ${vnShortTime(r.updatedAt)}` : ''}`;
  throw new ConflictException({
    statusCode: 409,
    code: 'EDIT_CONFLICT',
    message: `Tỷ giá chung vừa được nhập${taken.length === 1 ? who(taken[0]) : ''}: ${taken
      .map((r) => `1 ${r.currency} = ${r.rateToVnd.toLocaleString('vi-VN')} VND`)
      .join(', ')} (dùng cho mọi đại lý). Chưa lưu tỷ giá của bạn. Tải lại để xem; muốn đổi tỷ giá chung thì sửa ở phần cấu hình tỷ giá.`,
  });
}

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
        createdAt: new Date().toISOString().replace('T', ' ').slice(0, 19),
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

/**
 * Câu PPXD/VAT của một sheet đã được trả lời "đã gồm" hoặc "cộng %" trước đó: trả về đúng giá trị câu đó đã ghi vào các dòng của sheet,
 * để khi đổi sang "chưa rõ – giữ khóa" thì trả các dòng ấy về chưa rõ (câu trả lời một sheet ghi đè cả sheet).
 * Câu hệ thống tự đóng vì file đã ghi rõ (fromFile): người dùng chọn giữ khóa tức là không tin số file, khóa các dòng đã có giá trị của sheet.
 */
function previousTaxAnswer(
  question: { targetSheet: string | null; answerPayloadJson: string | null; answeredBy: string | null },
  tax: 'fuel' | 'vat',
): { sheet: string; status: 'INCLUDED' | 'EXCL'; percent: number | null; fromFile?: false } | { sheet: string; fromFile: true } | null {
  if (!question.targetSheet) return null;
  const prev = safeJsonParse<Record<string, unknown>>(question.answerPayloadJson, {});
  const status = prev[`${tax}_status`];
  if (status === 'INCLUDED') return { sheet: question.targetSheet, status, percent: 0 };
  if (status === 'EXCL') {
    const pct = prev[`${tax}_rate_percent`];
    return typeof pct === 'number' ? { sheet: question.targetSheet, status, percent: pct } : null;
  }
  if (status === undefined && question.answeredBy === 'SYSTEM_EXTRACTOR') return { sheet: question.targetSheet, fromFile: true };
  return null;
}
