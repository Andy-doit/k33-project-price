import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiQuery } from '@nestjs/swagger';
import { RatesService } from './rates.service';
import { RequiresCost, Roles, STAFF } from '@modules/auth/roles';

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
