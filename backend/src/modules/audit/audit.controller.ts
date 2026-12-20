import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Roles } from '@modules/auth/roles';
import { AuditService } from './audit.service';

@ApiTags('Nhật ký thao tác')
@Roles('ADMIN')
@Controller('api/v1/audit')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  list(@Query('limit') limit?: string, @Query('before') before?: string, @Query('username') username?: string) {
    return this.audit.list({ limit: limit ? Number(limit) : undefined, before, username });
  }
}
