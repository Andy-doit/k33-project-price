import { Module } from '@nestjs/common';
import { CpuWorkerModule } from '@infrastructure/cpu-worker/cpu-worker.module';
import { PrismaModule } from '@infrastructure/prisma/prisma.module';
import { AiGatewayModule } from '@infrastructure/ai-gateway/ai-gateway.module';
import { IntakeModule } from '@modules/intake/intake.module';
import { CandidateModule } from '@modules/candidate/candidate.module';
import { RatesModule } from '@modules/rates/rates.module';
import { QuoteModule } from '@modules/quote/quote.module';
import { CatalogModule } from '@modules/catalog/catalog.module';
import { SkillModule } from '@modules/skill/skill.module';
import { GuidanceModule } from '@modules/guidance/guidance.module';
import { HealthController } from '@common/health/health.controller';
import { AuthModule } from '@modules/auth/auth.module';
import { AuditModule } from '@modules/audit/audit.module';
import { PricingPolicyModule } from '@modules/pricing-policy/pricing-policy.module';
import { CustomerModule } from '@modules/customer/customer.module';
import { SettingsModule } from '@modules/settings/settings.module';
import { NotificationModule } from '@modules/notification/notification.module';

@Module({
  imports: [
    PrismaModule,
    CpuWorkerModule,
    AuditModule,
    AuthModule,
    PricingPolicyModule,
    CustomerModule,
    SettingsModule,
    NotificationModule,
    AiGatewayModule,
    IntakeModule,
    CandidateModule,
    RatesModule,
    QuoteModule,
    CatalogModule,
    SkillModule,
    GuidanceModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
