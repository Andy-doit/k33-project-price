import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID as uuidv4 } from 'crypto';
import { PrismaService } from '@infrastructure/prisma/prisma.service';

export const MAX_MARKUP_PERCENT = 300;

export interface PolicyTier {
  id: string;
  customer_id: string | null;
  region: string | null;
  markup_percent: number;
  note: string | null;
  updated_by: string | null;
  updated_at: string;
}

export interface ResolvedMarkup {
  /** Mức lời theo chính sách; null = chưa đặt tầng nào khớp */
  percent: number | null;
  /** Tầng đã dùng, để nói cho người báo giá biết số này từ đâu */
  source: 'CUSTOMER_REGION' | 'CUSTOMER' | 'REGION' | 'DEFAULT' | null;
}

const normRegion = (r: unknown) => (typeof r === 'string' && r.trim() && r.trim().toUpperCase() !== 'ALL' ? r.trim() : null);

/** Chọn tầng khớp nhất: khách + tuyến → khách → tuyến → mặc định. */
export function resolveTier(tiers: Array<Pick<PolicyTier, 'customer_id' | 'region' | 'markup_percent'>>, customerId: string | null, region: string | null): ResolvedMarkup {
  const r = normRegion(region);
  const pick = (c: string | null, reg: string | null) => tiers.find((t) => t.customer_id === c && t.region === reg);
  const order: Array<[string | null, string | null, ResolvedMarkup['source']]> = [
    ...(customerId && r ? [[customerId, r, 'CUSTOMER_REGION'] as [string, string, ResolvedMarkup['source']]] : []),
    ...(customerId ? [[customerId, null, 'CUSTOMER'] as [string, null, ResolvedMarkup['source']]] : []),
    ...(r ? [[null, r, 'REGION'] as [null, string, ResolvedMarkup['source']]] : []),
    [null, null, 'DEFAULT'],
  ];
  for (const [c, reg, source] of order) {
    const hit = pick(c, reg);
    if (hit) return { percent: hit.markup_percent, source };
  }
  return { percent: null, source: null };
}

/**
 * Mức lời dùng để tính giá bán.
 * Người không được xem giá vốn: không được thấp hơn chính sách; chưa có chính sách thì phải tự nhập > 0%
 * (0% thì giá bán bằng giá vốn, lộ giá vốn ngay trên màn hình).
 * Người xem được giá vốn: dùng số họ nhập, không nhập thì theo chính sách.
 */
export function effectiveMarkup(requested: number | undefined, policy: number | null, restricted: boolean): number {
  const asked = typeof requested === 'number' && Number.isFinite(requested) && requested >= 0 ? requested : undefined;
  if (asked !== undefined && asked > MAX_MARKUP_PERCENT) throw new BadRequestException(`Mức lời tối đa ${MAX_MARKUP_PERCENT}%.`);
  if (!restricted) return asked ?? policy ?? 0;
  if (policy !== null) return Math.max(asked ?? policy, policy);
  if (asked && asked > 0) return asked;
  throw new BadRequestException('Chưa có mức lời mặc định. Nhập mức lời (%) lớn hơn 0, hoặc nhờ Quản trị đặt mức lời mặc định.');
}

@Injectable()
export class PricingPolicyService {
  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<PolicyTier[]> {
    const rows = await this.prisma.pricingPolicy.findMany({ orderBy: [{ customerId: 'asc' }, { region: 'asc' }] });
    return rows.map((p) => ({
      id: p.id,
      customer_id: p.customerId,
      region: p.region,
      markup_percent: p.markupPercent,
      note: p.note,
      updated_by: p.updatedBy,
      updated_at: p.updatedAt.toISOString(),
    }));
  }

  async resolve(customerId: string | null, region: string | null): Promise<ResolvedMarkup> {
    return resolveTier(await this.list(), customerId, region);
  }

  /** Bộ chọn dùng nhiều lần trong một lần so sánh (nhiều tuyến) mà chỉ đọc DB một lần */
  async resolver(customerId: string | null): Promise<(region: string | null) => ResolvedMarkup> {
    const tiers = await this.list();
    return (region) => resolveTier(tiers, customerId, region);
  }

  async upsert(input: { customerId?: unknown; region?: unknown; markupPercent: unknown; note?: unknown }, by: string): Promise<PolicyTier> {
    const pct = Number(input.markupPercent);
    if (!Number.isFinite(pct) || pct < 0 || pct > MAX_MARKUP_PERCENT) {
      throw new BadRequestException(`Mức lời phải từ 0 đến ${MAX_MARKUP_PERCENT}%.`);
    }
    const customerId = typeof input.customerId === 'string' && input.customerId.trim() ? input.customerId.trim() : null;
    const region = normRegion(input.region);
    // SQLite coi hai NULL là khác nhau nên tự tìm dòng cũ thay vì dựa vào ràng buộc unique
    const existing = await this.prisma.pricingPolicy.findFirst({ where: { customerId, region } });
    // Tầng mới: tuyến phải là mã có trong một bảng giá đã nạp (kể cả bảng cũ), để không có tầng "mồ côi" (R120).
    // Tầng đã có thì vẫn sửa được dù bảng chứa tuyến đó đã bị đọc lại hay xoá dòng (F271)
    if (!existing && region && !(await this.prisma.candidateItem.findFirst({ where: { regionCode: region }, select: { id: true } }))) {
      throw new BadRequestException('Không có tuyến này trong bảng giá nào.');
    }
    const note = typeof input.note === 'string' && input.note.trim() ? input.note.trim().slice(0, 200) : null;
    const markupPercent = Math.round(pct * 100) / 100;
    if (existing) {
      // Màn Mức lời để trống ô ghi chú là không gửi ghi chú: chỉ đổi mức lời, giữ ghi chú cũ. Gửi chuỗi rỗng thì mới xoá
      const keptNote = input.note === undefined ? existing.note : note;
      await this.prisma.pricingPolicy.update({ where: { id: existing.id }, data: { markupPercent, note: keptNote, updatedBy: by } });
    } else {
      await this.prisma.pricingPolicy.create({ data: { id: uuidv4(), customerId, region, markupPercent, note, updatedBy: by } });
    }
    const saved = (await this.list()).find((t) => t.customer_id === customerId && t.region === region);
    return saved!;
  }

  /**
   * Chỉ xoá ghi chú của một tầng theo mã, không gửi lại mức lời: người khác vừa đổi % thì không bị ghi đè,
   * tầng vừa bị xoá thì báo lỗi chứ không tạo lại (F283)
   */
  async clearNote(id: string, by: string): Promise<PolicyTier> {
    const gone = () => new NotFoundException('Không thấy mức lời này, có thể vừa bị xóa. Tải lại trang để xem danh sách mới.');
    // Một lệnh ghi có điều kiện: tầng bị xoá giữa chừng thì count = 0 → 404, không lỗi 500
    const { count } = await this.prisma.pricingPolicy.updateMany({ where: { id }, data: { note: null, updatedBy: by } });
    if (count === 0) throw gone();
    const saved = (await this.list()).find((t) => t.id === id);
    if (!saved) throw gone();
    return saved;
  }

  /** Xóa một tầng; trả tầng đã xóa để nhật ký ghi được tên (khách, tuyến) thay vì mã */
  async remove(id: string): Promise<{ customer_id: string | null; region: string | null }> {
    const found = await this.prisma.pricingPolicy.findUnique({ where: { id } });
    if (!found) throw new NotFoundException('Không thấy mức lời này.');
    await this.prisma.pricingPolicy.delete({ where: { id } });
    return { customer_id: found.customerId, region: found.region };
  }
}
