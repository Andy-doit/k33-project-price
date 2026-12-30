import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Query,
  Res,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiProperty, ApiQuery } from '@nestjs/swagger';
import {
  IsOptional,
  IsString,
  IsBoolean,
  IsIn,
  IsObject, MaxLength, IsArray, ArrayMaxSize, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { Response } from 'express';
import { fileNote, qaLogMarkdown } from './lib/qa-log';
import { SkillService } from './skill.service';
import { QuoteService } from '@modules/quote/quote.service';
import { Roles, PRICE_EDITORS } from '@modules/auth/roles';

export class RuleAnswerDto {
  @ApiProperty()
  @IsString()
  @MaxLength(100)
  question_id!: string;

  /** Chọn một lựa chọn có sẵn, hoặc gửi payload (VD mức % VAT/PPXD) */
  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  selected_option_value?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsObject()
  payload?: Record<string, unknown>;
}

export class AnswerManyDto {
  @ApiProperty({ type: [RuleAnswerDto] })
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => RuleAnswerDto)
  answers!: RuleAnswerDto[];

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  editor_name?: string;
}

export class AnswerClarificationDto {
  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  selected_option_value?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  free_text_answer?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsObject()
  payload?: Record<string, unknown>;

  @ApiProperty({ required: false, default: true })
  @IsOptional()
  @IsBoolean()
  save_to_skill?: boolean;

  @ApiProperty({ required: false, default: false })
  @IsOptional()
  @IsBoolean()
  is_simulation?: boolean;

  @ApiProperty({ required: false, default: false })
  @IsOptional()
  @IsBoolean()
  apply_to_all_same_category?: boolean;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  editor_name?: string;

  @ApiProperty({ required: false, default: false })
  @IsOptional()
  @IsBoolean()
  preview?: boolean;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  preview_token?: string;

  /** answered_at người trả lời đang thấy; null = đang thấy câu chưa ai trả lời */
  @ApiProperty({ required: false, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  expected_answered_at?: string | null;
}

export class TaxSentenceDto {
  @ApiProperty({ enum: ['FUEL', 'VAT'] })
  @IsIn(['FUEL', 'VAT'])
  category: 'FUEL' | 'VAT';

  @ApiProperty({ example: 'US 10%, còn lại 8%' })
  @IsString()
  @MaxLength(600)
  text: string;
}

export class GenerateSkillDto {
  @ApiProperty({ required: false, default: 'Ops Manager' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  created_by?: string;

  @ApiProperty({ required: false, default: false, description: 'Dùng ngay cho file sau của đại lý (Đang dùng). Chỉ khi bảng đã duyệt.' })
  @IsOptional()
  @IsBoolean()
  activate?: boolean;
}

export class UpdateSkillStatusDto {
  @ApiProperty({ enum: ['ACTIVE', 'DRAFT', 'ARCHIVED'] })
  @IsIn(['ACTIVE', 'DRAFT', 'ARCHIVED'])
  status!: 'ACTIVE' | 'DRAFT' | 'ARCHIVED';
}

@ApiTags('Module M01-Skill: AI Clarification Checklist & Partner Skills')
@Roles(...PRICE_EDITORS)
@Controller('api/v1')
export class SkillController {
  constructor(
    private readonly skillService: SkillService,
    private readonly quoteService: QuoteService,
  ) {}

  @Get('intake/batches/:batchId/clarifications')
  @ApiOperation({ summary: 'Lấy bảng câu hỏi Checklist các phần còn thiếu của đợt bảng giá' })
  async getClarifications(@Param('batchId') batchId: string) {
    return this.skillService.syncAndListClarifications(batchId);
  }

  @Get('intake/batches/:batchId/sheet-rules')
  @ApiOperation({ summary: 'Quy tắc tính giá theo từng sheet: đã chốt, còn câu nào, chờ đại lý, đang khóa' })
  getSheetRules(@Param('batchId') batchId: string) {
    return this.skillService.listSheetRules(batchId);
  }

  @Get('intake/batches/:batchId/qa-log')
  @ApiOperation({ summary: 'Xuất biên bản của đợt: máy/AI hỏi gì, trả lời gì, đã áp dụng gì và bảng giá Basic All-in cuối cùng (.md hoặc .json)' })
  @ApiQuery({ name: 'format', required: false, enum: ['md', 'json'] })
  async exportQaLog(@Param('batchId') batchId: string, @Query('format') format: string = 'md', @Res() res: Response) {
    const log = await this.skillService.qaLog(batchId);
    // Kết quả cuối lấy từ đúng bộ tính Basic All-in mà màn Trợ lý hiển thị, từng dịch vụ một
    // Đọc dữ liệu bảng một lần cho mọi dịch vụ (bảng 80+ dịch vụ đọc lại từng lần mất vài phút)
    const all = await this.quoteService.basicAllinAll(batchId);
    const fileRates = await this.skillService.fileRates(batchId);
    for (const allin of all) {
      const svc = allin.services.find((s) => s.service_code === allin.selected);
      if (!svc) continue;
      const rows = allin.rows.map((r) => {
        const inFile = r.cell ? fileRates.get(`${svc.sheet}|${r.cell}`) : undefined;
        return { ...r, file_note: fileNote(r.base, r.weight_label, inFile) };
      });
      log.final_prices.push({ ...svc, currency: allin.currency, fees_used: allin.fees_used, fees_pending: allin.fees_pending, rows });
    }
    const json = format.toLowerCase() === 'json';
    const name = `bien-ban-bang-gia_${log.batch_code.replace(/[^A-Z0-9_-]/gi, '_')}.${json ? 'json' : 'md'}`;
    res.setHeader('Content-Type', `${json ? 'application/json' : 'text/markdown'}; charset=utf-8`);
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
    res.send(json ? JSON.stringify(log, null, 2) : qaLogMarkdown(log));
  }

  @Post('intake/batches/:batchId/clarifications/answer-many')
  @ApiOperation({ summary: 'Trả lời nhiều câu một lần (xác nhận gợi ý, chép từ sheet giống)' })
  answerMany(@Param('batchId') batchId: string, @Body() body: AnswerManyDto) {
    return this.skillService.answerMany(batchId, body.answers, body.editor_name);
  }

  @Post('intake/batches/:batchId/clarifications/tax-preview')
  @ApiOperation({ summary: 'Tách một câu thành mức PPXD/VAT từng sheet (chỉ xem trước, không ghi)' })
  splitTaxSentence(@Param('batchId') batchId: string, @Body() body: TaxSentenceDto) {
    return this.skillService.splitTaxSentence(batchId, body.category, body.text);
  }

  @Post('intake/batches/:batchId/clarifications/:questionId/answer')
  @ApiOperation({ summary: 'Trả lời câu hỏi thiếu thông tin & tự động cập nhật dữ liệu Candidate' })
  async answerClarification(
    @Param('batchId') batchId: string,
    @Param('questionId') questionId: string,
    @Body() body: AnswerClarificationDto,
  ) {
    return this.skillService.answerClarification(batchId, questionId, body);
  }

  @Post('intake/batches/:batchId/clarifications/generate-skill')
  @ApiOperation({ summary: 'Đóng gói các câu trả lời & cấu trúc bảng giá thành 1 bộ PartnerSkill' })
  async generateSkill(
    @Param('batchId') batchId: string,
    @Body() body: GenerateSkillDto,
  ) {
    return this.skillService.generatePartnerSkillFromBatch(batchId, body.created_by || 'Ops Manager', body.activate === true);
  }

  @Get('skills')
  @ApiOperation({ summary: 'Danh sách các bộ Skill đại lý đã học' })
  @ApiQuery({ name: 'partner_id', required: false })
  async listSkills(@Query('partner_id') partnerId?: string) {
    return this.skillService.listSkills(partnerId);
  }

  @Get('skills/:skillId')
  @ApiOperation({ summary: 'Xem chi tiết 1 bộ Skill đại lý' })
  async getSkill(@Param('skillId') skillId: string) {
    return this.skillService.getSkill(skillId);
  }

  @Get('skills/:skillId/export')
  @ApiOperation({ summary: 'Xuất bộ Skill ra file Markdown (.md) hoặc JSON (.json) để kiểm tra' })
  @ApiQuery({ name: 'format', required: false, enum: ['md', 'json'] })
  async exportSkill(
    @Param('skillId') skillId: string,
    @Query('format') format: string = 'md',
    @Res() res: Response,
  ) {
    const skill = await this.skillService.getSkill(skillId);
    const fmt = format.toLowerCase() === 'json' ? 'json' : 'md';
    const safeName = skill.skill_code.replace(/[^A-Z0-9_-]/gi, '_');

    if (fmt === 'json') {
      const jsonPayload = {
        skill_code: skill.skill_code,
        version: skill.version,
        partner_id: skill.partner_id,
        partner_name: skill.partner_name,
        status: skill.status,
        sheet_signature: skill.sheet_signature,
        defaults: skill.defaults,
        sheet_overrides: skill.sheet_overrides,
        surcharge_templates: skill.surcharge_templates,
        qa_history: skill.qa_history,
        created_by: skill.created_by,
        created_at: skill.created_at,
      };
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}.json"`);
      res.send(JSON.stringify(jsonPayload, null, 2));
      return;
    }

    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.md"`);
    res.send(skill.skill_markdown);
  }

  @Patch('skills/:skillId')
  @ApiOperation({ summary: 'Cập nhật trạng thái ACTIVE / DRAFT / ARCHIVED cho bộ Skill' })
  async updateSkillStatus(
    @Param('skillId') skillId: string,
    @Body() body: UpdateSkillStatusDto,
  ) {
    return this.skillService.updateSkillStatus(skillId, body.status);
  }

  @Delete('skills/:skillId')
  @ApiOperation({ summary: 'Xóa bộ Skill đại lý' })
  async deleteSkill(@Param('skillId') skillId: string) {
    return this.skillService.deleteSkill(skillId);
  }
}
