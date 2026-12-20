import { Body, Controller, Get, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { Roles, STAFF, type AuthUser } from '@modules/auth/roles';
import { CurrentUser } from '@modules/auth/current-user.decorator';
import { LOGO_MAX_CHARS, SettingsService } from './settings.service';

class QuoteDocumentDto {
  @IsOptional() @IsString() @MaxLength(160) company_name?: string;
  @IsOptional() @IsString() @MaxLength(300) address?: string;
  @IsOptional() @IsString() @MaxLength(60) phone?: string;
  @IsOptional() @IsString() @MaxLength(120) email?: string;
  @IsOptional() @IsString() @MaxLength(160) website?: string;
  @IsOptional() @IsString() @MaxLength(40) tax_code?: string;
  @IsOptional() @IsString() @MaxLength(LOGO_MAX_CHARS) logo_data_url?: string;
  @IsOptional() @IsString() @MaxLength(3000) terms?: string;
}

@ApiTags('Cài đặt chung')
@Controller('api/v1/settings')
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  /** Mọi nhân viên đọc được để in phiếu; chỉ Quản trị sửa. */
  @Roles(...STAFF)
  @Get('quote-document')
  getQuoteDocument() {
    return this.settings.quoteDocument();
  }

  @Roles('ADMIN')
  @Put('quote-document')
  saveQuoteDocument(@Body() dto: QuoteDocumentDto, @CurrentUser() user: AuthUser) {
    return this.settings.saveQuoteDocument(dto, user.username);
  }
}
