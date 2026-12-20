import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { GuidanceService, MAX_BRIEF_CHARS, MAX_CONTENT_CHARS } from './guidance.service';
import { Roles, PRICE_EDITORS } from '@modules/auth/roles';

export class CreateGuidanceDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  title!: string;

  @IsIn(['GLOBAL', 'PARTNER'])
  scope!: 'GLOBAL' | 'PARTNER';

  @IsOptional()
  @IsString()
  @MaxLength(60)
  partner_name?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_CONTENT_CHARS)
  content!: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  created_by?: string;
}

export class UpdateGuidanceDto {
  @IsOptional()
  @IsString()
  @MaxLength(MAX_BRIEF_CHARS)
  brief?: string;

  @IsOptional()
  @IsIn(['ACTIVE', 'ARCHIVED'])
  status?: 'ACTIVE' | 'ARCHIVED';
}

@ApiTags('Module M01: Tài liệu hướng dẫn cho AI')
@Roles(...PRICE_EDITORS)
@Controller('api/v1/guidance')
export class GuidanceController {
  constructor(private readonly guidanceService: GuidanceService) {}

  @Get()
  list() {
    return this.guidanceService.list();
  }

  @Get('partners')
  partners() {
    return this.guidanceService.partners();
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.guidanceService.get(id);
  }

  @Post()
  create(@Body() dto: CreateGuidanceDto) {
    return this.guidanceService.create(dto);
  }

  @Post(':id/suggest-brief')
  suggestBrief(@Param('id') id: string) {
    return this.guidanceService.suggestBrief(id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateGuidanceDto) {
    return this.guidanceService.update(id, dto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.guidanceService.remove(id);
  }
}
