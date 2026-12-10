import type { Logger } from '@nestjs/common';
import type { PrismaService } from '@infrastructure/prisma/prisma.service';
import type { AiGatewayService } from '@infrastructure/ai-gateway/ai-gateway.service';

export type AnswerInterpretation = Awaited<ReturnType<AiGatewayService['interpretClarificationAnswer']>>;

export interface AnswerPreview {
  exp: number;
  batchId: string;
  questionId: string;
  text: string;
  interpreted: AnswerInterpretation;
}

/** Những gì các bước xử lý skill cần từ SkillService. */
export interface SkillContext {
  prisma: PrismaService;
  aiGateway: AiGatewayService;
  logger: Logger;
  previews: Map<string, AnswerPreview>;
}
