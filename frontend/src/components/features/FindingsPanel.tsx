'use client';

import React, { useState } from 'react';
import { Badge } from '@radix-ui/themes';
import { CheckCircle2, ChevronDown, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui';
import { parseCellAddress, SourceGrid } from '@/components/blocks/SourceGrid';

export interface Finding {
  code: string;
  severity: string;
  sheetName: string;
  cellAddress: string;
  titleVi: string;
  detailVi: string;
  key: string;
  reviewed: boolean;
  answered: boolean;
  must_confirm: boolean;
}

/** Loại mà lỗi có thể nằm ở chính con số, sửa được bằng ô giá. */
const PRICE_FIXABLE = new Set(['SINGLE_PRICE_CELL', 'PRICE_DROP', 'WEIGHT_OVERLAP', 'TEXT_RATE_NUMBER']);

/** Loại phải chọn câu trả lời (làm thay đổi bảng giá) nên trả lời ở Trợ lý bảng giá. */
export const ANSWER_IN_STEP1 = new Set(['SINGLE_PRICE_CELL', 'DIM_DIVISOR_UNKNOWN', 'MISSING_CURRENCY', 'FIXED_FX_AMBIGUOUS_CURRENCY']);

/** Tên dễ hiểu và việc cần làm cho từng loại. Không có trong bảng thì dùng tiêu đề của hệ thống. */
const GUIDE: Record<string, { title: string; todo: string }> = {
  SINGLE_PRICE_CELL: { title: 'Ô giá đứng một mình', todo: 'Mở file gốc xem đây là giá cước hay khoản phí, rồi trả lời ở Trợ lý bảng giá. Nếu là phí, chọn "bỏ khỏi bảng giá".' },
  MISSING_CURRENCY: { title: 'Giá không ghi loại tiền', todo: 'Hỏi nhà cung cấp là USD hay VND, rồi trả lời ở Trợ lý bảng giá. Chưa trả lời thì các giá này không được báo.' },
  // Việc cần làm của khoảng hở tùy mốc cân: xem weightGapTodo
  WEIGHT_GAP: { title: 'Thiếu giá cho một khoảng cân', todo: '' },
  WEIGHT_OVERLAP: { title: 'Một mức cân có hai giá', todo: 'Hệ thống đang lấy dòng nhẹ hơn. Nếu hãng muốn lấy dòng nặng hơn thì sửa lại.' },
  PRICE_DROP: { title: 'Cân nặng hơn mà giá rẻ hơn', todo: 'So với file gốc. Nếu file ghi sai, hỏi lại hãng rồi sửa ô giá.' },
  CHANNEL_OFF: { title: 'Tuyến đang tạm ngưng (OFF)', todo: 'Không cần sửa. Báo giá tuyến này sẽ bị chặn.' },
  STALE_EFFECTIVE_DATE: { title: 'Bảng ghi ngày áp dụng đã cũ', todo: 'Hỏi hãng bảng này còn dùng không.' },
  VAT_TRUNCATED: { title: 'Câu về VAT trong file bị cụt', todo: 'Hỏi hãng nội dung đầy đủ. Hệ thống đang tạm tính là chưa gồm VAT.' },
  DIM_DIVISOR_UNKNOWN: { title: 'Không rõ hệ số cân quy đổi (DIM)', todo: 'Chọn hệ số đúng của hãng ở Trợ lý bảng giá. Đang tạm chia 5000.' },
  FIXED_FX_AMBIGUOUS_CURRENCY: { title: 'Tỷ giá không ghi loại ngoại tệ', todo: 'Chọn CAD hay USD ở Trợ lý bảng giá.' },
  SURCHARGE_BOUNDARY_GAP: { title: 'Phụ phí hở đúng mốc ranh giới', todo: 'Hỏi hãng đúng mốc đó tính theo mức nào.' },
  MISSING_ZONE_COVERAGE: { title: 'Một số nước chưa có giá', todo: 'Không cần sửa nếu không gửi tới các nước đó.' },
  TIER_CLIFF: { title: 'Giá nhảy bậc khi qua mốc cân', todo: 'Chỉ để biết. Hệ thống báo đúng như bảng.' },
  TEXT_RATE_NUMBER: { title: 'Giá viết bằng chữ "/kg"', todo: 'Chỉ để biết. Hệ thống đã đọc thành giá theo kg.' },
  UNREAD_OBJECTS: { title: 'Ảnh hoặc khung chữ hệ thống không đọc', todo: 'Tải file gốc, mở sheet này xem có phụ phí hay mã vùng cần nhớ không.' },
  UNCALCULATED_FORMULA: { title: 'Ô công thức chưa có kết quả', todo: 'Mở file bằng Excel, lưu lại rồi nạp lại để hệ thống đọc được số trong các ô này.' },
  CSV_ROWS_SKIPPED: { title: 'Ô trong file CSV không đọc thành giá', todo: 'Tải file gốc xem các dòng được nêu. Nếu là giá thật (vd. "Liên hệ"), hỏi hãng, sửa file rồi nạp lại; nếu không phải giá thì bấm "Đúng rồi".' },
  MERGED_EMPTY: { title: 'Ô gộp để trống', todo: 'Chỉ để biết. Hệ thống không tự điền giá.' },
};

/** Câu "làm tròn thế nào" chỉ được hỏi cho giá theo kg từ mốc này (backend pricing-rules ABOVE_KG) */
const ROUNDING_QUESTION_FROM_KG = 20;

/**
 * Khoảng hở dưới 20 kg không có câu "làm tròn thế nào" để trả lời, nên không được chỉ người dùng đi tìm câu đó
 * (góp ý v1 S-02). Mốc trên của khoảng hở đọc từ chữ cảnh báo ("10–11kg").
 */
export function weightGapTodo(findings: Array<Pick<Finding, 'titleVi' | 'detailVi'>>): string {
  const uppers = findings.flatMap((f) =>
    Array.from(`${f.titleVi} ${f.detailVi}`.matchAll(/(\d+(?:[.,]\d+)?)\s*–\s*(\d+(?:[.,]\d+)?)\s*kg/g), (m) => Number(m[2].replace(',', '.'))),
  );
  const below = uppers.some((kg) => kg < ROUNDING_QUESTION_FROM_KG);
  const above = uppers.length === 0 || uppers.some((kg) => kg >= ROUNDING_QUESTION_FROM_KG);
  const parts = ['Cân lẻ nằm giữa hai mốc đang bị chặn báo giá.'];
  if (above) parts.push('Giá theo kg từ 20 kg trở lên: trả lời câu "làm tròn thế nào" ở Trợ lý, chọn làm tròn lên 1 kg thì hết.');
  if (below) {
    parts.push(
      'Khoảng hở dưới 20 kg không có câu đó: hỏi hãng cân lẻ tính theo mốc nào rồi sửa giá, hoặc trả lời câu AI hỏi về cách làm tròn nếu Trợ lý có.',
    );
  }
  parts.push('Không nhận cân đó thì bấm "Đúng rồi".');
  return parts.join(' ');
}

const LEVELS = [
  { severity: 'BLOCKER', label: 'Phải xử lý trước khi chốt duyệt', color: 'red' },
  { severity: 'WARNING', label: 'Nên kiểm tra', color: 'amber' },
  { severity: 'INFO', label: 'Chỉ để biết', color: 'gray' },
] as const;

/** "D7, C8" hay "Ô A54 · Sheet X" -> ô đầu tiên dạng A1; không có thì null. */
export function firstCell(address: string): string | null {
  const found = address.match(/(?<![A-Za-z0-9])[A-Z]{1,3}\d{1,6}(?![A-Za-z0-9])/)?.[0];
  return found && parseCellAddress(found) ? found : null;
}

interface FindingsPanelProps {
  batchId: string;
  findings: Finding[];
  rateSheets: string[];
  locked: boolean;
  onOpenPrices: (sheet: string, cell: string | null) => void;
  onGoTasks: () => void;
  onEditPrice: (sheet: string, cell: string) => void;
  onReview: (keys: string[], done: boolean) => void;
  saving: boolean;
  /** Bảng đang dùng: chỉ sửa được trên bản chỉnh sửa */
  onCreateRevision?: () => void;
  revisionLabel?: string;
  creatingRevision?: boolean;
}

export function FindingsPanel({
  batchId, findings, rateSheets, locked, onOpenPrices, onGoTasks, onEditPrice, onReview, saving, onCreateRevision, revisionLabel, creatingRevision,
}: FindingsPanelProps) {
  const [openCode, setOpenCode] = useState<string | null>(null);
  const [shownGrid, setShownGrid] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const pending = findings.filter((f) => !f.reviewed);
  const done = findings.filter((f) => f.reviewed);

  const groups = new Map<string, Finding[]>();
  for (const f of pending) groups.set(f.code, [...(groups.get(f.code) ?? []), f]);

  if (findings.length === 0) {
    return (
      <p className="flex items-center gap-2 px-5 py-8 text-sm text-emerald-800">
        <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Không có chỗ nào cần kiểm tra.
      </p>
    );
  }

  return (
    <div className="space-y-4 px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {locked ? (
          <p className="max-w-3xl text-sm text-slate-700">
            Bảng này đã duyệt và đang dùng, còn <strong>{pending.length} lưu ý</strong> chưa ai đánh dấu đã kiểm. Bấm một dòng để xem.
            Thấy cần sửa thì tạo bản chỉnh sửa, xử lý trên bản đó rồi duyệt lại; bảng đang dùng vẫn báo giá bình thường tới khi bản mới được duyệt.
          </p>
        ) : (
          <p className="text-sm text-slate-700">
            Còn <strong>{pending.length} chỗ</strong> cần xem{done.length > 0 && `, đã xong ${done.length}`}. Bấm một dòng để biết phải làm gì.
          </p>
        )}
        {locked && onCreateRevision && pending.length > 0 && (
          <Button variant="dark" type="button" disabled={creatingRevision} onClick={onCreateRevision}>
            {creatingRevision ? 'Đang tạo bản chỉnh sửa…' : revisionLabel ?? 'Tạo bản chỉnh sửa để xử lý'}
          </Button>
        )}
        {!locked && (
          <Button variant="primary" type="button" onClick={onGoTasks}>
            Trả lời câu hỏi ở Trợ lý →
          </Button>
        )}
      </div>

      {LEVELS.map((level) => {
        const rows = Array.from(groups.entries()).filter(([, list]) => (list[0].must_confirm ? 'BLOCKER' : list[0].severity) === level.severity);
        if (rows.length === 0) return null;
        return (
          <section key={level.severity} aria-label={level.label}>
            <h4 className="mb-1.5">
              <Badge color={level.color} size="2">
                {level.label} · {rows.length}
              </Badge>
            </h4>
            <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
              {rows.map(([code, list]) => {
                const open = openCode === code;
                const known = GUIDE[code];
                const guide = known
                  ? { ...known, todo: code === 'WEIGHT_GAP' ? weightGapTodo(list) : known.todo }
                  : { title: list[0].titleVi, todo: 'Mở file gốc để đối chiếu.' };
                const visible = showAll ? list : list.slice(0, 5);
                return (
                  <li key={code}>
                    <Button
                      variant="plain"
                      type="button"
                      aria-expanded={open}
                      onClick={() => {
                        setOpenCode(open ? null : code);
                        setShownGrid(null);
                        setShowAll(false);
                      }}
                      className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm hover:bg-slate-50"
                    >
                      {open ? <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" /> : <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />}
                      <span className="font-semibold text-slate-900">{guide.title}</span>
                      <span className="ml-auto shrink-0 text-xs tabular-nums text-slate-500">{list.length} chỗ</span>
                    </Button>
                    {open && (
                      <div className="space-y-2 border-t border-slate-100 bg-slate-50/60 px-3 py-3">
                        <p className="text-sm text-slate-900">
                          <strong>Làm gì:</strong> {guide.todo}
                        </p>
                        {!locked && list.length > 1 && !ANSWER_IN_STEP1.has(code) && (
                          <Button variant="secondary" size="1" type="button" disabled={saving} onClick={() => onReview(list.slice(0, 500).map((f) => f.key), true)}>
                            Đã kiểm cả {list.length} chỗ, đúng rồi
                          </Button>
                        )}
                        <ul className="space-y-2">
                          {visible.map((f, index) => {
                            const key = `${code}:${index}`;
                            const cell = firstCell(f.cellAddress);
                            return (
                              <li key={f.key} className="rounded-md border border-slate-200 bg-white p-2.5">
                                <div className="text-xs font-bold text-slate-900">
                                  {f.sheetName}
                                  {cell && ` · ô ${cell}`}
                                </div>
                                <p className="mt-0.5 text-xs text-slate-600">{f.detailVi}</p>
                                <div className="mt-2 flex flex-wrap items-center gap-3">
                                  {!locked && cell && PRICE_FIXABLE.has(code) && rateSheets.includes(f.sheetName) && (
                                    <Button variant="primary" size="1" type="button" onClick={() => onEditPrice(f.sheetName, cell)}>
                                      Sửa giá
                                    </Button>
                                  )}
                                  {!locked && ANSWER_IN_STEP1.has(code) && (
                                    <Button variant="success" size="1" type="button" onClick={onGoTasks}>
                                      Trả lời ở Trợ lý →
                                    </Button>
                                  )}
                                  {!locked && !ANSWER_IN_STEP1.has(code) && (
                                    <Button variant="success" size="1" type="button" disabled={saving} onClick={() => onReview([f.key], true)}>
                                      Đúng rồi ✓
                                    </Button>
                                  )}
                                  {cell && (
                                    <Button variant="link" type="button" aria-expanded={shownGrid === key} onClick={() => setShownGrid(shownGrid === key ? null : key)}>
                                      {shownGrid === key ? 'Ẩn file gốc' : 'Xem trong file gốc'}
                                    </Button>
                                  )}
                                  {rateSheets.includes(f.sheetName) && (
                                    <Button variant="link" type="button" onClick={() => onOpenPrices(f.sheetName, cell)}>
                                      Mở trong bảng giá →
                                    </Button>
                                  )}
                                </div>
                                {cell && shownGrid === key && (
                                  <div className="mt-2">
                                    <SourceGrid batchId={batchId} sheet={f.sheetName} cell={cell} />
                                  </div>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                        {list.length > visible.length && (
                          <Button variant="link" type="button" onClick={() => setShowAll(true)}>
                            Hiện đủ {list.length} chỗ
                          </Button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      {done.length > 0 && (
        <section aria-label="Đã xong">
          <Button variant="link" type="button" aria-expanded={showDone} onClick={() => setShowDone((v) => !v)}>
            {showDone ? 'Ẩn' : 'Xem'} {done.length} chỗ đã xong
          </Button>
          {showDone && (
            <ul className="mt-2 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
              {done.map((f) => (
                <li key={f.key} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs text-slate-700">
                  <span>
                    <strong>{GUIDE[f.code]?.title ?? f.titleVi}</strong> · {f.sheetName}
                    {firstCell(f.cellAddress) && ` · ô ${firstCell(f.cellAddress)}`}
                  </span>
                  {f.answered && <span className="text-slate-500">đã trả lời ở Trợ lý</span>}
                  {!locked && !f.answered && (
                    <Button variant="link" type="button" disabled={saving} onClick={() => onReview([f.key], false)}>
                      Hoàn tác
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
