import { BadRequestException, Body, Controller, Delete, Get, Post, Put, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { AiGatewayService, type AiConfigStatus } from './ai-gateway.service';
import { PROVIDER_IDS, type ProviderId } from './llm-providers';
import { Roles, STAFF, PRICE_EDITORS, type AuthUser } from '@modules/auth/roles';
import { CurrentUser } from '@modules/auth/current-user.decorator';

export class SaveAiConfigDto {
  @IsOptional()
  @IsIn(PROVIDER_IDS)
  provider?: ProviderId;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  apiKey?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  model?: string;

  @IsOptional()
  @IsBoolean()
  validateConnection?: boolean;
}

export class SetAiEnabledDto {
  @IsBoolean()
  enabled: boolean;
}

/** Chỉ Quản trị (người nạp key) thấy key đã che và gợi ý dạng key; vai khác chỉ cần biết AI bật/tắt, đã có key chưa. */
export function statusForRole(status: AiConfigStatus, role: AuthUser['role']): AiConfigStatus {
  if (role === 'ADMIN') return status;
  return {
    ...status,
    maskedKey: null,
    providers: status.providers.map((p) => ({ ...p, maskedKey: null, keyHint: '' })),
  };
}

@ApiTags('Module M01: AI Gateway & Fallback Control (BE-31)')
@Roles(...STAFF)
@Controller('api/v1/system/ai-config')
export class AiGatewayController {
  constructor(private readonly aiGateway: AiGatewayService) {}

  @Get()
  @ApiOperation({ summary: 'Xem nhà cung cấp AI đang dùng và trạng thái key (đã che)' })
  getConfigStatus(@CurrentUser() user: AuthUser) {
    return statusForRole(this.aiGateway.getStatus(), user.role);
  }

  @Roles(...PRICE_EDITORS)
  @Get('import-models')
  @ApiOperation({ summary: 'Model được chọn khi nạp file, kèm giá USD / 1 triệu token' })
  importModels() {
    return this.aiGateway.importModels();
  }

  @Roles(...PRICE_EDITORS)
  @Get('models')
  @ApiOperation({ summary: 'Danh sách mô hình mà key đã lưu của một nhà cung cấp dùng được' })
  listModels(@Query('provider') provider: string) {
    return this.aiGateway.availableModels(this.parseProvider(provider));
  }

  @Roles('ADMIN')
  @Put()
  @ApiOperation({ summary: 'Lưu key/mô hình và chọn nhà cung cấp AI' })
  saveConfig(@Body() dto: SaveAiConfigDto) {
    return this.aiGateway.saveConfig(dto);
  }

  @Roles(...PRICE_EDITORS)
  @Put('enabled')
  @ApiOperation({ summary: 'Bật/tắt AI cho cả máy chủ (giữ nguyên key đã lưu)' })
  setEnabled(@Body() dto: SetAiEnabledDto) {
    return this.aiGateway.setEnabled(dto.enabled);
  }

  @Roles(...PRICE_EDITORS)
  @Post('test')
  @ApiOperation({ summary: 'Kiểm tra kết nối thực tế tới nhà cung cấp đang dùng' })
  testConfig() {
    return this.aiGateway.testConnection();
  }

  @Roles('ADMIN')
  @Delete()
  @ApiOperation({ summary: 'Gỡ API Key của một nhà cung cấp khỏi máy chủ' })
  clearConfig(@Query('provider') provider?: string) {
    return this.aiGateway.clearApiKey(provider ? this.parseProvider(provider) : undefined);
  }

  private parseProvider(value: string): ProviderId {
    if (!PROVIDER_IDS.includes(value as ProviderId)) throw new BadRequestException('Nhà cung cấp AI không hợp lệ.');
    return value as ProviderId;
  }
}
