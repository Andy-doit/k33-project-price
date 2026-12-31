import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@infrastructure/prisma/prisma.service';
import { AiGatewayService } from '@infrastructure/ai-gateway/ai-gateway.service';
import { syncAndListClarifications } from './lib/clarification-sync';
import { answerMany, listSheetRules, type RuleAnswer } from './lib/sheet-rules';
import { splitTaxSentence, TaxCategory } from './lib/tax-sentence';
import { AnswerPreview, SkillContext } from './lib/context';
import { answerClarification, previousAnswers, replayPreviousAnswers, replayAnswers, recordAutoResolvedQuestions, type PreviousAnswer } from './lib/clarification-answer';
import { generatePartnerSkillFromBatch, mergeDraftWithActive } from './lib/skill-generate';
import { findActiveSkillForPartner, applySkillToParsedData } from './lib/skill-apply';
import { FileParseOutput } from '@modules/parser/parser.dispatcher';
import { SkillAutoApplyResult, PartnerSkillDto } from './skill.types';
import { mapSkillToDto } from './lib/shared';
import { assertQaLogReady, buildQaLog, fileRatesOf } from './lib/qa-log';

@Injectable()
export class SkillService {
  private readonly logger = new Logger(SkillService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly aiGateway: AiGatewayService,
  ) {}

  /** Đọc lại và ghi câu trả lời của cùng một đợt phải chạy lần lượt, nếu không lần đọc dở sẽ mở lại câu vừa duyệt. */
  private readonly batchQueues = new Map<string, Promise<unknown>>();

  private inBatchOrder<T>(batchId: string, work: () => Promise<T>): Promise<T> {
    const result = (this.batchQueues.get(batchId) ?? Promise.resolve()).then(work, work);
    const settled = result.catch(() => undefined);
    this.batchQueues.set(batchId, settled);
    void settled.then(() => {
      if (this.batchQueues.get(batchId) === settled) this.batchQueues.delete(batchId);
    });
    return result;
  }

  public syncAndListClarifications(batchId: string) {
    return this.inBatchOrder(batchId, () => syncAndListClarifications(this.context(), batchId));
  }

  public listSheetRules(batchId: string) {
    return this.inBatchOrder(batchId, () => listSheetRules(this.context(), batchId));
  }

  public answerMany(batchId: string, answers: RuleAnswer[], editor?: string) {
    return this.inBatchOrder(batchId, () => answerMany(this.context(), batchId, answers, editor));
  }

  /** Biên bản hỏi đáp của một đợt (chỉ đọc) */
  public async qaLog(batchId: string) {
    await assertQaLogReady(this.prisma, batchId);
    return buildQaLog(this.prisma, batchId);
  }

  public fileRates(batchId: string) {
    return fileRatesOf(this.prisma, batchId);
  }

  public splitTaxSentence(batchId: string, category: TaxCategory, text: string) {
    return splitTaxSentence(this.context(), batchId, category, text);
  }

  /** Cách hiểu câu gõ tay đã cho người dùng xem, giữ ít phút để lần "Ghi" dùng đúng nó. */
  private readonly previews = new Map<string, AnswerPreview>();

  public answerClarification(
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
  ) {
    const answer = () => answerClarification(this.context(), batchId, questionId, dto);
    // Xem trước không ghi gì và phải chờ AI, nên không giữ hàng đợi
    return dto.preview ? answer() : this.inBatchOrder(batchId, answer);
  }

  public generatePartnerSkillFromBatch(batchId: string, createdBy = 'Ops Manager', activate = false) {
    return generatePartnerSkillFromBatch(this.context(), batchId, createdBy, activate);
  }

  public findActiveSkillForPartner(partnerId: string) {
    return findActiveSkillForPartner(this.context(), partnerId);
  }

  public applySkillToParsedData(
    skillId: string,
    parseOutput: FileParseOutput,
  ): Promise<SkillAutoApplyResult | null> {
    return applySkillToParsedData(this.context(), skillId, parseOutput);
  }

  public replayAnswers(batchId: string, skillId: string): Promise<number> {
    return replayAnswers(this.context(), batchId, skillId);
  }

  public previousAnswers(batchId: string): Promise<PreviousAnswer[]> {
    return previousAnswers(this.context(), batchId);
  }

  public replayPreviousAnswers(batchId: string, previous: PreviousAnswer[]): Promise<number> {
    return replayPreviousAnswers(this.context(), batchId, previous);
  }

  public recordAutoResolvedQuestions(
    batchId: string,
    entries: SkillAutoApplyResult['autoResolvedEntries'],
  ) {
    return recordAutoResolvedQuestions(this.context(), batchId, entries);
  }

  public async listSkills(partnerId?: string): Promise<PartnerSkillDto[]> {
    const rows = await this.prisma.partnerSkill.findMany({
      where: partnerId ? { partnerId } : undefined,
      orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
    });
    return rows.map((r) => mapSkillToDto(this.context(), r));
  }

  public async getSkill(skillId: string): Promise<PartnerSkillDto> {
    const row = await this.prisma.partnerSkill.findUnique({ where: { id: skillId } });
    if (!row) throw new NotFoundException('Không tìm thấy bộ Skill đại lý!');
    return mapSkillToDto(this.context(), row);
  }

  public async updateSkillStatus(skillId: string, status: 'ACTIVE' | 'DRAFT' | 'ARCHIVED') {
    const row = await this.prisma.partnerSkill.findUnique({ where: { id: skillId } });
    if (!row) throw new NotFoundException('Không tìm thấy bộ Skill đại lý!');
    const nowIso = new Date().toISOString();

    const updated = await this.prisma.$transaction(async (tx) => {
      let merged = {};
      if (status === 'ACTIVE') {
        // Bản Nháp (lúc duyệt bỏ chọn ô ghi nhớ) kích hoạt sau thì gộp như lúc duyệt có bật ô (N63).
        // Bản Đã lưu trữ kích hoạt lại thì dùng đúng bản đó.
        const current =
          row.status === 'DRAFT'
            ? await tx.partnerSkill.findFirst({ where: { partnerId: row.partnerId, status: 'ACTIVE', id: { not: skillId } }, orderBy: { version: 'desc' } })
            : null;
        // Bản Nháp tạo trước bản đang dùng mang câu trả lời cũ: gộp vào sẽ đè câu trả lời mới hơn của cùng sheet
        if (current && current.version > row.version) {
          throw new ConflictException(
            `Bản nháp ${row.skillCode} tạo trước bản đang dùng ${current.skillCode} nên câu trả lời có thể đã cũ; kích hoạt sẽ đè câu trả lời mới hơn. Muốn đổi thì sửa ở bản đang dùng, hoặc duyệt lại file của bản nháp này.`,
          );
        }
        if (current) merged = await mergeDraftWithActive(this.context(), tx, row, current);
        await tx.partnerSkill.updateMany({
          where: { partnerId: row.partnerId, status: 'ACTIVE', id: { not: skillId } },
          data: { status: 'ARCHIVED', updatedAt: nowIso },
        });
      }
      return tx.partnerSkill.update({
        where: { id: skillId },
        data: { status, updatedAt: nowIso, ...merged },
      });
    });

    return mapSkillToDto(this.context(), updated);
  }

  public async deleteSkill(skillId: string) {
    const row = await this.prisma.partnerSkill.findUnique({ where: { id: skillId } });
    if (!row) throw new NotFoundException('Không tìm thấy bộ Skill đại lý!');
    await this.prisma.partnerSkill.delete({ where: { id: skillId } });
    return { deleted: true, id: skillId };
  }

  private context(): SkillContext {
    return { prisma: this.prisma, aiGateway: this.aiGateway, logger: this.logger, previews: this.previews };
  }
}
