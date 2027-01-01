import { BadRequestException, Controller, ForbiddenException, HttpException, NotFoundException, Post, Get, Body, Query, Param } from '@nestjs/common';
import { QuoteShareService, shareBlockReason, type ShareableSnapshot } from './quote-share.service';
import { QuoteRequestService } from './quote-request.service';
import { ApiTags, ApiOperation, ApiProperty, ApiQuery } from '@nestjs/swagger';
import { IsString, IsNotEmpty, IsOptional, IsNumber, Min, IsBoolean, IsInt, Max, MaxLength, IsIn, IsArray, ArrayMaxSize, ValidateNested, Matches } from 'class-validator';
import { Type } from 'class-transformer';
import { MANUAL_FEE_NAME_MAX, MANUAL_FEE_NOTE_MAX, MAX_MANUAL_FEES, type ManualFeeInput } from '@domain/manual-fees';
import { QuoteService } from './quote.service';
import { RequiresCost, Roles, STAFF, PRICE_EDITORS, seesCost, type AuthUser } from '@modules/auth/roles';
import { CurrentUser } from '@modules/auth/current-user.decorator';
import { MAX_MARKUP_PERCENT, PricingPolicyService, effectiveMarkup } from '@modules/pricing-policy/pricing-policy.service';
import { QuoteAccessService } from './quote-access.service';
import { CustomerService } from '@modules/customer/customer.service';
import { openOptionRef, salesCompareResponse, salesSimulateError, salesSimulateResult, salesSnapshot } from './sales-view';

/** Số món/chai/cái tối đa một lần tính giá: chặn số gõ nhầm làm phí theo món phình vô lý */
const MAX_ITEM_COUNT = 100000;

/** Một dòng "Phụ phí khác" nhập tay (tiền đồng, trước VAT) */
export class ManualFeeDto {
  @ApiProperty({ example: 'Phí Trucking' })
  @IsString()
  @IsNotEmpty()
  // Tên chỉ có khoảng trắng thành dòng phí không tên trên phiếu
  @Matches(/\S/, { message: 'Tên phí không được để trống.' })
  @MaxLength(MANUAL_FEE_NAME_MAX)
  name!: string;

  @ApiProperty({ example: 500000, description: 'Tiền đồng, trước VAT' })
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(1)
  @Max(10_000_000_000)
  amount!: number;

  @ApiProperty({ enum: ['PER_SHIPMENT', 'PER_KG'] })
  @IsIn(['PER_SHIPMENT', 'PER_KG'])
  unit!: 'PER_SHIPMENT' | 'PER_KG';

  @ApiProperty({ enum: ['PASS_THROUGH', 'WITH_MARKUP'], description: 'PASS_THROUGH: giữ nguyên số (chi hộ); WITH_MARKUP: cộng lời như cước' })
  @IsIn(['PASS_THROUGH', 'WITH_MARKUP'])
  markup!: 'PASS_THROUGH' | 'WITH_MARKUP';

  @ApiProperty({ required: false, example: 'Đại lý báo qua Zalo 31/12', description: 'Nguồn / ghi chú: ai báo, báo qua đâu, ngày nào. Chỉ người nội bộ thấy' })
  @IsOptional()
  @IsString()
  @MaxLength(MANUAL_FEE_NOTE_MAX)
  note?: string;
}

const MANUAL_FEES_DOC = `Phí nhập tay cho lô này, tối đa ${MAX_MANUAL_FEES} dòng. Chỉ Quản trị và Ops.`;

/** Phí nhập tay chỉ Quản trị và Ops được nhập (D2.1); tên phí bỏ khoảng trắng thừa */
function manualFeesFor(user: AuthUser, fees: ManualFeeDto[] | undefined): ManualFeeInput[] {
  if (!fees || fees.length === 0) return [];
  if (user.role !== 'ADMIN' && user.role !== 'OPS') {
    throw new ForbiddenException('Chỉ Quản trị và Ops được nhập phí bằng tay.');
  }
  return fees.map((f) => {
    const note = (f.note ?? '').trim().replace(/\s+/g, ' ');
    return { name: f.name.trim().replace(/\s+/g, ' '), amount: f.amount, unit: f.unit, markup: f.markup, ...(note ? { note } : {}) };
  });
}

export class SimulateQuoteDto {
  /** Khách nhận báo giá (mã trong danh sách khách); bỏ trống = khách lẻ */
  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  customer_id?: string;

  /** Phiếu này trả lời yêu cầu báo giá nào của khách (gắn tự động khi lưu) */
  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  request_id?: string;

  @ApiProperty({ required: false, example: 'PARTNER_A' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  partner_id?: string;

  /** Người xem được giá vốn gửi mã dịch vụ + tuyến; người không xem được gửi option_ref lấy từ kết quả so sánh */
  @ApiProperty({ required: false, example: 'PARTNER_A_AIR_US' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @IsNotEmpty()
  service_code?: string;

  @ApiProperty({ required: false, example: 'USA' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  region?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  option_ref?: string;

  @ApiProperty({ example: 2.0 })
  @IsNumber()
  @Min(0.1)
  @Max(100000)
  weight_kg: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  @Min(0.1)
  @Max(1000)
  length_cm?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  @Min(0.1)
  @Max(1000)
  width_cm?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  @Min(0.1)
  @Max(1000)
  height_cm?: number;

  @ApiProperty({ required: false, example: 'BEEF_JERKY' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  commodity_code?: string;

  @ApiProperty({ required: false, description: 'goods_key của loại hàng đã chọn ở So sánh giá: tạo phiếu cộng đúng loại hàng đã so' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  commodity_key?: string;

  @ApiProperty({ required: false, example: 3 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_ITEM_COUNT)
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
  @MaxLength(80)
  destination_zip?: string;

  @ApiProperty({ required: false, default: true })
  @IsOptional()
  @IsBoolean()
  require_vat?: boolean;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  ship_date?: string;

  @ApiProperty({ required: false, example: 'USA' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  country?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  batch_id?: string;

  @ApiProperty({ required: false, enum: ['LITERAL', 'FLOOR_AT_PREV_BAND'] })
  @IsOptional()
  @IsIn(['LITERAL', 'FLOOR_AT_PREV_BAND'])
  cliff_policy?: 'LITERAL' | 'FLOOR_AT_PREV_BAND';

  @ApiProperty({ required: false, default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(MAX_MARKUP_PERCENT)
  markup_percent?: number;

  @ApiProperty({ required: false, type: () => [ManualFeeDto], description: MANUAL_FEES_DOC })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_MANUAL_FEES)
  @ValidateNested({ each: true })
  @Type(() => ManualFeeDto)
  manual_fees?: ManualFeeDto[];
}

export class SmartQueryDto {
  @ApiProperty({ example: 'cho tôi 3 đại lý giá tốt nhất đi mỹ 5kg' })
  @IsString()
  @MaxLength(500)
  @IsNotEmpty()
  query: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  @Min(0.1)
  @Max(100000)
  weight_kg?: number;

  @ApiProperty({ required: false, default: true })
  @IsOptional()
  @IsBoolean()
  require_vat?: boolean;

  @ApiProperty({ required: false, default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(MAX_MARKUP_PERCENT)
  markup_percent?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  ship_date?: string;
}

export class CompareQuotesDto {
  /** Khách nhận báo giá (mã trong danh sách khách); bỏ trống = khách lẻ */
  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  customer_id?: string;

  @ApiProperty({ example: 'USA' })
  @IsString()
  @MaxLength(80)
  @IsNotEmpty()
  region: string;

  @ApiProperty({ required: false, example: 'Australia' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  country?: string;

  @ApiProperty({ example: 5.0 })
  @IsNumber()
  @Min(0.1)
  @Max(100000)
  weight_kg: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  @Min(0.1)
  @Max(1000)
  length_cm?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  @Min(0.1)
  @Max(1000)
  width_cm?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  @Min(0.1)
  @Max(1000)
  height_cm?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  commodity_code?: string;

  @ApiProperty({ required: false, description: 'goods_key của loại hàng đã chọn (mã + tên): đại lý trùng mã mà khác tên thì không áp' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  commodity_key?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_ITEM_COUNT)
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
  @MaxLength(80)
  destination_zip?: string;

  @ApiProperty({ required: false, default: true })
  @IsOptional()
  @IsBoolean()
  require_vat?: boolean;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  ship_date?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  batch_id?: string;

  @ApiProperty({ required: false, enum: ['LITERAL', 'FLOOR_AT_PREV_BAND'] })
  @IsOptional()
  @IsIn(['LITERAL', 'FLOOR_AT_PREV_BAND'])
  cliff_policy?: 'LITERAL' | 'FLOOR_AT_PREV_BAND';

  @ApiProperty({ required: false, default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(MAX_MARKUP_PERCENT)
  markup_percent?: number;

  @ApiProperty({ required: false, type: () => [ManualFeeDto], description: MANUAL_FEES_DOC })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_MANUAL_FEES)
  @ValidateNested({ each: true })
  @Type(() => ManualFeeDto)
  manual_fees?: ManualFeeDto[];
}

@ApiTags('Module M01: Mô Phỏng Báo Giá Thực Tế (3 Cấp Độ Giá)')
@Roles(...STAFF)
@Controller('api/v1/quotes')
export class QuoteController {
  constructor(
    private quoteService: QuoteService,
    private access: QuoteAccessService,
    private policies: PricingPolicyService,
    private customers: CustomerService,
    private shares: QuoteShareService,
    private requests: QuoteRequestService,
  ) {}

  /** Phiếu theo mã, nếu người này được xem (Sales: phiếu mình lập hoặc của khách mình); không thì 404 như không có */
  private async visibleSnapshot(code: string, user: AuthUser) {
    const row = await this.quoteService.getSnapshotByCode(code);
    const scope = await this.snapshotScope(user);
    const ownRow = row as { created_by?: string | null; customer_id?: string | null };
    if (scope && ownRow.created_by !== scope.username && !(ownRow.customer_id && scope.customerIds.includes(ownRow.customer_id))) {
      throw new NotFoundException(`Không tìm thấy báo giá mã ${code}.`);
    }
    return row;
  }

  /** Khách của câu hỏi: kiểm người hỏi có được báo giá cho khách này không (Sales: khách mình phụ trách) */
  private async customerFor(user: AuthUser, id: string | undefined) {
    return id?.trim() ? this.customers.usable(user, id.trim()) : null;
  }

  /** Phạm vi phiếu người này được xem: Sales chỉ phiếu mình lập hoặc phiếu của khách mình phụ trách */
  private async snapshotScope(user: AuthUser) {
    const customerIds = await this.customers.visibleIds(user);
    return customerIds === null ? null : { username: user.username, customerIds };
  }

  @Get('regions')
  @ApiOperation({ summary: 'Tuyến đang có bảng giá dùng được (cho ô chọn tuyến, không có giá)' })
  async regions() {
    return this.access.activeRegions();
  }

  @Get('snapshots')
  @ApiOperation({ summary: 'Lấy danh sách lịch sử báo giá (Quote Snapshots)' })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'customer_id', required: false })
  async listSnapshots(@CurrentUser() user: AuthUser, @Query('search') search = '', @Query('customer_id') customerId?: string) {
    const rows = await this.quoteService.listSnapshots(search, {
      customerId: customerId?.trim() || undefined,
      visibleTo: await this.snapshotScope(user),
      // Người không xem giá vốn không tìm theo mã nhà cung cấp/mã dịch vụ (tránh dò tên nhà cung cấp)
      matchInternalCodes: seesCost(user),
    });
    if (seesCost(user)) return rows;
    const scrub = await this.access.scrubber();
    return (rows as unknown as Parameters<typeof salesSnapshot>[0][]).map((r) => salesSnapshot(r, scrub));
  }

  @Get('snapshots/:code')
  @ApiOperation({ summary: 'Xem chi tiết 1 báo giá đã lưu theo mã Snapshot' })
  async getSnapshot(@Param('code') code: string, @CurrentUser() user: AuthUser) {
    const row = await this.visibleSnapshot(code, user);
    if (seesCost(user)) return row;
    return salesSnapshot(row as unknown as Parameters<typeof salesSnapshot>[0], await this.access.scrubber());
  }

  @Post('snapshots/:code/shares')
  @ApiOperation({ summary: 'Tạo link xem phiếu cho khách (không cần đăng nhập, có hạn, thu hồi được)' })
  async createShare(@Param('code') code: string, @CurrentUser() user: AuthUser) {
    const row = await this.visibleSnapshot(code, user);
    return this.shares.create(row as unknown as ShareableSnapshot, user.username);
  }

  @Get('snapshots/:code/shares')
  @ApiOperation({ summary: 'Các link đã tạo cho một phiếu: hạn, đã thu hồi chưa, khách mở mấy lần' })
  async listShares(@Param('code') code: string, @CurrentUser() user: AuthUser) {
    await this.visibleSnapshot(code, user);
    return this.shares.list(code);
  }

  @Post('shares/:id/revoke')
  @ApiOperation({ summary: 'Thu hồi link xem phiếu' })
  async revokeShare(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    const share = await this.shares.find(id);
    await this.visibleSnapshot(share.snapshotCode, user).catch(() => {
      throw new NotFoundException('Không tìm thấy link này.');
    });
    return this.shares.revoke(id, user.username);
  }

  @Roles(...PRICE_EDITORS)
  @Get('basic-allin/:batchId')
  @ApiOperation({ summary: 'Basic All-in theo dịch vụ của một bảng giá (cước gốc, PPXD, phụ phí bắt buộc đã duyệt, VAT)' })
  async basicAllin(@Param('batchId') batchId: string, @Query('service') service?: string) {
    return this.quoteService.basicAllin(batchId, service?.trim() || undefined);
  }

  @Post('simulate')
  @ApiOperation({ summary: 'Tính giá một dịch vụ và lưu phiếu báo giá' })
  async simulate(@Body() dto: SimulateQuoteDto, @CurrentUser() user: AuthUser) {
    const manualFees = manualFeesFor(user, dto.manual_fees);
    const restricted = !seesCost(user);
    // Người không xem giá vốn chỉ lưu được lựa chọn máy chủ vừa đưa ra, trên bảng đã duyệt
    const target = restricted
      ? openOptionRef(dto.option_ref)
      : dto.service_code && dto.region
        ? { serviceCode: dto.service_code, region: dto.region }
        : null;
    if (!target) throw new BadRequestException('Thiếu dịch vụ hoặc tuyến cần tính giá.');
    const customer = await this.customerFor(user, dto.customer_id);
    // Phiếu trả lời một yêu cầu của khách: kiểm trước khi lưu để không lưu nhầm khách
    const request = dto.request_id ? await this.requests.assertQuotable(user, dto.request_id, customer?.id) : null;
    const policy = await this.policies.resolve(customer?.id ?? null, target.region);
    const markupPercent = effectiveMarkup(dto.markup_percent, policy.percent, restricted);
    const result = await this.quoteService.simulateQuote({
      partnerId: restricted ? undefined : dto.partner_id,
      batchId: restricted ? undefined : dto.batch_id,
      serviceCode: target.serviceCode,
      region: target.region,
      weightKg: dto.weight_kg,
      lengthCm: dto.length_cm,
      widthCm: dto.width_cm,
      heightCm: dto.height_cm,
      commodityCode: dto.commodity_code,
      commodityKey: dto.commodity_key,
      itemCount: dto.item_count,
      packageCount: dto.package_count,
      destinationZip: dto.destination_zip,
      requireVat: dto.require_vat,
      shipDate: dto.ship_date,
      countryHint: dto.country,
      cliffPolicy: restricted ? undefined : dto.cliff_policy,
      markupPercent,
      createdBy: user.username,
      customer,
      manualFees,
      manualFeesBy: user.displayName || user.username,
    }).catch(async (e: unknown) => {
      // Người không xem giá vốn: câu lỗi không được lộ mã dịch vụ / tên đại lý (F237)
      if (restricted && e instanceof HttpException) throw salesSimulateError(e, target.serviceCode, await this.access.scrubber());
      throw e;
    });
    // Chỉ gắn vào yêu cầu khi phiếu gửi khách được; không thì yêu cầu vẫn chờ để Sales báo lại
    const code = (result as { snapshot_code?: string }).snapshot_code;
    if (request && code) {
      const saved = await this.quoteService.getSnapshotByCode(code);
      if (!shareBlockReason(saved as unknown as ShareableSnapshot)) await this.requests.markQuoted(request.id, code, user.username);
    }
    if (!restricted) return result;
    return salesSimulateResult(result as unknown as Parameters<typeof salesSimulateResult>[0], await this.access.scrubber());
  }

  @RequiresCost()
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
  async compare(@Body() dto: CompareQuotesDto, @CurrentUser() user: AuthUser) {
    const manualFees = manualFeesFor(user, dto.manual_fees);
    const restricted = !seesCost(user);
    const customer = await this.customerFor(user, dto.customer_id);
    const policyFor = await this.policies.resolver(customer?.id ?? null);
    // Mức lời của tuyến đang hỏi (tuyến "ALL" thì là tầng mặc định); sai thì báo ngay, chưa tính gì
    const fallback = effectiveMarkup(dto.markup_percent, policyFor(dto.region).percent, restricted);
    const markupFor = (region: string) => {
      const tier = policyFor(region).percent;
      // Tuyến chưa có tầng riêng thì dùng mức của câu hỏi (đã kiểm ở trên)
      return tier === null ? fallback : effectiveMarkup(dto.markup_percent, tier, restricted);
    };
    const result = await this.quoteService.compareQuotes({
      region: dto.region,
      country: dto.country,
      weightKg: dto.weight_kg,
      lengthCm: dto.length_cm,
      widthCm: dto.width_cm,
      heightCm: dto.height_cm,
      commodityCode: dto.commodity_code,
      commodityKey: dto.commodity_key,
      itemCount: dto.item_count,
      packageCount: dto.package_count,
      destinationZip: dto.destination_zip,
      requireVat: dto.require_vat,
      shipDate: dto.ship_date,
      batchId: restricted ? undefined : dto.batch_id,
      cliffPolicy: restricted ? undefined : dto.cliff_policy,
      markupPercent: dto.markup_percent,
      markupFor,
      manualFees,
      manualFeesBy: user.displayName || user.username,
    });
    if (!restricted) return result;
    return salesCompareResponse(result as unknown as Parameters<typeof salesCompareResponse>[0], await this.access.scrubber());
  }
}
