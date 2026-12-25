import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiQuery } from '@nestjs/swagger';
import { RatesService } from './rates.service';
import { RequiresCost, Roles, STAFF } from '@modules/auth/roles';

/** Tham số query gửi lặp (?q=a&q=b) thành mảng: chỉ nhận chuỗi */
const one = (v: unknown): string => (typeof v === 'string' ? v : '');

@ApiTags('Module M01: Bảng Cước & Soi Vết Đối Soát')
@Roles(...STAFF)
@RequiresCost()
@Controller('api/v1/rates')
export class RatesController {
  constructor(private ratesService: RatesService) {}

  @Get()
  @ApiOperation({ summary: 'Truy vấn ma trận bảng cước đa tuyến toàn mốc cân (Full Bước Cân)' })
  @ApiQuery({ name: 'region', required: false, example: 'ALL' })
  @ApiQuery({ name: 'max_weight', required: false, example: 50 })
  @ApiQuery({ name: 'partner_id', required: false })
  async getRates(
    @Query('region') region = 'ALL',
    @Query('max_weight') maxWeight = '50',
    @Query('partner_id') partnerId?: string,
  ) {
    const max = Number(maxWeight);
    if (!Number.isFinite(max)) throw new BadRequestException('max_weight phải là số kg, VD 50.');
    return this.ratesService.getRates(region, max, partnerId);
  }

  @Get('page')
  @ApiOperation({ summary: 'Bảng giá đang dùng: lọc tuyến, phí giao nội địa, chữ tìm và chia trang ở máy chủ' })
  @ApiQuery({ name: 'region', required: false, example: 'ALL' })
  @ApiQuery({ name: 'q', required: false })
  @ApiQuery({ name: 'local', required: false, description: '1 = chỉ phí giao nội địa' })
  @ApiQuery({ name: 'offset', required: false, example: 0 })
  @ApiQuery({ name: 'limit', required: false, example: 100 })
  async getRatesPage(
    @Query('region') region = 'ALL',
    @Query('q') q = '',
    @Query('local') local = '0',
    @Query('offset') offset = '0',
    @Query('limit') limit = '100',
  ) {
    return this.ratesService.listRates({
      region: one(region) || 'ALL',
      q: this.searchText(q),
      local: one(local) === '1',
      offset: this.intParam(offset, 'offset'),
      limit: this.intParam(limit, 'limit'),
    });
  }

  @Get('export')
  @ApiOperation({ summary: 'Bảng giá đang dùng: mọi dòng đã lọc, gọn cho file CSV' })
  @ApiQuery({ name: 'region', required: false, example: 'ALL' })
  @ApiQuery({ name: 'q', required: false })
  @ApiQuery({ name: 'local', required: false })
  async exportRates(@Query('region') region = 'ALL', @Query('q') q = '', @Query('local') local = '0') {
    return this.ratesService.exportRates({ region: one(region) || 'ALL', q: this.searchText(q), local: one(local) === '1' });
  }

  private intParam(value: string, name: string): number {
    const n = Number(one(value));
    if (!Number.isInteger(n) || n < 0) throw new BadRequestException(`${name} phải là số nguyên không âm.`);
    return n;
  }

  private searchText(q: string): string {
    const text = one(q);
    if (text.length > 200) throw new BadRequestException('Chữ tìm dài quá 200 ký tự.');
    return text;
  }

  @Get('regions')
  @ApiOperation({ summary: 'Lấy danh mục các tuyến quốc tế và dịch vụ khả dụng' })
  @ApiQuery({ name: 'batch_id', required: false })
  async getRegions(@Query('batch_id') batchId?: string) {
    return this.ratesService.getRegionsAndServices(batchId);
  }

  @Get('commodities')
  @ApiOperation({ summary: 'Lấy danh sách phụ thu mặt hàng đặc biệt (Phụ Phí Xuất HQ)' })
  @ApiQuery({ name: 'partner_id', required: false })
  @ApiQuery({ name: 'batch_id', required: false })
  async getCommodities(
    @Query('partner_id') partnerId?: string,
    @Query('batch_id') batchId?: string,
  ) {
    return this.ratesService.getCommodities(partnerId, batchId);
  }

  @Get('mandatory-fees')
  @ApiOperation({ summary: 'Lấy danh sách phụ phí bắt buộc chưa bao gồm trong giá (Go Green, Phí cao điểm) của các bảng giá ACTIVE trong Kho P0' })
  @ApiQuery({ name: 'partner_id', required: false })
  async getActiveMandatoryFees(@Query('partner_id') partnerId?: string) {
    return this.ratesService.getActiveMandatoryFees(partnerId);
  }

  @Get('provenance')
  @ApiOperation({ summary: 'Truy vết nguồn gốc ô dữ liệu (Data Provenance & Cell Inspector)' })
  @ApiQuery({ name: 'sheet_name', required: true })
  @ApiQuery({ name: 'cell_address', required: true })
  async getProvenance(
    @Query('sheet_name') sheetName: string,
    @Query('cell_address') cellAddress: string,
  ) {
    return this.ratesService.getProvenance(sheetName, cellAddress);
  }
}
