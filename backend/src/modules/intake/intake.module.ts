import { Module } from '@nestjs/common';
import { IntakeController } from './intake.controller';
import { IntakeService } from './intake.service';
import { UploadQueueService } from './upload-queue.service';
import { ParserModule } from '@modules/parser/parser.module';
import { SkillModule } from '@modules/skill/skill.module';
import { GuidanceModule } from '@modules/guidance/guidance.module';

@Module({
  imports: [ParserModule, SkillModule, GuidanceModule],
  controllers: [IntakeController],
  providers: [IntakeService, UploadQueueService],
  exports: [IntakeService],
})
export class IntakeModule {}
