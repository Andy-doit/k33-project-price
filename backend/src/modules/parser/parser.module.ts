import { Module } from '@nestjs/common';
import { ParserDispatcher } from './parser.dispatcher';
import { AiVisionParserStrategy } from './strategies/ai-vision.strategy';

@Module({
  providers: [AiVisionParserStrategy, ParserDispatcher],
  exports: [ParserDispatcher],
})
export class ParserModule {}
