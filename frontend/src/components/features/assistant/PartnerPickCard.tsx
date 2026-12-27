'use client';

import { useState } from 'react';
import { Button, Input, Select } from '@/components/ui';
import { usePartners } from '@/hooks/usePricingQueries';

const NEW = 'NEW';

interface Props {
  file: File;
  /** Lý do máy chủ trả về (vd. tên gần giống đại lý đã có) */
  reason: string;
  busy: boolean;
  onSend: (partnerId: string) => void;
  onDrop: () => void;
  /** Trong khung tiến độ: không viền riêng, theo dòng của danh sách */
  compact?: boolean;
}

/**
 * Câu máy chủ gọi đại lý là "nhà cung cấp" (khung nạp file cũ dùng chữ đó); thẻ này dùng "đại lý"
 * và mục "Đại lý mới…", nên đổi chữ cho khớp lựa chọn đang thấy. Không phải "nhà cung cấp AI".
 */
export function partnerReasonText(reason: string): string {
  return reason
    .replace(/"Nhà cung cấp mới"/g, '"Đại lý mới…"')
    .replace(/nhà cung cấp(?! AI)/g, 'đại lý')
    .replace(/Nhà cung cấp(?! AI)/g, 'Đại lý');
}

/**
 * File không tự nhận ra đại lý (thường là ảnh, PDF): hỏi ngay ở màn đầu, giữ sẵn file để đọc lại
 * mà không phải chọn file lần nữa.
 */
export function PartnerPickCard({ file, reason, busy, onSend, onDrop, compact }: Props) {
  const { data: partners = [] } = usePartners();
  const [partnerId, setPartnerId] = useState('');
  const [newName, setNewName] = useState('');
  const chosen = partnerId === NEW ? newName.trim() : partnerId;
  const fileName = file.name.normalize('NFC');
  return (
    <li className={`space-y-2 bg-amber-50 px-4 py-3 text-left text-sm ${compact ? '' : 'rounded-xl border border-amber-300'}`}>
      <p className="font-semibold text-slate-900">
        File này của đại lý nào?{' '}
        <span className={`font-normal text-slate-600 ${compact ? 'block truncate' : '[overflow-wrap:anywhere]'}`} title={fileName}>
          {fileName}
        </span>
      </p>
      <p className="text-xs text-slate-700">{partnerReasonText(reason)}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={partnerId} onChange={(e) => setPartnerId(e.target.value)} aria-label={`Đại lý của file ${fileName}`}>
          <option value="">Chọn đại lý…</option>
          {partners.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
          <option value={NEW}>Đại lý mới…</option>
        </Select>
        {partnerId === NEW && (
          <Input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            maxLength={60}
            placeholder="Tên đại lý mới"
            aria-label="Tên đại lý mới"
          />
        )}
        <Button variant="dark" type="button" disabled={busy || !chosen} onClick={() => onSend(chosen)}>
          Đọc file này
        </Button>
        <Button variant="link" type="button" onClick={onDrop}>
          Bỏ qua
        </Button>
      </div>
    </li>
  );
}
