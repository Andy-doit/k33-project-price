'use client';

import { Button, Input, Select, TextArea } from '@/components/ui';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Upload } from 'lucide-react';
import { fetchApi } from '@/lib/api-client';
import { PartnerSkillsTab } from '@/components/features/PartnerSkillsTab';
import type { ToastNotice } from '@/types/pricing';
import { actorName } from '@/lib/assistant';
import { useConfirm } from '@/components/blocks/ConfirmDialog';

interface GuidanceDoc {
  id: string;
  scope: 'GLOBAL' | 'PARTNER';
  partner_name: string | null;
  title: string;
  version: number;
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
  brief: string;
  content_chars: number;
}

const KEY = ['guidance-docs'];
const BRIEF_LIMIT = 4000;
const STATUS_LABEL = { DRAFT: 'Nháp', ACTIVE: 'Đang dùng', ARCHIVED: 'Đã tắt' } as const;
const NEW_PARTNER = '__NEW__';
const FIELD = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800';

function GuidancePanel({ onNotify }: { onNotify: (notice: ToastNotice) => void }) {
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const { data: docs = [], isLoading, isError, refetch } = useQuery({
    queryKey: KEY,
    queryFn: () => fetchApi<GuidanceDoc[]>('/api/v1/guidance'),
  });
  const { data: partners = [] } = useQuery({
    queryKey: ['guidance-partners'],
    queryFn: () => fetchApi<Array<{ id: string; name: string }>>('/api/v1/guidance/partners'),
  });
  const [newPartner, setNewPartner] = useState('');
  const [scope, setScope] = useState<'GLOBAL' | 'PARTNER'>('GLOBAL');
  const [partner, setPartner] = useState('');
  const [briefDrafts, setBriefDrafts] = useState<Record<string, string>>({});

  const refresh = () => queryClient.invalidateQueries({ queryKey: KEY });
  const fail = (err: unknown) =>
    onNotify({ type: 'error', message: err instanceof Error ? err.message : 'Không thực hiện được.' });

  // Gửi mã nhà cung cấp đã có; chỉ gõ tên khi là đơn vị mới
  const chosenPartner = partner === NEW_PARTNER ? newPartner.trim() : partner;

  const suggest = useMutation({
    mutationFn: (id: string) =>
      fetchApi<{ brief: string; skipped_chars: number }>(`/api/v1/guidance/${id}/suggest-brief`, { method: 'POST' }),
    onSuccess: (result, id) => {
      setBriefDrafts((prev) => ({ ...prev, [id]: result.brief }));
      onNotify({
        type: 'info',
        message: result.skipped_chars
          ? `AI đã gợi ý tóm tắt, nhưng ${result.skipped_chars.toLocaleString('vi-VN')} ký tự cuối KHÔNG được đọc. Hãy bổ sung tay.`
          : 'AI đã gợi ý tóm tắt. Đọc lại, sửa nếu cần rồi bấm lưu.',
      });
    },
    onError: (err) => fail(err),
  });

  const create = useMutation({
    mutationFn: async (file: File) => {
      if (!/\.(md|txt)$/i.test(file.name)) throw new Error('Chỉ nhận file .md hoặc .txt.');
      return fetchApi<GuidanceDoc>('/api/v1/guidance', {
        method: 'POST',
        body: JSON.stringify({
          title: file.name.replace(/\.(md|txt)$/i, '').slice(0, 120),
          scope,
          partner_name: scope === 'PARTNER' ? chosenPartner : undefined,
          content: await file.text(),
          created_by: actorName(),
        }),
      });
    },
    onSuccess: (doc) => {
      void refresh();
      onNotify({
        type: doc.brief ? 'success' : 'info',
        message: doc.brief
          ? `Đã tải "${doc.title}". Đọc lại tóm tắt rồi bấm Bật dùng.`
          : `Đã tải "${doc.title}". Tài liệu dài: hãy viết tóm tắt (hoặc bấm Nhờ AI tóm tắt) rồi bật.`,
      });
    },
    onError: fail,
  });

  const update = useMutation({
    mutationFn: ({ id, ...body }: { id: string; brief?: string; status?: 'ACTIVE' | 'ARCHIVED' }) =>
      fetchApi<GuidanceDoc>(`/api/v1/guidance/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    onSuccess: (doc) => {
      setBriefDrafts((prev) => {
        const next = { ...prev };
        delete next[doc.id];
        return next;
      });
      void refresh();
      onNotify({ type: 'success', message: `"${doc.title}" v${doc.version}: ${STATUS_LABEL[doc.status]}.` });
    },
    onError: fail,
  });

  const remove = useMutation({
    mutationFn: (id: string) => fetchApi(`/api/v1/guidance/${id}`, { method: 'DELETE' }),
    onSuccess: () => void refresh(),
    onError: fail,
  });

  const needsPartner = scope === 'PARTNER' && !chosenPartner;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 text-xs">
        <p className="text-slate-600">
          Tài liệu hướng dẫn AI cách đọc báo giá. Tải lên chỉ lưu trong hệ thống. Nội dung chỉ được gửi tới AI bên ngoài
          (nhà cung cấp AI đang chọn) khi bạn bấm <strong>Nhờ AI tóm tắt</strong>, hoặc khi đọc file Excel (gửi{' '}
          <strong>bản tóm tắt đã bật</strong>). Tài liệu không tự điền giá, nhiên liệu hay VAT. Chưa có AI Key thì tài
          liệu chưa có tác dụng.
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="space-y-1 font-semibold text-slate-700">
            Dùng cho
            <Select value={scope} onChange={(e) => setScope(e.target.value as 'GLOBAL' | 'PARTNER')} className={FIELD}>
              <option value="GLOBAL">Dùng chung cho mọi nhà cung cấp</option>
              <option value="PARTNER">Một nhà cung cấp</option>
            </Select>
          </label>
          {scope === 'PARTNER' && (
            <label className="space-y-1 font-semibold text-slate-700">
              Nhà cung cấp
              <Select value={partner} onChange={(e) => setPartner(e.target.value)} className={FIELD}>
                <option value="">Chọn nhà cung cấp…</option>
                {partners.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
                <option value={NEW_PARTNER}>Nhà cung cấp mới…</option>
              </Select>
            </label>
          )}
          {scope === 'PARTNER' && partner === NEW_PARTNER && (
            <label className="space-y-1 font-semibold text-slate-700">
              Tên mới
              <Input value={newPartner} maxLength={60} onChange={(e) => setNewPartner(e.target.value)} className={FIELD} />
            </label>
          )}
          <label
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 font-bold text-white ${
              needsPartner || create.isPending ? 'cursor-not-allowed bg-slate-400' : 'cursor-pointer bg-blue-600 hover:bg-blue-700'
            }`}
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            {create.isPending ? 'Đang tải…' : 'Tải tài liệu (.md, .txt)'}
            <input
              name="skill-document"
              type="file"
              accept=".md,.txt"
              className="sr-only"
              disabled={needsPartner || create.isPending}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) create.mutate(file);
                e.target.value = '';
              }}
            />
          </label>
          {needsPartner && <span className="text-amber-700">Chọn nhà cung cấp trước.</span>}
        </div>
      </div>

      {isLoading ? (
        <p role="status" className="text-xs text-slate-500">Đang tải danh sách…</p>
      ) : isError ? (
        <p className="text-xs text-rose-700" role="alert">
          Không tải được danh sách.{' '}
          <Button variant="link" type="button" onClick={() => void refetch()}>
            Thử lại
          </Button>
        </p>
      ) : docs.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500">
          Chưa có tài liệu nào. Chọn phạm vi rồi tải file lên.
        </p>
      ) : (
        docs.map((doc) => {
          const brief = briefDrafts[doc.id] ?? doc.brief;
          const edited = brief !== doc.brief;
          return (
            <div key={doc.id} className="rounded-xl border border-slate-200 bg-white p-4 space-y-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <strong className="text-sm text-slate-900">{doc.title}</strong>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-700">
                  {doc.scope === 'GLOBAL' ? 'Dùng chung' : doc.partner_name}
                </span>
                <span className="text-slate-500">bản {doc.version}</span>
                <span
                  className={`rounded px-1.5 py-0.5 font-bold ${
                    doc.status === 'ACTIVE' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {STATUS_LABEL[doc.status]}
                </span>
                <span className="text-slate-500">
                  file gốc {doc.content_chars.toLocaleString('vi-VN')} ký tự
                </span>
              </div>
              <label className="block space-y-1 font-semibold text-slate-700">
                Tóm tắt gửi cho AI ({brief.length.toLocaleString('vi-VN')}/{BRIEF_LIMIT.toLocaleString('vi-VN')})
                <TextArea
                  name="skill-brief"
                  value={brief}
                  maxLength={BRIEF_LIMIT}
                  rows={5}
                  onChange={(e) => setBriefDrafts((prev) => ({ ...prev, [doc.id]: e.target.value }))}
                  placeholder="Viết ngắn gọn: thuật ngữ, cách trình bày, chỗ cần hỏi lại…"
                  className={`${FIELD} font-normal`}
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary"
                  type="button"
                  disabled={suggest.isPending}
                  onClick={async () => {
                    const sent = Math.min(doc.content_chars, 60000).toLocaleString('vi-VN');
                    if (await confirm(`Gửi ${sent} ký tự của "${doc.title}" tới nhà cung cấp AI đang chọn để tóm tắt? Đừng gửi nếu tài liệu có thông tin không được đưa ra ngoài.`, { confirmLabel: 'Gửi cho AI' })) {
                      suggest.mutate(doc.id);
                    }
                  }}
                >
                  {suggest.isPending && suggest.variables === doc.id ? 'AI đang tóm tắt…' : 'Nhờ AI tóm tắt'}
                </Button>
                {(doc.status !== 'ACTIVE' || edited) && (
                  <Button variant="success"
                    type="button"
                    disabled={update.isPending || !brief.trim()}
                    onClick={() => update.mutate({ id: doc.id, brief, status: 'ACTIVE' })}
                  >
                    {doc.status === 'ACTIVE' ? 'Lưu thay đổi' : 'Bật dùng'}
                  </Button>
                )}
                {doc.status === 'ACTIVE' ? (
                  <Button variant="secondary"
                    type="button"
                    disabled={update.isPending}
                    onClick={() => update.mutate({ id: doc.id, status: 'ARCHIVED' })}
                  >
                    Tắt
                  </Button>
                ) : (
                  <Button variant="softDanger"
                    type="button"
                    disabled={remove.isPending}
                    onClick={async () => {
                      if (await confirm(`Xóa hẳn "${doc.title}" bản ${doc.version}?`, { confirmLabel: 'Xóa', danger: true })) remove.mutate(doc.id);
                    }}
                  >
                    Xóa
                  </Button>
                )}
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}

export function SkillsScreen({ onNotify }: { onNotify: (notice: ToastNotice) => void }) {
  const [tab, setTab] = useState<'uploaded' | 'learned'>('uploaded');
  return (
    <div className="space-y-4">
      <div className="flex gap-1.5" role="tablist" aria-label="Loại skill">
        {(
          [
            ['uploaded', 'Hướng dẫn bạn tải lên'],
            ['learned', 'Hệ thống tự ghi nhớ'],
          ] as const
        ).map(([id, label]) => (
          <Button variant="plain"
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`rounded-lg px-3.5 py-2 text-xs font-bold ${
              tab === id ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            {label}
          </Button>
        ))}
      </div>
      {tab === 'uploaded' ? <GuidancePanel onNotify={onNotify} /> : <PartnerSkillsTab onNotify={onNotify} />}
    </div>
  );
}
