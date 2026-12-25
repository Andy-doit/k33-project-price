import {
  Controller,
  Post,
  Get,
  Query,
  Param,
  UseInterceptors,
  UploadedFile,
  Req,
  Res,
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags, ApiOperation, ApiConsumes, ApiQuery } from '@nestjs/swagger';
import { IntakeService, decodeParserMeta } from './intake.service';
import { Request, Response } from 'express';
import { UploadJob, UploadQueueService } from './upload-queue.service';
import { RequiresCost, Roles, STAFF, PRICE_EDITORS } from '@modules/auth/roles';

/** Multer đọc tên file theo latin1; trình duyệt gửi UTF-8 nên tên tiếng Việt phải giải mã lại. */
export function uploadedName(raw: string): string {
  if ([...raw].some((c) => c.charCodeAt(0) > 255)) return raw;
  const decoded = Buffer.from(raw, 'latin1').toString('utf8');
  return decoded.includes('\uFFFD') ? raw : decoded;
}

const ALLOWED_UPLOAD_EXT = ['.xlsx', '.xls', '.csv', '.pdf', '.png', '.jpg', '.jpeg'];

/** Hệ điều hành chỉ cho tên file tới 255 ký tự; dài hơn chỉ có thể do gọi thẳng API */
export const MAX_UPLOAD_NAME = 255;

/** Chỉ nhận các đuôi file mà bộ đọc hỗ trợ; tên file chứa đường dẫn bị loại. */
export function assertUploadAllowed(filename: string): void {
  const base = filename.split(/[\\/]/).pop() ?? '';
  if ([...base].length > MAX_UPLOAD_NAME) {
    throw new BadRequestException(`Tên file quá dài (tối đa ${MAX_UPLOAD_NAME} ký tự). Đổi tên file ngắn hơn rồi nạp lại.`);
  }
  const ext = base.includes('.') ? base.slice(base.lastIndexOf('.')).toLowerCase() : '';
  if (!ALLOWED_UPLOAD_EXT.includes(ext)) {
    throw new BadRequestException('Chỉ nhận file .xlsx, .xls, .csv, .pdf, .png, .jpg, .jpeg.');
  }
}

/** Tên nhà cung cấp gửi kèm file: cùng giới hạn 120 ký tự như các ô tên khác (ô nhập trên trang giới hạn 60). */
export const MAX_PARTNER_PARAM = 120;
export function assertPartnerParam(partnerId?: string): void {
  if (partnerId && partnerId.trim().length > MAX_PARTNER_PARAM) {
    throw new BadRequestException(`Tên nhà cung cấp tối đa ${MAX_PARTNER_PARAM} ký tự.`);
  }
}

/** File chọn được nhưng không có nội dung (0 byte): nói rõ thay vì bảo "chọn file". */
export function emptyFileMessage(filename: string): string {
  const base = filename.split(/[\\/]/).pop() || 'file';
  return `File "${base}" rỗng (0 byte). Hãy mở file gốc, lưu lại rồi nạp lại.`;
}

const toJobView = (job: UploadJob) => ({
  id: job.id,
  filename: job.filename,
  file_sha256: job.fileSha256,
  status: job.status,
  created_at: job.createdAt,
  started_at: job.startedAt,
  finished_at: job.finishedAt,
  error: job.error,
  result: job.result,
});

@ApiTags('Module M01: Ingestion Pipeline & Ops Review Gate')
@Roles(...PRICE_EDITORS)
@Controller('api/v1/intake')
export class IntakeController {
  constructor(
    private intakeService: IntakeService,
    private uploadQueue: UploadQueueService,
  ) {}

  @Post('uploads')
  @ApiOperation({ summary: 'Xếp file bảng giá vào hàng đợi đọc nền' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 25 * 1024 * 1024 } }))
  queueUpload(
    @UploadedFile() file: Express.Multer.File,
    @Query('partner_id') partnerId?: string,
    @Query('model') model?: string,
  ) {
    if (!file) throw new BadRequestException('Vui lòng chọn file tải lên!');
    if (!file.buffer.length) throw new BadRequestException(emptyFileMessage(uploadedName(file.originalname)));
    assertUploadAllowed(uploadedName(file.originalname));
    assertPartnerParam(partnerId);
    return toJobView(
      this.uploadQueue.submit({
        buffer: file.buffer,
        filename: uploadedName(file.originalname),
        mimeType: file.mimetype,
        partnerId,
        model: model?.trim() || undefined,
      }),
    );
  }

  @Get('uploads')
  @ApiOperation({ summary: 'Tiến độ các file đang và vừa được đọc' })
  listUploads() {
    return this.uploadQueue.list().map(toJobView);
  }

  @Post('upload')
  @ApiOperation({ summary: 'Nạp file bảng giá RAW đa định dạng (Excel, CSV, PDF, Ảnh) & Bóc tách tự động' })
  @ApiConsumes('multipart/form-data', 'application/octet-stream')
  @ApiQuery({ name: 'partner_id', required: false })
  @ApiQuery({ name: 'filename', required: false })
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 25 * 1024 * 1024 },
    }),
  )
  async uploadFile(
    @UploadedFile() file: Express.Multer.File,
    @Req() req: Request,
    @Query('partner_id') partnerId?: string,
    @Query('filename') filenameParam?: string,
    @Query('model') model?: string,
  ) {
    let buffer: Buffer;
    let filename = filenameParam || 'uploaded_rates.xlsx';
    let mimeType = 'application/octet-stream';

    if (file) {
      buffer = file.buffer;
      filename = uploadedName(file.originalname);
      mimeType = file.mimetype;
    } else if (req.body && Buffer.isBuffer(req.body)) {
      buffer = req.body;
    } else {
      throw new BadRequestException('Vui lòng chọn hoặc truyền nội dung file tải lên!');
    }

    if (!buffer.length) throw new BadRequestException(emptyFileMessage(filename));
    assertUploadAllowed(filename);
    assertPartnerParam(partnerId);
    return this.intakeService.processUpload(buffer, filename, mimeType, partnerId, model?.trim() || undefined);
  }

  @Roles(...STAFF)
  @RequiresCost()
  @Get('batches')
  @ApiOperation({ summary: 'Lấy danh sách các đợt bóc tách Candidate Batches' })
  async listBatches() {
    const [batches, openCounts] = await Promise.all([this.intakeService.getBatches(), this.intakeService.openQuestionCounts()]);
    return batches.map((b) => {
      const parserMeta = decodeParserMeta(b.parserVersion);
      return {
        id: b.id,
        batch_code: b.batchCode,
        version_number: b.versionNumber,
        superseded_by_batch_id: b.supersededByBatchId,
        batch_status: b.batchStatus,
        saving: this.intakeService.isSaving(b.id),
        ingestion_mode: parserMeta.ingestionMode,
        ai_used: parserMeta.aiUsed,
        ai_status: parserMeta.aiStatus,
        ai_warning: parserMeta.aiWarning,
        applied_skill_code: parserMeta.appliedSkillCode ?? null,
        applied_skill_summary: parserMeta.appliedSkillSummary ?? null,
        effective_from: b.effectiveFrom,
        effective_to: b.effectiveTo,
        effective_note: parserMeta.effectiveNote ?? null,
        total_rows_extracted: b.totalRowsExtracted,
        valid_rows_count: b.validRowsCount,
        warning_rows_count: b.warningRowsCount,
        reviewed_by: b.reviewedBy,
        reviewed_at: b.reviewedAt,
        p0_handoff_id: b.p0HandoffId,
        partner_name: b.receipt?.partnerName,
        partner_id: b.receipt?.partnerId,
        source_filename: b.receipt?.sourceFilename,
        file_sha256: b.receipt?.fileSha256,
        received_at: b.receipt?.receivedAt,
        /** Câu bắt buộc còn mở (cùng cách đếm với màn hội thoại và cổng chặn duyệt) */
        open_question_count: openCounts.get(b.id) ?? 0,
      };
    });
  }

  @Post('batches/:batchId/reparse')
  @ApiOperation({ summary: 'Chạy bóc tách lại từ file gốc RAW (ví dụ sau khi vừa cấp AI API Key)' })
  async reparseBatch(@Param('batchId') batchId: string) {
    return this.intakeService.reparseBatch(batchId);
  }

  @Get('batches/:batchId/sheets')
  @ApiOperation({ summary: 'Lấy thống kê từng Sheet trong một đợt bóc tách' })
  async getBatchSheets(@Param('batchId') batchId: string) {
    return this.intakeService.getBatchSheets(batchId);
  }

  @Get('batches/:batchId/summary')
  @ApiOperation({ summary: 'Tổng hợp biến thể, phụ phí bắt buộc, checklist thành phần & bản đồ Zone của đợt bóc tách' })
  async getBatchSummary(@Param('batchId') batchId: string) {
    return this.intakeService.getBatchSummary(batchId);
  }

  @Get('batches/:batchId/diff')
  @ApiOperation({ summary: 'So sánh chênh lệch giá giữa đợt hiện tại và bản đang áp dụng trước đó' })
  async getBatchDiff(@Param('batchId') batchId: string) {
    return this.intakeService.getBatchDiff(batchId);
  }

  @Get('batches/:batchId/sheet-preview')
  @ApiOperation({ summary: 'Xem trước lưới ô Excel gốc xung quanh một tọa độ ô để đối chiếu' })
  async getSheetPreview(
    @Param('batchId') batchId: string,
    @Query('sheet') sheet = '',
    @Query('cell') cell = '',
    @Query('row') row = '0',
    @Query('col') col = '0',
  ) {
    return this.intakeService.getSheetPreview(
      batchId,
      sheet,
      cell,
      parseInt(row, 10) || 0,
      parseInt(col, 10) || 0,
    );
  }

  @Get('batches/:batchId/source-search')
  @ApiOperation({ summary: 'Tìm chữ hoặc xem từng dòng của file Excel gốc' })
  async searchSource(
    @Param('batchId') batchId: string,
    @Query('q') q = '',
    @Query('sheet') sheet = '',
    @Query('offset') offset = '0',
    @Query('limit') limit = '50',
    @Query('row') row = '0',
  ) {
    return this.intakeService.searchSource(batchId, {
      q: String(q).slice(0, 100),
      sheet: String(sheet),
      offset: parseInt(offset, 10) || 0,
      limit: parseInt(limit, 10) || 50,
      row: parseInt(row, 10) || 0,
    });
  }

  @Get('batches/:batchId/sheet-headers')
  @ApiOperation({ summary: 'Chữ tiêu đề gốc phía trên từng cột giá của một sheet' })
  async getSheetHeaders(@Param('batchId') batchId: string, @Query('sheet') sheet = '') {
    return this.intakeService.getSheetHeaders(batchId, sheet);
  }

  @Get('batches/:batchId/download')
  @ApiOperation({ summary: 'Tải lại file gốc bất biến (SHA-256) của đợt bảng giá' })
  async downloadSourceFile(@Param('batchId') batchId: string, @Res() res: Response) {
    const fileInfo = await this.intakeService.getBatchSourceFile(batchId);
    return res.download(fileInfo.storageUri, fileInfo.sourceFilename);
  }

  @Get('batches/:batchId/items')
  @ApiOperation({ summary: 'Lấy danh sách các dòng cước Candidate trong một đợt bóc tách' })
  async getBatchItems(
    @Param('batchId') batchId: string,
    @Query('status_filter') statusFilter = 'ALL',
    @Query('search') search = '',
    @Query('sheet_name') sheetName = '',
    @Query('limit') limit = '50',
    @Query('offset') offset = '0',
  ) {
    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200);
    const safeOffset = Math.max(parseInt(offset, 10) || 0, 0);
    return this.intakeService.getBatchItems(
      batchId,
      statusFilter,
      search,
      safeLimit,
      safeOffset,
      sheetName,
    );
  }
}
