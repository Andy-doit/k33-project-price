import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID as uuidv4 } from 'crypto';
import { PrismaService } from '@infrastructure/prisma/prisma.service';
import type { AuthUser } from '@modules/auth/roles';

export interface CustomerView {
  id: string;
  code: string;
  name: string;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  note: string | null;
  sales_user_id: string | null;
  sales_name: string | null;
  active: boolean;
  created_at: string;
}

export interface CustomerInput {
  code?: string;
  name?: string;
  contactName?: string | null;
  phone?: string | null;
  email?: string | null;
  note?: string | null;
  salesUserId?: string | null;
  active?: boolean;
}

const MAX_LIST = 500;
/** Sales chỉ làm việc với khách mình phụ trách; Quản trị và Ops thấy mọi khách */
const ownsOnly = (user: AuthUser) => user.role === 'SALES';
const blankToNull = (v: string | null | undefined) => (v == null ? v : v.trim() || null);

@Injectable()
export class CustomerService {
  constructor(private readonly prisma: PrismaService) {}

  /** Điều kiện "khách người này được thấy" */
  private scope(user: AuthUser): Prisma.CustomerWhereInput {
    return ownsOnly(user) ? { salesUserId: user.id } : {};
  }

  private async view(rows: Array<Prisma.CustomerGetPayload<object>>): Promise<CustomerView[]> {
    const salesIds = [...new Set(rows.map((r) => r.salesUserId).filter((v): v is string => Boolean(v)))];
    const sales = salesIds.length ? await this.prisma.user.findMany({ where: { id: { in: salesIds } }, select: { id: true, displayName: true } }) : [];
    const nameOf = new Map(sales.map((s) => [s.id, s.displayName]));
    return rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      contact_name: r.contactName,
      phone: r.phone,
      email: r.email,
      note: r.note,
      sales_user_id: r.salesUserId,
      sales_name: r.salesUserId ? nameOf.get(r.salesUserId) ?? null : null,
      active: r.active,
      created_at: r.createdAt.toISOString(),
    }));
  }

  async list(user: AuthUser, opts: { search?: string; includeInactive?: boolean } = {}): Promise<CustomerView[]> {
    const q = opts.search?.trim();
    const rows = await this.prisma.customer.findMany({
      where: {
        AND: [
          this.scope(user),
          opts.includeInactive ? {} : { active: true },
          q ? { OR: [{ code: { contains: q } }, { name: { contains: q } }, { phone: { contains: q } }, { email: { contains: q } }] } : {},
        ],
      },
      orderBy: { name: 'asc' },
      take: MAX_LIST,
    });
    return this.view(rows);
  }

  /**
   * Khách người này được báo giá. Không thấy thì trả 404 như không có, để không dò được khách của người khác.
   * Khách đã khóa thì không báo giá mới được.
   */
  async usable(user: AuthUser, id: string): Promise<{ id: string; name: string; code: string }> {
    const row = await this.prisma.customer.findFirst({ where: { AND: [{ id }, this.scope(user)] } });
    if (!row) throw new NotFoundException('Không tìm thấy khách hàng này trong danh sách khách của bạn.');
    if (!row.active) throw new BadRequestException(`Khách ${row.name} đang bị khóa, chưa báo giá mới được.`);
    return { id: row.id, name: row.name, code: row.code };
  }

  /** Mã khách của người này (dùng để lọc phiếu báo giá); null = thấy mọi khách */
  async visibleIds(user: AuthUser): Promise<string[] | null> {
    if (!ownsOnly(user)) return null;
    const rows = await this.prisma.customer.findMany({ where: this.scope(user), select: { id: true } });
    return rows.map((r) => r.id);
  }

  async findName(id: string): Promise<string | null> {
    return (await this.prisma.customer.findUnique({ where: { id }, select: { name: true } }))?.name ?? null;
  }

  /** Người phụ trách phải là tài khoản Sales đang dùng */
  private async checkSales(salesUserId: string | null | undefined) {
    if (!salesUserId) return;
    const u = await this.prisma.user.findUnique({ where: { id: salesUserId } });
    if (!u || u.role !== 'SALES' || !u.active) throw new BadRequestException('Người phụ trách phải là tài khoản Sales đang dùng.');
  }

  private async nextCode(): Promise<string> {
    const rows = await this.prisma.customer.findMany({ where: { code: { startsWith: 'KH' } }, select: { code: true } });
    const max = rows.reduce((m, r) => Math.max(m, Number(/^KH(\d+)$/.exec(r.code)?.[1] ?? 0)), 0);
    return `KH${String(max + 1).padStart(4, '0')}`;
  }

  async create(user: AuthUser, input: CustomerInput): Promise<CustomerView> {
    const name = input.name?.trim();
    if (!name) throw new BadRequestException('Nhập tên khách hàng.');
    // Sales tạo khách thì khách thuộc về chính người đó; Quản trị/Ops có thể giao cho một Sales
    const salesUserId = ownsOnly(user) ? user.id : blankToNull(input.salesUserId) ?? null;
    await this.checkSales(ownsOnly(user) ? null : salesUserId);
    const wanted = input.code?.trim().toUpperCase();
    for (let attempt = 0; attempt < 3; attempt++) {
      const code = wanted || (await this.nextCode());
      try {
        const row = await this.prisma.customer.create({
          data: {
            id: uuidv4(),
            code,
            name,
            contactName: blankToNull(input.contactName),
            phone: blankToNull(input.phone),
            email: blankToNull(input.email),
            note: blankToNull(input.note),
            salesUserId,
            createdBy: user.username,
          },
        });
        return (await this.view([row]))[0];
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
          if (wanted) throw new BadRequestException(`Mã khách ${wanted} đã có. Chọn mã khác hoặc để trống cho máy tự đặt.`);
          continue;
        }
        throw e;
      }
    }
    throw new BadRequestException('Chưa đặt được mã khách, thử lại.');
  }

  async update(user: AuthUser, id: string, input: CustomerInput): Promise<CustomerView> {
    const row = await this.prisma.customer.findFirst({ where: { AND: [{ id }, this.scope(user)] } });
    if (!row) throw new NotFoundException('Không tìm thấy khách hàng này trong danh sách khách của bạn.');
    // Đổi người phụ trách và khóa/mở khách: chỉ Quản trị (Sales không tự chuyển hay bỏ khách)
    if ((input.salesUserId !== undefined || input.active !== undefined) && user.role !== 'ADMIN') {
      throw new BadRequestException('Chỉ Quản trị đổi được người phụ trách hoặc khóa khách hàng.');
    }
    if (input.salesUserId !== undefined) await this.checkSales(input.salesUserId);
    if (input.name !== undefined && !input.name.trim()) throw new BadRequestException('Tên khách hàng không được để trống.');
    const updated = await this.prisma.customer.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.contactName !== undefined ? { contactName: blankToNull(input.contactName) } : {}),
        ...(input.phone !== undefined ? { phone: blankToNull(input.phone) } : {}),
        ...(input.email !== undefined ? { email: blankToNull(input.email) } : {}),
        ...(input.note !== undefined ? { note: blankToNull(input.note) } : {}),
        ...(input.salesUserId !== undefined ? { salesUserId: blankToNull(input.salesUserId) } : {}),
        ...(input.active !== undefined ? { active: input.active } : {}),
      },
    });
    return (await this.view([updated]))[0];
  }
}
