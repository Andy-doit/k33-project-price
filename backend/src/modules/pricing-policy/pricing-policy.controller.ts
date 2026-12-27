import { BadRequestException, Body, Controller, Delete, Get, Param, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { Roles, STAFF, type AuthUser } from '@modules/auth/roles';
import { CurrentUser } from '@modules/auth/current-user.decorator';
import { AuditService } from '@modules/audit/audit.service';
import { CustomerService } from '@modules/customer/customer.service';
import { MAX_MARKUP_PERCENT, PricingPolicyService } from './pricing-policy.service';

class UpsertPolicyDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  customer_id?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  region?: string;

  @IsNumber()
  @Min(0)
  @Max(MAX_MARKUP_PERCENT)
  markup_percent!: number;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string;
}

@ApiTags('Chính sách giá')
@Controller('api/v1/pricing-policies')
export class PricingPolicyController {
  constructor(
    private readonly policies: PricingPolicyService,
    private readonly audit: AuditService,
    private readonly customers: CustomerService,
  ) {}

  /** Sales cần biết mức lời tối thiểu để báo giá; không có giá vốn trong đây */
  @Roles(...STAFF)
  @Get()
  async list(@CurrentUser() user: AuthUser) {
    const all = await this.policies.list();
    const mine = await this.customers.visibleIds(user);
    if (!mine) return all;
    // Sales chỉ cần mức chung và mức của khách mình; mức + ghi chú riêng của khách Sales khác không gửi (F238)
    const ids = new Set(mine);
    return all.filter((p) => !p.customer_id || ids.has(p.customer_id));
  }

  @Roles('ADMIN')
  @Put()
  async upsert(@Body() dto: UpsertPolicyDto, @CurrentUser() user: AuthUser) {
    // Mức lời riêng chỉ đặt cho khách có thật, để không có tầng "mồ côi" không ai dùng tới
    const customerName = dto.customer_id?.trim() ? await this.customers.findName(dto.customer_id.trim()) : null;
    if (dto.customer_id?.trim() && !customerName) throw new BadRequestException('Không tìm thấy khách hàng này.');
    const saved = await this.policies.upsert({ customerId: dto.customer_id, region: dto.region, markupPercent: dto.markup_percent, note: dto.note }, user.username);
    await this.audit.record({
      userId: user.id,
      username: user.username,
      action: 'Đặt mức lời',
      target: [saved.customer_id ? `khách ${customerName}` : null, saved.region ? `tuyến ${saved.region}` : null].filter(Boolean).join(', ') || 'mặc định',
      detail: { markup_percent: saved.markup_percent },
      status: 200,
    });
    return saved;
  }

  /** Xoá ghi chú của một tầng, giữ nguyên mức lời đang lưu (nút "Xóa ghi chú" trên màn Mức lời) */
  @Roles('ADMIN')
  @Delete(':id/note')
  async clearNote(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    const saved = await this.policies.clearNote(id, user.username);
    const customerName = saved.customer_id ? await this.customers.findName(saved.customer_id) : null;
    const target = [saved.customer_id ? `khách ${customerName ?? saved.customer_id}` : null, saved.region ? `tuyến ${saved.region}` : null].filter(Boolean).join(', ') || 'mặc định';
    await this.audit.record({ userId: user.id, username: user.username, action: 'Xóa ghi chú mức lời', target, status: 200 });
    return saved;
  }

  @Roles('ADMIN')
  @Delete(':id')
  async remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    const gone = await this.policies.remove(id);
    const customerName = gone.customer_id ? await this.customers.findName(gone.customer_id) : null;
    // Ghi tầng bằng chữ như lúc đặt (R123); khách đã xóa thì giữ mã
    const target = [gone.customer_id ? `khách ${customerName ?? gone.customer_id}` : null, gone.region ? `tuyến ${gone.region}` : null].filter(Boolean).join(', ') || 'mặc định';
    await this.audit.record({ userId: user.id, username: user.username, action: 'Xóa mức lời', target, status: 200 });
    return { deleted: true };
  }
}
