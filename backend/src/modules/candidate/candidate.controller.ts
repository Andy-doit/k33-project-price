import { REPLACE_MODES, ReplaceMode } from './replace-scope';
import { Controller, Patch, Put, Post, Get, Param, Body, Query, BadRequestException } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsNumber, Min, IsIn, IsString, IsArray, ArrayNotEmpty, ArrayMaxSize, IsObject, IsBoolean, IsPositive, Matches, MaxLength, Max } from 'class-validator';
import { MAX_MONEY, TierAmountEdits } from '@domain/rule-tiers';
import { CandidateService } from './candidate.service';
import { ExpectedItemValues } from './expected-values';
import { RequiresCost, Roles, STAFF, PRICE_EDITORS } from '@modules/auth/roles';

export class EditItemDto {
  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  @IsPositive({ message: 'Giá cước phải lớn hơn 0.' })
  @Max(MAX_MONEY, { message: 'Giá cước quá lớn.' })
  base_rate?: number;

  @ApiProperty({ required: false, enum: ['INCLUDED', 'EXCL', 'UNKNOWN'] })
  @IsOptional()
  @IsIn(['INCLUDED', 'EXCL', 'UNKNOWN'])
  fuel_status?: 'INCLUDED' | 'EXCL' | 'UNKNOWN';

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100, { message: 'Mức PPXD (%) không quá 100.' })
  fuel_rate_percent?: number;

  @ApiProperty({ required: false, enum: ['INCLUDED', 'EXCL', 'UNKNOWN'] })
  @IsOptional()
  @IsIn(['INCLUDED', 'EXCL', 'UNKNOWN'])
  vat_status?: 'INCLUDED' | 'EXCL' | 'UNKNOWN';

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100, { message: 'Mức VAT (%) không quá 100.' })
  vat_rate_percent?: number | null;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  editor_name?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  reason?: string;

  /** Giá trị người sửa đang thấy trên màn hình; nếu trên máy chủ đã khác thì trả 409 */
  @ApiProperty({ required: false, type: Object })
  @IsOptional()
  @IsObject()
  expected?: ExpectedItemValues;
  /** Đã xác nhận giá lệch xa giá đang có (≥ ×10) là đúng; không gửi thì máy chủ hỏi lại (400 "Giá bất thường") */
  @ApiProperty({ required: false })
  @IsOptional()
  @IsBoolean()
  confirm_unusual?: boolean;
}

export class ApproveBatchDto {
  /** Duyệt, kích hoạt, hủy đều phải ghi được ai làm; không tự điền tên mặc định */
  @ApiProperty({ example: 'Trưởng phòng Ops K33' })
  @IsString({ message: 'Cần tên người duyệt.' })
  @Matches(/\S/, { message: 'Cần tên người duyệt.' })
  @MaxLength(120)
  reviewer_name: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
  @ApiProperty({ required: false, enum: REPLACE_MODES, default: 'REPLACE_SAME' })
  @IsOptional()
  @IsIn(REPLACE_MODES)
  replace_mode?: ReplaceMode;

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

  /** Áp dụng: trạng thái bảng màn hình đang thấy lúc bấm. Khác trạng thái thật (người khác vừa hẹn ngày/áp dụng) thì báo 409 */
  @ApiProperty({ required: false, enum: ['APPROVED', 'SCHEDULED'] })
  @IsOptional()
  @IsIn(['APPROVED', 'SCHEDULED'])
  expected_status?: 'APPROVED' | 'SCHEDULED';
}

export class BulkEditItemsDto {
  @ApiProperty({ type: [String], required: false })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  item_ids?: string[];

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  sheet_name?: string;

  @ApiProperty({ required: false, enum: ['INCLUDED', 'EXCL', 'UNKNOWN'] })
  @IsOptional()
  @IsIn(['INCLUDED', 'EXCL', 'UNKNOWN'])
  fuel_status?: 'INCLUDED' | 'EXCL' | 'UNKNOWN';

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100, { message: 'Mức PPXD (%) không quá 100.' })
  fuel_rate_percent?: number;

  @ApiProperty({ required: false, enum: ['INCLUDED', 'EXCL', 'UNKNOWN'] })
  @IsOptional()
  @IsIn(['INCLUDED', 'EXCL', 'UNKNOWN'])
  vat_status?: 'INCLUDED' | 'EXCL' | 'UNKNOWN';

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100, { message: 'Mức VAT (%) không quá 100.' })
  vat_rate_percent?: number | null;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  editor_name?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  /** Theo từng id dòng: giá trị người sửa đang thấy; dòng nào đã bị đổi thì không lưu cả đợt (409) */
  @ApiProperty({ required: false, type: Object })
  @IsOptional()
  @IsObject()
  expected_items?: Record<string, ExpectedItemValues>;
}

export class ReviewSurchargeRuleDto {
  @ApiProperty({ enum: ['APPROVED', 'HOLD', 'PENDING_REVIEW', 'NEED_REVIEW'] })
  @IsIn(['APPROVED', 'HOLD', 'PENDING_REVIEW', 'NEED_REVIEW'])
  rule_status: 'APPROVED' | 'HOLD' | 'PENDING_REVIEW' | 'NEED_REVIEW';

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(MAX_MONEY, { message: 'Số tiền phụ phí quá lớn.' })
  surcharge_amount?: number;

  @ApiProperty({ required: false, enum: ['PER_SHIPMENT', 'PER_KG', 'PER_ITEM', 'PERCENT', 'NOTE_ONLY'] })
  @IsOptional()
  @IsIn(['PER_SHIPMENT', 'PER_KG', 'PER_ITEM', 'PER_PACKAGE', 'PERCENT', 'NOTE_ONLY'])
  surcharge_unit?: string;

  @ApiProperty({ required: false, enum: ['VND', 'USD', 'AUD', 'CAD', 'EUR', 'GBP', 'NZD'] })
  @IsOptional()
  @IsIn(['VND', 'USD', 'AUD', 'CAD', 'EUR', 'GBP', 'NZD'])
  currency?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(MAX_MONEY, { message: 'Số tiền phụ phí quá lớn.' })
  min_surcharge_amount?: number;

  @ApiProperty({ required: false, description: 'Sửa số tiền từng bậc của phụ phí nhiều bậc' })
  @IsOptional()
  @IsObject()
  tier_amounts?: TierAmountEdits;

  @ApiProperty({
    required: false,
    enum: ['ALL_SHIPMENTS', 'WHEN_SELECTED'],
    description: 'Phí đọc từ ảnh/PDF: cộng cho mọi lô của bảng, hay chỉ khi chọn ở "Loại hàng & phụ thu"',
  })
  @IsOptional()
  @IsIn(['ALL_SHIPMENTS', 'WHEN_SELECTED'])
  charge_for?: 'ALL_SHIPMENTS' | 'WHEN_SELECTED';

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  reviewer_name?: string;
}

export class BulkReviewSurchargeRulesDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  rule_ids: string[];

  @ApiProperty({ enum: ['APPROVED', 'HOLD'] })
  @IsIn(['APPROVED', 'HOLD'])
  rule_status: 'APPROVED' | 'HOLD';

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  reviewer_name?: string;
}

export class FindingReviewDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  keys: string[];

  @ApiProperty()
  @IsBoolean()
  done: boolean;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  reviewer_name?: string;
}

@ApiTags('Module M01: Ingestion Pipeline & Ops Review Gate')
@Roles(...PRICE_EDITORS)
@Controller('api/v1/intake')
export class CandidateController {
  constructor(private candidateService: CandidateService) {}

  @Get('batches/:batchId/assistant')
  @ApiOperation({ summary: 'Tóm tắt cho trợ lý bảng giá: việc còn chặn duyệt, giá đổi so với bản đang dùng' })
  async getAssistantSummary(@Param('batchId') batchId: string) {
    return this.candidateService.getAssistantSummary(batchId);
  }

  @Roles(...STAFF)
  @RequiresCost()
  @Get('active-tables/expiring')
  @ApiOperation({ summary: 'Bảng giá đang dùng sắp hết hạn (mặc định 7 ngày) hoặc đã hết hạn' })
  async listExpiring(@Query('days') days?: string) {
    const n = days === undefined ? 7 : Number(days);
    if (!Number.isInteger(n) || n < 0 || n > 90) throw new BadRequestException('Số ngày phải từ 0 đến 90.');
    return this.candidateService.listExpiringTables(n);
  }

  @Patch('items/:id')
  @ApiOperation({ summary: 'Chỉnh sửa nhanh một ô cước Candidate (Inline Edit & Audit Log)' })
  async updateItem(@Param('id') id: string, @Body() dto: EditItemDto) {
    return this.candidateService.updateItem(id, dto);
  }

  @Patch('batches/:batchId/items/bulk')
  @ApiOperation({ summary: 'Cập nhật hàng loạt trạng thái PPXD / VAT cho nhiều dòng cước hoặc cả Sheet' })
  async bulkUpdateItems(@Param('batchId') batchId: string, @Body() dto: BulkEditItemsDto) {
    return this.candidateService.bulkUpdateItems(
      batchId,
      dto.item_ids || [],
      dto.fuel_status,
      dto.editor_name,
      dto.notes,
      dto.sheet_name,
      dto.fuel_rate_percent,
      dto.vat_status,
      dto.vat_rate_percent,
      dto.expected_items,
    );
  }

  @Put('batches/:batchId/finding-reviews')
  @ApiOperation({ summary: 'Đánh dấu / hoàn tác cảnh báo đã kiểm' })
  async setFindingReviews(@Param('batchId') batchId: string, @Body() dto: FindingReviewDto) {
    return this.candidateService.setFindingReviews(batchId, dto.keys, dto.done, dto.reviewer_name);
  }

  @Patch('batches/:batchId/surcharges/bulk')
  @ApiOperation({ summary: 'Duyệt hoặc giữ nhiều phụ phí / quy tắc một lần' })
  async bulkReviewSurchargeRules(
    @Param('batchId') batchId: string,
    @Body() dto: BulkReviewSurchargeRulesDto,
  ) {
    return this.candidateService.bulkReviewSurchargeRules(batchId, dto.rule_ids, dto.rule_status, dto.reviewer_name);
  }

  @Patch('surcharges/:ruleId')
  @ApiOperation({ summary: 'Xác minh / Tạm giữ (APPROVED / HOLD) phụ phí bắt buộc & quy tắc mới tại M01' })
  async reviewSurchargeRule(
    @Param('ruleId') ruleId: string,
    @Body() dto: ReviewSurchargeRuleDto,
  ) {
    return this.candidateService.reviewSurchargeRule(ruleId, dto);
  }

  @Get('items/:id/logs')
  @ApiOperation({ summary: 'Xem lịch sử chỉnh sửa (Audit Log) của một ô cước Candidate' })
  async getItemLogs(@Param('id') id: string) {
    return this.candidateService.getItemEditLogs(id);
  }

  @Post('batches/:id/approve')
  @ApiOperation({ summary: 'Bước 1 (B02 §3): Chốt duyệt dữ liệu (PENDING_REVIEW -> APPROVED, khóa sửa, chưa lên P0)' })
  async approveBatch(@Param('id') id: string, @Body() dto: ApproveBatchDto) {
    return this.candidateService.approveBatch(
      id,
      dto?.reviewer_name,
      dto?.replace_mode,
      dto?.effective_from,
      dto?.effective_to,
    );
  }

  @Get('batches/:id/replace-preview')
  @ApiOperation({ summary: 'File đang áp dụng của cùng đại lý: cùng dịch vụ và khác dịch vụ' })
  async replacePreview(@Param('id') id: string) {
    return this.candidateService.replacePreview(id);
  }

  @Post('batches/:id/activate')
  @ApiOperation({ summary: 'Bước 2 (B02 §3 · DA-CP03/Q08): Kích hoạt bảng giá đã duyệt vào Kho P0 chính thức (APPROVED -> ACTIVE)' })
  async activateBatch(@Param('id') id: string, @Body() dto: ApproveBatchDto) {
    return this.candidateService.activateBatch(
      id,
      dto?.reviewer_name,
      dto?.replace_mode,
      dto?.effective_from,
      dto?.effective_to,
      dto?.expected_status,
    );
  }

  @Post('batches/:id/reject')
  @ApiOperation({ summary: 'Từ chối / Hủy đợt bóc tách lỗi khỏi quy trình nạp P0' })
  async rejectBatch(@Param('id') id: string, @Body() dto: ApproveBatchDto) {
    return this.candidateService.rejectBatch(id, dto?.reviewer_name);
  }

  @Post('batches/:id/clone-revision')
  @ApiOperation({ summary: 'Tạo bản nháp chỉnh sửa (v+1) từ một đợt bảng giá đã duyệt để bổ sung PPXD/sửa giá' })
  async cloneRevision(@Param('id') id: string) {
    return this.candidateService.cloneRevision(id);
  }
}
