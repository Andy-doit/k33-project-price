import { Module } from '@nestjs/common';
import { QuoteController } from './quote.controller';
import { QuoteService } from './quote.service';
import { QuoteAccessService } from './quote-access.service';

@Module({
  controllers: [QuoteController],
  providers: [QuoteService, QuoteAccessService],
  exports: [QuoteService],
})
export class QuoteModule {}
