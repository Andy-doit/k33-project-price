import { OPEN_REQUIRED_QUESTIONS } from '@domain/required-question';
import { batchStatusLabel } from '@domain/batch-status-label';
import { computeBaselineAllin } from '@domain/baseline-allin';
import { refreshWeightGapFindings } from '@domain/weight-gaps';
import { captureManualEdits, carryMessage, mergeSnapshots, replayManualEdits, type CarryResult, type ManualEditsSnapshot } from './manual-edits-carry';
import type { PreviousAnswer } from '@modules/skill/lib/clarification-answer';
import { originOf, serviceCodeWithOrigin, destZoneWithOrigin } from '@domain/origin';
import { parseViolationReasons } from '@domain/violation-reasons';
import { findingKey, findingQuestionKey, mustConfirm } from '@domain/finding-key';
import { detectPartnerFromCompanyLines, detectPartnerFromFilename, isSimilarPartnerCode, PARTNER_CATALOG, partnerKey, toPartnerCode } from '@domain/partner-code';
import { GuidanceService, UsedGuidance } from '@modules/guidance/guidance.service';
import { blocksApproval, isUnreviewedRule, UNREVIEWED_RULE_FILTERS, isConditionalNote } from '@domain/rule-review';
import { Prisma } from '@prisma/client';
import { Injectable, BadRequestException, ConflictException, NotFoundException, Optional, Inject } from '@nestjs/common';
import { CpuRunner, INLINE_CPU } from '@infrastructure/cpu-worker/cpu-tasks';
import { CpuWorkerService } from '@infrastructure/cpu-worker/cpu-worker.service';
import { searchSheets, type SourceSheet } from './source-workbook';
import { readCsvRecords } from '@modules/parser/strategies/csv-parser.strategy';
import { PrismaService } from '@infrastructure/prisma/prisma.service';
import { CrossSheetAuditQuestion, ExcelAiAnalysisOutcome, ExcelSheetAiInsight } from '@infrastructure/ai-gateway/ai-gateway.service';
import { FileParseOutput, IngestionMode, ParserDispatcher, StandardParsedItem } from '@modules/parser/parser.dispatcher';
import { isLetterhead } from '@modules/parser/strategies/excel/cells';
import { ExtractedSurchargeRule, WorkbookParseResult } from '@modules/parser/strategies/excel-parser.strategy';
import { ValidatorFinding } from '@modules/parser/validators/rate-table.validator';
import { SkillService } from '@modules/skill/skill.service';
import { DIFF_FIELDS, diffKey, loadBaseline, loadPriceChanges } from '@modules/candidate/price-change';
import { vnStamp } from '@domain/vn-date';
import { appendAiRun, estimateCostUsd, IMPORT_MODELS, listAiRuns, type AiRunRecord } from '@infrastructure/ai-gateway/ai-run';
import * as crypto from 'crypto';

function isWorkbook(buffer: Buffer): boolean {
  try {
    return new AdmZip(buffer).getEntry('xl/workbook.xml') !== null;
  } catch {
    return false;
  }
}

/** File bảng giá thật lớn nhất đang có giải nén ra ~31 MB; chừa rộng gấp hơn 10 lần */
export const MAX_UNZIPPED_BYTES = 400 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 10_000;

/**
 * Lỗi do chính file nén hỏng (adm-zip báo "ADM-ZIP: …", hoặc zlib dừng vì giải nén ra nhiều hơn
 * kích thước file tự khai): đây là lỗi của file, không phải của máy chủ, nên báo người dùng sửa file.
 */
export function isBrokenZipError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const code = (error as NodeJS.ErrnoException).code ?? '';
  return error.message.startsWith('ADM-ZIP:') || code === 'ERR_BUFFER_TOO_LARGE' || /^Z_(DATA|BUF)_ERROR$/.test(code);
}

/** Ảnh .png/.jpg/.jpeg phải là ảnh PNG, JPEG hoặc WebP thật; .pdf phải có dấu "%PDF-" ở đầu. Đúng thì trả null. */
export function documentKindProblem(filename: string, buffer: Buffer): string | null {
  const ext = (/\.([a-z0-9]+)$/i.exec(filename)?.[1] ?? '').toLowerCase();
  const isPng = buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isJpeg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  // Ảnh WebP lưu đuôi .jpg (ảnh tải từ ứng dụng chat) vẫn là ảnh; bộ đọc ảnh tự nhận đúng loại
  const isWebp = buffer.length >= 12 && buffer.subarray(0, 4).toString('latin1') === 'RIFF' && buffer.subarray(8, 12).toString('latin1') === 'WEBP';
  if (['png', 'jpg', 'jpeg'].includes(ext) && !isPng && !isJpeg && !isWebp) {
    return `File .${ext} này không phải ảnh thật (có thể đã đổi đuôi từ loại file khác). Hãy mở file gốc, lưu lại thành ảnh .png/.jpg rồi nạp lại; file Excel thì nạp thẳng file .xlsx.`;
  }
  // Theo chuẩn PDF, dấu mở đầu nằm trong 1.024 byte đầu
  if (ext === 'pdf' && !buffer.subarray(0, 1024).includes(Buffer.from('%PDF-'))) {
    return 'File .pdf này không phải PDF thật (có thể đã đổi đuôi từ loại file khác). Hãy xuất lại thành PDF rồi nạp lại.';
  }
  return null;
}

/** CSV là chữ UTF-8 (có hay không BOM): không phải UTF-16 (có BOM FF FE / FE FF hoặc byte 0), không có byte sai UTF-8 */
export function isUtf8Csv(buffer: Buffer): boolean {
  if (buffer.length >= 2 && ((buffer[0] === 0xff && buffer[1] === 0xfe) || (buffer[0] === 0xfe && buffer[1] === 0xff))) return false;
  return !buffer.includes(0) && isUtf8(buffer);
}

/**
 * Worker đọc file dừng vì file quá nặng: hết bộ nhớ cho phép (file giải nén ra quá nhiều dữ liệu)
 * hoặc đọc quá giờ. Đọc lại cũng dừng y như vậy, nên báo người dùng sửa file thay vì "nạp lại".
 */
export function heavyFileMessage(error: unknown): string | null {
  if (!(error instanceof Error)) return null;
  const code = (error as NodeJS.ErrnoException).code ?? '';
  if (code === 'ERR_WORKER_OUT_OF_MEMORY') {
    return 'File Excel quá nặng để đọc (giải nén ra quá nhiều dữ liệu nên máy đã dừng đọc). Hãy mở bằng Excel, xóa các sheet, ảnh, vùng trống không cần, lưu lại rồi nạp lại.';
  }
  if (code === 'CPU_TASK_TIMEOUT') {
    return `${error.message} Hãy mở bằng Excel, xóa các sheet, ảnh không cần, lưu lại rồi nạp lại.`;
  }
  return null;
}

/**
 * Excel là file nén: file nhỏ có thể giải nén ra hàng GB ("bom nén") làm bộ đọc hết bộ nhớ.
 * Cộng kích thước khai trong mục lục file nén, quá ngưỡng thì từ chối trước khi đọc.
 */
export function workbookTooLarge(buffer: Buffer): boolean {
  try {
    const entries = new AdmZip(buffer).getEntries();
    if (entries.length > MAX_ZIP_ENTRIES) return true;
    return entries.reduce((sum, e) => sum + e.header.size, 0) > MAX_UNZIPPED_BYTES;
  } catch {
    return false;
  }
}
import { isUtf8 } from 'buffer';
import * as fs from 'fs';
import * as path from 'path';
import AdmZip from 'adm-zip';
import { XMLParser } from 'fast-xml-parser';
import { randomUUID as uuidv4 } from 'crypto';

/** Đọc lúc chạy để test trỏ được sang thư mục tạm. */
export const storageDir = () => process.env.K33_STORAGE_DIR || path.resolve(__dirname, '..', '..', '..', '..', 'storage', 'raw');

export interface BatchParserMetadata {
  engine: string;
  ingestionMode: IngestionMode;
  aiUsed: boolean;
  aiStatus: string;
  aiWarning?: string | null;
  effectiveNote?: string | null;
  aiInsights?: ExcelSheetAiInsight[];
  aiAuditQuestions?: CrossSheetAuditQuestion[];
  /** Model người nạp đã chọn; "Đọc lại file" dùng đúng model này */
  modelChoice?: string;
  aiFailedSheets?: string[];
  /** Mỗi sheet AI được đọc bao nhiêu dòng (bản đọc trước khi có trường này: không có) */
  aiCoverage?: ExcelAiAnalysisOutcome['coverage'];
  validatorFindings?: ValidatorFinding[];
  fixedFxHints?: WorkbookParseResult['fixedFxHints'];
  unreadCells?: WorkbookParseResult['unreadCells'];
  hiddenSheets?: WorkbookParseResult['hiddenSheets'];
  globalVatPolicy?: WorkbookParseResult['globalVatPolicy'];
  appliedSkillId?: string | null;
  appliedSkillCode?: string | null;
  appliedSkillSummary?: string | null;
  /** Tài liệu hướng dẫn đã gửi cho AI trong lần đọc này */
  guidanceUsed?: UsedGuidance[];
  /** Phiên bản bộ đọc đã tạo ra kết quả này (xem READER_VERSION). */
  readerVersion?: number;
}

/** Tăng khi bộ đọc file có sửa lỗi ảnh hưởng kết quả; bản đọc bằng số cũ hơn sẽ được nhắc đọc lại. */
export const READER_VERSION = 5;

export function encodeParserMeta(meta: BatchParserMetadata): string {
  return JSON.stringify({ ...meta, readerVersion: READER_VERSION });
}

export function decodeParserMeta(raw: string | null | undefined): BatchParserMetadata {
  if (!raw) {
    return {
      engine: 'v2.1-nestjs-stream',
      ingestionMode: 'RULE_ONLY_NO_AI',
      aiUsed: false,
      aiStatus: 'LEGACY',
      aiWarning: null,
      effectiveNote: null,
      aiInsights: [],
      validatorFindings: [],
      fixedFxHints: [],
      globalVatPolicy: null,
    };
  }
  if (raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as Partial<BatchParserMetadata>;
      return {
        engine: parsed.engine || 'v2.2-nestjs-hybrid',
        ingestionMode: parsed.ingestionMode || 'RULE_ONLY_NO_AI',
        aiUsed: Boolean(parsed.aiUsed),
        aiStatus: parsed.aiStatus || 'UNKNOWN',
        aiWarning: parsed.aiWarning ?? null,
        effectiveNote: parsed.effectiveNote ?? null,
        aiInsights: Array.isArray(parsed.aiInsights) ? parsed.aiInsights : [],
        aiAuditQuestions: Array.isArray(parsed.aiAuditQuestions) ? parsed.aiAuditQuestions : [],
        aiFailedSheets: Array.isArray(parsed.aiFailedSheets) ? parsed.aiFailedSheets : [],
        aiCoverage: Array.isArray(parsed.aiCoverage) ? parsed.aiCoverage : undefined,
        modelChoice: typeof parsed.modelChoice === 'string' ? parsed.modelChoice : undefined,
        validatorFindings: Array.isArray(parsed.validatorFindings) ? parsed.validatorFindings : [],
        fixedFxHints: Array.isArray(parsed.fixedFxHints) ? parsed.fixedFxHints : [],
        unreadCells: Array.isArray(parsed.unreadCells) ? parsed.unreadCells : [],
        hiddenSheets: Array.isArray(parsed.hiddenSheets) ? parsed.hiddenSheets : [],
        globalVatPolicy: parsed.globalVatPolicy ?? null,
        appliedSkillId: parsed.appliedSkillId ?? null,
        appliedSkillCode: parsed.appliedSkillCode ?? null,
        appliedSkillSummary: parsed.appliedSkillSummary ?? null,
        guidanceUsed: Array.isArray(parsed.guidanceUsed) ? parsed.guidanceUsed : [],
        readerVersion: typeof parsed.readerVersion === 'number' ? parsed.readerVersion : 0,
      };
    } catch {
      // Fallback for legacy non-JSON parserVersion string
    }
  }
  return {
    engine: raw,
    ingestionMode: 'RULE_ONLY_NO_AI',
    aiUsed: false,
    aiStatus: 'LEGACY',
    aiWarning: null,
    effectiveNote: null,
    aiInsights: [],
    validatorFindings: [],
    fixedFxHints: [],
    globalVatPolicy: null,
  };
}

export { toPartnerCode };

/** Chữ trong các ô của file .xlsx (file nén nên không tìm được trên byte thô); file khác trả rỗng. */
function sharedTexts(fileBuffer: Buffer): string[] {
  try {
    const xml = new AdmZip(fileBuffer).readAsText('xl/sharedStrings.xml');
    return (xml.match(/<si>[\s\S]*?<\/si>/g) ?? []).map((si) =>
      (si.match(/<t(?:\s[^>]*)?>[^<]*<\/t>/g) ?? []).map((t) => t.replace(/<[^>]*>/g, '')).join('').replace(/&amp;/g, '&'),
    );
  } catch {
    return [];
  }
}

// File có danh sách ZIP vùng xa ghi hơn 50k dòng, SQLite cần hơn 30s
const WRITE_TX = { timeout: 180000, maxWait: 10000 };
// Ghi / xoá hàng loạt ngoài giao dịch chính: mỗi lệnh tối đa WRITE_CHUNK dòng (SQLite giới hạn số tham số),
// mỗi giao dịch tối đa SLICE_ROWS dòng: giữ khoá ghi dưới khoảng 1 giây mỗi lần, không tốn một lần ghi đĩa cho mỗi lệnh
const WRITE_CHUNK = 500;
const SLICE_ROWS = 5000;
// Nhường khoá giữa hai đợt: lệnh ghi đang chờ chỉ thử lại khoảng 100 ms một lần, hai giao dịch sát nhau thì nó không bao giờ chen vào được
const yieldWriteLock = () => new Promise((resolve) => setTimeout(resolve, 100));

@Injectable()
export class IntakeService {
  constructor(
    private prisma: PrismaService,
    private parserDispatcher: ParserDispatcher,
    private skillService: SkillService,
    private guidanceService: GuidanceService,
    /** Đọc Excel trên worker thread; test tự tạo service thì chạy thẳng */
    @Optional() @Inject(CpuWorkerService) private cpu: CpuRunner = INLINE_CPU,
  ) {}

  /** File đang đọc, theo mã băm: hai lần nạp cùng lúc dùng chung một lượt đọc. */
  private readonly inFlight = new Map<string, ReturnType<IntakeService['ingestFile']>>();

  public processUpload(...args: Parameters<IntakeService['ingestFile']>) {
    const key = crypto.createHash('sha256').update(args[0] ?? Buffer.alloc(0)).digest('hex');
    const running = this.inFlight.get(key);
    if (running) return running;
    const started = this.ingestFile(...args).finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, started);
    return started;
  }

  public async ingestFile(
    fileBuffer: Buffer,
    filename: string,
    mimeType: string,
    partnerIdParam?: string,
    /** Model người nạp file chọn; bỏ trống thì dùng cấu hình máy chủ. */
    model?: string,
  ) {
    if (!fileBuffer || fileBuffer.length === 0) {
      throw new BadRequestException('Nội dung file rỗng!');
    }

    // File .xls cũ (hoặc Excel đặt mật khẩu) bắt đầu bằng D0 CF 11 E0: bộ đọc không mở được
    if (fileBuffer.length >= 4 && fileBuffer.readUInt32BE(0) === 0xd0cf11e0) {
      throw new BadRequestException(
        'Chưa đọc được file Excel kiểu cũ (.xls) hoặc file đặt mật khẩu. Hãy mở bằng Excel, bỏ mật khẩu và lưu lại thành .xlsx.',
      );
    }

    // Ảnh / PDF: kiểm chữ ký đầu file như với Excel. File đổi đuôi (chữ, file Excel đổi thành .png) không được giữ
    // chờ AI: bật AI lên sẽ gửi nhầm nội dung ra ngoài và tốn tiền mà không ra giá nào
    const kind = documentKindProblem(filename, fileBuffer);
    if (kind) throw new BadRequestException(kind);

    // CSV đọc theo UTF-8: Excel "CSV (Comma delimited)" ghi theo bảng mã của máy, giá vẫn đọc được nhưng
    // tên vùng / dịch vụ có dấu thành "�" mà không ai biết. Không đoán bảng mã, báo người dùng lưu lại.
    if (/\.csv$/i.test(filename) && !isUtf8Csv(fileBuffer)) {
      throw new BadRequestException(
        'File CSV không lưu dạng UTF-8 nên chữ có dấu (tên vùng, dịch vụ) sẽ bị lỗi. Hãy mở bằng Excel, chọn Lưu thành "CSV UTF-8 (Comma delimited)" rồi nạp lại.',
      );
    }

    // Excel thật là file nén có xl/workbook.xml; hỏng hoặc đổi đuôi thì báo ngay, không tạo đợt 0 dòng
    if (/\.xlsx?$/i.test(filename) && !isWorkbook(fileBuffer)) {
      throw new BadRequestException(
        'File Excel bị hỏng hoặc không phải Excel. Hãy mở bằng Excel, lưu lại thành .xlsx rồi nạp lại.',
      );
    }
    if (/\.xlsx?$/i.test(filename) && workbookTooLarge(fileBuffer)) {
      throw new BadRequestException(
        'File Excel quá lớn sau khi giải nén (vượt 400 MB). Hãy xóa các sheet, ảnh không cần rồi lưu lại và nạp lại.',
      );
    }

    // 1. Calculate SHA-256 for Idempotency
    const fileSha256 = crypto.createHash('sha256').update(fileBuffer).digest('hex');
    const fileSizeBytes = fileBuffer.length;

    // 2. Partner resolution: explicit parameter -> filename -> content signature
    const partnerCatalog = PARTNER_CATALOG;

    // Nhà cung cấp mới: tên người dùng nhập được chuẩn hóa thành mã riêng
    const requested = partnerIdParam && partnerIdParam !== 'AUTO' ? partnerIdParam.trim() : '';
    const requestedCode = toPartnerCode(requested);
    // Tên gõ tay không ra được mã (toàn chữ Hán, ký hiệu...): hỏi lại, không đoán nhà cung cấp từ tên file
    if (requested && !requestedCode) {
      throw new BadRequestException(
        `Tên nhà cung cấp "${requested}" cần có ít nhất một chữ cái hoặc chữ số (A–Z, 0–9) để tạo mã. Hãy thêm tên viết bằng chữ Latin, ví dụ tên giao dịch tiếng Anh.`,
      );
    }
    let detectedPid = requestedCode || 'GENERIC';
    let detectedPname = partnerCatalog[detectedPid] || requested || 'ĐỐI TÁC VẬN CHUYỂN';

    // Chọn lại nhà cung cấp đã thêm trước đó: giữ tên hiển thị đã đặt, không lấy mã làm tên
    if (requestedCode && !partnerCatalog[requestedCode]) {
      const earlier = await this.prisma.sourceReceipt.findFirst({
        where: { partnerId: requestedCode },
        orderBy: { receivedAt: 'asc' },
        select: { partnerName: true },
      });
      // Mã cắt còn 32 ký tự: hai tên dài chỉ giống phần đầu ra cùng mã. Gửi đúng mã (chọn từ danh sách) hoặc
      // cùng tên đầy đủ thì là nhà cung cấp đó; tên khác thì hỏi lại, không gộp bảng giá của hai đơn vị.
      if (earlier && partnerKey(requested) !== requestedCode && partnerKey(requested) !== partnerKey(earlier.partnerName)) {
        throw new BadRequestException(
          `"${requested}" trùng mã với nhà cung cấp đã có (${earlier.partnerName}) vì phần đầu tên giống nhau. ` +
            'Nếu là cùng đơn vị, hãy chọn nhà cung cấp đó trong danh sách; nếu là đơn vị khác, hãy đặt tên ngắn hơn và khác ngay từ đầu.',
        );
      }
      if (earlier) detectedPname = earlier.partnerName;
    }

    if (detectedPid === 'GENERIC') {
      const fromName = detectPartnerFromFilename(filename) ?? detectPartnerFromCompanyLines(sharedTexts(fileBuffer));
      if (fromName) {
        detectedPid = fromName;
      } else {
        // Fallback: inspect raw file text/XML for known partner signatures (even when renamed)
        const snippet = fileBuffer.toString('utf8', 0, Math.min(fileBuffer.length, 200000)).toUpperCase();
        if (snippet.includes('LOGASIA')) detectedPid = 'LOGASIA';
        else if (snippet.includes('SAIGON POSTEL') || snippet.includes('SGLOBAL')) detectedPid = 'SPT';
        else if (snippet.includes('NAM ĐẾ') || snippet.includes('NAM DE')) detectedPid = 'NAM_DE';
        else if (snippet.includes('KANGO')) detectedPid = 'KANGO';
        else if (snippet.includes('MKLOG')) detectedPid = 'MKLOG';
      }
      detectedPname = partnerCatalog[detectedPid] || 'ĐỐI TÁC VẬN CHUYỂN';
    }

    // 3. Check existing receipt
    const existingReceipt = await this.prisma.sourceReceipt.findFirst({
      where: { fileSha256 },
      include: { batches: true },
    });

    if (!existingReceipt && requestedCode && !partnerCatalog[requestedCode]) {
      const known = await this.prisma.sourceReceipt.findMany({
        distinct: ['partnerId'],
        select: { partnerId: true, partnerName: true },
      });
      const codes = [...Object.keys(partnerCatalog), ...known.map((k) => k.partnerId)];
      const similar = codes.includes(requestedCode) ? undefined : codes.find((c) => isSimilarPartnerCode(c, requestedCode));
      if (similar) {
        // Tên như trong danh sách chọn nhà cung cấp, không phải mã
        const shown = partnerCatalog[similar] || known.find((k) => k.partnerId === similar)?.partnerName || similar;
        throw new BadRequestException(
          `"${requested}" gần giống nhà cung cấp đã có (${shown}). Hãy chọn nhà cung cấp đó, hoặc đặt tên khác hẳn nếu đúng là đơn vị mới.`,
        );
      }
    }

    // Không gộp các đại lý lạ vào một mã chung: kích hoạt bảng sau sẽ thay thế bảng của đại lý khác
    if (!existingReceipt && detectedPid === 'GENERIC') {
      throw new BadRequestException(
        'Không nhận ra nhà cung cấp từ file. Hãy chọn nhà cung cấp, hoặc chọn "Nhà cung cấp mới" và nhập tên.',
      );
    }

    const now = new Date();
    const saveDir = path.join(
      storageDir(),
      String(now.getFullYear()),
      String(now.getMonth() + 1).padStart(2, '0'),
    );
    if (!fs.existsSync(saveDir)) {
      fs.mkdirSync(saveDir, { recursive: true });
    }
    const storagePath = path.join(saveDir, `${fileSha256}.${filename.split('.').pop() || 'bin'}`);

    let receiptId = '';
    let receiptCode = '';
    let isDuplicate = false;

    // File trùng mà người nạp chọn nhà cung cấp khác: vẫn dùng phiếu cũ (cùng file = cùng nhà cung cấp), báo một dòng
    let partnerIgnored: { requested: string; kept: string } | null = null;
    if (existingReceipt) {
      if (requestedCode && requestedCode !== existingReceipt.partnerId) {
        partnerIgnored = { requested: detectedPname, kept: existingReceipt.partnerName };
      }
      isDuplicate = true;
      receiptId = existingReceipt.id;
      receiptCode = existingReceipt.receiptCode;
      detectedPid = existingReceipt.partnerId;
      detectedPname = existingReceipt.partnerName;
      if (!fs.existsSync(storagePath)) {
        fs.writeFileSync(storagePath, fileBuffer);
      }
    } else {
      receiptId = uuidv4();
      receiptCode = `RCP-${detectedPid}-${vnStamp(now)}`;

      // Save immutable raw file
      fs.writeFileSync(storagePath, fileBuffer);

      await this.prisma.sourceReceipt.create({
        data: {
          id: receiptId,
          receiptCode,
          partnerId: detectedPid,
          partnerName: detectedPname,
          channel: 'PORTAL_UPLOAD',
          receivedAt: now.toISOString().replace('T', ' ').slice(0, 19),
          // Cột chuỗi: mặc định trong schema ghi nguyên chữ "CURRENT_TIMESTAMP", nên ghi giờ thật ở đây
          createdAt: now.toISOString().replace('T', ' ').slice(0, 19),
          sourceFilename: filename,
          fileSha256,
          fileSizeBytes,
          intakeStatus: 'VALIDATED',
          notes: 'File tiếp nhận qua Web Console (NestJS Backend)',
        },
      });

      await this.prisma.rawArtifact.create({
        data: {
          id: uuidv4(),
          receiptId,
          storageUri: storagePath,
          mimeType,
          createdAt: now.toISOString().replace('T', ' ').slice(0, 19),
          totalSheets: 0,
          sheetCatalogJson: '[]',
          isImmutable: 1,
        },
      });
    }

    // 4. Check if batch already exists for this receipt
    let batch = await this.prisma.candidateBatch.findFirst({
      where: { receiptId },
    });

    // INGESTING: lần nạp trước bị đứt trước khi xong, đọc lại từ file gốc
    if (batch && ['AI_UNAVAILABLE', 'INGESTING'].includes(batch.batchStatus || '')) {
      return this.reparseBatch(batch.id, true, model);
    }

    // Bảng của file này đã được thay bằng bản chỉnh sửa (v2, v3...): mở bản mới nhất của đúng file đó, không mở bản cũ đã thay
    if (batch && batch.batchStatus === 'SUPERSEDED' && existingReceipt) {
      const newest = await this.prisma.candidateBatch.findFirst({
        where: { receipt: { partnerId: existingReceipt.partnerId, sourceFilename: existingReceipt.sourceFilename } },
        orderBy: { versionNumber: 'desc' },
      });
      if (newest) batch = newest;
    }

    // Có phiếu mà chưa có bảng: lần nạp trước đứt trước khi tạo bảng, lần này mới là lần đọc xong đầu tiên
    if (!batch) isDuplicate = false;

    let totalRows = 0;
    let validRows = 0;
    let warningRows = 0;
    let parserMeta: BatchParserMetadata;
    let aiRun: AiRunRecord | null = null;

    if (batch) {
      // File đã đọc rồi: chọn model KHÁC là chạy thử để so sánh, không ghi gì vào bảng giá.
      // Cùng model đã đọc thì kết quả có sẵn: trả ngay, không tốn thêm tiền và thời gian gọi AI.
      const readBy = decodeParserMeta(batch.parserVersion).modelChoice;
      if (model && model !== readBy) {
        const guidance = await this.guidanceService.resolveForPartner(detectedPid);
        aiRun = (
          await this.readFile(model, { fileBuffer, filename, mimeType, fileSha256, partnerName: detectedPname, partnerId: detectedPid, guidance: guidance.text, applied: false })
        ).aiRun;
      }
      totalRows = batch.totalRowsExtracted || 0;
      validRows = batch.validRowsCount || 0;
      warningRows = batch.warningRowsCount || 0;
      parserMeta = decodeParserMeta(batch.parserVersion);
    } else {
      // 5. Parse items + surcharges + sheet catalog using ParserDispatcher
      const guidance = await this.guidanceService.resolveForPartner(detectedPid);
      const read = await this.readFile(model, { fileBuffer, filename, mimeType, fileSha256, partnerName: detectedPname, partnerId: detectedPid, guidance: guidance.text, applied: true });
      const parseOutput = read.parseOutput;
      aiRun = read.aiRun;
      const activeSkill = await this.skillService.findActiveSkillForPartner(detectedPid);
      const skillApply = activeSkill
        ? await this.skillService.applySkillToParsedData(activeSkill.id, parseOutput)
        : null;

      parserMeta = {
        engine: 'v2.4-p0-validated',
        modelChoice: model,
        ingestionMode: parseOutput.ingestionMode,
        aiUsed: parseOutput.aiUsed,
        aiStatus: parseOutput.aiStatus,
        aiWarning: parseOutput.aiWarning ?? null,
        effectiveNote: parseOutput.effectiveNote ?? null,
        aiInsights: parseOutput.aiInsights ?? [],
        aiAuditQuestions: parseOutput.aiAuditQuestions ?? [],
        aiFailedSheets: parseOutput.aiFailedSheets ?? [],
      aiCoverage: parseOutput.aiCoverage ?? [],
        validatorFindings: parseOutput.validatorFindings ?? [],
        fixedFxHints: parseOutput.fixedFxHints ?? [],
        unreadCells: parseOutput.unreadCells ?? [],
        hiddenSheets: parseOutput.hiddenSheets ?? [],
        globalVatPolicy: parseOutput.globalVatPolicy ?? null,
        guidanceUsed: parseOutput.ingestionMode === 'HYBRID_EXCEL_AI' ? guidance.used : [],
        appliedSkillId: skillApply?.skillId ?? null,
        appliedSkillCode: skillApply?.skillCode ?? null,
        appliedSkillSummary: skillApply?.summaryVi ?? null,
      };

      const batchId = uuidv4();
      const finalStatus =
        parseOutput.ingestionMode === 'AI_UNAVAILABLE' && parseOutput.items.length === 0
          ? 'AI_UNAVAILABLE'
          : 'PENDING_REVIEW';
      const built = this.buildCandidateRows(parseOutput.items, batchId, detectedPid, filename);
      validRows = built.validRows;
      warningRows = built.warningRows;
      totalRows = built.candidateRows.length;

      // Không có dòng giá nào thì bảng giá không bao giờ duyệt được: báo ngay, không tạo bảng rỗng
      // nằm mãi ở "Chờ duyệt". File gốc vẫn được lưu; nạp lại cùng file sẽ đọc lại từ đầu.
      if (totalRows === 0 && finalStatus !== 'AI_UNAVAILABLE') {
        const unread = parseOutput.unreadCells?.length ?? 0;
        throw new BadRequestException(
          `Không đọc được dòng giá nào trong file "${filename}"${unread ? ` (có ${unread} ô chưa đọc được)` : ''}. ` +
            'Không tạo bảng giá. Hãy kiểm tra file có đúng là bảng giá không, hoặc chọn model AI khác rồi nạp lại.',
        );
      }

      // Dựng dòng phụ phí trước khi tạo bảng: lỗi ở bước này không để lại bảng nạp dở
      const surchargeRows = this.buildSurchargeRows(parseOutput.surcharges, receiptId, detectedPid, filename);
      // Từ lúc có bảng tới khi ghi xong, bảng hiện "nạp dở" (INGESTING) kèm nút đọc lại: đọc lại lúc này sẽ ghi chồng
      this.ingesting.add(batchId);
      try {
        await this.prisma.$transaction(async (tx) => {
          const latest = await tx.candidateBatch.findFirst({
            where: { receipt: { partnerId: detectedPid } },
            orderBy: { versionNumber: 'desc' },
          });
          const versionNumber = (latest?.versionNumber || 0) + 1;
          await tx.candidateBatch.create({
            data: {
              id: batchId,
              receiptId,
              batchCode: `BAT-${detectedPid}-V${versionNumber}-${vnStamp(now).slice(0, 12)}`,
              versionNumber,
              parserVersion: encodeParserMeta(parserMeta),
              batchStatus: 'INGESTING',
              // Danh sách bảng sắp theo giờ tạo (mới trước); giờ đọc xong file
              createdAt: new Date().toISOString().replace('T', ' ').slice(0, 19),
              effectiveFrom: parseOutput.effectiveFromHint ?? null,
              totalRowsExtracted: totalRows,
              validRowsCount: validRows,
              warningRowsCount: warningRows,
            },
          });
          await this.writeParsed(tx, parseOutput, built.candidateRows, receiptId, detectedPid);
        }, WRITE_TX);

        await this.writeSurcharges(receiptId, surchargeRows);
        await this.writeSheetRows(fileBuffer, filename, receiptId);
        batch = await this.finishIngest(batchId, finalStatus, skillApply);
      } finally {
        this.ingesting.delete(batchId);
      }
    }

    const message = this.buildUploadMessage({
      filename,
      isDuplicate,
      totalRows,
      parserMeta,
    });

    return {
      status: parserMeta.ingestionMode === 'AI_UNAVAILABLE' ? 'AI_UNAVAILABLE' : 'SUCCESS',
      isDuplicate,
      partnerIgnored,
      receiptId,
      receiptCode,
      batchId: batch.id,
      batchCode: batch.batchCode,
      batchStatus: batch.batchStatus,
      ingestionMode: parserMeta.ingestionMode,
      aiUsed: parserMeta.aiUsed,
      aiStatus: parserMeta.aiStatus,
      aiWarning: parserMeta.aiWarning ?? null,
      totalRows,
      validRows,
      warningRows,
      fileSha256,
      fileSizeBytes,
      partnerId: detectedPid,
      partnerName: detectedPname,
      filename,
      message,
      aiRun,
      aiRuns: listAiRuns(fileSha256),
    };
  }

  /** Đọc file một lần, đo token/chi phí/thời gian và ghi vào sổ các lần chạy. */
  private async readFile(
    model: string | undefined,
    input: {
      fileBuffer: Buffer;
      filename: string;
      mimeType: string;
      fileSha256: string;
      partnerName: string;
      partnerId: string;
      guidance: string;
      applied: boolean;
    },
  ) {
    const { result: parseOutput, usage } = await this.parserDispatcher
      .trackRun(model, () =>
        this.parserDispatcher.parseFileWithMetadata(
          input.fileBuffer,
          input.filename,
          input.mimeType,
          input.partnerName,
          input.partnerId,
          input.guidance,
        ),
      )
      .catch((error: unknown) => {
        if (isBrokenZipError(error)) {
          throw new BadRequestException(
            'File Excel bị hỏng (nén lỗi, không giải nén được). Hãy mở bằng Excel, lưu lại thành .xlsx rồi nạp lại.',
          );
        }
        const heavy = heavyFileMessage(error);
        if (heavy) throw new BadRequestException(heavy);
        throw error;
      });
    if (usage.calls === 0) return { parseOutput, aiRun: null };
    const findings = parseOutput.validatorFindings ?? [];
    const aiRun: AiRunRecord = {
      ...usage,
      at: new Date().toISOString().replace('T', ' ').slice(0, 19),
      filename: input.filename,
      fileSha256: input.fileSha256,
      applied: input.applied,
      costUsd: estimateCostUsd(usage),
      status: parseOutput.aiStatus,
      sheetsRead: parseOutput.aiInsights?.length ?? 0,
      sheetsFailed: parseOutput.aiFailedSheets?.length ?? 0,
      aiRules: (parseOutput.aiInsights ?? []).reduce((sum, i) => sum + (i.extracted_rules?.length ?? 0), 0),
      totalRows: parseOutput.items.length,
      blockerFindings: findings.filter((f) => f.severity === 'BLOCKER').length,
      otherFindings: findings.filter((f) => f.severity !== 'BLOCKER').length,
    };
    appendAiRun(aiRun);
    return { parseOutput, aiRun };
  }

  private buildSurchargeRows(
    surcharges: ExtractedSurchargeRule[],
    receiptId: string,
    partnerId: string,
    sourceFilename: string,
  ) {
    return surcharges.map((s) => {
      const ruleStatus =
        s.carriedDecision?.ruleStatus ||
        s.ruleStatusOverride ||
        (s.ruleCategory === 'UNSUPPORTED_RULE' ? 'NEED_REVIEW' : 'PENDING_REVIEW');
      return {
        id: uuidv4(),
        receiptId,
        partnerId,
        serviceCode: s.serviceCode ? serviceCodeWithOrigin(s.serviceCode, partnerId, originOf(sourceFilename)) : null,
        ruleCategory: s.ruleCategory,
        chargeScope:
          s.ruleCategory === 'UNSUPPORTED_RULE' && isConditionalNote(`${s.commodityNameVi ?? ''} ${s.notes ?? ''}`)
            ? 'SHIPMENT_CONDITIONAL'
            : s.chargeScope || 'SHIPMENT_CONDITIONAL',
        targetRegion: s.targetRegion,
        commodityCode: s.commodityCode || null,
        commodityNameVi: s.commodityNameVi || null,
        surchargeAmount: s.surchargeAmount,
        surchargeUnit: s.surchargeUnit,
        currency: s.currency || 'VND',
        minSurchargeAmount: s.minSurchargeAmount ?? null,
        tiersJson: s.tiersJson || null,
        ruleStatus,
        verifiedBy: s.carriedDecision?.verifiedBy ?? null,
        verifiedAt: s.carriedDecision ? new Date().toISOString() : null,
        zipcodePattern: s.zipcodePattern || null,
        zoneType: s.zoneType || null,
        sourceSheetName: s.sourceSheetName,
        sourceRowIndex: s.sourceRowIndex,
        notes: s.notes || null,
      };
    });
  }

  private buildCandidateRows(
    parsedItems: StandardParsedItem[],
    batchId: string,
    partnerId: string,
    sourceFilename: string,
  ) {
    const origin = originOf(sourceFilename);
    let validRows = 0;
    let warningRows = 0;
    const candidateRows = parsedItems.map((item, idx) => {
      const reasons: string[] = [];
      if (item.fuelStatus === 'UNKNOWN') reasons.push('UNKNOWN_FUEL_SURCHARGE');
      const effectiveVatStatus = item.vatStatus || 'UNKNOWN';
      if (effectiveVatStatus === 'UNKNOWN') reasons.push('UNKNOWN_VAT');
      if (item.currency === 'UNKNOWN') reasons.push('MISSING_CURRENCY');
      if (item.priceFloor && item.priceFloor > item.baseRate) {
        reasons.push(`PRICE_DROP_FLOOR_${item.priceFloor}`);
      }
      const isWarn = reasons.length > 0;
      if (isWarn) warningRows++;
      else validRows++;

      return {
        id: uuidv4(),
        batchId,
        rowSequence: idx + 1,
        partnerId,
        carrierCode: item.carrierCode || 'SPECIAL_LINE',
        serviceCode: serviceCodeWithOrigin(item.serviceCode, partnerId, origin),
        serviceName: item.serviceName,
        serviceType: 'FLAT',
        regionCode: item.regionCode,
        destZone: destZoneWithOrigin(item.destZone, origin),
        weightFrom: item.weightFrom,
        weightTo: item.weightTo,
        weightStep: item.weightStep ?? 0.5,
        minBillableWeight: item.minBillableWeight ?? null,
        rateUnit: item.rateUnit || 'PER_SHIPMENT',
        currency: item.currency || 'VND',
        baseRate: item.baseRate,
        fuelStatus: item.fuelStatus,
        fuelRatePercent: item.fuelStatus === 'EXCL' ? (item.fuelRatePercent ?? null) : item.fuelStatus === 'INCLUDED' ? 0 : null,
        vatStatus: effectiveVatStatus,
        vatRatePercent: effectiveVatStatus === 'EXCL' ? (item.vatRatePercent ?? null) : null,
        dimDivisor: item.dimDivisor ?? 5000,
        baselineAllinRate: computeBaselineAllin(item.baseRate, item.fuelStatus, item.fuelRatePercent, item.currency || 'VND'),
        sourceSheetIndex: item.sourceSheetIndex ?? 0,
        sourceSheetName: item.sourceSheetOrPage || 'Sheet 1',
        sourceCellAddress: item.sourceCellAddress || 'A1',
        sourceRowIndex: item.sourceRowIndex || 1,
        sourceColIndex: item.sourceColIndex || 1,
        rawTextValue: item.rawTextValue,
        footnoteText: item.footnoteText || null,
        ruleCheckStatus: isWarn ? 'WARNING' : 'VALID',
        ruleViolationReasons: JSON.stringify(reasons),
        provenanceType: item.provenanceType,
        sourceBoundingBox: item.sourceBoundingBox || null,
      };
    });
    return { candidateRows, validRows, warningRows };
  }

  private buildUploadMessage(input: {
    filename: string;
    isDuplicate: boolean;
    totalRows: number;
    parserMeta: BatchParserMetadata;
  }): string {
    const { filename, isDuplicate, totalRows, parserMeta } = input;
    if (parserMeta.ingestionMode === 'AI_UNAVAILABLE' && totalRows === 0) {
      return `Đã lưu file gốc '${filename}', nhưng thiếu AI hoặc AI lỗi nên chưa bóc được bảng cước (0 dòng giả). Hãy cấp AI Key và bấm "Cho AI đọc lại".`;
    }
    if (isDuplicate) {
      return `File '${filename}' đã có sẵn trong hệ thống (${totalRows} dòng cước).`;
    }
    if (parserMeta.ingestionMode === 'HYBRID_EXCEL_AI') {
      const sheetsChecked = parserMeta.aiInsights?.length || 0;
      const missedCount = parserMeta.aiInsights?.filter((x) => Boolean(x.missed_table_alert)).length || 0;
      return `File '${filename}' đã bóc ${totalRows} dòng cước (Code chuẩn) & AI đã rà xong ghi chú/cấu trúc ${sheetsChecked} sheet${
        missedCount > 0 ? ` (cảnh báo ${missedCount} sheet đặc thù cần chú ý!)` : ''
      }.`;
    }
    if (parserMeta.ingestionMode === 'RULE_ONLY_NO_AI' && parserMeta.aiStatus === 'MISSING_KEY') {
      return `File '${filename}' đã được hệ thống tự bóc bằng Quy tắc (${totalRows} dòng) do chưa có AI API Key — vui lòng kiểm tra lại ghi chú.`;
    }
    if (parserMeta.aiStatus === 'CSV_RULE_ONLY') {
      return `File '${filename}' đã bóc ${totalRows} dòng cước bằng Quy tắc. File CSV chỉ có bảng số, không có ghi chú để AI rà; các câu hỏi bắt buộc vẫn đầy đủ.`;
    }
    if (parserMeta.ingestionMode === 'RULE_ONLY_NO_AI' && parserMeta.aiStatus !== 'SUCCESS') {
      return `File '${filename}' đã bóc ${totalRows} dòng cước bằng Quy tắc. AI chưa rà được file này (${parserMeta.aiStatus}) — các câu hỏi bắt buộc vẫn đầy đủ, có thể bấm "Đọc lại file" sau để AI rà thêm.`;
    }
    return `File '${filename}' đã được tiếp nhận và bóc tách thành công ${totalRows} dòng cước candidate!`;
  }

  /** Đường ghi duy nhất cho nạp mới và đọc lại; luôn chạy trong giao dịch. */
  private async writeParsed(
    tx: Prisma.TransactionClient,
    parseOutput: FileParseOutput,
    candidateRows: ReturnType<IntakeService['buildCandidateRows']>['candidateRows'],
    receiptId: string,
    partnerId: string,
  ) {
    // Chia lô vì SQLite giới hạn số tham số mỗi câu lệnh
    const CHUNK_SIZE = 500;
    // Mặc định trong schema là chuỗi "CURRENT_TIMESTAMP" (cột String), nên phải tự ghi giờ tạo
    const createdAt = new Date().toISOString().replace('T', ' ').slice(0, 19);
    for (let i = 0; i < candidateRows.length; i += CHUNK_SIZE) {
      await tx.candidateItem.createMany({ data: candidateRows.slice(i, i + CHUNK_SIZE).map((row) => ({ ...row, createdAt })) });
    }

    const zoneRows = (parseOutput.countryZones ?? []).map((cz) => ({
      id: uuidv4(),
      receiptId,
      partnerId,
      carrierCode: cz.carrierCode,
      serviceName: cz.serviceName || null,
      countryName: cz.countryName,
      countryCode: cz.countryCode || null,
      zoneCode: cz.zoneCode,
      sourceSheetName: cz.sourceSheetName,
      sourceRowIndex: cz.sourceRowIndex,
      createdAt,
    }));
    for (let i = 0; i < zoneRows.length; i += CHUNK_SIZE) {
      await tx.countryZoneMapping.createMany({ data: zoneRows.slice(i, i + CHUNK_SIZE) });
    }

    if (parseOutput.sheetCatalog.length > 0) {
      await tx.rawArtifact.updateMany({
        where: { receiptId },
        data: {
          totalSheets: parseOutput.sheetCatalog.length,
          sheetCatalogJson: JSON.stringify(parseOutput.sheetCatalog),
        },
      });
    }
  }

  /**
   * Phụ phí ghi sau giao dịch chính, từng đợt ngắn: file có danh sách mã ZIP (hơn 100.000 dòng) ghi một lần
   * giữ khoá ghi gần 20 giây, mọi lệnh ghi khác (đăng nhập, trả lời câu hỏi) phải chờ rồi nhận "đang bận".
   * Bảng còn INGESTING (không duyệt, không kích hoạt được) nên lỗi giữa chừng thì đọc lại sẽ xoá và ghi lại từ đầu.
   */
  private async writeSurcharges(receiptId: string, rows: ReturnType<IntakeService['buildSurchargeRows']>) {
    // Phụ phí của lần đọc trước (đọc lại, hoặc lần nạp bị đứt giữa chừng): xoá từng đợt (một lệnh theo chỉ mục receipt_id mỗi đợt)
    while ((await this.prisma.$executeRaw`DELETE FROM surcharge_rules WHERE rowid IN (SELECT rowid FROM surcharge_rules WHERE receipt_id = ${receiptId} LIMIT ${SLICE_ROWS})`) > 0) {
      await yieldWriteLock();
    }
    const createdAt = new Date().toISOString().replace('T', ' ').slice(0, 19);
    for (let i = 0; i < rows.length; i += SLICE_ROWS) {
      const slice = rows.slice(i, i + SLICE_ROWS);
      await this.prisma.$transaction(async (tx) => {
        for (let j = 0; j < slice.length; j += WRITE_CHUNK) {
          await tx.surchargeRule.createMany({ data: slice.slice(j, j + WRITE_CHUNK).map((row) => ({ ...row, createdAt })) });
        }
      }, WRITE_TX);
      await yieldWriteLock();
    }
  }

  /** Như phụ phí: từng đợt ngắn, không giữ khoá suốt lúc ghi; bảng còn INGESTING nên lỗi giữa chừng thì đọc lại sẽ ghi lại từ đầu. */
  private async writeSheetRows(fileBuffer: Buffer, filename: string, receiptId: string) {
    if (path.extname(filename).toLowerCase() !== '.xlsx') return;
    const rows = await (this.cpu ?? INLINE_CPU).run('rowRecords', fileBuffer, receiptId);
    const CHUNK_SIZE = 2000;
    while ((await this.prisma.$executeRaw`DELETE FROM sheet_rows WHERE rowid IN (SELECT rowid FROM sheet_rows WHERE receipt_id = ${receiptId} LIMIT ${SLICE_ROWS * 4})`) > 0) {
      await yieldWriteLock();
    }
    for (let i = 0; i < rows.length; i += SLICE_ROWS * 4) {
      const slice = rows.slice(i, i + SLICE_ROWS * 4);
      await this.prisma.$transaction(async (tx) => {
        for (let j = 0; j < slice.length; j += CHUNK_SIZE) {
          await tx.sheetRow.createMany({ data: slice.slice(j, j + CHUNK_SIZE) });
        }
      }, WRITE_TX);
      await yieldWriteLock();
    }
  }

  /**
   * Tạo câu hỏi cần duyệt rồi mới mở bảng. Đứt giữa chừng thì bảng còn INGESTING:
   * không duyệt được, nạp lại file sẽ đọc lại.
   */
  private async finishIngest(
    batchId: string,
    status: string,
    skillApply: Awaited<ReturnType<SkillService['applySkillToParsedData']>> | null,
  ) {
    if (skillApply && skillApply.autoResolvedEntries.length > 0) {
      await this.skillService.recordAutoResolvedQuestions(batchId, skillApply.autoResolvedEntries);
    }
    await this.skillService.syncAndListClarifications(batchId);
    const batch = await this.prisma.candidateBatch.update({ where: { id: batchId }, data: { batchStatus: status } });
    // Trả lời lại câu cũ chỉ làm được khi bảng đã ở PENDING_REVIEW
    if (skillApply) await this.skillService.replayAnswers(batchId, skillApply.skillId);
    return batch;
  }

  /** Bảng đang đọc lại: lần thứ hai cùng lúc sẽ ghi nhớ trên dữ liệu đã bị xoá và làm mất câu trả lời / chỗ sửa tay */
  private readonly reparsing = new Set<string>();
  /** Bảng của file vừa nạp, đang ghi (phụ phí, dòng sheet, câu hỏi): đọc lại cùng lúc sẽ ghi chồng, nhân đôi dòng */
  private readonly ingesting = new Set<string>();

  /** Bảng đang được ghi (nạp lần đầu hoặc đọc lại): trạng thái INGESTING lúc này là "đang lưu", không phải "bị đứt" */
  public isSaving(batchId: string): boolean {
    return this.ingesting.has(batchId) || this.reparsing.has(batchId);
  }

  public async reparseBatch(batchId: string, isDuplicate = false, model?: string) {
    if (this.ingesting.has(batchId)) {
      throw new ConflictException('Bảng này đang được lưu sau khi nạp file. Đợi lưu xong (khoảng một phút với file lớn) rồi tải lại trang.');
    }
    if (this.reparsing.has(batchId)) {
      throw new ConflictException('Bảng này đang được đọc lại. Đợi lần đọc đang chạy xong rồi tải lại trang.');
    }
    this.reparsing.add(batchId);
    try {
      return await this.runReparse(batchId, isDuplicate, model);
    } finally {
      this.reparsing.delete(batchId);
    }
  }

  private async runReparse(batchId: string, isDuplicate: boolean, model?: string) {
    const batch = await this.prisma.candidateBatch.findUnique({
      where: { id: batchId },
      include: {
        receipt: {
          include: { artifacts: { take: 1 } },
        },
      },
    });
    if (!batch || !batch.receipt) {
      throw new NotFoundException('Không tìm thấy đợt bảng giá.');
    }
    if (!['PENDING_REVIEW', 'AI_UNAVAILABLE', 'INGESTING'].includes(batch.batchStatus || '')) {
      throw new ConflictException(
        `Không thể đọc lại đợt đang ở trạng thái ${batchStatusLabel(batch.batchStatus)}. Hãy tạo bản chỉnh sửa mới nếu cần.`,
      );
    }
    const artifact = batch.receipt.artifacts[0];
    if (!artifact || !fs.existsSync(artifact.storageUri)) {
      throw new NotFoundException('Không tìm thấy file gốc RAW trên ổ đĩa để đọc lại.');
    }

    const fileBuffer = fs.readFileSync(artifact.storageUri);
    const guidance = await this.guidanceService.resolveForPartner(batch.receipt.partnerId);
    // Không chỉ định model thì giữ model lần trước; bản cũ chưa ghi thì tra sổ các lần chạy
    const choice =
      model ??
      decodeParserMeta(batch.parserVersion).modelChoice ??
      listAiRuns(batch.receipt.fileSha256).find((run) => run.applied && IMPORT_MODELS.some((m) => m.id === run.model))?.model;
    const { parseOutput, aiRun } = await this.readFile(choice, {
      fileBuffer,
      filename: batch.receipt.sourceFilename,
      mimeType: artifact.mimeType,
      fileSha256: batch.receipt.fileSha256,
      partnerName: batch.receipt.partnerName,
      partnerId: batch.receipt.partnerId,
      guidance: guidance.text,
      applied: true,
    });
    const activeSkill = await this.skillService.findActiveSkillForPartner(batch.receipt.partnerId);
    const skillApply = activeSkill
      ? await this.skillService.applySkillToParsedData(activeSkill.id, parseOutput)
      : null;

    const parserMeta: BatchParserMetadata = {
      engine: 'v2.4-p0-validated',
      modelChoice: choice,
      ingestionMode: parseOutput.ingestionMode,
      aiUsed: parseOutput.aiUsed,
      aiStatus: parseOutput.aiStatus,
      aiWarning: parseOutput.aiWarning ?? null,
      effectiveNote: parseOutput.effectiveNote ?? null,
      aiInsights: parseOutput.aiInsights ?? [],
      aiAuditQuestions: parseOutput.aiAuditQuestions ?? [],
      aiFailedSheets: parseOutput.aiFailedSheets ?? [],
      aiCoverage: parseOutput.aiCoverage ?? [],
      validatorFindings: parseOutput.validatorFindings ?? [],
      fixedFxHints: parseOutput.fixedFxHints ?? [],
      unreadCells: parseOutput.unreadCells ?? [],
        hiddenSheets: parseOutput.hiddenSheets ?? [],
      globalVatPolicy: parseOutput.globalVatPolicy ?? null,
      guidanceUsed: parseOutput.ingestionMode === 'HYBRID_EXCEL_AI' ? guidance.used : [],
      appliedSkillId: skillApply?.skillId ?? null,
      appliedSkillCode: skillApply?.skillCode ?? null,
      appliedSkillSummary: skillApply?.summaryVi ?? null,
    };

    const built = this.buildCandidateRows(
      parseOutput.items,
      batch.id,
      batch.receipt.partnerId,
      batch.receipt.sourceFilename,
    );
    const nextStatus =
      parseOutput.ingestionMode === 'AI_UNAVAILABLE' && built.candidateRows.length === 0
        ? 'AI_UNAVAILABLE'
        : 'PENDING_REVIEW';

    const receiptIdForTx = batch.receipt.id;
    const partnerIdForTx = batch.receipt.partnerId;
    const surchargeRows = this.buildSurchargeRows(parseOutput.surcharges, receiptIdForTx, partnerIdForTx, batch.receipt.sourceFilename);
    // Câu đã trả lời: giữ lại để trả lời lại sau khi đọc (câu hỏi bị tạo lại từ đầu)
    // Chỗ sửa tay giá và phụ phí đã duyệt: áp lại khi dòng mới khớp đúng số cũ
    // Ghi ra đĩa trước khi xoá: lỡ đứt giữa chừng thì lần đọc lại sau vẫn áp lại được
    const carryPath = `${artifact.storageUri}.carry.json`;
    const pending = readPendingCarry(carryPath);
    let previous = await this.skillService.previousAnswers(batch.id);
    let manualEdits = await captureManualEdits(this.prisma, batch.id, receiptIdForTx);
    if (pending) {
      const fresh = new Set(previous.map((a) => a.questionKey));
      previous = [...previous, ...pending.previous.filter((a) => !fresh.has(a.questionKey))];
      manualEdits = mergeSnapshots(pending.manualEdits, manualEdits);
    }
    fs.writeFileSync(carryPath, JSON.stringify({ previous, manualEdits }));

    try {
      await this.prisma.$transaction(async (tx) => {
        // Đọc file có thể mất vài phút: bảng được duyệt / áp dụng / hủy trong lúc đó thì không xoá giá đã duyệt
        const unchanged = await tx.candidateBatch.updateMany({
          where: { id: batch.id, batchStatus: batch.batchStatus },
          data: { batchStatus: batch.batchStatus },
        });
        if (unchanged.count === 0) {
          throw new ConflictException({
            statusCode: 409,
            code: 'EDIT_CONFLICT',
            message: 'Bảng giá vừa được đổi trạng thái (duyệt, hủy hoặc áp dụng) trong lúc đọc lại file. Chưa ghi kết quả đọc lại, bảng giữ nguyên. Tải lại để xem.',
          });
        }
        await tx.clarificationQuestion.deleteMany({ where: { batchId: batch.id } });
        await tx.candidateEditLog.deleteMany({ where: { batchId: batch.id } });
        await tx.findingReview.deleteMany({ where: { batchId: batch.id } });
        await tx.candidateItem.deleteMany({ where: { batchId: batch.id } });
        // Phụ phí cũ xoá ngoài giao dịch này, từng đợt (writeSurcharges): bảng đã ở INGESTING nên không dùng được giữa chừng
        await tx.countryZoneMapping.deleteMany({ where: { receiptId: receiptIdForTx } });

        await this.writeParsed(tx, parseOutput, built.candidateRows, receiptIdForTx, partnerIdForTx);

        await tx.candidateBatch.update({
          where: { id: batch.id },
          data: {
            parserVersion: encodeParserMeta(parserMeta),
            batchStatus: 'INGESTING',
            effectiveFrom: keptEffectiveFrom(batch, previous) || parseOutput.effectiveFromHint || null,
            totalRowsExtracted: built.candidateRows.length,
            validRowsCount: built.validRows,
            warningRowsCount: built.warningRows,
            errorRowsCount: 0,
          },
        });
      }, WRITE_TX);
    } catch (err) {
      // Giao dịch hủy: dữ liệu cũ còn nguyên, bản ghi nhớ không cần nữa (giữ lại sẽ cũ đi khi người dùng sửa tiếp)
      if (!pending) fs.rmSync(carryPath, { force: true });
      throw err;
    }

    await this.writeSurcharges(receiptIdForTx, surchargeRows);
    await this.writeSheetRows(fileBuffer, batch.receipt.sourceFilename, receiptIdForTx);
    const updated = await this.finishIngest(batch.id, nextStatus, skillApply);
    let carry: CarryResult = { kept: 0, skipped: [] };
    if (updated.batchStatus === 'PENDING_REVIEW') {
      try {
        await this.skillService.replayPreviousAnswers(batch.id, previous);
        carry = await replayManualEdits(this.prisma, batch.id, receiptIdForTx, manualEdits);
        fs.rmSync(carryPath, { force: true });
      } catch (err) {
        // Giữ file ghi nhớ: bấm "Đọc lại file" lần nữa sẽ áp lại phần còn thiếu
        carry = {
          kept: carry.kept,
          skipped: [`chưa áp lại xong câu trả lời / chỗ sửa tay (${err instanceof Error ? err.message : 'lỗi'}); bấm "Đọc lại file" lần nữa để áp lại`],
        };
      }
    }

    const totalRows = built.candidateRows.length;
    const message = this.buildUploadMessage({
      filename: batch.receipt.sourceFilename,
      isDuplicate,
      totalRows,
      parserMeta,
    });
    const carryNote = carryMessage(carry);

    return {
      status: parserMeta.ingestionMode === 'AI_UNAVAILABLE' ? 'AI_UNAVAILABLE' : 'SUCCESS',
      isDuplicate,
      receiptId: batch.receipt.id,
      receiptCode: batch.receipt.receiptCode,
      batchId: updated.id,
      batchCode: updated.batchCode,
      batchStatus: updated.batchStatus,
      ingestionMode: parserMeta.ingestionMode,
      aiUsed: parserMeta.aiUsed,
      aiStatus: parserMeta.aiStatus,
      aiWarning: parserMeta.aiWarning ?? null,
      totalRows,
      validRows: built.validRows,
      warningRows: built.warningRows,
      fileSha256: batch.receipt.fileSha256,
      fileSizeBytes: batch.receipt.fileSizeBytes,
      partnerId: batch.receipt.partnerId,
      partnerName: batch.receipt.partnerName,
      filename: batch.receipt.sourceFilename,
      message: carryNote ? `${message} ${carryNote}` : message,
      carriedEdits: carry.kept,
      skippedEdits: carry.skipped,
      aiRun,
      aiRuns: listAiRuns(batch.receipt.fileSha256),
    };
  }

  public async getBatches() {
    return this.prisma.candidateBatch.findMany({
      include: {
        receipt: true,
      },
      orderBy: {
        createdAt: 'desc',
      },
    });
  }

  /**
   * Số câu bắt buộc còn mở của mọi bảng, một câu SQL (màn Trợ lý hiện "Còn N câu hỏi" cho từng bảng chờ duyệt).
   * Cùng định nghĩa với cổng chặn duyệt và số trên màn hội thoại (OPEN_REQUIRED_QUESTIONS).
   */
  public async openQuestionCounts(): Promise<Map<string, number>> {
    const rows = await this.prisma.clarificationQuestion.groupBy({
      by: ['batchId'],
      where: OPEN_REQUIRED_QUESTIONS,
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [r.batchId, r._count._all]));
  }

  public async getBatchSheets(batchId: string) {
    const rows = await this.prisma.candidateItem.groupBy({
      by: ['sourceSheetName', 'ruleCheckStatus'],
      where: { batchId },
      _count: { _all: true },
    });

    const map = new Map<
      string,
      { sheetName: string; total: number; validCount: number; warningCount: number; cellWarningCount: number; errorCount: number }
    >();

    for (const r of rows) {
      const name = r.sourceSheetName || 'Sheet 1';
      if (!map.has(name)) {
        map.set(name, { sheetName: name, total: 0, validCount: 0, warningCount: 0, cellWarningCount: 0, errorCount: 0 });
      }
      const entry = map.get(name)!;
      const cnt = r._count._all;
      entry.total += cnt;
      if (r.ruleCheckStatus === 'VALID') entry.validCount += cnt;
      else if (r.ruleCheckStatus === 'WARNING') entry.warningCount += cnt;
      else if (r.ruleCheckStatus === 'ERROR') entry.errorCount += cnt;
    }

    // Dòng chỉ "chưa rõ PPXD/VAT" là việc của cả sheet (trả lời một lần), không tính là ô cần kiểm riêng
    const warnReasons = await this.prisma.candidateItem.groupBy({
      by: ['sourceSheetName', 'ruleViolationReasons'],
      where: { batchId, ruleCheckStatus: 'WARNING' },
      _count: { _all: true },
    });
    const sheetLevel = new Set(['UNKNOWN_FUEL_SURCHARGE', 'UNKNOWN_VAT']);
    for (const r of warnReasons) {
      const entry = map.get(r.sourceSheetName || 'Sheet 1');
      if (!entry) continue;
      const codes = parseViolationReasons(r.ruleViolationReasons);
      if (codes.some((c) => !sheetLevel.has(c))) entry.cellWarningCount += r._count._all;
    }

    return Array.from(map.values());
  }

  public async getBatchSummary(batchId: string) {
    const batch = await this.prisma.candidateBatch.findUnique({
      where: { id: batchId },
      include: {
        receipt: true,
      },
    });
    if (!batch || !batch.receipt) {
      throw new NotFoundException('Không tìm thấy đợt bóc tách.');
    }

    const parserMeta = decodeParserMeta(batch.parserVersion);
    const [items, extractedFeesAndNotes, remoteZipGroupedRaw, rawArtifacts, countryZonesCount, chinaAreas] = await Promise.all([
      this.prisma.candidateItem.findMany({
        where: { batchId },
        select: {
          sourceSheetName: true,
          serviceName: true,
          rateUnit: true,
          weightFrom: true,
          weightTo: true,
          fuelStatus: true,
          vatStatus: true,
        },
      }),
      this.prisma.surchargeRule.findMany({
        where: {
          receiptId: batch.receiptId,
          // Mã vùng xa có hàng chục nghìn dòng: duyệt theo nhóm qua câu hỏi, không liệt kê từng dòng
          NOT: { ruleCategory: 'REMOTE_ZIPCODE' },
          OR: [
            {
              ruleCategory: {
                in: ['MANDATORY_FEE', 'IMPORT_SURCHARGE', 'CONDITION_NOTE', 'COMMODITY', 'UNSUPPORTED_RULE', 'EXEMPTION', 'LIMIT'],
              },
            },
            ...UNREVIEWED_RULE_FILTERS,
          ],
        },
        orderBy: [{ sourceSheetName: 'asc' }, { sourceRowIndex: 'asc' }, { commodityCode: 'asc' }],
      }),
      this.prisma.surchargeRule.groupBy({
        by: ['sourceSheetName', 'zoneType', 'ruleStatus', 'surchargeAmount', 'surchargeUnit', 'currency'],
        where: {
          receiptId: batch.receiptId,
          ruleCategory: { in: ['REMOTE_ZIPCODE', 'ZIP_ZONE_MAP'] },
        },
        _count: { _all: true },
      }),
      this.prisma.rawArtifact.findMany({
        where: { receiptId: batch.receiptId },
        select: { sheetCatalogJson: true },
        take: 1,
      }),
      this.prisma.countryZoneMapping.count({
        where: { receiptId: batch.receiptId },
      }),
      this.prisma.countryZoneMapping.findMany({
        where: {
          receiptId: batch.receiptId,
          serviceName: { startsWith: 'Service Area:' },
        },
        orderBy: { countryName: 'asc' },
      }),
    ]);

    let sheet_catalog: Array<{
      sheetIndex: number;
      sheetName: string;
      category: string;
      extractedItems: number;
      extractedRules: number;
    }> = [];
    try {
      const parsedCat = JSON.parse(rawArtifacts[0]?.sheetCatalogJson || '[]');
      if (Array.isArray(parsedCat)) sheet_catalog = parsedCat;
    } catch {
      sheet_catalog = [];
    }

    const remote_zip_groups = remoteZipGroupedRaw.map((g) => ({
      source_sheet_name: g.sourceSheetName || 'REMOTE',
      zone_type: g.zoneType || 'REMOTE',
      rule_status: g.ruleStatus,
      surcharge_amount: g.surchargeAmount,
      surcharge_unit: g.surchargeUnit,
      currency: g.currency || 'VND',
      zip_count: g._count._all,
    }));

    const mandatoryFees = extractedFeesAndNotes.filter((f) => f.ruleCategory === 'MANDATORY_FEE');

    const variantMap = new Map<
      string,
      {
        service_group: string;
        sheet_name: string;
        rows_count: number;
        min_weight: number;
        max_weight: number;
        rate_unit: string;
        fuel_unknown_count: number;
        vat_unknown_count: number;
      }
    >();

    let totalFuelUnknown = 0;
    let totalFuelIncluded = 0;
    let totalFuelExcl = 0;
    let totalVatUnknown = 0;

    for (const it of items) {
      if (it.fuelStatus === 'UNKNOWN') totalFuelUnknown++;
      else if (it.fuelStatus === 'INCLUDED') totalFuelIncluded++;
      else totalFuelExcl++;

      if (it.vatStatus === 'UNKNOWN') totalVatUnknown++;

      // Group "SPT EXPRESS · DHL - Duoi 31kg · Tài liệu 0.5-2kg (Zone 1)" cleanly even with inner parens
      const withoutZone = it.serviceName.replace(/\s*\([^()]*\)\s*$/, '').trim();
      const groupParts = withoutZone.split('·').map((s) => s.trim());
      const serviceGroup =
        groupParts.length >= 3 ? groupParts.slice(2).join(' · ') : withoutZone;
      const key = `${it.sourceSheetName}::${serviceGroup}::${it.rateUnit || 'PER_SHIPMENT'}`;

      if (!variantMap.has(key)) {
        variantMap.set(key, {
          service_group: serviceGroup,
          sheet_name: it.sourceSheetName,
          rows_count: 0,
          min_weight: it.weightFrom,
          max_weight: it.weightTo,
          rate_unit: it.rateUnit || 'PER_SHIPMENT',
          fuel_unknown_count: 0,
          vat_unknown_count: 0,
        });
      }
      const entry = variantMap.get(key)!;
      entry.rows_count++;
      entry.min_weight = Math.min(entry.min_weight, it.weightFrom);
      entry.max_weight = Math.max(entry.max_weight, it.weightTo);
      if (it.fuelStatus === 'UNKNOWN') entry.fuel_unknown_count++;
      if (it.vatStatus === 'UNKNOWN') entry.vat_unknown_count++;
    }

    const variant_breakdown = Array.from(variantMap.values()).map((v) => ({
      service_group: v.service_group,
      sheet_name: v.sheet_name,
      rows_count: v.rows_count,
      weight_range:
        v.min_weight === v.max_weight
          ? `${v.max_weight} kg`
          : v.max_weight >= 9999
            ? `${v.min_weight} kg+`
            : `${v.min_weight}–${v.max_weight} kg`,
      rate_unit: v.rate_unit,
      fuel_unknown_count: v.fuel_unknown_count,
      vat_unknown_count: v.vat_unknown_count,
    }));

    const goGreenRule = mandatoryFees.find((f) => f.commodityCode?.includes('GO_GREEN'));
    const peakRules = mandatoryFees.filter((f) => f.commodityCode?.includes('PEAK'));

    const component_checklist: Array<{
      code: string;
      label_vi: string;
      status: 'INCLUDED' | 'EXCLUDED' | 'UNKNOWN';
      summary: string;
      provenance?: string;
    }> = [
      {
        code: 'BASE_FREIGHT',
        label_vi: 'Cước vận chuyển cơ bản',
        status: 'INCLUDED',
        summary: `${items.length.toLocaleString('vi-VN')} mức cước (${variant_breakdown.length} nhóm bảng cước)`,
        provenance: variant_breakdown[0]?.sheet_name,
      },
    ];

    if (goGreenRule) {
      component_checklist.push({
        code: 'GO_GREEN',
        label_vi: 'Phí Go Green',
        status: 'EXCLUDED',
        summary: `Chưa bao gồm — ${goGreenRule.surchargeAmount.toLocaleString('vi-VN')} ${goGreenRule.surchargeUnit === 'PER_KG' ? 'VNĐ/KG' : 'VNĐ'}`,
        provenance: `Sheet ${goGreenRule.sourceSheetName || ''} · Dòng ${goGreenRule.sourceRowIndex || ''}`,
      });
    }

    if (peakRules.length > 0) {
      const amounts = peakRules.map((p) => p.surchargeAmount);
      const minPeak = Math.min(...amounts);
      const maxPeak = Math.max(...amounts);
      component_checklist.push({
        code: 'PEAK_SURCHARGE',
        label_vi: `Phí cao điểm (${peakRules.length} khu vực)`,
        status: 'EXCLUDED',
        summary: `Chưa bao gồm — từ ${minPeak.toLocaleString('vi-VN')} đến ${maxPeak.toLocaleString('vi-VN')} VNĐ/KG`,
        provenance: `Sheet ${peakRules[0].sourceSheetName || ''} · Dòng ${peakRules[0].sourceRowIndex || ''}`,
      });
    }

    component_checklist.push({
      code: 'FUEL_SURCHARGE',
      label_vi: 'Phụ phí xăng dầu (PPXD)',
      status:
        totalFuelUnknown > 0
          ? 'UNKNOWN'
          : totalFuelExcl > 0
            ? 'EXCLUDED'
            : 'INCLUDED',
      summary:
        totalFuelUnknown > 0
          ? `Chưa rõ trong bảng giá (${totalFuelUnknown.toLocaleString('vi-VN')} dòng cần xác minh — không tự giả định 0đ)`
          : totalFuelExcl > 0
            ? `Chưa bao gồm PPXD (${totalFuelExcl.toLocaleString('vi-VN')} dòng)`
            : `Đã bao gồm PPXD (${totalFuelIncluded.toLocaleString('vi-VN')} dòng)`,
    });

    component_checklist.push({
      code: 'TAX_VAT',
      label_vi: 'Thuế GTGT (VAT)',
      status: totalVatUnknown > 0 ? 'UNKNOWN' : 'EXCLUDED',
      summary:
        totalVatUnknown > 0
          ? `Chưa công bố trong bảng giá (${totalVatUnknown.toLocaleString('vi-VN')} dòng — không tự gán 8%)`
          : 'Áp dụng tách riêng VAT theo ghi chú bảng giá',
    });

    const unsupportedRules = extractedFeesAndNotes.filter((f) => f.ruleCategory === 'UNSUPPORTED_RULE');
    if (unsupportedRules.length > 0) {
      component_checklist.push({
        code: 'UNSUPPORTED_RULE',
        label_vi: `Quy tắc/Phí đặc thù cần kiểm tra (${unsupportedRules.length})`,
        status: 'UNKNOWN',
        summary: `Phát hiện ${unsupportedRules.length} công thức/đơn vị chưa tự động hóa (${unsupportedRules[0].commodityNameVi || 'CBM/Pallet/Nấc tiếp'}) — giữ nguyên văn cần Pricing xem.`,
        provenance: `Sheet ${unsupportedRules[0].sourceSheetName || ''} · Dòng ${unsupportedRules[0].sourceRowIndex || ''}`,
      });
    }

    // Khoảng hở cân đã được quy tắc làm tròn (trả lời sau khi đọc file) phủ hết thì không cảnh báo nữa
    const storedFindings = refreshWeightGapFindings(
      parserMeta.validatorFindings ?? [],
      (parserMeta.validatorFindings ?? []).some((f) => f.code === 'WEIGHT_GAP')
        ? (
            await this.prisma.candidateItem.findMany({
              where: { batchId },
              select: { sourceSheetName: true, serviceCode: true, destZone: true, rateUnit: true, weightFrom: true, weightTo: true, weightStep: true },
            })
          ).map((i) => ({ ...i, sheetName: i.sourceSheetName, rateUnit: i.rateUnit ?? '' }))
        : [],
    );

    // Cảnh báo đã được trả lời ở bước "Trả lời câu hỏi" cũng tính là xong
    const answeredKeys = new Set(
      (
        await this.prisma.clarificationQuestion.findMany({
          where: { batchId, status: { not: 'OPEN' }, OR: [{ questionKey: { startsWith: 'VAL:' } }, { questionKey: { startsWith: 'FIXED_FX:' } }] },
          select: { questionKey: true },
        })
      ).map((q) => q.questionKey),
    );
    const reviewedKeys = new Set(
      (await this.prisma.findingReview.findMany({ where: { batchId }, select: { findingKey: true } })).map(
        (r) => r.findingKey,
      ),
    );

    return {
      batch_id: batch.id,
      batch_code: batch.batchCode,
      batch_status: batch.batchStatus,
      effective_from: batch.effectiveFrom,
      effective_note: parserMeta.effectiveNote ?? null,
      country_zones_count: countryZonesCount,
      variant_breakdown,
      component_checklist,
      mandatory_surcharges: extractedFeesAndNotes.map((f) => ({
        id: f.id,
        rule_category: f.ruleCategory,
        charge_scope: f.chargeScope,
        commodity_code: f.commodityCode,
        commodity_name_vi: f.commodityNameVi,
        target_region: f.targetRegion,
        surcharge_amount: f.surchargeAmount,
        surcharge_unit: f.surchargeUnit,
        currency: f.currency || 'VND',
        min_surcharge_amount: f.minSurchargeAmount ?? null,
        tiers_json: f.tiersJson ?? null,
        rule_status: isUnreviewedRule(f) ? 'NEED_REVIEW' : f.ruleStatus,
        blocks_approval: blocksApproval(f),
        source_sheet_name: f.sourceSheetName,
        source_row_index: f.sourceRowIndex,
        notes: f.notes,
      })),
      remote_zip_groups,
      sheet_catalog,
      china_service_areas: chinaAreas.map((c) => ({
        country_name: c.countryName,
        zone_code: c.zoneCode,
        service_area: (c.serviceName || '').replace(/^Service Area:\s*/i, ''),
      })),
      ai_insights: parserMeta.aiInsights ?? [],
      guidance_used: parserMeta.guidanceUsed ?? [],
      reader_outdated: (parserMeta.readerVersion ?? 0) < READER_VERSION,
      validator_findings: [...storedFindings, ...(await loadPriceChanges(this.prisma, batchId))].map((f) => ({
        ...f,
        key: findingKey(f),
        must_confirm: mustConfirm(f),
        answered: answeredKeys.has(findingQuestionKey(f)),
        reviewed:
          reviewedKeys.has(findingKey(f)) || answeredKeys.has(findingQuestionKey(f)),
      })),
      fixed_fx_hints: parserMeta.fixedFxHints ?? [],
      global_vat_policy: parserMeta.globalVatPolicy ?? null,
    };
  }

  public async getBatchDiff(batchId: string) {
    const currentBatch = await this.prisma.candidateBatch.findUnique({
      where: { id: batchId },
      include: { receipt: true },
    });
    if (!currentBatch || !currentBatch.receipt) {
      return { baselineBatchCode: null, diffs: {} };
    }

    // Cùng bản đối chiếu với bước xác nhận giá thay đổi
    const prevBatch = await loadBaseline(this.prisma, batchId, currentBatch.receipt.partnerId);

    if (!prevBatch) {
      return { baselineBatchCode: null, diffs: {} };
    }

    const [currItems, prevItems] = await Promise.all([
      this.prisma.candidateItem.findMany({
        where: { batchId },
        select: { id: true, ...DIFF_FIELDS },
      }),
      this.prisma.candidateItem.findMany({
        where: { batchId: prevBatch.id },
        select: DIFF_FIELDS,
      }),
    ]);

    const prevMap = new Map<string, number>();
    for (const p of prevItems) {
      prevMap.set(diffKey(p), p.baseRate);
    }

    const diffs: Record<
      string,
      { previousRate: number | null; diffAmount: number; diffPercent: number; changeType: 'UP' | 'DOWN' | 'SAME' | 'NEW' }
    > = {};

    for (const c of currItems) {
      const oldRate = prevMap.get(diffKey(c));
      if (oldRate === undefined) {
        diffs[c.id] = { previousRate: null, diffAmount: 0, diffPercent: 0, changeType: 'NEW' };
      } else {
        const diffAmount = c.baseRate - oldRate;
        const diffPercent = oldRate > 0 ? Math.round((diffAmount / oldRate) * 1000) / 10 : 0;
        const changeType = diffAmount > 0 ? 'UP' : diffAmount < 0 ? 'DOWN' : 'SAME';
        diffs[c.id] = { previousRate: oldRate, diffAmount, diffPercent, changeType };
      }
    }

    return {
      baselineBatchCode: prevBatch.batchCode,
      baselineVersion: prevBatch.versionNumber,
      diffs,
    };
  }

  public async getBatchItems(
    batchId: string,
    statusFilter?: string,
    search?: string,
    limit = 50,
    offset = 0,
    sheetName?: string,
  ) {
    const whereClause: Record<string, unknown> = { batchId };
    if (statusFilter && statusFilter !== 'ALL') {
      whereClause.ruleCheckStatus = statusFilter;
    }
    if (sheetName && sheetName.trim()) {
      whereClause.sourceSheetName = sheetName.trim();
    }
    if (search && search.trim()) {
      const q = search.trim();
      whereClause.OR = [
        { serviceName: { contains: q } },
        { sourceSheetName: { contains: q } },
        { regionCode: { contains: q } },
        { destZone: { contains: q } },
        // "E20": nhảy thẳng tới ô gốc
        { sourceCellAddress: q.toUpperCase() },
      ];
    }

    const [rawItems, total] = await Promise.all([
      this.prisma.candidateItem.findMany({
        where: whereClause,
        orderBy: { rowSequence: 'asc' },
        take: limit,
        skip: offset,
      }),
      this.prisma.candidateItem.count({ where: whereClause }),
    ]);

    const items = rawItems.map((r) => ({
      id: r.id,
      batch_id: r.batchId,
      row_sequence: r.rowSequence,
      partner_id: r.partnerId,
      carrier_code: r.carrierCode,
      service_code: r.serviceCode,
      service_name: r.serviceName,
      service_type: r.serviceType,
      region_code: r.regionCode,
      dest_zone: r.destZone,
      weight_from: r.weightFrom,
      weight_to: r.weightTo,
      weight_step: r.weightStep,
      min_billable_weight: r.minBillableWeight ?? null,
      rate_unit: r.rateUnit,
      currency: r.currency,
      base_rate: r.baseRate,
      fuel_status: r.fuelStatus,
      fuel_rate_percent: r.fuelRatePercent,
      vat_status: r.vatStatus,
      vat_rate_percent: r.vatRatePercent,
      dim_divisor: r.dimDivisor,
      baseline_allin_rate: r.baselineAllinRate,
      source_sheet_index: r.sourceSheetIndex,
      source_sheet_name: r.sourceSheetName,
      source_cell_address: r.sourceCellAddress,
      source_row_index: r.sourceRowIndex,
      source_col_index: r.sourceColIndex,
      raw_text_value: r.rawTextValue,
      footnote_text: r.footnoteText,
      rule_check_status: r.ruleCheckStatus,
      rule_violation_reasons: r.ruleViolationReasons,
      provenance_type: r.provenanceType,
      source_bounding_box: r.sourceBoundingBox,
      // camelCase aliases for full compatibility
      batchId: r.batchId,
      rowSequence: r.rowSequence,
      partnerId: r.partnerId,
      carrierCode: r.carrierCode,
      serviceCode: r.serviceCode,
      serviceName: r.serviceName,
      serviceType: r.serviceType,
      regionCode: r.regionCode,
      destZone: r.destZone,
      weightFrom: r.weightFrom,
      weightTo: r.weightTo,
      baseRate: r.baseRate,
      fuelStatus: r.fuelStatus,
      sourceSheetName: r.sourceSheetName,
      sourceCellAddress: r.sourceCellAddress,
      ruleCheckStatus: r.ruleCheckStatus,
      footnoteText: r.footnoteText,
      provenanceType: r.provenanceType,
      sourceBoundingBox: r.sourceBoundingBox,
    }));

    return { batchId, total, items };
  }

  public async getBatchSourceFile(batchId: string) {
    const batch = await this.prisma.candidateBatch.findUnique({
      where: { id: batchId },
      include: {
        receipt: {
          include: { artifacts: { take: 1 } },
        },
      },
    });
    if (!batch || !batch.receipt) {
      throw new NotFoundException('Không tìm thấy đợt bảng giá.');
    }
    const artifact = batch.receipt.artifacts[0];
    if (!artifact || !fs.existsSync(artifact.storageUri)) {
      throw new NotFoundException('File gốc không tồn tại trên ổ đĩa lưu trữ.');
    }
    return {
      storageUri: artifact.storageUri,
      sourceFilename: batch.receipt.sourceFilename,
      fileSha256: batch.receipt.fileSha256,
      mimeType: artifact.mimeType,
    };
  }

  private colLetterToIndex(letters: string): number {
    let col = 0;
    for (let i = 0; i < letters.length; i++) {
      col = col * 26 + (letters.charCodeAt(i) - 64);
    }
    return col - 1;
  }

  private indexToColLetter(idx: number): string {
    let n = idx + 1;
    let out = '';
    while (n > 0) {
      const rem = (n - 1) % 26;
      out = String.fromCharCode(65 + rem) + out;
      n = Math.floor((n - 1) / 26);
    }
    return out;
  }

  private decodeCellAddress(addr: string): { r: number; c: number } | null {
    const m = /^([A-Z]+)(\d+)$/i.exec(addr.trim());
    if (!m) return null;
    return {
      c: this.colLetterToIndex(m[1].toUpperCase()),
      r: Math.max(0, parseInt(m[2], 10) - 1),
    };
  }

  public async getSheetPreview(
    batchId: string,
    sheetName: string,
    cellAddress: string,
    rowIndex: number,
    colIndex: number,
    window?: { rStart: number; rEnd: number; cStart: number; cEnd: number },
  ) {
    const fileInfo = await this.getBatchSourceFile(batchId);
    const ext = path.extname(fileInfo.storageUri).toLowerCase();
    if (!['.xlsx', '.csv'].includes(ext)) {
      return {
        is_spreadsheet: false,
        sheet_name: sheetName,
        target_cell: cellAddress,
        file_sha256: fileInfo.fileSha256,
        source_filename: fileInfo.sourceFilename,
        message: 'File gốc là ảnh/PDF hoặc định dạng cũ, không hỗ trợ lưới ô trực tiếp.',
        col_headers: [],
        rows: [],
      };
    }

    // Giá đọc từ CSV ghi ô kiểu "R3C2" (dòng 3, cột 2, đếm từ 1)
    const csvRef = ext === '.csv' ? /^R(\d+)C(\d+)$/i.exec(cellAddress.trim()) : null;
    const decoded = csvRef
      ? { r: Math.max(0, Number(csvRef[1]) - 1), c: Math.max(0, Number(csvRef[2]) - 1) }
      : cellAddress
        ? this.decodeCellAddress(cellAddress)
        : null;
    const targetR = decoded ? decoded.r : Math.max(0, rowIndex);
    const targetC = decoded ? decoded.c : Math.max(0, colIndex);
    const rStart = window ? window.rStart : Math.max(0, targetR - 4);
    const rEnd = window ? window.rEnd : targetR + 4;
    const cStart = window ? window.cStart : Math.max(0, targetC - 3);
    const cEnd = window ? window.cEnd : targetC + 3;

    const cellMap = new Map<string, string>();
    let resolvedSheet = sheetName;

    if (ext === '.csv') {
      // Cùng cách đọc với bộ đọc giá (ngoặc kép, dấu ;, ô nhiều dòng), theo số dòng thật trong file
      for (const record of readCsvRecords(fs.readFileSync(fileInfo.storageUri, 'utf8')).records) {
        const r = record.line - 1;
        if (r < rStart || r > rEnd) continue;
        for (let c = cStart; c <= Math.min(cEnd, record.cells.length - 1); c++) cellMap.set(`${r}:${c}`, record.cells[c] ?? '');
      }
    } else {
      const zip = new AdmZip(fileInfo.storageUri);
      // Khung xem ô gốc để người duyệt đối chiếu: hiện đúng chữ trong file ("400.000", "06"), không để bộ đọc XML đổi thành số
      const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', parseTagValue: false });

      const sharedStrings: string[] = [];
      const sstEntry = zip.getEntry('xl/sharedStrings.xml');
      if (sstEntry) {
        const sstDoc = xml.parse(sstEntry.getData().toString('utf8'));
        const siList = sstDoc?.sst?.si ? (Array.isArray(sstDoc.sst.si) ? sstDoc.sst.si : [sstDoc.sst.si]) : [];
        for (const si of siList) {
          if (typeof si?.t === 'string') sharedStrings.push(si.t);
          else if (si?.t?.['#text'] !== undefined) sharedStrings.push(String(si.t['#text']));
          else if (Array.isArray(si?.r)) {
            const runs = si.r as Array<{ t?: string | { '#text'?: unknown } }>;
            sharedStrings.push(
              runs
                .map((run) =>
                  typeof run?.t === 'string'
                    ? run.t
                    : String(run?.t?.['#text'] ?? ''),
                )
                .join(''),
            );
          } else sharedStrings.push('');
        }
      }

      let sheetTarget = 'xl/worksheets/sheet1.xml';
      const wbEntry = zip.getEntry('xl/workbook.xml');
      const relsEntry = zip.getEntry('xl/_rels/workbook.xml.rels');
      if (wbEntry && relsEntry) {
        const wbDoc = xml.parse(wbEntry.getData().toString('utf8'));
        const relsDoc = xml.parse(relsEntry.getData().toString('utf8'));
        const sheetsRaw = wbDoc?.workbook?.sheets?.sheet;
        const sheets = (sheetsRaw ? (Array.isArray(sheetsRaw) ? sheetsRaw : [sheetsRaw]) : []) as Array<Record<string, string>>;
        const relsRaw = relsDoc?.Relationships?.Relationship;
        const rels = (relsRaw ? (Array.isArray(relsRaw) ? relsRaw : [relsRaw]) : []) as Array<Record<string, string>>;
        const matched = sheets.find((s) => s?.['@_name'] === sheetName) || sheets[0];
        if (matched) {
          resolvedSheet = matched['@_name'] || sheetName;
          const rId = matched['@_r:id'];
          const rel = rels.find((rl) => rl?.['@_Id'] === rId);
          if (rel?.['@_Target']) {
            sheetTarget = rel['@_Target'].startsWith('/') ? rel['@_Target'].slice(1) : `xl/${rel['@_Target'].replace(/^xl\//, '')}`;
          }
        }
      }

      const sheetEntry = zip.getEntry(sheetTarget);
      if (sheetEntry) {
        const wsDoc = xml.parse(sheetEntry.getData().toString('utf8'));
        const rowNodesRaw = wsDoc?.worksheet?.sheetData?.row;
        const rowNodes = rowNodesRaw ? (Array.isArray(rowNodesRaw) ? rowNodesRaw : [rowNodesRaw]) : [];
        for (const rowNode of rowNodes) {
          const rIdx = parseInt(rowNode?.['@_r'] || '0', 10) - 1;
          if (rIdx < rStart || rIdx > rEnd) continue;
          const cellsRaw = rowNode?.c;
          const cells = cellsRaw ? (Array.isArray(cellsRaw) ? cellsRaw : [cellsRaw]) : [];
          for (const cNode of cells) {
            const ref = cNode?.['@_r'];
            const pos = ref ? this.decodeCellAddress(ref) : null;
            if (!pos || pos.c < cStart || pos.c > cEnd) continue;
            let text = '';
            if (cNode?.['@_t'] === 's' && cNode?.v !== undefined) {
              text = sharedStrings[parseInt(String(cNode.v), 10)] ?? '';
            } else if (cNode?.['@_t'] === 'inlineStr') {
              text = String(cNode?.is?.t?.['#text'] ?? cNode?.is?.t ?? '');
            } else if (cNode?.v !== undefined) {
              text = String(cNode.v);
            }
            cellMap.set(`${pos.r}:${pos.c}`, text);
          }
        }
      }
    }

    const colHeaders: Array<{ colIndex: number; colLetter: string }> = [];
    for (let c = cStart; c <= cEnd; c++) {
      colHeaders.push({ colIndex: c, colLetter: this.indexToColLetter(c) });
    }

    const rows: Array<{
      rowNumber: number;
      cells: Array<{ address: string; value: string; isTarget: boolean }>;
    }> = [];
    for (let r = rStart; r <= rEnd; r++) {
      const cells: Array<{ address: string; value: string; isTarget: boolean }> = [];
      for (let c = cStart; c <= cEnd; c++) {
        const addr = `${this.indexToColLetter(c)}${r + 1}`;
        cells.push({
          address: addr,
          value: cellMap.get(`${r}:${c}`) ?? '',
          isTarget: r === targetR && c === targetC,
        });
      }
      rows.push({ rowNumber: r + 1, cells });
    }

    return {
      is_spreadsheet: true,
      sheet_name: resolvedSheet,
      target_cell: cellAddress || `${this.indexToColLetter(targetC)}${targetR + 1}`,
      file_sha256: fileInfo.fileSha256,
      source_filename: fileInfo.sourceFilename,
      col_headers: colHeaders,
      rows,
    };
  }

  /** Giữ vài file vừa tra: file gốc không đổi nên khóa theo đường dẫn là đủ */
  private readonly sourceCache = new Map<string, SourceSheet[]>();

  /** Tìm chữ hoặc xem từng dòng của file gốc, kể cả bảng máy chưa chuyển thành giá. */
  public async searchSource(batchId: string, query: { q?: string; sheet?: string; offset?: number; limit?: number; row?: number }) {
    const file = await this.getBatchSourceFile(batchId);
    if (path.extname(file.storageUri).toLowerCase() !== '.xlsx') {
      throw new BadRequestException('Chỉ tra cứu được file Excel (.xlsx). Hãy tải file gốc về để xem.');
    }
    let sheets = this.sourceCache.get(file.storageUri);
    if (!sheets) {
      sheets = await (this.cpu ?? INLINE_CPU).run('sourceSheets', fs.readFileSync(file.storageUri));
      this.sourceCache.set(file.storageUri, sheets);
      const oldest = this.sourceCache.keys().next().value;
      if (this.sourceCache.size > 3 && oldest !== undefined) this.sourceCache.delete(oldest);
    }
    return searchSheets(sheets, query);
  }

  /**
   * Chữ tiêu đề gốc nằm phía trên mỗi cột giá của một sheet (VD: "AIR CANADA BAO THUẾ / DOOR - DOOR" phía trên "CHANNEL : CAK").
   * Để màn hình xem giá hiện đúng nghĩa của cột thay vì chỉ mã nội bộ.
   */
  public async getSheetHeaders(batchId: string, sheetName: string) {
    const items = await this.prisma.candidateItem.findMany({
      where: { batchId, sourceSheetName: sheetName },
      select: { sourceCellAddress: true },
    });
    const firstRowByCol = new Map<string, number>();
    for (const it of items) {
      const m = /^([A-Z]+)(\d+)$/.exec(it.sourceCellAddress);
      if (!m) continue;
      const row = parseInt(m[2], 10);
      const prev = firstRowByCol.get(m[1]);
      if (prev === undefined || row < prev) firstRowByCol.set(m[1], row);
    }
    const columns: Record<string, string[]> = {};
    if (firstRowByCol.size === 0) return { sheet_name: sheetName, columns };
    const maxRow = Math.max(...Array.from(firstRowByCol.values()));
    const maxCol = Math.max(
      ...Array.from(firstRowByCol.keys()).map((letter) => this.decodeCellAddress(`${letter}1`)?.c ?? 0),
    );
    const preview = await this.getSheetPreview(batchId, sheetName, '', 0, 0, {
      rStart: 0,
      rEnd: Math.min(maxRow, 2000),
      cStart: 0,
      cEnd: maxCol,
    });
    if (!preview.is_spreadsheet) return { sheet_name: sheetName, columns };
    const byAddr = new Map<string, string>();
    for (const row of preview.rows) {
      for (const cell of row.cells) if (cell.value) byAddr.set(cell.address, cell.value);
    }
    firstRowByCol.forEach((firstRow, letter) => {
      const texts: string[] = [];
      for (let r = Math.max(1, firstRow - 6); r < firstRow; r++) {
        const raw = (byAddr.get(`${letter}${r}`) || '').replace(/\s+/g, ' ').trim();
        // Tên công ty, địa chỉ, hotline ở đầu file không phải tiêu đề của cột giá
        if (raw && /\p{L}/u.test(raw) && !isLetterhead(raw) && !texts.includes(raw)) texts.push(raw.slice(0, 160));
      }
      if (texts.length > 0) columns[letter] = texts;
    });
    return { sheet_name: sheetName, columns };
  }
}

/** Bản ghi nhớ của lần đọc lại trước bị đứt sau khi đã xoá dữ liệu cũ */
function readPendingCarry(file: string): { previous: PreviousAnswer[]; manualEdits: ManualEditsSnapshot } | null {
  if (!fs.existsSync(file)) return null;
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8')) as { previous?: PreviousAnswer[]; manualEdits?: ManualEditsSnapshot };
    if (!Array.isArray(data.previous) || !data.manualEdits || !Array.isArray(data.manualEdits.items)) return null;
    return { previous: data.previous, manualEdits: data.manualEdits };
  } catch {
    return null;
  }
}

/**
 * Đọc lại giữ ngày hiệu lực người dùng đã chọn, và ngày của bản chỉnh sửa (chép từ bảng đã duyệt).
 * Ngày máy tự nhận ở lần đọc trước thì đọc lại theo file, để lần đọc mới sửa được ngày nhận sai.
 */
export function keptEffectiveFrom(
  batch: { effectiveFrom: string | null; versionNumber: number },
  previous: Array<{ questionKey: string; answeredBy: string }>,
): string | null {
  if (!batch.effectiveFrom) return null;
  if (batch.versionNumber > 1) return batch.effectiveFrom;
  const chosenByPerson = previous.some((a) => a.questionKey === 'BATCH_EFFECTIVE_FROM' && a.answeredBy !== 'SYSTEM_EXTRACTOR');
  return chosenByPerson ? batch.effectiveFrom : null;
}
