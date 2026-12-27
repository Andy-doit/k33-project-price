import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { randomUUID as uuidv4 } from 'crypto';
import type { QuoteRequest } from '@prisma/client';
import { PrismaService } from '@infrastructure/prisma/prisma.service';
import { CustomerService } from '@modules/customer/customer.service';
import type { AuthUser } from '@modules/auth/roles';
import { vnToday } from './customer-message';

export const REQUEST_STATUSES = ['OPEN', 'QUOTED', 'CLOSED'] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export interface RequestInput {
  country: string;
  destinationZip?: string | null;
  weightKg: number;
  lengthCm?: number | null;
  widthCm?: number | null;
  heightCm?: number | null;
  packageCount?: number | null;
  goods?: string | null;
  note?: string | null;
}

const clean = (v: string | null | undefined) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/**
 * Yêu cầu báo giá: khách gửi từ cổng khách, Sales phụ trách khách đó trả lời bằng một phiếu báo giá.
 * Khách chỉ thấy phiếu đã gắn vào yêu cầu của chính mình.
 */
@Injectable()
export class QuoteRequestService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly customers: CustomerService,
  ) {}

  private view(r: QuoteRequest, names?: Map<string, { name: string; code: string }>) {
    return {
      id: r.id,
      code: r.code,
      customer_id: r.customerId,
      customer_name: names?.get(r.customerId)?.name ?? null,
      customer_code: names?.get(r.customerId)?.code ?? null,
      created_by: r.createdBy,
      country: r.country,
      destination_zip: r.destinationZip,
      weight_kg: r.weightKg,
      length_cm: r.lengthCm,
      width_cm: r.widthCm,
      height_cm: r.heightCm,
      package_count: r.packageCount,
      goods: r.goods,
      note: r.note,
      status: r.status as RequestStatus,
      snapshot_code: r.snapshotCode,
      handled_by: r.handledBy,
      handled_at: r.handledAt?.toISOString() ?? null,
      close_reason: r.closeReason,
      created_at: r.createdAt.toISOString(),
    };
  }

  private async customerNames(ids: string[]) {
    const rows = ids.length ? await this.prisma.customer.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true, code: true } }) : [];
    return new Map(rows.map((c) => [c.id, { name: c.name, code: c.code }]));
  }

  /** Khách của tài khoản Khách hàng (đang mở); không có thì tài khoản này chưa dùng cổng khách được */
  async customerOf(user: AuthUser) {
    if (!user.customerId) throw new ForbiddenException('Tài khoản này chưa được gắn với khách hàng nào. Liên hệ K33 để được hỗ trợ.');
    const customer = await this.prisma.customer.findUnique({ where: { id: user.customerId } });
    if (!customer) throw new ForbiddenException('Tài khoản này chưa được gắn với khách hàng nào. Liên hệ K33 để được hỗ trợ.');
    return customer;
  }

  async portalSummary(user: AuthUser) {
    const customer = await this.customerOf(user);
    const sales = customer.salesUserId
      ? await this.prisma.user.findUnique({ where: { id: customer.salesUserId }, select: { displayName: true } })
      : null;
    const rows = await this.prisma.quoteRequest.findMany({ where: { customerId: customer.id }, orderBy: { createdAt: 'desc' }, take: 100 });
    return {
      customer: { name: customer.name, code: customer.code, active: customer.active },
      sales_name: sales?.displayName ?? null,
      // Khách không cần biết tài khoản nội bộ nào xử lý
      requests: rows.map((r) => ({ ...this.view(r), handled_by: null, created_by: r.createdBy })),
    };
  }

  async create(user: AuthUser, input: RequestInput) {
    const customer = await this.customerOf(user);
    if (!customer.active) throw new BadRequestException('Tài khoản khách đang tạm khóa, chưa gửi yêu cầu mới được. Liên hệ K33 để được hỗ trợ.');
    const country = clean(input.country);
    if (!country) throw new BadRequestException('Nhập nước nhận hàng.');
    const open = await this.prisma.quoteRequest.count({ where: { customerId: customer.id, status: 'OPEN' } });
    if (open >= 20) throw new BadRequestException('Bạn đang có 20 yêu cầu chờ báo giá. Vui lòng chờ K33 trả lời bớt rồi gửi thêm.');
    const code = `YC${vnToday().replace(/-/g, '').slice(2)}-${randomBytes(3).toString('hex').toUpperCase()}`;
    const row = await this.prisma.quoteRequest.create({
      data: {
        id: uuidv4(),
        code,
        customerId: customer.id,
        createdBy: user.username,
        country,
        destinationZip: clean(input.destinationZip),
        weightKg: input.weightKg,
        lengthCm: input.lengthCm ?? null,
        widthCm: input.widthCm ?? null,
        heightCm: input.heightCm ?? null,
        packageCount: input.packageCount ?? null,
        goods: clean(input.goods),
        note: clean(input.note),
      },
    });
    return this.view(row, new Map([[customer.id, { name: customer.name, code: customer.code }]]));
  }

  /** Phiếu khách được xem: chỉ phiếu đã gắn vào yêu cầu của chính khách đó */
  async portalSnapshotCode(user: AuthUser, code: string): Promise<string> {
    const customer = await this.customerOf(user);
    const linked = await this.prisma.quoteRequest.findFirst({ where: { customerId: customer.id, snapshotCode: code, status: 'QUOTED' } });
    if (!linked) throw new NotFoundException('Không tìm thấy báo giá này.');
    return code;
  }

  /** Hộp yêu cầu của nhân viên: Sales chỉ thấy yêu cầu của khách mình phụ trách */
  async listForStaff(user: AuthUser, status?: string) {
    const ids = await this.customers.visibleIds(user);
    const rows = await this.prisma.quoteRequest.findMany({
      where: {
        ...(ids === null ? {} : { customerId: { in: ids } }),
        ...(status && status !== 'ALL' ? { status } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const names = await this.customerNames(rows.map((r) => r.customerId));
    return rows.map((r) => this.view(r, names));
  }

  async openCount(user: AuthUser): Promise<number> {
    const ids = await this.customers.visibleIds(user);
    return this.prisma.quoteRequest.count({ where: { status: 'OPEN', ...(ids === null ? {} : { customerId: { in: ids } }) } });
  }

  private async visible(user: AuthUser, id: string) {
    const row = await this.prisma.quoteRequest.findUnique({ where: { id } });
    const ids = await this.customers.visibleIds(user);
    if (!row || (ids !== null && !ids.includes(row.customerId))) throw new NotFoundException('Không tìm thấy yêu cầu này.');
    return row;
  }

  /** Trước khi lưu phiếu cho một yêu cầu: yêu cầu phải còn mở (hoặc đã báo giá, báo lại) và phiếu phải đúng khách */
  async assertQuotable(user: AuthUser, id: string, customerId: string | undefined) {
    const row = await this.visible(user, id);
    if (row.status === 'CLOSED') throw new BadRequestException(`Yêu cầu ${row.code} đã đóng.`);
    if (customerId !== row.customerId) throw new BadRequestException(`Phiếu cho yêu cầu ${row.code} phải chọn đúng khách đã gửi yêu cầu.`);
    return row;
  }

  /** Gắn phiếu vào yêu cầu. Yêu cầu vừa bị đóng trong lúc tính giá thì để nguyên đóng, không mở lại cho khách xem phiếu. */
  async markQuoted(id: string, snapshotCode: string, username: string): Promise<boolean> {
    const res = await this.prisma.quoteRequest.updateMany({
      where: { id, status: { not: 'CLOSED' } },
      data: { status: 'QUOTED', snapshotCode, handledBy: username, handledAt: new Date(), closeReason: null },
    });
    return res.count > 0;
  }

  async close(user: AuthUser, id: string, reason: string) {
    const row = await this.visible(user, id);
    const why = clean(reason);
    if (!why) throw new BadRequestException('Ghi lý do đóng yêu cầu để khách biết.');
    if (row.status === 'CLOSED') throw new BadRequestException(`Yêu cầu ${row.code} đã đóng rồi.`);
    // Đổi có điều kiện: hai người đóng cùng lúc thì chỉ một lần được ghi, lần sau báo đã đóng
    const won = await this.prisma.quoteRequest.updateMany({
      where: { id, status: { not: 'CLOSED' } },
      data: { status: 'CLOSED', closeReason: why, handledBy: user.username, handledAt: new Date() },
    });
    if (won.count === 0) throw new BadRequestException(`Yêu cầu ${row.code} đã đóng rồi.`);
    const updated = await this.prisma.quoteRequest.findUniqueOrThrow({ where: { id } });
    return this.view(updated, await this.customerNames([updated.customerId]));
  }
}
