import { Controller, Get, Param } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from '@modules/auth/roles';
import { QuoteService } from './quote.service';
import { QuoteShareService, type ShareableSnapshot } from './quote-share.service';

/** Đường khách mở link báo giá, không cần đăng nhập. Chỉ trả phần phiếu gửi khách. */
@ApiTags('Link báo giá cho khách')
@Controller('api/v1/public/quotes')
export class PublicQuoteController {
  constructor(
    private readonly quotes: QuoteService,
    private readonly shares: QuoteShareService,
  ) {}

  @Public()
  @Get(':token')
  async view(@Param('token') token: string) {
    const { snapshotCode, expiresAt } = await this.shares.open(token);
    const snap = await this.quotes.getSnapshotByCode(snapshotCode);
    return this.shares.publicView(snap as unknown as ShareableSnapshot, expiresAt);
  }
}
