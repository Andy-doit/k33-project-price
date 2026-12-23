'use client';

import { useState } from 'react';
import { Copy } from 'lucide-react';
import { Button } from '@/components/ui';
import { supplierMessage, type SupplierQuestion } from '@/lib/interview';
import type { ToastNotice } from '@/types/pricing';

interface Props {
  list: SupplierQuestion[];
  partnerName: string;
  filename: string;
  /** Bảng đã duyệt: câu PPXD/VAT/tỷ giá không sửa ở đây được nữa */
  approved?: boolean;
  onNotify: (notice: ToastNotice) => void;
}

/** Các câu đã chọn "Chưa rõ – hỏi đại lý", gom lại để gửi đại lý một lần */
export function SupplierQuestionsCard({ list, partnerName, filename, approved = false, onNotify }: Props) {
  const [showText, setShowText] = useState(false);
  if (list.length === 0) return null;
  const message = supplierMessage(partnerName, filename, list);
  const canEdit = approved ? list.filter((x) => x.lateEditable) : list;
  const reupload = list.filter((x) => !x.lateEditable);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      onNotify({ type: 'success', message: `Đã chép ${list.length} câu, dán vào Zalo hoặc email gửi đại lý.` });
    } catch {
      // Trình duyệt chặn chép: hiện đoạn chữ để người dùng tự chọn
      setShowText(true);
    }
  };

  return (
    <section aria-label="Cần hỏi đại lý" className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-slate-900">Cần hỏi đại lý ({list.length})</p>
        <Button variant="secondary" type="button" onClick={() => void copy()}>
          <Copy aria-hidden className="size-3.5" /> Sao chép để gửi
        </Button>
      </div>
      <ol className="list-decimal space-y-1 pl-5 text-slate-800">
        {list.map((x) => (
          <li key={x.id}>
            {x.sheet && <span className="font-medium">Sheet {x.sheet}: </span>}
            {x.text}
          </li>
        ))}
      </ol>
      <p className="text-xs text-slate-600">
        Các sheet này đang khóa báo giá.
        {canEdit.length > 0 && <> Khi đại lý trả lời, bấm &quot;Sửa câu trả lời&quot; ở sheet đó trong phần &quot;Từng sheet&quot;.</>}
        {reupload.length > 0 &&
          (approved ? (
            <> Câu PPXD, VAT hoặc tỷ giá không sửa được ở bảng đã duyệt: khi đại lý trả lời, mở &quot;Màn chi tiết&quot;, bấm &quot;Tạo bản chỉnh sửa&quot; rồi sửa câu đó ở bản mới và duyệt lại.</>
          ) : (
            reupload.some((x) => x.tax) ? (
              <> Còn câu PPXD hoặc VAT chờ đại lý thì chưa duyệt được bảng này.</>
            ) : (
              <> Câu tỷ giá chỉ sửa được trước khi duyệt.</>
            )
          ))}
      </p>
      {showText && (
        <textarea
          name="supplier-questions"
          aria-label="Đoạn chữ gửi đại lý"
          readOnly
          rows={Math.min(10, list.length + 3)}
          className="w-full rounded-md border border-slate-300 p-2 text-xs"
          value={message}
          onFocus={(e) => e.currentTarget.select()}
        />
      )}
    </section>
  );
}
