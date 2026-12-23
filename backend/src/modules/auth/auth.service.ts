import { BadRequestException, ConflictException, HttpException, HttpStatus, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes, randomUUID as uuidv4 } from 'crypto';
import { PrismaService } from '@infrastructure/prisma/prisma.service';
import { hashPassword, passwordProblem, verifyPassword } from './password';
import { ROLES, type AuthUser, type Role } from './roles';
import { SESSION_DAYS } from './session-cookie';

const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60 * 1000;
/** Gia hạn phiên khi còn dùng; ghi DB tối đa mỗi giờ một lần cho mỗi phiên */
const TOUCH_EVERY_MS = 60 * 60 * 1000;

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export function normalizeUsername(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

interface UserRow {
  id: string;
  username: string;
  displayName: string;
  role: string;
  canSeeCost: boolean;
  customerId?: string | null;
  active: boolean;
}

export function toAuthUser(u: UserRow): AuthUser {
  return { id: u.id, username: u.username, displayName: u.displayName, role: u.role as Role, canSeeCost: u.canSeeCost, customerId: u.customerId ?? null };
}

@Injectable()
export class AuthService {
  /**
   * Đếm lần nhập sai theo tên đăng nhập + địa chỉ máy (một máy chủ nên giữ trong bộ nhớ là đủ).
   * Theo cả địa chỉ để người ngoài nhập sai liên tục không khóa được tài khoản của người khác;
   * dò mật khẩu từ nhiều máy vẫn bị giới hạn chung theo địa chỉ ở writeRateLimit.
   */
  private failures = new Map<string, { count: number; lockedUntil: number; firstAt: number }>();
  /** Băm giả để người không tồn tại tốn thời gian như người có thật, không đoán được tên đăng nhập */
  private dummyHash: Promise<string> | null = null;

  /** Đồng hồ; test thay được để thử khóa/hết hạn mà không phải chờ */
  now: () => number = Date.now;

  constructor(private readonly prisma: PrismaService) {}

  async login(usernameRaw: unknown, password: unknown, clientIp = 'unknown'): Promise<{ token: string; expiresAt: Date; user: AuthUser }> {
    const username = normalizeUsername(usernameRaw);
    if (!username || typeof password !== 'string' || !password) {
      throw new BadRequestException('Nhập tên đăng nhập và mật khẩu.');
    }
    const t = this.now();
    const failKey = `${username}|${clientIp}`;
    const state = this.failures.get(failKey);
    if (state && state.lockedUntil > t) {
      const minutes = Math.ceil((state.lockedUntil - t) / 60000);
      throw new HttpException(`Nhập sai quá nhiều lần. Thử lại sau ${minutes} phút.`, HttpStatus.TOO_MANY_REQUESTS);
    }
    const user = await this.prisma.user.findUnique({ where: { username } });
    const ok = user
      ? await verifyPassword(password, user.passwordHash)
      : await verifyPassword(password, await (this.dummyHash ??= hashPassword(randomBytes(16).toString('hex')))).then(() => false);
    if (!user || !ok || !user.active) {
      this.recordFailure(failKey, t);
      throw new UnauthorizedException('Tên đăng nhập hoặc mật khẩu không đúng.');
    }
    this.failures.delete(failKey);
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(t + SESSION_DAYS * 24 * 60 * 60 * 1000);
    await this.prisma.session.create({
      data: { id: uuidv4(), tokenHash: hashToken(token), userId: user.id, expiresAt, lastSeenAt: new Date(t) },
    });
    // Dọn phiên hết hạn của người này cho bảng khỏi phình
    await this.prisma.session.deleteMany({ where: { userId: user.id, expiresAt: { lt: new Date(t) } } });
    return { token, expiresAt, user: toAuthUser(user) };
  }

  private recordFailure(key: string, t: number): void {
    if (this.failures.size > 5000) for (const [k, v] of this.failures) if (v.lockedUntil < t && t - v.firstAt > LOCK_MS) this.failures.delete(k);
    const prev = this.failures.get(key);
    const fresh = !prev || t - prev.firstAt > LOCK_MS;
    const count = fresh ? 1 : prev.count + 1;
    this.failures.set(key, {
      count,
      firstAt: fresh ? t : prev.firstAt,
      lockedUntil: count >= MAX_FAILURES ? t + LOCK_MS : 0,
    });
  }

  /** Người đang đăng nhập theo token trong cookie; null nếu phiên không còn, hết hạn hoặc người đã bị khóa. */
  async userForToken(token: string): Promise<{ user: AuthUser; expiresAt: Date; renewed: boolean } | null> {
    const t = this.now();
    const session = await this.prisma.session.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } });
    if (!session) return null;
    if (session.expiresAt.getTime() <= t || !session.user.active) {
      await this.prisma.session.delete({ where: { id: session.id } }).catch(() => undefined);
      return null;
    }
    let expiresAt = session.expiresAt;
    let renewed = false;
    if (t - session.lastSeenAt.getTime() > TOUCH_EVERY_MS) {
      expiresAt = new Date(t + SESSION_DAYS * 24 * 60 * 60 * 1000);
      renewed = true;
      await this.prisma.session.update({ where: { id: session.id }, data: { lastSeenAt: new Date(t), expiresAt } });
    }
    return { user: toAuthUser(session.user), expiresAt, renewed };
  }

  async logout(token: string | null): Promise<void> {
    if (!token) return;
    await this.prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } });
  }

  async createUser(input: { username: unknown; displayName?: unknown; password: unknown; role: unknown; canSeeCost?: unknown; customerId?: unknown }): Promise<AuthUser> {
    const username = normalizeUsername(input.username);
    if (!/^[a-z0-9._-]{3,40}$/.test(username)) {
      throw new BadRequestException('Tên đăng nhập 3–40 ký tự, chỉ gồm chữ thường không dấu, số, dấu chấm, gạch dưới, gạch ngang.');
    }
    if (!ROLES.includes(input.role as Role)) throw new BadRequestException('Vai trò không hợp lệ.');
    const problem = passwordProblem(input.password as string);
    if (problem) throw new BadRequestException(problem);
    const displayName = typeof input.displayName === 'string' && input.displayName.trim() ? input.displayName.trim().slice(0, 80) : username;
    const customerId = await this.customerFor(input.role as Role, input.customerId);
    const exists = await this.prisma.user.findUnique({ where: { username } });
    if (exists) throw new ConflictException(`Tên đăng nhập "${username}" đã có.`);
    const user = await this.prisma.user.create({
      data: {
        id: uuidv4(),
        username,
        displayName,
        passwordHash: await hashPassword(input.password as string),
        role: input.role as Role,
        canSeeCost: input.role === 'SALES' ? input.canSeeCost === true : false,
        customerId,
      },
    });
    return toAuthUser(user);
  }

  async listUsers() {
    const users = await this.prisma.user.findMany({ orderBy: [{ active: 'desc' }, { role: 'asc' }, { username: 'asc' }] });
    const lastSeen = await this.prisma.session.groupBy({ by: ['userId'], _max: { lastSeenAt: true } });
    const seen = new Map(lastSeen.map((s) => [s.userId, s._max.lastSeenAt]));
    const customerIds = [...new Set(users.map((u) => u.customerId).filter((c): c is string => Boolean(c)))];
    const customers = customerIds.length
      ? await this.prisma.customer.findMany({ where: { id: { in: customerIds } }, select: { id: true, name: true } })
      : [];
    const customerName = new Map(customers.map((c) => [c.id, c.name]));
    return users.map((u) => ({
      id: u.id,
      customer_id: u.customerId ?? null,
      customer_name: (u.customerId && customerName.get(u.customerId)) ?? null,
      username: u.username,
      display_name: u.displayName,
      role: u.role,
      can_see_cost: u.canSeeCost,
      active: u.active,
      created_at: u.createdAt.toISOString(),
      last_seen_at: seen.get(u.id)?.toISOString() ?? null,
    }));
  }

  /** Tài khoản Khách hàng phải gắn với một khách có thật; vai trò khác không gắn khách */
  private async customerFor(role: Role, customerId: unknown): Promise<string | null> {
    if (role !== 'CUSTOMER') return null;
    if (typeof customerId !== 'string' || !customerId) throw new BadRequestException('Tài khoản Khách hàng phải chọn thuộc khách nào.');
    const customer = await this.prisma.customer.findUnique({ where: { id: customerId }, select: { id: true } });
    if (!customer) throw new BadRequestException('Không tìm thấy khách hàng này.');
    return customer.id;
  }

  /** Còn ít nhất một Quản trị đang hoạt động khác người này không (để không ai tự khóa mất quyền quản trị) */
  private async otherActiveAdmins(userId: string): Promise<number> {
    return this.prisma.user.count({ where: { role: 'ADMIN', active: true, id: { not: userId } } });
  }

  async updateUser(id: string, input: { displayName?: unknown; role?: unknown; canSeeCost?: unknown; active?: unknown; customerId?: unknown }): Promise<AuthUser> {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('Không thấy tài khoản này.');
    const role = input.role === undefined ? user.role : (input.role as Role);
    if (!ROLES.includes(role as Role)) throw new BadRequestException('Vai trò không hợp lệ.');
    const active = typeof input.active === 'boolean' ? input.active : user.active;
    const losesAdmin = user.role === 'ADMIN' && user.active && (role !== 'ADMIN' || !active);
    const lastAdmin = () => new BadRequestException('Đây là Quản trị cuối cùng đang hoạt động. Tạo hoặc bật một Quản trị khác trước.');
    if (losesAdmin && (await this.otherActiveAdmins(id)) === 0) throw lastAdmin();
    const displayName =
      typeof input.displayName === 'string' && input.displayName.trim() ? input.displayName.trim().slice(0, 80) : user.displayName;
    const canSeeCost = role === 'SALES' ? (typeof input.canSeeCost === 'boolean' ? input.canSeeCost : user.canSeeCost) : false;
    const customerId = await this.customerFor(role as Role, input.customerId === undefined ? user.customerId : input.customerId);
    // Ghi trước rồi đếm lại trong cùng transaction: SQLite chỉ cho một bên ghi một lúc, nên hai Quản trị
    // hạ quyền nhau cùng lúc thì bên sau sẽ thấy bên trước đã ghi và bị huỷ, không thể cùng qua
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.user.update({ where: { id }, data: { displayName, role, active, canSeeCost, customerId } });
      if (losesAdmin && (await tx.user.count({ where: { role: 'ADMIN', active: true, id: { not: id } } })) === 0) throw lastAdmin();
      return row;
    });
    // Đổi vai trò, đổi khách hoặc khóa: đăng xuất mọi phiên đang mở để quyền mới có hiệu lực ngay
    if (role !== user.role || !active || customerId !== (user.customerId ?? null)) await this.prisma.session.deleteMany({ where: { userId: id } });
    return toAuthUser(updated);
  }

  async resetPassword(id: string, password: unknown): Promise<void> {
    const problem = passwordProblem(password as string);
    if (problem) throw new BadRequestException(problem);
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('Không thấy tài khoản này.');
    await this.prisma.user.update({ where: { id }, data: { passwordHash: await hashPassword(password as string) } });
    await this.prisma.session.deleteMany({ where: { userId: id } });
    // Khóa nhập sai lưu theo "tên|địa chỉ máy": gỡ hết khóa của người này để họ vào lại được ngay
    for (const key of [...this.failures.keys()]) if (key.startsWith(`${user.username}|`)) this.failures.delete(key);
  }

  /** Tự đổi mật khẩu: phải đúng mật khẩu cũ; các phiên khác bị đăng xuất, phiên đang dùng giữ lại */
  async changeOwnPassword(userId: string, current: unknown, next: unknown, keepToken: string | null): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || typeof current !== 'string' || !(await verifyPassword(current, user.passwordHash))) {
      throw new BadRequestException('Mật khẩu hiện tại không đúng.');
    }
    const problem = passwordProblem(next as string);
    if (problem) throw new BadRequestException(problem);
    if (current === next) throw new BadRequestException('Mật khẩu mới phải khác mật khẩu cũ.');
    await this.prisma.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(next as string) } });
    await this.prisma.session.deleteMany({
      where: { userId, ...(keepToken ? { tokenHash: { not: hashToken(keepToken) } } : {}) },
    });
  }
}
