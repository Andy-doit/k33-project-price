import { Controller, Get, Post, Put, Param, Query, Body } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiQuery, ApiProperty } from '@nestjs/swagger';
import { IsString, IsNotEmpty, IsOptional, IsNumber, Min, Max, IsIn, MaxLength } from 'class-validator';
import { CatalogService } from './catalog.service';
import { RequiresCost, Roles, STAFF, PRICE_EDITORS, seesCost, type AuthUser } from '@modules/auth/roles';
import { CurrentUser } from '@modules/auth/current-user.decorator';
import { actorNameOf } from '@modules/auth/actor-name.interceptor';
import { makeNameScrubber, salesCommodities } from '@modules/quote/sales-view';

export class CreateFuelSurchargeDto {
  @ApiProperty({ example: 'PARTNER_A' })
  @IsString()
  @MaxLength(200)
  @IsNotEmpty()
  partner_id: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  account_code?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  service_code?: string;

  @ApiProperty({ example: 'ALL' })
  @IsString()
  @MaxLength(200)
  @IsNotEmpty()
  target_region: string;

  @ApiProperty({ example: 18 })
  @IsNumber()
  @Min(0, { message: 'Mức PPXD phải từ 0 đến 100%.' })
  @Max(100, { message: 'Mức PPXD phải từ 0 đến 100%.' })
  surcharge_amount: number;

  @ApiProperty({ required: false, enum: ['UNRESOLVED', 'OVERRIDE', 'ADDITIVE', 'EXCLUSIVE'] })
  @IsOptional()
  @IsIn(['UNRESOLVED', 'OVERRIDE', 'ADDITIVE', 'EXCLUSIVE'])
  combination_mode?: 'UNRESOLVED' | 'OVERRIDE' | 'ADDITIVE' | 'EXCLUSIVE';

  @ApiProperty({ required: false, example: '2026-12-01' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  effective_from?: string;

  @ApiProperty({ required: false, example: '2026-12-31' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  effective_to?: string;

  @ApiProperty({ enum: ['FILE', 'EMAIL', 'ZALO', 'NOTICE'] })
  @IsIn(['FILE', 'EMAIL', 'ZALO', 'NOTICE'])
  confirmation_channel: 'FILE' | 'EMAIL' | 'ZALO' | 'NOTICE';

  @ApiProperty({ example: 'Zalo Ms. Lan 30/11 - PPXD thang 12 = 18%' })
  @IsString()
  @MaxLength(200)
  @IsNotEmpty()
  confirmation_ref: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  evidence_notes?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  verified_by?: string;
}

export class FuelActionDto {
  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  actor_name?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  supersede_rule_id?: string;
}

@ApiTags('Module M01: Danh Mục & Bản Đồ Bảng Giá')
@Roles(...PRICE_EDITORS)
@Controller('api/v1/catalog')
export class CatalogController {
  constructor(private catalogService: CatalogService) {}

  @Get('sheets')
  @ApiOperation({ summary: 'Lấy toàn bộ danh mục sheets từ các file đối tác' })
  async getSheets() {
    return this.catalogService.getSheets();
  }

  @Get('partners')
  @ApiOperation({ summary: 'Lấy danh sách các đối tác vận chuyển' })
  async getPartners() {
    return this.catalogService.getPartners();
  }

  @Roles(...STAFF)
  @Get('surcharges/commodities')
  @ApiOperation({ summary: 'Lấy danh mục phụ thu hàng hóa đặc biệt' })
  async getCommodities(@CurrentUser() user: AuthUser, @Query('batch_id') batchId?: string) {
    if (seesCost(user)) return this.catalogService.getCommodities(batchId);
    // Không xem giá vốn: chỉ mã + tên loại hàng của bảng đã duyệt, không số tiền hay nhà cung cấp
    const list = (await this.catalogService.getCommodities()) as Array<{ partner_id: string; commodity_code: string | null; commodity_name_vi: string | null }>;
    return salesCommodities(list, makeNameScrubber(list.map((c) => c.partner_id)));
  }

  @Roles(...STAFF)
  @RequiresCost()
  @Get('excel-notes')
  @ApiOperation({ summary: 'Lấy toàn bộ lưu ý mặt hàng, phụ phí bắt buộc & nhận xét AI đọc từ Excel gốc' })
  @ApiQuery({ name: 'partner_id', required: false })
  @ApiQuery({ name: 'sheet_name', required: false })
  async getExcelNotes(
    @Query('partner_id') partnerId?: string,
    @Query('sheet_name') sheetName?: string,
  ) {
    return this.catalogService.getExcelNotes(partnerId, sheetName);
  }

  @Get('surcharges/fuel')
  @ApiOperation({ summary: 'Lấy danh sách quy tắc PPXD (kèm phiên bản, phạm vi và bằng chứng)' })
  async getFuelSurcharges(@Query('partner_id') partnerId?: string) {
    return this.catalogService.getFuelSurcharges(partnerId);
  }

  @Post('surcharges/fuel')
  @ApiOperation({ summary: 'Tạo quy tắc PPXD mới ở trạng thái PENDING_REVIEW (chưa kích hoạt)' })
  async createFuelSurcharge(@Body() dto: CreateFuelSurchargeDto) {
    return this.catalogService.createFuelSurcharge(dto);
  }

  @Post('surcharges/fuel/:id/approve')
  @ApiOperation({ summary: 'Phê duyệt dữ liệu quy tắc PPXD (PENDING_REVIEW -> APPROVED, chưa ACTIVE)' })
  async approveFuelSurcharge(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    // Người duyệt là người đang đăng nhập (trang không gửi tên)
    return this.catalogService.approveFuelSurcharge(id, actorNameOf(user));
  }

  @Post('surcharges/fuel/:id/activate')
  @ApiOperation({ summary: 'Kích hoạt quy tắc PPXD đã duyệt (APPROVED -> ACTIVE)' })
  async activateFuelSurcharge(@Param('id') id: string, @Body() dto: FuelActionDto, @CurrentUser() user: AuthUser) {
    return this.catalogService.activateFuelSurcharge(id, actorNameOf(user), dto?.supersede_rule_id);
  }

  @Post('surcharges/fuel/:id/hold')
  @ApiOperation({ summary: 'Đưa quy tắc PPXD vào trạng thái HOLD để rà soát lại phạm vi' })
  async holdFuelSurcharge(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.catalogService.holdFuelSurcharge(id, actorNameOf(user));
  }

  @Roles(...STAFF)
  @RequiresCost()
  @Get('zones')
  @ApiOperation({ summary: 'Tra cứu bản đồ Quốc gia -> Zone (DHL/UPS/FedEx)' })
  @ApiQuery({ name: 'country', required: false })
  @ApiQuery({ name: 'carrier', required: false })
  async getCountryZones(
    @Query('country') country?: string,
    @Query('carrier') carrier?: string,
  ) {
    return this.catalogService.getCountryZones(country, carrier);
  }

  @Roles(...STAFF)
  @RequiresCost()
  @Get('zipcodes/:zipcode')
  @ApiOperation({ summary: 'Kiểm tra mã bưu chính vùng sâu vùng xa (Remote/DAS)' })
  async checkZipcode(@Param('zipcode') zipcode: string) {
    return this.catalogService.checkZipcode(zipcode);
  }

  @Roles(...STAFF)
  @Get('fx-rates')
  @ApiOperation({ summary: 'Lấy bảng tỷ giá quy đổi ngoại tệ nội bộ K33' })
  async getFxRates() {
    return this.catalogService.getFxRates();
  }

  @Put('fx-rates/:currency')
  @ApiOperation({ summary: 'Cập nhật tỷ giá quy đổi sang VND cho một ngoại tệ' })
  async upsertFxRate(
    @Param('currency') currency: string,
    @Body() dto: { rate_to_vnd: number; confirm_unusual?: boolean },
    @CurrentUser() user: AuthUser,
  ) {
    return this.catalogService.upsertFxRate(currency, Number(dto?.rate_to_vnd), actorNameOf(user), dto?.confirm_unusual === true);
  }
}
