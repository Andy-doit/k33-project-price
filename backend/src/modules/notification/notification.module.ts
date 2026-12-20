import { Module } from '@nestjs/common';
import { QuoteModule } from '@modules/quote/quote.module';
import { NotificationController } from './notification.controller';
import { NotificationService } from './notification.service';

@Module({ imports: [QuoteModule], controllers: [NotificationController], providers: [NotificationService] })
export class NotificationModule {}
