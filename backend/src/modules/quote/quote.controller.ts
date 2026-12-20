import { Controller, Post, Get, Body, Query, Param } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiProperty, ApiQuery } from '@nestjs/swagger';
import { IsString, IsNotEmpty, IsOptional, IsNumber, Min, IsBoolean, IsInt, Max } from 'class-validator';
import { QuoteService } from './quote.service';
import { Roles, STAFF, PRICE_EDITORS } from '@modules/auth/roles';

export class SimulateQuoteDto {
  @ApiProperty({ required: false, example: 'NAM_DE' })
  @IsOptional()
  @IsString()
  partner_id?: string;

  @ApiProperty({ example: 'ND_AIR_USA_CALI' })
  @IsString()
  @IsNotEmpty()
  service_code: string;

  @ApiProperty({ example: 'USA' })
  @IsString()
  @IsNotEmpty()
  region: string;

  @ApiProperty({ example: 2.0 })
  @IsNumber()
  @Min(0.1)
  weight_kg: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  @Min(0.1)
  length_cm?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  @Min(0.1)
  width_cm?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  @Min(0.1)
  height_cm?: number;

  @ApiProperty({ required: false, example: 'BEEF_JERKY' })
  @IsOptional()
  @IsString()
  commodity_code?: string;

  @ApiProperty({ required: false, example: 3 })
  @IsOptional()
  @IsNumber()
  @Min(1)
  item_count?: number;

  @ApiProperty({ required: false, example: 2, description: 'Số kiện trong lô, dùng cho phụ phí tính theo kiện' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  package_count?: number;

  @ApiProperty({ required: false, example: '00008' })
  @IsOptional()
  @IsString()
  destination_zip?: string;

  @ApiProperty({ required: false, default: true })
  @IsOptional()
  @IsBoolean()
  require_vat?: boolean;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  ship_date?: string;

  @ApiProperty({ required: false, example: 'USA' })
  @IsOptional()
  @IsString()
  country?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  batch_id?: string;

  @ApiProperty({ required: false, enum: ['LITERAL', 'FLOOR_AT_PREV_BAND'] })
  @IsOptional()
  @IsString()
  cliff_policy?: 'LITERAL' | 'FLOOR_AT_PREV_BAND';

  @ApiProperty({ required: false, default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  markup_percent?: number;
}

export class SmartQueryDto {
  @ApiProperty({ example: 'cho tôi 3 đại lý giá tốt nhất đi mỹ 5kg' })
  @IsString()
  @IsNotEmpty()
  query: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  @Min(0.1)
  weight_kg?: number;

  @ApiProperty({ required: false, default: true })
  @IsOptional()
  @IsBoolean()
  require_vat?: boolean;

  @ApiProperty({ required: false, default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  markup_percent?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  ship_date?: string;
}

export class CompareQuotesDto {
  @ApiProperty({ example: 'USA' })
  @IsString()
  @IsNotEmpty()
  region: string;

  @ApiProperty({ required: false, example: 'Australia' })
  @IsOptional()
  @IsString()
  country?: string;

  @ApiProperty({ example: 5.0 })
  @IsNumber()
  @Min(0.1)
  weight_kg: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  @Min(0.1)
  length_cm?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  @Min(0.1)
  width_cm?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  @Min(0.1)
  height_cm?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  commodity_code?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  @Min(1)
  item_count?: number;

  @ApiProperty({ required: false, example: 2, description: 'Số kiện trong lô, dùng cho phụ phí tính theo kiện' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  package_count?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  destination_zip?: string;

  @ApiProperty({ required: false, default: true })
  @IsOptional()
  @IsBoolean()
  require_vat?: boolean;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  ship_date?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  batch_id?: string;

  @ApiProperty({ required: false, enum: ['LITERAL', 'FLOOR_AT_PREV_BAND'] })
  @IsOptional()
  @IsString()
  cliff_policy?: 'LITERAL' | 'FLOOR_AT_PREV_BAND';

  @ApiProperty({ required: false, default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  markup_percent?: number;
}

@ApiTags('Module M01: Mô Phỏng Báo Giá Thực Tế (3 Cấp Độ Giá)')
@Roles(...STAFF)
@Controller('api/v1/quotes')
export class QuoteController {
  constructor(private quoteService: QuoteService) {}

  @Get('snapshots')
  @ApiOperation({ summary: 'Lấy danh sách lịch sử báo giá (Quote Snapshots)' })
  @ApiQuery({ name: 'search', required: false })
  async listSnapshots(@Query('search') search = '') {
    return this.quoteService.listSnapshots(search);
  }

  @Get('snapshots/:code')
  @ApiOperation({ summary: 'Xem chi tiết 1 báo giá đã lưu theo mã Snapshot' })
  async getSnapshot(@Param('code') code: string) {
    return this.quoteService.getSnapshotByCode(code);
  }

  @Roles(...PRICE_EDITORS)

  @Get('basic-allin/:batchId')
  @ApiOperation({ summary: 'Basic All-in theo dịch vụ của một bảng giá (cước gốc, PPXD, phụ phí bắt buộc đã duyệt, VAT)' })
  async basicAllin(@Param('batchId') batchId: string, @Query('service') service?: string) {
    return this.quoteService.basicAllin(batchId, service?.trim() || undefined);
  }

  @Post('simulate')
  @ApiOperation({ summary: 'Mô phỏng báo giá thực tế 3 cấp độ (DA-CP03)' })
  async simulate(@Body() dto: SimulateQuoteDto) {
    return this.quoteService.simulateQuote({
      partnerId: dto.partner_id,
      batchId: dto.batch_id,
      serviceCode: dto.service_code,
      region: dto.region,
      weightKg: dto.weight_kg,
      lengthCm: dto.length_cm,
      widthCm: dto.width_cm,
      heightCm: dto.height_cm,
      commodityCode: dto.commodity_code,
      itemCount: dto.item_count,
      packageCount: dto.package_count,
      destinationZip: dto.destination_zip,
      requireVat: dto.require_vat,
      shipDate: dto.ship_date,
      countryHint: dto.country,
      cliffPolicy: dto.cliff_policy,
      markupPercent: dto.markup_percent,
    });
  }

  @Post('smart-query')
  @ApiOperation({ summary: 'AI đọc câu hỏi tự nhiên → lọc & tính báo giá thật từ Kho P0 ACTIVE (BE-32 · Zero Hallucination)' })
  async smartQuery(@Body() dto: SmartQueryDto) {
    return this.quoteService.smartQueryQuotes({
      query: dto.query,
      weightKg: dto.weight_kg,
      requireVat: dto.require_vat,
      markupPercent: dto.markup_percent,
      shipDate: dto.ship_date,
    });
  }

  @Post('compare')
  @ApiOperation({ summary: 'So sánh giá đa hãng (P1 Best-Buy Matrix) cho một tuyến & cân nặng' })
  async compare(@Body() dto: CompareQuotesDto) {
    return this.quoteService.compareQuotes({
      region: dto.region,
      country: dto.country,
      weightKg: dto.weight_kg,
      lengthCm: dto.length_cm,
      widthCm: dto.width_cm,
      heightCm: dto.height_cm,
      commodityCode: dto.commodity_code,
      itemCount: dto.item_count,
      packageCount: dto.package_count,
      destinationZip: dto.destination_zip,
      requireVat: dto.require_vat,
      shipDate: dto.ship_date,
      batchId: dto.batch_id,
      cliffPolicy: dto.cliff_policy,
      markupPercent: dto.markup_percent,
    });
  }
}
