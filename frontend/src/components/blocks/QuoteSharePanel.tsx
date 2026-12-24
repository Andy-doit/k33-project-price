'use client';

import React, { useState } from 'react';
import { Check, Copy, Link2 } from 'lucide-react';
import { Button, Input } from '@/components/ui';
import { useCreateQuoteShare, useQuoteShares, useRevokeQuoteShare } from '@/hooks/useWorkspace';
import { formatDateTime } from '@/lib/datetime';

const errorText = (err: unknown) => (err instanceof Error ? err.message : 'Lỗi không xác định');

/**
 * Gửi phiếu cho khách bằng link: khách mở không cần đăng nhập, chỉ thấy phần phiếu gửi khách.
 * Link hết hạn theo hạn hiệu lực của phiếu (tối đa 30 ngày) và thu hồi được bất cứ lúc nào.
 */
export function QuoteSharePanel({ code }: { code: string }) {
  const { data: shares = [] } = useQuoteShares(code);
  const create = useCreateQuoteShare();
  const revoke = useRevokeQuoteShare();
  const [fresh, setFresh] = useState<{ id: string; url: string } | null>(null);
  const [copied, setCopied] = useState<'idle' | 'done' | 'failed'>('idle');
  const live = shares.filter((s) => !s.revoked && Date.parse(s.expires_at) > Date.now());

  const make = () =>
    create.mutate(code, {
      onSuccess: (s) => {
        setFresh({ id: s.id, url: `${window.location.origin}/q/${s.token}` });
        setCopied('idle');
      },
    });

  const copy = async () => {
    if (!fresh) return;
    try {
      await navigator.clipboard.writeText(fresh.url);
      setCopied('done');
    } catch {
      // Trình duyệt chặn chép tự động (chưa cho quyền, trang không an toàn): nói rõ, chỉ cách chép tay
      setCopied('failed');
    }
  };

  return (
    <section aria-label="Gửi link cho khách" className="flex flex-col gap-3 rounded-lg border border-slate-200 p-3 text-xs print:hidden">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="font-bold text-slate-800">Gửi link cho khách</div>
          <div className="text-slate-500">Khách mở không cần đăng nhập. Link hết hạn cùng hạn báo giá và thu hồi được.</div>
        </div>
        <Button variant="secondary" size="1" type="button" onClick={make} disabled={create.isPending}>
          <Link2 className="size-3.5" aria-hidden="true" />
          {create.isPending ? 'Đang tạo…' : 'Tạo link'}
        </Button>
      </div>
      {create.isError && <p role="alert" className="text-rose-700">{errorText(create.error)}</p>}
      {fresh && (
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <Input aria-label="Link báo giá" readOnly value={fresh.url} className="min-w-0 flex-1 font-mono" onFocus={(e) => e.currentTarget.select()} />
            <Button variant="primary" size="1" type="button" onClick={() => void copy()}>
              {copied === 'done' ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
              {copied === 'done' ? 'Đã chép' : 'Chép link'}
            </Button>
          </div>
          {copied === 'failed' && (
            <p role="alert" className="text-rose-700">Chưa chép được tự động. Bấm vào ô link rồi nhấn Ctrl+C để chép.</p>
          )}
          <p className="text-slate-500">Link chỉ hiện một lần. Cần gửi lại thì tạo link mới.</p>
        </div>
      )}
      {live.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded-md border border-slate-100">
          {live.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2">
              <span className="text-slate-700 tabular-nums">
                Tạo {formatDateTime(s.created_at)} · hết hạn {formatDateTime(s.expires_at)} ·{' '}
                {s.view_count > 0 ? `khách đã mở ${s.view_count} lần, lần cuối ${formatDateTime(s.last_viewed_at ?? s.created_at)}` : 'khách chưa mở'}
              </span>
              <Button
                variant="softDanger"
                size="1"
                type="button"
                disabled={revoke.isPending}
                onClick={() => {
                  revoke.mutate(s.id);
                  if (fresh?.id === s.id) setFresh(null);
                }}
              >
                Thu hồi
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
