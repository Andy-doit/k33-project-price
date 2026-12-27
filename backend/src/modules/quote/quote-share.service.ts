import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { randomUUID as uuidv4 } from 'crypto';
import { PrismaService } from '@infrastructure/prisma/prisma.service';
import { SettingsService } from '@modules/settings/settings.service';
import { vnToday } from './customer-message';

/** Link không ghi hạn hiệu lực của phiếu thì sống 7 ngày; không link nào quá 30 ngày. */
export const SHARE_DEFAULT_DAYS = 7;
export const SHARE_MAX_DAYS = 30;
const DAY = 86_400_000;

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** Phiếu như QuoteService.snapshotView trả (chỉ các ô cần ở đây) */
export interface ShareableSnapshot {
  snapshot_code: string;
  created_at: string;
  is_preview: boolean;
  is_quotable: boolean;
  level3_final: number | null;
  chargeable_weight_kg: number;
  currency: string | null;
  customer_name: string | null;
  created_by_name?: string | null;
  export_block_reason: string | null;
  request_payload: Record<string, unknown> | null;
  customer_view: { valid_until?: string | null; vat_included?: boolean | null } | null;
}

export interface ShareView {
  id: string;
  snapshot_code: string;
  created_by: string;
  created_at: string;
  expires_at: string;
  revoked: boolean;
  view_count: number;
  last_viewed_at: string | null;
}

const shareView = (s: {
  id: string; snapshotCode: string; createdBy: string; createdAt: Date; expiresAt: Date; revokedAt: Date | null; viewCount: number; lastViewedAt: Date | null;
}): ShareView => ({
  id: s.id,
  snapshot_code: s.snapshotCode,
  created_by: s.createdBy,
  created_at: s.createdAt.toISOString(),
  expires_at: s.expiresAt.toISOString(),
  revoked: Boolean(s.revokedAt),
  view_count: s.viewCount,
  last_viewed_at: s.lastViewedAt?.toISOString() ?? null,
});

/** Lý do phiếu không được gửi khách qua link; null = gửi được. */
export function shareBlockReason(snap: ShareableSnapshot): string | null {
  if (snap.is_preview) return 'Đây là bản tính thử từ bảng giá chưa duyệt, không gửi khách được.';
  if (!snap.is_quotable || snap.level3_final === null) return 'Phiếu đang tạm khóa giá, không gửi khách được.';
  if (snap.export_block_reason) return `Phiếu chưa được phép gửi khách: ${snap.export_block_reason}`;
  if (!snap.customer_view) return 'Phiếu này chưa có nội dung gửi khách.';
  return null;
}

/**
 * Link xem phiếu cho khách. Token chỉ trả một lần lúc tạo; máy chủ lưu mã băm,
 * nên lộ DB cũng không mở được link. Hết hạn hoặc thu hồi thì link không mở nữa.
 */
@Injectable()
export class QuoteShareService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  /** Hạn của link: hết ngày hiệu lực của phiếu (giờ Việt Nam), không có thì 7 ngày; tối đa 30 ngày. */
  expiryFor(snap: ShareableSnapshot, now = new Date()): Date {
    const max = new Date(now.getTime() + SHARE_MAX_DAYS * DAY);
    const validUntil = snap.customer_view?.valid_until;
    if (validUntil) {
      if (validUntil < vnToday(now)) throw new BadRequestException('Phiếu đã quá hạn hiệu lực. Tạo phiếu mới rồi gửi link.');
      const endOfDay = new Date(`${validUntil}T23:59:59+07:00`);
      return endOfDay < max ? endOfDay : max;
    }
    return new Date(now.getTime() + SHARE_DEFAULT_DAYS * DAY);
  }

  async create(snap: ShareableSnapshot, username: string): Promise<ShareView & { token: string }> {
    const blocked = shareBlockReason(snap);
    if (blocked) throw new BadRequestException(blocked);
    const token = randomBytes(24).toString('base64url');
    const row = await this.prisma.quoteShare.create({
      data: { id: uuidv4(), tokenHash: hashToken(token), snapshotCode: snap.snapshot_code, createdBy: username, expiresAt: this.expiryFor(snap) },
    });
    return { ...shareView(row), token };
  }

  async list(snapshotCode: string): Promise<ShareView[]> {
    const rows = await this.prisma.quoteShare.findMany({ where: { snapshotCode }, orderBy: { createdAt: 'desc' }, take: 50 });
    return rows.map(shareView);
  }

  async find(id: string) {
    const row = await this.prisma.quoteShare.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Không tìm thấy link này.');
    return row;
  }

  async revoke(id: string, username: string): Promise<ShareView> {
    // Đã thu hồi rồi thì giữ nguyên người và giờ thu hồi lần đầu
    await this.prisma.quoteShare.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date(), revokedBy: username } });
    return shareView(await this.find(id));
  }

  /** Mở link: trả mã phiếu nếu link còn dùng được, và đếm lượt mở. Không phân biệt sai/hết hạn/thu hồi để không lộ gì. */
  async open(token: string): Promise<{ snapshotCode: string; expiresAt: Date }> {
    const gone = new NotFoundException('Link báo giá không còn mở được (đã hết hạn hoặc bị thu hồi). Vui lòng liên hệ người gửi để nhận link mới.');
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw gone;
    const row = await this.prisma.quoteShare.findUnique({ where: { tokenHash: hashToken(token) } });
    if (!row || row.revokedAt || row.expiresAt <= new Date()) throw gone;
    await this.prisma.quoteShare.update({ where: { id: row.id }, data: { viewCount: { increment: 1 }, lastViewedAt: new Date() } });
    return { snapshotCode: row.snapshotCode, expiresAt: row.expiresAt };
  }

  /** Nội dung khách thấy qua link: chỉ phần phiếu gửi khách, không giá vốn, không tên đại lý, không mức lời. */
  async publicView(snap: ShareableSnapshot, expiresAt: Date | null) {
    const blocked = shareBlockReason(snap);
    if (blocked) throw new NotFoundException('Báo giá này hiện không xem được. Vui lòng liên hệ người gửi.');
    const req = snap.request_payload ?? {};
    const num = (v: unknown) => (typeof v === 'number' ? v : null);
    const text = (v: unknown) => (typeof v === 'string' ? v : null);
    return {
      snapshot_code: snap.snapshot_code,
      created_at: snap.created_at,
      customer_name: snap.customer_name,
      prepared_by: snap.created_by_name ?? null,
      currency: snap.currency,
      chargeable_weight_kg: snap.chargeable_weight_kg,
      total: snap.level3_final,
      // Theo dòng VAT đã tính; phiếu không có dòng VAT thì theo tick như trước (F297)
      vat_included: snap.customer_view?.vat_included ?? req.requireVat !== false,
      shipment: {
        country: text(req.countryHint),
        destination_zip: text(req.destinationZip),
        length_cm: num(req.lengthCm),
        width_cm: num(req.widthCm),
        height_cm: num(req.heightCm),
      },
      customer_view: snap.customer_view,
      document: await this.settings.quoteDocument(),
      link_expires_at: expiresAt?.toISOString() ?? null,
    };
  }
}
