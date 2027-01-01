import { Injectable } from '@nestjs/common';
import { PrismaService } from '@infrastructure/prisma/prisma.service';
import { OPEN_REQUIRED_QUESTIONS } from '@domain/required-question';
import { vnToday } from '@modules/quote/customer-message';
import { seesCost, type AuthUser } from '@modules/auth/roles';
import { QuoteRequestService } from '@modules/quote/quote-request.service';
import { REDUCED_VAT_RATE, REDUCED_VAT_UNTIL } from '@domain/vat-policy';
import { scheduledSuccessors } from '@modules/candidate/scheduled-successor';

export type NotificationLevel = 'danger' | 'warn' | 'info';

export interface AppNotification {
  /** Không đổi giữa các lần tải, để màn hình nhớ được cái đã xem */
  id: string;
  level: NotificationLevel;
  title: string;
  detail: string;
  /** Màn nên mở khi bấm vào */
  nav: 'assistant' | 'rates' | 'compare' | 'requests';
  batch_id: string | null;
}

/** Số ngày báo trước khi bảng giá đang dùng hết hạn */
export const EXPIRY_WARN_DAYS = 7;

/** Số ngày báo trước khi mức VAT giảm tạm thời (8%) hết hạn */
export const VAT_WARN_DAYS = 14;

/** Số tên bảng ghi trong một thông báo gộp */
const MAX_NAMES_IN_NOTICE = 5;

/** Số file chờ duyệt liệt kê riêng từng dòng trong chuông */
const MAX_WAITING_LISTED = 50;

const plusDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const ddmmyyyy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/**
 * Việc cần để ý, tính trực tiếp từ dữ liệu mỗi lần hỏi (không lưu, không gửi ra ngoài):
 * bảng giá đang dùng đã/sắp hết hạn, file chờ duyệt còn câu phải trả lời, file chưa đọc xong.
 * Sales chưa được xem giá vốn chỉ nhận số bảng hết hạn, không có tên nhà cung cấp hay tên file.
 */
@Injectable()
export class NotificationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly requests: QuoteRequestService,
  ) {}

  async forUser(user: AuthUser, today = vnToday()): Promise<AppNotification[]> {
    const editsPrices = user.role === 'ADMIN' || user.role === 'OPS';
    const showNames = seesCost(user);
    const out: AppNotification[] = [];

    const openRequests = await this.requests.openCount(user);
    if (openRequests > 0) {
      out.push({
        id: `requests:${openRequests}`,
        level: 'warn',
        title: `${openRequests} yêu cầu báo giá của khách đang chờ`,
        detail: 'Mở hộp yêu cầu để báo giá hoặc đóng yêu cầu kèm lý do.',
        nav: 'requests',
        batch_id: null,
      });
    }

    const expiring = await this.prisma.candidateBatch.findMany({
      where: { batchStatus: 'ACTIVE', effectiveTo: { not: null, lte: plusDays(today, EXPIRY_WARN_DAYS) } },
      include: { receipt: { select: { partnerId: true, partnerName: true, sourceFilename: true } } },
      orderBy: { effectiveTo: 'asc' },
    });
    // Bảng đã có bảng hẹn ngày nối tiếp: không nhắc "xin bảng mới" / "sẽ tạm khóa" (F254)
    const successors = await scheduledSuccessors(this.prisma, expiring);

    if (showNames) {
      for (const b of expiring) {
        const to = b.effectiveTo as string;
        const name = b.receipt?.partnerName || b.receipt?.sourceFilename || b.batchCode;
        const left = daysBetween(today, to);
        const next = successors.get(b.id);
        if (to >= today && next) {
          out.push({
            id: `expiring-replaced:${b.id}:${to}:${next.batch_id}`,
            level: 'info',
            title: `Bảng giá ${name} hết hạn ${left === 0 ? 'hôm nay' : `sau ${left} ngày`} (${ddmmyyyy(to)}), đã có bảng thay từ ${ddmmyyyy(next.effective_from)}`,
            detail: `Bảng hẹn ngày "${next.source_filename ?? next.batch_code}" sẽ tự thay bảng này từ ${ddmmyyyy(next.effective_from)}. Chỉ cần xin bảng mới nếu bảng đó thiếu dịch vụ.`,
            nav: editsPrices ? 'assistant' : 'rates',
            batch_id: b.id,
          });
          continue;
        }
        out.push(
          to < today
            ? {
                id: `expired:${b.id}:${to}`,
                level: 'danger',
                title: `Bảng giá ${name} đã hết hạn ngày ${ddmmyyyy(to)}`,
                detail: 'Các tuyến của bảng này đang tạm khóa báo giá. Nạp bảng giá mới hoặc sửa ngày hết hạn.',
                nav: editsPrices ? 'assistant' : 'rates',
                batch_id: b.id,
              }
            : {
                id: `expiring:${b.id}:${to}`,
                level: 'warn',
                title: `Bảng giá ${name} hết hạn ${left === 0 ? 'hôm nay' : `sau ${left} ngày`} (${ddmmyyyy(to)})`,
                detail: 'Sau ngày này các tuyến của bảng sẽ tạm khóa báo giá. Nên xin bảng giá mới từ nhà cung cấp.',
                nav: editsPrices ? 'assistant' : 'rates',
                batch_id: b.id,
              },
        );
      }
    } else {
      const expired = expiring.filter((b) => (b.effectiveTo as string) < today).length;
      // Bảng sắp hết hạn mà đã có bảng thay thì tuyến không bị khóa: không đếm vào lời nhắc
      const soon = expiring.filter((b) => (b.effectiveTo as string) >= today && !successors.has(b.id)).length;
      if (expired > 0) {
        out.push({
          id: `expired-count:${today}:${expired}`,
          level: 'danger',
          title: `${expired} bảng giá đã hết hạn`,
          detail: 'Một số tuyến đang tạm khóa báo giá cho tới khi có bảng giá mới.',
          // Sales chưa xem giá vốn không có màn Bảng giá; mở So sánh giá để thấy tuyến nào đang khóa
          nav: 'compare',
          batch_id: null,
        });
      }
      if (soon > 0) {
        out.push({
          id: `expiring-count:${today}:${soon}`,
          level: 'warn',
          title: `${soon} bảng giá hết hạn trong ${EXPIRY_WARN_DAYS} ngày tới`,
          detail: 'Phiếu báo giá cho các tuyến này nên gửi khách sớm; sau ngày hết hạn sẽ tạm khóa.',
          // Sales chưa xem giá vốn không có màn Bảng giá; mở So sánh giá để thấy tuyến nào đang khóa
          nav: 'compare',
          batch_id: null,
        });
      }
    }

    if (!editsPrices) return out;

    // VAT 8% giảm tạm thời: hàng gửi sau ngày hết mức giảm thì giá cộng 8% bị khóa chờ xác nhận VAT mới.
    // Báo trước cho người sửa giá, gộp một dòng, kèm cách làm (F241)
    if (daysBetween(today, REDUCED_VAT_UNTIL) <= VAT_WARN_DAYS) {
      const vat8 = await this.prisma.candidateBatch.findMany({
        where: {
          batchStatus: { in: ['ACTIVE', 'SCHEDULED'] },
          OR: [{ effectiveTo: null }, { effectiveTo: { gt: REDUCED_VAT_UNTIL } }],
          items: { some: { vatStatus: 'EXCL', vatRatePercent: REDUCED_VAT_RATE } },
        },
        include: { receipt: { select: { partnerName: true, sourceFilename: true } } },
        orderBy: { createdAt: 'asc' },
      });
      if (vat8.length > 0) {
        const names = vat8.slice(0, MAX_NAMES_IN_NOTICE).map((b) => b.receipt?.partnerName || b.receipt?.sourceFilename || b.batchCode);
        const more = vat8.length > names.length ? ` và ${vat8.length - names.length} bảng khác` : '';
        const nextDay = ddmmyyyy(plusDays(REDUCED_VAT_UNTIL, 1));
        const passed = today > REDUCED_VAT_UNTIL;
        out.push({
          id: `vat8:${passed ? 'locked' : 'soon'}:${vat8.length}`,
          level: passed ? 'danger' : 'warn',
          title: passed
            ? `${vat8.length} bảng giá đang tạm khóa vì VAT ${REDUCED_VAT_RATE}% đã hết hạn`
            : `${vat8.length} bảng giá cộng VAT ${REDUCED_VAT_RATE}% sẽ tạm khóa báo giá từ ${nextDay}`,
          detail:
            `Mức VAT ${REDUCED_VAT_RATE}% chỉ áp tới ${ddmmyyyy(REDUCED_VAT_UNTIL)}: ${names.join(', ')}${more}. ` +
            'Nếu không gia hạn: mở từng bảng, tạo bản sửa, đổi VAT từng sheet sang mức mới (bước "2. Xem giá", "Tìm & công cụ", nút "Đổi VAT cả sheet") rồi duyệt với ngày hiệu lực ' +
            `${nextDay}. Nếu có văn bản gia hạn: nhờ người quản lý hệ thống sửa ngày hết mức giảm.`,
          nav: 'assistant',
          batch_id: vat8.length === 1 ? vat8[0].id : null,
        });
      }
    }

    // Bảng hẹn ngày đã tới ngày mà chưa lên dùng: máy chủ chưa kịp chạy, hoặc bảng hết hạn trước khi tới lượt
    const overdue = await this.prisma.candidateBatch.findMany({
      where: { batchStatus: 'SCHEDULED', effectiveFrom: { not: null, lte: today } },
      include: { receipt: { select: { partnerName: true, sourceFilename: true } } },
      orderBy: { effectiveFrom: 'asc' },
    });
    for (const b of overdue) {
      const name = b.receipt?.partnerName || b.receipt?.sourceFilename || b.batchCode;
      const expired = Boolean(b.effectiveTo && b.effectiveTo < today);
      out.push({
        id: `overdue:${b.id}:${today}`,
        level: 'danger',
        title: `Bảng giá ${name} tới ngày áp dụng (${ddmmyyyy(b.effectiveFrom as string)}) nhưng chưa được dùng`,
        detail: expired
          ? `Bảng này đã hết hạn ngày ${ddmmyyyy(b.effectiveTo as string)} trước khi được dùng. Sửa ngày hết hạn hoặc nạp bảng giá mới.`
          : 'Hệ thống sẽ tự áp dụng trong vài phút. Nếu vẫn thấy thông báo này, mở bảng và bấm áp dụng.',
        nav: 'assistant',
        batch_id: b.id,
      });
    }

    const waitingWhere = { batchStatus: { in: ['PENDING_REVIEW', 'AI_UNAVAILABLE'] } };
    const waiting = await this.prisma.candidateBatch.findMany({
      where: waitingWhere,
      include: { receipt: { select: { partnerName: true, sourceFilename: true } } },
      orderBy: { createdAt: 'desc' },
      take: MAX_WAITING_LISTED,
    });
    const openCounts = waiting.length
      ? await this.prisma.clarificationQuestion.groupBy({
          by: ['batchId'],
          where: { batchId: { in: waiting.map((b) => b.id) }, ...OPEN_REQUIRED_QUESTIONS },
          _count: { _all: true },
        })
      : [];
    const openOf = new Map(openCounts.map((r) => [r.batchId, r._count._all]));

    for (const b of waiting) {
      const name = b.receipt?.sourceFilename || b.receipt?.partnerName || b.batchCode;
      if (b.batchStatus === 'AI_UNAVAILABLE') {
        out.push({
          id: `unread:${b.id}`,
          level: 'warn',
          title: `File ${name} chưa đọc được`,
          detail: 'Hệ thống chưa lấy được dòng giá nào. Mở file để đọc lại hoặc từ chối.',
          nav: 'assistant',
          batch_id: b.id,
        });
        continue;
      }
      const open = openOf.get(b.id) ?? 0;
      out.push({
        id: `pending:${b.id}:${open}`,
        level: open > 0 ? 'warn' : 'info',
        title: open > 0 ? `File ${name} còn ${open} câu phải trả lời` : `File ${name} đã trả lời đủ, chờ duyệt`,
        detail: open > 0 ? 'Trả lời xong mới duyệt được bảng giá này.' : 'Kiểm lại rồi bấm duyệt để đưa vào dùng.',
        nav: 'assistant',
        batch_id: b.id,
      });
    }
    // Chỉ liệt kê từng file cho 50 file mới nhất; phần còn lại nói số lượng, không bỏ lặng lẽ
    if (waiting.length === MAX_WAITING_LISTED) {
      const more = (await this.prisma.candidateBatch.count({ where: waitingWhere })) - waiting.length;
      if (more > 0) {
        out.push({
          id: `pending-more:${more}`,
          level: 'info',
          title: `Còn ${more} file chờ duyệt khác`,
          detail: 'Mở Trợ lý bảng giá để xem hết danh sách file đang chờ.',
          nav: 'assistant',
          batch_id: null,
        });
      }
    }
    return out;
  }
}
