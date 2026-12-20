import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '@infrastructure/prisma/prisma.service';

/** Thông tin công ty in trên phiếu báo giá. Ô để trống thì phiếu không in ô đó. */
export interface QuoteDocumentSettings {
  company_name: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  tax_code: string;
  /** Ảnh logo dạng data URL (PNG/JPEG/WebP), rỗng = không in logo */
  logo_data_url: string;
  /** Điều khoản in cuối phiếu, mỗi dòng một ý */
  terms: string;
}

export const QUOTE_DOCUMENT_KEY = 'quote_document';

export const DEFAULT_QUOTE_DOCUMENT: QuoteDocumentSettings = {
  company_name: 'K33 Express & Logistics',
  address: '',
  phone: '',
  email: '',
  website: '',
  tax_code: '',
  logo_data_url: '',
  terms: '',
};

/** Logo tối đa ~300 KB sau khi mã hóa; không nhận SVG (có thể chứa mã chạy). */
export const LOGO_MAX_CHARS = 400_000;
const LOGO_PATTERN = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;

@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async quoteDocument(): Promise<QuoteDocumentSettings> {
    const row = await this.prisma.appSetting.findUnique({ where: { key: QUOTE_DOCUMENT_KEY } });
    if (!row) return { ...DEFAULT_QUOTE_DOCUMENT };
    try {
      const saved = JSON.parse(row.value) as Partial<QuoteDocumentSettings>;
      return { ...DEFAULT_QUOTE_DOCUMENT, ...pick(saved) };
    } catch {
      return { ...DEFAULT_QUOTE_DOCUMENT };
    }
  }

  async saveQuoteDocument(input: Partial<QuoteDocumentSettings>, username: string): Promise<QuoteDocumentSettings> {
    const next = { ...(await this.quoteDocument()), ...pick(input) };
    next.company_name = next.company_name.trim();
    if (!next.company_name) throw new BadRequestException('Tên công ty không được để trống.');
    if (next.logo_data_url && (next.logo_data_url.length > LOGO_MAX_CHARS || !LOGO_PATTERN.test(next.logo_data_url))) {
      throw new BadRequestException('Logo phải là ảnh PNG, JPG hoặc WebP, tối đa khoảng 300 KB.');
    }
    const value = JSON.stringify(next);
    await this.prisma.appSetting.upsert({
      where: { key: QUOTE_DOCUMENT_KEY },
      create: { key: QUOTE_DOCUMENT_KEY, value, updatedBy: username },
      update: { value, updatedBy: username },
    });
    return next;
  }
}

/** Chỉ giữ các ô đã biết, kiểu chuỗi; bỏ khoảng trắng thừa hai đầu (trừ điều khoản giữ xuống dòng). */
function pick(input: Partial<QuoteDocumentSettings>): Partial<QuoteDocumentSettings> {
  const out: Partial<QuoteDocumentSettings> = {};
  for (const key of Object.keys(DEFAULT_QUOTE_DOCUMENT) as Array<keyof QuoteDocumentSettings>) {
    const v = input[key];
    if (typeof v === 'string') out[key] = key === 'terms' ? v.replace(/\r\n/g, '\n').trim() : v.trim();
  }
  return out;
}
