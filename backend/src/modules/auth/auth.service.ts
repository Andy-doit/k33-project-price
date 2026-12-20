import { BadRequestException, ConflictException, HttpException, HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import { v4 as uuidv4 } from 'uuid';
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
  active: boolean;
}

export function toAuthUser(u: UserRow): AuthUser {
  return { id: u.id, username: u.username, displayName: u.displayName, role: u.role as Role, canSeeCost: u.canSeeCost };
}

@Injectable()
export class AuthService {
  /** Đếm lần nhập sai theo tên đăng nhập (một máy chủ nên giữ trong bộ nhớ là đủ) */
  private failures = new Map<string, { count: number; lockedUntil: number; firstAt: number }>();
  /** Băm giả để người không tồn tại tốn thời gian như người có thật, không đoán được tên đăng nhập */
  private dummyHash: Promise<string> | null = null;

  /** Đồng hồ; test thay được để thử khóa/hết hạn mà không phải chờ */
  now: () => number = Date.now;

  constructor(private readonly prisma: PrismaService) {}

  async login(usernameRaw: unknown, password: unknown): Promise<{ token: string; expiresAt: Date; user: AuthUser }> {
    const username = normalizeUsername(usernameRaw);
    if (!username || typeof password !== 'string' || !password) {
      throw new BadRequestException('Nhập tên đăng nhập và mật khẩu.');
    }
    const t = this.now();
    const state = this.failures.get(username);
    if (state && state.lockedUntil > t) {
      const minutes = Math.ceil((state.lockedUntil - t) / 60000);
      throw new HttpException(`Nhập sai quá nhiều lần. Thử lại sau ${minutes} phút.`, HttpStatus.TOO_MANY_REQUESTS);
    }
    const user = await this.prisma.user.findUnique({ where: { username } });
    const ok = user
      ? await verifyPassword(password, user.passwordHash)
      : await verifyPassword(password, await (this.dummyHash ??= hashPassword(randomBytes(16).toString('hex')))).then(() => false);
    if (!user || !ok || !user.active) {
      this.recordFailure(username, t);
      throw new UnauthorizedException('Tên đăng nhập hoặc mật khẩu không đúng.');
    }
    this.failures.delete(username);
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(t + SESSION_DAYS * 24 * 60 * 60 * 1000);
    await this.prisma.session.create({
      data: { id: uuidv4(), tokenHash: hashToken(token), userId: user.id, expiresAt, lastSeenAt: new Date(t) },
    });
    // Dọn phiên hết hạn của người này cho bảng khỏi phình
    await this.prisma.session.deleteMany({ where: { userId: user.id, expiresAt: { lt: new Date(t) } } });
    return { token, expiresAt, user: toAuthUser(user) };
  }

  private recordFailure(username: string, t: number): void {
    if (this.failures.size > 5000) for (const [k, v] of this.failures) if (v.lockedUntil < t && t - v.firstAt > LOCK_MS) this.failures.delete(k);
    const prev = this.failures.get(username);
    const fresh = !prev || t - prev.firstAt > LOCK_MS;
    const count = fresh ? 1 : prev.count + 1;
    this.failures.set(username, {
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

  async createUser(input: { username: unknown; displayName?: unknown; password: unknown; role: unknown; canSeeCost?: unknown }): Promise<AuthUser> {
    const username = normalizeUsername(input.username);
    if (!/^[a-z0-9._-]{3,40}$/.test(username)) {
      throw new BadRequestException('Tên đăng nhập 3–40 ký tự, chỉ gồm chữ thường không dấu, số, dấu chấm, gạch dưới, gạch ngang.');
    }
    if (!ROLES.includes(input.role as Role)) throw new BadRequestException('Vai trò không hợp lệ.');
    const problem = passwordProblem(input.password as string);
    if (problem) throw new BadRequestException(problem);
    const displayName = typeof input.displayName === 'string' && input.displayName.trim() ? input.displayName.trim().slice(0, 80) : username;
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
      },
    });
    return toAuthUser(user);
  }
}
