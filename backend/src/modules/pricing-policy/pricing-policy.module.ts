import { Global, Module } from '@nestjs/common';
import { PricingPolicyController } from './pricing-policy.controller';
import { PricingPolicyService } from './pricing-policy.service';

@Global()
@Module({
  controllers: [PricingPolicyController],
  providers: [PricingPolicyService],
  exports: [PricingPolicyService],
})
export class PricingPolicyModule {}
