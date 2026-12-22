import { Module } from '@nestjs/common';
import { CandidateController } from './candidate.controller';
import { CandidateService } from './candidate.service';
import { ScheduledActivationService } from './scheduled-activation.service';

@Module({
  controllers: [CandidateController],
  providers: [CandidateService, ScheduledActivationService],
})
export class CandidateModule {}
