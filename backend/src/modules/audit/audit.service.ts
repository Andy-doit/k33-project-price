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
    return rows.map((r) => ({
      id: r.id,
      at: r.at.toISOString(),
      username: r.username,
      action: r.action,
      target: r.target,
      status: r.status,
      detail: r.detail ? (JSON.parse(r.detail) as Record<string, unknown>) : null,
    }));
  }
}
