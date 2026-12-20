import { Module } from '@nestjs/common';
import { QuoteController } from './quote.controller';
import { QuoteService } from './quote.service';
import { QuoteAccessService } from './quote-access.service';
import { QuoteShareService } from './quote-share.service';
import { PublicQuoteController } from './public-quote.controller';
import { QuoteRequestService } from './quote-request.service';
import { PortalController, QuoteRequestController } from './quote-request.controller';

@Module({
  controllers: [QuoteController, PublicQuoteController, PortalController, QuoteRequestController],
  providers: [QuoteService, QuoteAccessService, QuoteShareService, QuoteRequestService],
  exports: [QuoteService, QuoteRequestService],
})
export class QuoteModule {}
