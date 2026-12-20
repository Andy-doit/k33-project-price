import { Module } from '@nestjs/common';
import { QuoteController } from './quote.controller';
import { QuoteService } from './quote.service';
import { QuoteAccessService } from './quote-access.service';
import { QuoteShareService } from './quote-share.service';
import { PublicQuoteController } from './public-quote.controller';

@Module({
  controllers: [QuoteController, PublicQuoteController],
  providers: [QuoteService, QuoteAccessService, QuoteShareService],
  exports: [QuoteService],
})
export class QuoteModule {}
