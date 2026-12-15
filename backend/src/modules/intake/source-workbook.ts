/**
 * Đọc nguyên văn mọi ô của file gốc để tra cứu. Không hiểu bảng, không lọc: bảng nào máy chưa
 * chuyển được thành giá (container, phí phát, vùng xa, hàng nhập) người dùng vẫn xem được.
 */
import AdmZip from 'adm-zip';
import { XMLParser } from 'fast-xml-parser';

export interface SourceCell {
  address: string;
  value: string;
}

export interface SourceRow {
  row: number;
  cells: SourceCell[];
}

export interface SourceSheet {
  name: string;
  rows: SourceRow[];
}

export interface SourceHit extends SourceRow {
  sheet: string;
}

export interface SourceSearchResult {
  sheets: Array<{ name: string; rows: number }>;
  results: SourceHit[];
  total: number;
  offset: number;
  limit: number;
}

type XmlNode = Record<string, unknown>;

const list = (value: unknown): XmlNode[] => (Array.isArray(value) ? value : value === undefined ? [] : [value]) as XmlNode[];
const node = (value: unknown): XmlNode => (value && typeof value === 'object' ? (value as XmlNode) : {});
const textOf = (value: unknown): string => String(node(value)['#text'] ?? (typeof value === 'object' ? '' : value ?? ''));

export function readSourceSheets(buffer: Buffer): SourceSheet[] {
  const zip = new AdmZip(buffer);
  const xml = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    parseTagValue: false,
    processEntities: true,
    maxTotalExpansions: 1e9,
  } as ConstructorParameters<typeof XMLParser>[0]);
  const parse = (name: string): XmlNode => {
    const entry = zip.getEntry(name);
    return entry ? (xml.parse(entry.getData().toString('utf8')) as XmlNode) : {};
  };

  const shared = list(node(parse('xl/sharedStrings.xml').sst).si).map((item) =>
    item.t !== undefined ? textOf(item.t) : list(item.r).map((run) => textOf(run.t)).join(''),
  );
  const targets = new Map(
    list(node(parse('xl/_rels/workbook.xml.rels').Relationships).Relationship).map((rel) => [String(rel['@_Id']), String(rel['@_Target'])]),
  );

  return list(node(node(parse('xl/workbook.xml').workbook).sheets).sheet).flatMap((sheet) => {
    const target = targets.get(String(sheet['@_r:id']));
    if (!target) return [];
    const path = `xl/${target.replace(/^\/?(xl\/)?/, '').replace(/^\.\//, '')}`;
    const rows = list(node(node(parse(path).worksheet).sheetData).row).flatMap((row) => {
      const cells = list(row.c).flatMap((cell): SourceCell[] => {
        const type = cell['@_t'];
        const raw = type === 'inlineStr'
          ? textOf(node(cell.is).t)
          : type === 's' && cell.v !== undefined
            ? shared[Number(textOf(cell.v))] ?? ''
            : textOf(cell.v);
        const value = raw.replace(/\s+/g, ' ').trim();
        return value ? [{ address: String(cell['@_r']), value }] : [];
      });
      return cells.length ? [{ row: Number(row['@_r']), cells }] : [];
    });
    return [{ name: String(sheet['@_name']), rows }];
  });
}

/** Bỏ dấu để gõ "phi phat" vẫn ra "Phí phát" */
const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();

/**
 * Có từ khóa: mọi dòng chứa đủ các từ (trong một sheet hoặc cả file).
 * Không có từ khóa: lần lượt các dòng của một sheet.
 */
export function searchSheets(
  sheets: SourceSheet[],
  /** row: mở sheet ngay tại dòng này */
  query: { q?: string; sheet?: string; offset?: number; limit?: number; row?: number },
): SourceSearchResult {
  const terms = fold(query.q ?? '').split(/\s+/).filter(Boolean);
  const scope = query.sheet ? sheets.filter((s) => s.name === query.sheet) : terms.length ? sheets : sheets.slice(0, 1);
  const hits: SourceHit[] = [];
  for (const sheet of scope) {
    for (const row of sheet.rows) {
      if (terms.length) {
        const text = fold(row.cells.map((c) => c.value).join(' '));
        if (!terms.every((term) => text.includes(term))) continue;
      }
      hits.push({ sheet: sheet.name, ...row });
    }
  }
  const at = query.row ? hits.findIndex((hit) => hit.row >= query.row!) : -1;
  const offset = at >= 0 ? at : Math.max(0, query.offset ?? 0);
  const limit = Math.min(100, Math.max(1, query.limit ?? 50));
  return {
    sheets: sheets.map((s) => ({ name: s.name, rows: s.rows.length })),
    results: hits.slice(offset, offset + limit),
    total: hits.length,
    offset,
    limit,
  };
}

/** Ảnh và khung chữ nằm đè lên sheet: không phải ô nên bộ đọc không lấy được */
export interface UnreadObjects {
  sheetName: string;
  pictures: number;
  cellAddress: string;
  texts: string[];
}

/** Ảnh nhỏ hơn mức này thường là logo, biểu tượng */
const SMALL_PICTURE_BYTES = 30 * 1024;

export function findUnreadObjects(buffer: Buffer): UnreadObjects[] {
  const zip = new AdmZip(buffer);
  const read = (name: string) => zip.getEntry(name)?.getData().toString('utf8') ?? '';
  const relations = (part: string) => {
    const rels = read(part.replace(/([^/]+)$/, '_rels/$1.rels'));
    return [...rels.matchAll(/<Relationship\b[^>]*>/g)].map(([tag]) => {
      const target = /Target="([^"]+)"/.exec(tag)?.[1] ?? '';
      const path = target.startsWith('/') ? target.slice(1) : `${part.replace(/[^/]+$/, '')}${target}`;
      // "xl/worksheets/../drawings/a.xml" -> "xl/drawings/a.xml"
      return { id: /Id="([^"]+)"/.exec(tag)?.[1] ?? '', path: path.replace(/[^/]+\/\.\.\//g, '') };
    });
  };
  const sheetPaths = new Map(relations('xl/workbook.xml').map((rel) => [rel.id, rel.path]));
  return [...read('xl/workbook.xml').matchAll(/<sheet\b[^>]*>/g)].flatMap(([tag]) => {
    const sheetName = (/name="([^"]*)"/.exec(tag)?.[1] ?? '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
    const sheetPath = sheetPaths.get(/r:id="([^"]+)"/.exec(tag)?.[1] ?? '');
    if (!sheetPath) return [];
    const found: UnreadObjects = { sheetName, pictures: 0, cellAddress: '', texts: [] };
    for (const drawing of relations(sheetPath).filter((rel) => /\/drawings\/[^/]+\.xml$/.test(rel.path))) {
      const xml = read(drawing.path);
      const media = new Map(relations(drawing.path).map((rel) => [rel.id, rel.path]));
      for (const [anchor] of xml.matchAll(/<xdr:(?:twoCellAnchor|oneCellAnchor|absoluteAnchor)\b[\s\S]*?<\/xdr:(?:twoCellAnchor|oneCellAnchor|absoluteAnchor)>/g)) {
        const col = /<xdr:from>[\s\S]*?<xdr:col>(\d+)</.exec(anchor)?.[1];
        const row = /<xdr:from>[\s\S]*?<xdr:row>(\d+)</.exec(anchor)?.[1];
        const at = col && row ? `${String.fromCharCode(65 + (Number(col) % 26))}${Number(row) + 1}` : '';
        const embed = /r:embed="([^"]+)"/.exec(anchor)?.[1];
        const size = embed ? zip.getEntry(media.get(embed) ?? '')?.header.size ?? 0 : 0;
        const text = [...anchor.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join(' ').replace(/\s+/g, ' ').trim();
        // Khung chữ ngắn là tiêu đề trang trí ("PRICE LIST")
        const isPicture = size >= SMALL_PICTURE_BYTES;
        const isNote = text.length >= 40;
        if (isPicture) found.pictures += 1;
        if (isNote) found.texts.push(text.slice(0, 300));
        if ((isPicture || isNote) && !found.cellAddress) found.cellAddress = at;
      }
    }
    return found.pictures || found.texts.length ? [found] : [];
  });
}
