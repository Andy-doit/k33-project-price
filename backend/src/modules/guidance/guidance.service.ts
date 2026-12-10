import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { PrismaService } from '@infrastructure/prisma/prisma.service';
import { AiGatewayService } from '@infrastructure/ai-gateway/ai-gateway.service';
import { PARTNER_CATALOG, resolvePartnerCode } from '@domain/partner-code';

export const MAX_CONTENT_CHARS = 200_000;
export const MAX_BRIEF_CHARS = 4_000;
export const MAX_PROMPT_CHARS = 8_000;
export const SUMMARY_INPUT_CHARS = 60_000;
// Bản dùng chung giữ '*' thay vì NULL để ràng buộc duy nhất có hiệu lực trong SQLite
const GLOBAL_KEY = '*';

export interface CreateGuidanceInput {
  title: string;
  scope: 'GLOBAL' | 'PARTNER';
  partner_name?: string;
  content: string;
  created_by?: string;
}

export interface UsedGuidance {
  id: string;
  title: string;
  version: number;
  scope: string;
}

type GuidanceRow = NonNullable<Awaited<ReturnType<PrismaService['guidanceDocument']['findUnique']>>>;

/**
 * Tài liệu hướng dẫn (skill) do người dùng tải lên. Chỉ bản tóm tắt đã được bật
 * mới đi vào lời nhắc AI; tài liệu không bao giờ là nguồn của giá trị.
 */
@Injectable()
export class GuidanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly aiGateway: AiGatewayService,
  ) {}

  public async list() {
    const rows = await this.prisma.guidanceDocument.findMany({
      orderBy: [{ scope: 'asc' }, { partnerId: 'asc' }, { title: 'asc' }, { version: 'desc' }],
    });
    return rows.map((row) => this.toDto(row));
  }

  /** Danh sách để chọn trên màn hình: mã đúng như lúc đọc file giá. */
  public async partners(): Promise<Array<{ id: string; name: string }>> {
    const receipts = await this.prisma.sourceReceipt.findMany({
      distinct: ['partnerId'],
      select: { partnerId: true, partnerName: true },
    });
    const all = new Map(Object.entries(PARTNER_CATALOG));
    for (const r of receipts) if (!all.has(r.partnerId)) all.set(r.partnerId, r.partnerName);
    return Array.from(all, ([id, name]) => ({ id, name }));
  }

  public async get(id: string) {
    const row = await this.find(id);
    return { ...this.toDto(row), content: row.content };
  }

  public async create(input: CreateGuidanceInput) {
    const title = (input.title || '').trim();
    const content = (input.content || '').replace(/\r\n/g, '\n').trim();
    if (!title) throw new BadRequestException('Hãy đặt tên cho tài liệu.');
    if (!content) throw new BadRequestException('File không có nội dung.');
    if (content.length > MAX_CONTENT_CHARS) {
      throw new BadRequestException(`Tài liệu dài quá ${MAX_CONTENT_CHARS.toLocaleString('vi-VN')} ký tự.`);
    }
    if (content.includes('\u0000')) {
      throw new BadRequestException('Đây không phải file văn bản. Chỉ nhận .md hoặc .txt.');
    }

    let partnerName = '';
    let partnerId = GLOBAL_KEY;
    if (input.scope === 'PARTNER') {
      const resolved = resolvePartnerCode((input.partner_name || '').trim(), await this.partners());
      if (!resolved.code) throw new BadRequestException('Hãy chọn nhà cung cấp cho tài liệu này.');
      if (resolved.similar) {
        throw new BadRequestException(
          `"${resolved.name}" gần giống nhà cung cấp đã có (${resolved.similar}). Hãy chọn đúng trong danh sách.`,
        );
      }
      partnerId = resolved.code;
      partnerName = resolved.name;
    }

    // Không gửi tài liệu ra ngoài khi tải lên; muốn AI tóm tắt thì bấm nút riêng
    const brief = content.length <= MAX_BRIEF_CHARS ? content : '';

    const latest = await this.prisma.guidanceDocument.findFirst({
      where: { scope: input.scope, partnerId, title },
      orderBy: { version: 'desc' },
    });
    const now = new Date().toISOString();
    const row = await this.insert({
      data: {
        id: randomUUID(),
        scope: input.scope,
        partnerId,
        partnerName: partnerName || null,
        title,
        version: (latest?.version ?? 0) + 1,
        status: 'DRAFT',
        content,
        brief,
        fileSha256: createHash('sha256').update(content).digest('hex'),
        createdBy: input.created_by?.trim() || null,
        createdAt: now,
        updatedAt: now,
      },
    });
    return this.toDto(row);
  }

  /** Gửi nội dung tới AI để gợi ý tóm tắt. Không lưu: người dùng đọc, sửa rồi mới lưu. */
  public async suggestBrief(id: string) {
    const row = await this.find(id);
    const summary = await this.aiGateway.summarizeGuidance(row.content.slice(0, SUMMARY_INPUT_CHARS));
    if (!summary) {
      throw new ServiceUnavailableException('AI chưa tóm tắt được (chưa có AI Key hoặc AI đang lỗi). Hãy tự viết tóm tắt.');
    }
    return {
      brief: summary.slice(0, MAX_BRIEF_CHARS),
      sent_chars: Math.min(row.content.length, SUMMARY_INPUT_CHARS),
      skipped_chars: Math.max(0, row.content.length - SUMMARY_INPUT_CHARS),
    };
  }

  public async update(id: string, input: { brief?: string; status?: 'ACTIVE' | 'ARCHIVED' }) {
    const row = await this.find(id);
    const brief = input.brief !== undefined ? input.brief.trim() : row.brief;
    if (brief.length > MAX_BRIEF_CHARS) {
      throw new BadRequestException(`Bản tóm tắt tối đa ${MAX_BRIEF_CHARS.toLocaleString('vi-VN')} ký tự.`);
    }
    const status = input.status ?? row.status;
    if (status === 'ACTIVE' && !brief) {
      throw new BadRequestException('Bản tóm tắt đang trống. Hãy viết tóm tắt trước khi bật dùng.');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (status === 'ACTIVE') {
        // Không cho bật quá sức chứa của lời nhắc, để không bản nào bị bỏ lặng lẽ
        const others = await tx.guidanceDocument.findMany({
          where: { status: 'ACTIVE', NOT: { scope: row.scope, partnerId: row.partnerId, title: row.title } },
        });
        const total = (items: GuidanceRow[]) => items.reduce((sum, r) => sum + r.brief.length, 0);
        const shared = total(others.filter((r) => r.scope === 'GLOBAL'));
        const perPartner = new Map<string, number>();
        for (const r of others) {
          if (r.scope === 'PARTNER') perPartner.set(r.partnerId!, (perPartner.get(r.partnerId!) ?? 0) + r.brief.length);
        }
        const used =
          row.scope === 'GLOBAL'
            ? shared + Math.max(0, ...perPartner.values())
            : shared + (perPartner.get(row.partnerId!) ?? 0);
        if (used + brief.length > MAX_PROMPT_CHARS) {
          throw new BadRequestException(
            `Vượt sức chứa gửi AI: các tài liệu đang dùng đã chiếm ${used.toLocaleString('vi-VN')}/${MAX_PROMPT_CHARS.toLocaleString('vi-VN')} ký tự. Hãy rút ngắn tóm tắt hoặc tắt bớt tài liệu.`,
          );
        }
        // Mỗi tài liệu chỉ có một phiên bản đang dùng
        await tx.guidanceDocument.updateMany({
          where: { scope: row.scope, partnerId: row.partnerId, title: row.title, status: 'ACTIVE', NOT: { id } },
          data: { status: 'ARCHIVED', updatedAt: new Date().toISOString() },
        });
      }
      return tx.guidanceDocument.update({
        where: { id },
        data: { brief, status, updatedAt: new Date().toISOString() },
      });
    });
    return this.toDto(updated);
  }

  public async remove(id: string) {
    const row = await this.find(id);
    if (row.status === 'ACTIVE') {
      throw new ConflictException('Tài liệu đang được dùng. Hãy tắt trước khi xóa.');
    }
    await this.prisma.guidanceDocument.delete({ where: { id } });
    return { status: 'DELETED' };
  }

  /** Phần đưa vào lời nhắc AI cho một nhà cung cấp: bản chung trước, bản riêng sau. */
  public async resolveForPartner(partnerId: string): Promise<{ text: string; used: UsedGuidance[] }> {
    const rows = await this.prisma.guidanceDocument.findMany({
      where: { status: 'ACTIVE', OR: [{ scope: 'GLOBAL' }, { scope: 'PARTNER', partnerId }] },
      orderBy: [{ scope: 'asc' }, { title: 'asc' }],
    });
    // Bản riêng được giữ trước khi phải cắt bớt
    const ordered = [...rows.filter((r) => r.scope === 'PARTNER'), ...rows.filter((r) => r.scope !== 'PARTNER')];
    let room = MAX_PROMPT_CHARS;
    const kept: GuidanceRow[] = [];
    for (const row of ordered) {
      if (row.brief.length > room) continue;
      room -= row.brief.length;
      kept.push(row);
    }
    kept.sort((a, b) => a.scope.localeCompare(b.scope));
    return {
      text: kept
        .map(
          (r) =>
            `[${r.scope === 'PARTNER' ? 'Riêng cho nhà cung cấp này, ưu tiên hơn bản chung' : 'Dùng chung'}: ${r.title}]\n${r.brief}`,
        )
        .join('\n\n'),
      used: kept.map((r) => ({ id: r.id, title: r.title, version: r.version, scope: r.scope })),
    };
  }

  /** Hai người tải cùng lúc thì ràng buộc duy nhất chặn người sau. */
  private async insert(args: Parameters<PrismaService['guidanceDocument']['create']>[0]): Promise<GuidanceRow> {
    try {
      return await this.prisma.guidanceDocument.create(args);
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') {
        throw new ConflictException('Tài liệu này vừa được người khác tải lên. Hãy tải lại danh sách rồi thử lại.');
      }
      throw error;
    }
  }

  private async find(id: string): Promise<GuidanceRow> {
    const row = await this.prisma.guidanceDocument.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Không tìm thấy tài liệu hướng dẫn.');
    return row;
  }

  private toDto(row: GuidanceRow) {
    return {
      id: row.id,
      scope: row.scope,
      partner_id: row.scope === 'GLOBAL' ? null : row.partnerId,
      partner_name: row.partnerName,
      title: row.title,
      version: row.version,
      status: row.status,
      brief: row.brief,
      content_chars: row.content.length,
      created_at: row.createdAt,
      updated_at: row.updatedAt,
    };
  }
}
