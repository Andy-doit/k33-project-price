import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { Roles, STAFF, type AuthUser } from '@modules/auth/roles';
import { CurrentUser } from '@modules/auth/current-user.decorator';
import { QuoteService } from './quote.service';
import { QuoteShareService, type ShareableSnapshot } from './quote-share.service';
import { QuoteRequestService } from './quote-request.service';

class CreateRequestDto {
  @IsString() @MaxLength(80) country!: string;
  @IsOptional() @IsString() @MaxLength(20) destination_zip?: string;
  @IsNumber() @Min(0.01) @Max(100000) weight_kg!: number;
  @IsOptional() @IsNumber() @Min(0) @Max(1000) length_cm?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(1000) width_cm?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(1000) height_cm?: number;
  @IsOptional() @IsInt() @Min(1) @Max(10000) package_count?: number;
  @IsOptional() @IsString() @MaxLength(200) goods?: string;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

class CloseRequestDto {
  @IsString() @MaxLength(300) reason!: string;
}

/** Cổng khách: tài khoản Khách hàng gửi yêu cầu và xem phiếu K33 đã trả lời. */
@ApiTags('Cổng khách hàng')
@Roles('CUSTOMER')
@Controller('api/v1/portal')
export class PortalController {
  constructor(
    private readonly requests: QuoteRequestService,
    private readonly quotes: QuoteService,
    private readonly shares: QuoteShareService,
  ) {}

  @Get('summary')
  summary(@CurrentUser() user: AuthUser) {
    return this.requests.portalSummary(user);
  }

  @Post('requests')
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateRequestDto) {
    return this.requests.create(user, {
      country: dto.country,
      destinationZip: dto.destination_zip,
      weightKg: dto.weight_kg,
      lengthCm: dto.length_cm,
      widthCm: dto.width_cm,
      heightCm: dto.height_cm,
      packageCount: dto.package_count,
      goods: dto.goods,
      note: dto.note,
    });
  }

  @Get('quotes/:code')
  async quote(@CurrentUser() user: AuthUser, @Param('code') code: string) {
    await this.requests.portalSnapshotCode(user, code);
    const snap = await this.quotes.getSnapshotByCode(code);
    return this.shares.publicView(snap as unknown as ShareableSnapshot, null);
  }
}

/** Hộp yêu cầu báo giá của nhân viên. Sales chỉ thấy yêu cầu của khách mình phụ trách. */
@ApiTags('Yêu cầu báo giá')
@Roles(...STAFF)
@Controller('api/v1/quote-requests')
export class QuoteRequestController {
  constructor(private readonly requests: QuoteRequestService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query('status') status?: string) {
    return this.requests.listForStaff(user, status?.trim() || undefined);
  }

  @Post(':id/close')
  @HttpCode(200)
  close(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: CloseRequestDto) {
    return this.requests.close(user, id, dto.reason);
  }
}
