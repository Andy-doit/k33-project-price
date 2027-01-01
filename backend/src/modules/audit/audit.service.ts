import { Injectable, Logger } from '@nestjs/common';
import { randomUUID as uuidv4 } from 'crypto';
import { PrismaService } from '@infrastructure/prisma/prisma.service';

export interface AuditEntry {
  userId?: string | null;
  username: string;
  action: string;
  target?: string | null;
  status?: number | null;
  detail?: Record<string, unknown> | null;
}

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Ghi nhật ký; lỗi ghi không được làm hỏng thao tác chính */
  async record(entry: AuditEntry): Promise<void> {
    try {
      await this.prisma.auditLog.create({
        data: {
          id: uuidv4(),
          userId: entry.userId ?? null,
          username: entry.username.slice(0, 80),
          action: entry.action.slice(0, 200),
          target: entry.target ? entry.target.slice(0, 300) : null,
          status: entry.status ?? null,
          detail: entry.detail ? JSON.stringify(entry.detail).slice(0, 2000) : null,
        },
      });
    } catch (error) {
      this.logger.error(`Không ghi được nhật ký: ${(error as Error).message}`);
    }
  }

  async list(options: { limit?: number; before?: string; username?: string }) {
    const limit = Math.min(Math.max(Math.trunc(options.limit ?? 100) || 100, 1), 500);
    const before = options.before ? new Date(options.before) : null;
    const rows = await this.prisma.auditLog.findMany({
      where: {
        ...(before && !Number.isNaN(before.getTime()) ? { at: { lt: before } } : {}),
        ...(options.username ? { username: options.username.trim().toLowerCase() } : {}),
      },
      orderBy: { at: 'desc' },
      take: limit,
    });
    const names = await this.namesFor(rows.flatMap((r) => [...(r.target ?? '').matchAll(UUID_RE), ...(r.detail ?? '').matchAll(UUID_RE)].map((m) => m[0])));
    return rows.map((r) => {
      const detail = r.detail ? (JSON.parse(r.detail) as Record<string, unknown>) : null;
      const ids = [...(r.target ?? '').matchAll(UUID_RE), ...(r.detail ?? '').matchAll(UUID_RE)].map((m) => m[0]);
      return {
        id: r.id,
        at: r.at.toISOString(),
        username: r.username,
        action: r.action,
        target: r.target,
        status: r.status,
        detail,
        /** Tên dễ đọc của các mã máy trong cột Đối tượng / chi tiết (R123); mã không còn trong DB thì không có */
        names: Object.fromEntries(ids.filter((id) => names.has(id)).map((id) => [id, names.get(id)!])),
      };
    });
  }

  /** Tra một lần cho cả trang: mã bảng giá, khách, tài khoản, link gửi khách, yêu cầu báo giá, ô giá, phụ phí, ghi nhớ đại lý, câu hỏi, hướng dẫn đọc file */
  private async namesFor(found: string[]): Promise<Map<string, string>> {
    // SQLite giới hạn số tham số một câu lệnh: một trang tối đa 500 dòng nên 900 mã là đủ
    const ids = [...new Set(found)].slice(0, 900);
    const out = new Map<string, string>();
    if (ids.length === 0) return out;
    const where = { id: { in: ids } };
    const [batches, customers, users, shares, requests, items, rules, skills, questions, guides] = await Promise.all([
      this.prisma.candidateBatch.findMany({ where, select: { id: true, batchCode: true } }),
      this.prisma.customer.findMany({ where, select: { id: true, code: true, name: true } }),
      this.prisma.user.findMany({ where, select: { id: true, username: true } }),
      this.prisma.quoteShare.findMany({ where, select: { id: true, snapshotCode: true } }),
      this.prisma.quoteRequest.findMany({ where, select: { id: true, code: true } }),
      this.prisma.candidateItem.findMany({
        where,
        select: { id: true, sourceSheetName: true, sourceCellAddress: true, batch: { select: { batchCode: true } } },
      }),
      this.prisma.surchargeRule.findMany({ where, select: { id: true, commodityNameVi: true, commodityCode: true } }),
      this.prisma.partnerSkill.findMany({ where, select: { id: true, skillCode: true } }),
      this.prisma.clarificationQuestion.findMany({ where, select: { id: true, questionVi: true } }),
      this.prisma.guidanceDocument.findMany({ where, select: { id: true, title: true } }),
    ]);
    for (const b of batches) out.set(b.id, `bảng ${b.batchCode}`);
    for (const c of customers) out.set(c.id, `khách ${c.name} (${c.code})`);
    for (const u of users) out.set(u.id, `tài khoản ${u.username}`);
    for (const sh of shares) out.set(sh.id, `link của phiếu ${sh.snapshotCode}`);
    for (const q of requests) out.set(q.id, `yêu cầu ${q.code}`);
    // F259: "Sửa dòng giá 95c9…" thành ô và sheet của bảng nào
    for (const it of items) out.set(it.id, `ô ${it.sourceCellAddress} (${it.sourceSheetName}) của bảng ${it.batch.batchCode}`);
    for (const r of rules) out.set(r.id, `phụ phí "${r.commodityNameVi || r.commodityCode || 'không tên'}"`);
    // N32: các mã còn hiện nguyên ở "Sửa ghi nhớ theo đại lý", "Trả lời câu hỏi bảng giá", "Sửa hướng dẫn đọc file"
    for (const sk of skills) out.set(sk.id, `ghi nhớ ${sk.skillCode}`);
    for (const q of questions) out.set(q.id, `câu hỏi "${q.questionVi.length > 60 ? `${q.questionVi.slice(0, 60)}…` : q.questionVi}"`);
    for (const g of guides) out.set(g.id, `hướng dẫn "${g.title}"`);
    return out;
  }
}
