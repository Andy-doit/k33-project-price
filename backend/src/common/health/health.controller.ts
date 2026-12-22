import { Controller, Get, Req } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import type { Request } from 'express';
import { PrismaService } from '@infrastructure/prisma/prisma.service';
import { Public } from '@modules/auth/roles';
import { AuthService } from '@modules/auth/auth.service';
import { readSessionToken } from '@modules/auth/session-cookie';

@ApiTags('Health & Monitoring (BE-22)')
@Public()
@Controller('api/v1/health')
export class HealthController {
  constructor(private prisma: PrismaService, private auth: AuthService) {}

  @Get('liveness')
  @ApiOperation({ summary: 'Liveness probe (BE-22)' })
  liveness() {
    return { status: 'UP', service: 'k33-pricing-backend-nestjs' };
  }

  @Get('readiness')
  @ApiOperation({ summary: 'Readiness probe (BE-22)' })
  async readiness(@Req() req: Request) {
    // Ai cũng gọi được (giám sát, proxy): chỉ báo DB còn trả lời. Số đợt/số giá chỉ cho nhân viên đã đăng nhập.
    await this.prisma.$queryRaw`SELECT 1`;
    const base = { status: 'READY', service: 'k33-pricing-backend-nestjs' };
    const token = readSessionToken(req);
    const session = token ? await this.auth.userForToken(token) : null;
    if (!session || session.user.role === 'CUSTOMER') return base;

    const [ratesCount, batchesCount] = await Promise.all([
      this.prisma.candidateItem.count(),
      this.prisma.candidateBatch.count(),
    ]);
    return { ...base, rates_in_db: ratesCount, batches_in_db: batchesCount };
  }
}
