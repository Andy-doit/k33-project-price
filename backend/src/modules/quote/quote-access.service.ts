import { Injectable } from '@nestjs/common';
import { PrismaService } from '@infrastructure/prisma/prisma.service';
import { makeNameScrubber } from './sales-view';
import { vnToday } from '@domain/vn-date';

const CACHE_MS = 60_000;

/** Phục vụ bản báo giá cho người không xem giá vốn: tên nhà cung cấp cần giấu, tuyến đang có giá. */
@Injectable()
export class QuoteAccessService {
  private cached: { at: number; scrub: ReturnType<typeof makeNameScrubber> } | null = null;

  constructor(private readonly prisma: PrismaService) {}

  /** Bộ xóa tên nhà cung cấp và tên sheet trong file của họ, dựng từ DB (nhớ 1 phút) */
  async scrubber(): Promise<ReturnType<typeof makeNameScrubber>> {
    if (this.cached && Date.now() - this.cached.at < CACHE_MS) return this.cached.scrub;
    const [receipts, items, zones, sheets] = await Promise.all([
      this.prisma.sourceReceipt.findMany({ select: { partnerId: true, partnerName: true }, distinct: ['partnerId', 'partnerName'] }),
      this.prisma.candidateItem.findMany({ select: { partnerId: true }, distinct: ['partnerId'] }),
      this.prisma.countryZoneMapping.findMany({ select: { partnerId: true }, distinct: ['partnerId'] }),
      this.prisma.candidateItem.findMany({ select: { sourceSheetName: true }, distinct: ['sourceSheetName'] }),
    ]);
    const names = [
      ...receipts.flatMap((r) => [r.partnerId, r.partnerName]),
      ...items.map((i) => i.partnerId),
      ...zones.map((z) => z.partnerId),
    ];
    const scrub = makeNameScrubber(names, sheets.map((s) => s.sourceSheetName));
    this.cached = { at: Date.now(), scrub };
    return scrub;
  }

  /** Tuyến đang có bảng giá dùng được hôm nay (cho ô chọn tuyến, không cần đọc cả bảng giá) */
  async activeRegions(): Promise<string[]> {
    const today = vnToday();
    const rows = await this.prisma.candidateItem.findMany({
      where: {
        ruleCheckStatus: { not: 'ERROR' },
        batch: {
          batchStatus: 'ACTIVE',
          AND: [
            { OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: today } }] },
            { OR: [{ effectiveTo: null }, { effectiveTo: { gte: today } }] },
          ],
        },
      },
      select: { regionCode: true },
      distinct: ['regionCode'],
    });
    return rows.map((r) => r.regionCode).filter(Boolean).sort();
  }
}
