import { Controller, Get } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { PrismaService } from '@infrastructure/prisma/prisma.service';
import { Public } from '@modules/auth/roles';

@ApiTags('Health & Monitoring (BE-22)')
@Public()
@Controller('api/v1/health')
export class HealthController {
  constructor(private prisma: PrismaService) {}

  @Get('liveness')
  @ApiOperation({ summary: 'Liveness probe (BE-22)' })
  liveness() {
    return { status: 'UP', service: 'k33-pricing-backend-nestjs' };
  }

  @Get('readiness')
  @ApiOperation({ summary: 'Readiness probe (BE-22)' })
  async readiness() {
    const [ratesCount, batchesCount] = await Promise.all([
      this.prisma.candidateItem.count(),
      this.prisma.candidateBatch.count(),
    ]);

    return {
      status: 'READY',
      service: 'k33-pricing-backend-nestjs',
      rates_in_db: ratesCount,
      batches_in_db: batchesCount,
    };
  }
}
