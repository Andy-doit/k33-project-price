'use client';

import { isRequiredRule } from '@/lib/rule-review';
import { Button, Input, Select, Modal, ModalTitle } from '@/components/ui';
import React, { useState, useEffect } from 'react';
import {
  Upload,
  CheckCircle2,
  X,
  FileSpreadsheet,
  AlertTriangle,
  KeyRound,
  Cpu,
  Loader2,
} from 'lucide-react';
import { AiRunReport } from '@/components/blocks/AiRunReport';
import { RadioGroup } from '@radix-ui/themes';
import { useAiConfig, useImportModels, usePartners, useBatchClarifications, useBatchSummary, useUploadFileMutation, useUploadJobs } from '@/hooks/usePricingQueries';
import { AiConfigPanel } from '@/components/blocks/AiConfigPanel';
import type { ToastNotice, UploadResponse } from '@/types/pricing';
import { UploadJobList, partnerIgnoredNote } from '@/components/features/UploadJobList';

const LIVE_STATUSES = ['APPROVED', 'SCHEDULED', 'ACTIVE'];

/** File trùng nội dung một lần nạp trước: dùng lại bảng cũ, đại lý theo lần nạp đó */
export function duplicateNote(partnerName: string, batchStatus: string): string {
  const state = LIVE_STATUSES.includes(batchStatus)
    ? 'bảng này đã duyệt'
    : batchStatus === 'SUPERSEDED'
      ? 'bảng này đã được thay bằng bảng khác, không còn dùng để báo giá'
      : batchStatus === 'REJECTED'
        ? 'bảng này đã hủy'
        : 'bảng này đang chờ duyệt';
  return `Nội dung giống hệt một file đã nạp trước nên hệ thống dùng lại bảng cũ của ${partnerName} (${state}), không tạo bảng mới.`;
}

/** Câu báo file có gửi AI không. CSV luôn do hệ thống đọc (không qua AI) nên không được hứa gửi AI. */
export function aiShareNote(files: Pick<File, 'name'>[]): string {
  if (files.length > 0 && files.every((file) => /\.csv$/i.test(file.name))) {
    return 'File CSV do hệ thống tự đọc, nội dung không gửi tới AI.';
  }
  return 'Nội dung file được gửi tới nhà cung cấp AI của model đã chọn. AI đọc ghi chú và cấu trúc; giá trong bảng Excel do hệ thống đọc trực tiếp, đổi model không đổi giá.';
}

/** Máy chủ có gửi file cho AI đọc không: AI phải đang bật và đã có Key. Không thì không được hứa gửi AI hay cho chọn model. */
export function aiWillRead(config: { enabled?: boolean; configured?: boolean } | undefined): boolean {
  return Boolean(config && config.enabled !== false && config.configured);
}

interface UploadDrawerProps {
  open: boolean;
  onClose: () => void;
  onUploaded: (batchId: string) => void;
  onOpenAiConfig: () => void;
  onNotify: (notice: ToastNotice) => void;
  /** Chỉ Quản trị đổi/gỡ được key; vai khác không thấy nút và key đã che */
  canManageAi?: boolean;
}

export function UploadDrawer({
  open,
  onClose,
  onUploaded,
  onOpenAiConfig,
  onNotify,
  canManageAi = false,
}: UploadDrawerProps) {
  const [uploadPartnerId, setUploadPartnerId] = useState<string>('AUTO');
  const [newPartnerName, setNewPartnerName] = useState<string>('');
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [showInlineAiForm, setShowInlineAiForm] = useState<boolean>(false);
  const [uploadResult, setUploadResult] = useState<UploadResponse | null>(null);
  const uploadMutation = useUploadFileMutation();
  const { data: partners = [] } = usePartners();
  const [uploadError, setUploadError] = useState<string>('');
  // Chỉ đúng trong lúc gửi file lên; việc đọc chạy nền nên đóng cửa sổ được
  const isUploading = uploadMutation.isPending;
  const { data: jobs = [] } = useUploadJobs();
  const [watchedJobId, setWatchedJobId] = useState<string>('');
  const watched = jobs.find((j) => j.id === watchedJobId);
  const [now, setNow] = useState<number>(() => Date.now());
  const [pickedFiles, setPickedFiles] = useState<File[]>([]);
  const [modelChoice, setModelChoice] = useState<string>('');
  const { data: models = [] } = useImportModels();
  // Chọn sẵn model mặc định của máy chủ (id 'default'), không lấy model đầu danh sách vì đó là model đắt nhất
  const model = modelChoice || models.find((m) => m.id === 'default')?.id || models[0]?.id || '';
  // Việc còn phải làm của file vừa đọc xong
  const resultBatchId = uploadResult?.batchId || '';
  const { data: clarifications } = useBatchClarifications(resultBatchId);
  const { data: resultSummary } = useBatchSummary(resultBatchId);
  const requiredQuestions = clarifications?.summary.blocker_open ?? 0;
  const rulesToCheck = (resultSummary?.mandatory_surcharges || []).filter(isRequiredRule).length;

  const reading = jobs.some((j) => j.status === 'RUNNING');
  useEffect(() => {
    if (!reading) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [reading]);

  // File vừa gửi đọc xong: hiện kết quả, hoặc chỉ báo nếu người dùng đã đóng cửa sổ
  useEffect(() => {
    if (!watched || (watched.status !== 'DONE' && watched.status !== 'FAILED')) return;
    setWatchedJobId('');
    const data = watched.result;
    // Báo xong/lỗi do khung tiến độ góc dưới phải lo, ở đây chỉ hiện kết quả khi ngăn còn mở
    if (data && open) {
      setUploadResult(data);
      onUploaded(data.batchId);
    }
  }, [watched, open, onUploaded]);
  const { data: aiConfig } = useAiConfig();

  useEffect(() => {
    if (!open) {
      setUploadResult(null);
      setShowInlineAiForm(false);
      setUploadError('');
      setPickedFiles([]);
      // Lần mở sau là file khác: không giữ nhà cung cấp đã chọn (dễ lưu nhầm bảng sang nhà cung cấp cũ)
      setUploadPartnerId('AUTO');
      setNewPartnerName('');
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const isAiReady = Boolean(aiConfig?.configured && aiConfig.lastStatus === 'READY');
  const aiOn = aiWillRead(aiConfig);

  const handleFileUpload = async (files: File[]) => {
    if (isUploading) return;
    setUploadResult(null);
    setUploadError('');
    const isNewPartner = uploadPartnerId === 'NEW';
    if (isNewPartner && !newPartnerName.trim()) {
      onNotify({ type: 'error', message: 'Hãy nhập tên nhà cung cấp mới trước khi tải file.' });
      return;
    }
    const failed: string[] = [];
    for (const file of files) {
      try {
        const job = await uploadMutation.mutateAsync({
          file,
          partnerId: isNewPartner ? newPartnerName.trim() : uploadPartnerId,
          model: model || undefined,
        });
        // Một file thì chờ và hiện kết quả chi tiết; nhiều file thì theo dõi ở danh sách
        if (files.length === 1) setWatchedJobId(job.id);
      } catch (err) {
        failed.push(`${file.name}: ${err instanceof Error ? err.message : 'Không xác định'}`);
      }
    }
    setPickedFiles([]);
    if (failed.length > 0) {
      setUploadError(failed.join(' · '));
      return;
    }
    // Nạp xong một lượt: file tiếp theo phải chọn lại nhà cung cấp (hoặc để tự nhận diện)
    setUploadPartnerId('AUTO');
    setNewPartnerName('');
  };

  const pickedLabel = pickedFiles.length > 1 ? `${pickedFiles.length} file đã chọn` : pickedFiles[0]?.name;

  return (
    <Modal onClose={onClose} side="drawer" className="!max-w-lg flex flex-col">
        {/* Header */}
        <div className="px-6 py-5 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <ModalTitle className="text-base font-bold text-slate-900">
                Nạp Bảng Giá Mới
              </ModalTitle>
              <p className="text-xs text-slate-500">Excel (.xlsx), CSV, PDF hoặc ảnh chụp</p>
            </div>
          </div>
          <Button variant="icon"
            type="button"
            onClick={onClose}
            aria-label="Đóng cửa sổ nạp file"
          >
            <X className="w-5 h-5" />
          </Button>
        </div>

        {/* Body */}
        <div className="p-6 flex-1 overflow-y-auto space-y-5">
          {/* AI Missing / Fallback Warning Banner */}
          {aiConfig && !aiOn && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs space-y-2"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-bold">
                    {aiConfig.enabled === false
                      ? 'AI đang tắt — ảnh và PDF chưa đọc được'
                      : 'Cảnh báo: Chưa có AI Key — Hệ thống chạy chế độ tự làm (Không có AI)'}
                  </div>
                  <p className="text-[11px] leading-relaxed text-amber-900">
                    Excel/CSV vẫn bóc được bằng bộ Quy tắc chuẩn nhưng <strong>chưa có AI đọc ghi chú</strong>.
                    File Ảnh/PDF sẽ giữ file gốc ở trạng thái <em>Chờ AI đọc lại</em> (không sinh dữ liệu giả).
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {/* Vai không phải Quản trị chỉ bật/tắt được AI, không nhập được key */}
                {(canManageAi || aiConfig.enabled === false) && (
                <Button variant="warn" size="1"
                  type="button"
                  onClick={() => setShowInlineAiForm((v) => !v)}
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  {showInlineAiForm
                    ? 'Ẩn cài đặt AI'
                    : aiConfig.enabled === false
                      ? 'Bật AI ngay tại đây'
                      : 'Nhập AI API Key ngay tại đây'}
                </Button>
                )}
                <Button variant="secondary" size="1"
                  type="button"
                  onClick={onOpenAiConfig}
                >
                  Mở trang Quản lý Key
                </Button>
              </div>
              {showInlineAiForm && (
                <div className="pt-2 border-t border-amber-200/80">
                  <AiConfigPanel
                    compact
                    keyEditable={canManageAi}
                    onNotify={onNotify}
                    onSaved={() => setShowInlineAiForm(false)}
                  />
                </div>
              )}
            </div>
          )}

          {isAiReady && models.length === 0 && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-[11px] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  AI Vision ({aiConfig?.model}) đã sẵn sàng{aiConfig?.maskedKey ? ` (${aiConfig.maskedKey})` : ''}
                </span>
                {canManageAi && (
                <Button variant="link"
                  type="button"
                  onClick={() => setShowInlineAiForm((v) => !v)}
                  className="shrink-0"
                >
                  {showInlineAiForm ? 'Đóng' : 'Đổi / Gỡ Key'}
                </Button>
                )}
              </div>
              {canManageAi && showInlineAiForm && (
                <div className="pt-2 border-t border-emerald-200">
                  <AiConfigPanel
                    compact
                    keyEditable={canManageAi}
                    onNotify={onNotify}
                    onSaved={() => setShowInlineAiForm(false)}
                  />
                </div>
              )}
            </div>
          )}

          <div>
            <label htmlFor="drawer-partner-select" className="text-xs font-bold text-slate-700 block mb-1.5">
              Nhà cung cấp (Đối tác):
            </label>
            <Select
              id="drawer-partner-select"
              value={uploadPartnerId}
              onChange={(e) => setUploadPartnerId(e.target.value)}
              className="w-full"
            >
              <option value="AUTO">Tự động nhận diện (theo tên file hoặc tiêu đề sheet)</option>
              {partners.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
              <option value="NEW">Nhà cung cấp mới…</option>
            </Select>
            {uploadPartnerId === 'NEW' && (
              <Input
                type="text"
                value={newPartnerName}
                onChange={(e) => setNewPartnerName(e.target.value)}
                maxLength={60}
                placeholder="Tên nhà cung cấp mới"
                aria-label="Tên nhà cung cấp mới"
                className="mt-2 w-full"
              />
            )}
          </div>

          <Button variant="plain"
            type="button"
            disabled={isUploading}
            aria-busy={isUploading}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              setIsDragging(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const dropped = Array.from(e.dataTransfer.files ?? []);
              if (dropped.length > 0) {
                setPickedFiles(dropped);
                setUploadResult(null);
              }
            }}
            onClick={() => document.getElementById('drawer-file-input')?.click()}
            className={`w-full border-2 border-dashed rounded-xl p-10 flex flex-col items-center justify-center text-center cursor-pointer transition disabled:cursor-wait disabled:opacity-70 ${
              isDragging
                ? 'border-blue-600 bg-blue-50 ring-2 ring-blue-500/30'
                : 'border-slate-300 hover:border-blue-500 bg-slate-50 hover:bg-blue-50/40'
            }`}
          >
            <div className="w-12 h-12 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center mb-3">
              {isUploading ? (
                <Loader2 className="w-6 h-6 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              ) : (
                <Upload className="w-6 h-6" aria-hidden="true" />
              )}
            </div>
            <div className="font-bold text-sm text-slate-800 w-full break-all line-clamp-2">
              {isUploading ? 'Đang gửi file…' : (pickedLabel ?? 'Kéo & thả một hoặc nhiều file vào đây')}
            </div>
            <p className="text-xs text-slate-500 mt-1">
              {pickedFiles.length > 1
                ? 'Các file dùng chung lựa chọn nhà cung cấp ở trên. Khác nhà cung cấp thì để “Tự động nhận diện”.'
                : pickedFiles.length === 1
                  ? 'Bấm để chọn file khác'
                  : 'hoặc bấm để chọn từ máy tính (.xlsx, .csv, .pdf, .png, .jpg)'}
            </p>
          </Button>
          <input
            id="drawer-file-input"
            type="file"
            multiple
            accept=".xlsx,.csv,.pdf,.png,.jpg,.jpeg"
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                setPickedFiles(Array.from(e.target.files));
                setUploadResult(null);
                e.target.value = '';
              }
            }}
          />

          {aiOn && models.length > 0 && (
            <fieldset disabled={isUploading}>
              <legend className="text-xs font-bold text-slate-700 mb-2">Model AI phân tích</legend>
              <RadioGroup.Root value={model} onValueChange={setModelChoice} aria-label="Model AI phân tích">
                {models.map((m) => (
                  <RadioGroup.Item key={m.id} value={m.id}>
                    <span className="font-medium">{m.label}</span> — {m.tier}
                    {m.inputUsd !== null && (
                      <span className="text-slate-500"> · ${m.inputUsd}/${m.outputUsd} mỗi 1 triệu token</span>
                    )}
                  </RadioGroup.Item>
                ))}
              </RadioGroup.Root>
              <p className="mt-2 text-[11px] leading-relaxed text-slate-500">{aiShareNote(pickedFiles)}</p>
            </fieldset>
          )}

          {uploadPartnerId === 'AUTO' && pickedFiles.some((file) => /\.(pdf|png|jpe?g)$/i.test(file.name)) && (
            <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              Ảnh/PDF thường <strong>không tự nhận ra nhà cung cấp</strong>. Hãy chọn nhà cung cấp ở trên; ảnh của
              nhà cung cấp khác thì nạp riêng.
            </div>
          )}

          <Button variant="primary"
            type="button"
            disabled={pickedFiles.length === 0 || isUploading}
            onClick={() => void handleFileUpload(pickedFiles)}
            className="w-full"
          >
            {isUploading ? 'Đang gửi…' : pickedFiles.length > 1 ? `Phân tích ${pickedFiles.length} file` : 'Phân tích file'}
          </Button>

          {uploadError && (
            <div role="alert" className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900">
              <div className="font-bold">Chưa nhận được file</div>
              <p className="mt-1 text-[11px] leading-relaxed">{uploadError}</p>
            </div>
          )}

          {jobs.some((j) => j.status === 'QUEUED' || j.status === 'RUNNING') && (
            <p className="text-xs text-slate-600">Có thể đóng khung này: file vẫn đọc ngầm, tiến độ hiện ở góc dưới phải.</p>
          )}
          <UploadJobList
            jobs={jobs}
            now={now}
            onOpen={(batchId) => {
              onUploaded(batchId);
              onClose();
            }}
          />

          {uploadResult && <AiRunReport result={uploadResult} />}

          {uploadResult && uploadResult.ingestionMode === 'AI_UNAVAILABLE' && (
            <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl space-y-2.5 text-xs text-rose-950">
              <div className="flex items-center gap-2 font-bold text-rose-800">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>Chưa đọc được file vì thiếu/lỗi AI: {uploadResult.filename}</span>
              </div>
              <p className="text-[11px] leading-relaxed text-rose-900">
                {uploadResult.aiWarning ||
                  'File gốc đã được lưu bất biến an toàn (0 dòng giả được sinh). Hãy cấp AI Key rồi bấm "Cho AI đọc lại".'}
              </p>
              <div className="text-[11px] text-rose-700 break-all bg-white/70 p-2 rounded border border-rose-200">
                Mã kiểm tra (SHA-256): {uploadResult.fileSha256}
              </div>
              <div className="flex gap-2 pt-1">
                <Button variant="danger"
                  type="button"
                  onClick={onOpenAiConfig}
                  className="flex-1"
                >
                  Cấp AI Key ngay
                </Button>
                <Button variant="softDanger"
                  type="button"
                  onClick={onClose}
                  className="flex-1"
                >
                  Tới bảng kiểm duyệt
                </Button>
              </div>
            </div>
          )}

          {uploadResult && uploadResult.ingestionMode !== 'AI_UNAVAILABLE' && (
            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl space-y-2 text-xs text-emerald-950">
              <div className="flex items-center gap-2 font-bold text-emerald-800">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{uploadResult.isDuplicate ? 'File này đã có sẵn' : 'Đã đọc xong'}: {uploadResult.filename}</span>
              </div>
              {uploadResult.isDuplicate && (
                <p className="text-emerald-900">{duplicateNote(uploadResult.partnerName, uploadResult.batchStatus)}</p>
              )}
              {uploadResult.isDuplicate && uploadResult.partnerIgnored && (
                <p role="status" className="font-semibold text-amber-900">{partnerIgnoredNote(uploadResult.partnerIgnored)}</p>
              )}
              <div className="text-emerald-800">
                Đối tác: <strong>{uploadResult.partnerName}</strong> ·{' '}
                <strong>{uploadResult.totalRows.toLocaleString('vi-VN')}</strong> dòng cước
                {/* File trùng: số đếm là của lần đọc đầu, chưa tính các câu đã trả lời sau đó nên không hiện */}
                {!uploadResult.isDuplicate && (
                  <>
                    {' '}(<strong>{uploadResult.validRows.toLocaleString('vi-VN')}</strong> đã đủ thông tin,{' '}
                    <strong>{uploadResult.warningRows.toLocaleString('vi-VN')}</strong> chưa rõ phụ phí nhiên liệu)
                  </>
                )}
              </div>
              <div className="rounded-lg border border-emerald-200 bg-white p-2.5 text-[11px] text-slate-800">
                {uploadResult.isDuplicate && LIVE_STATUSES.includes(uploadResult.batchStatus) ? (
                  'Bảng này đã duyệt. Bấm "Xử lý tiếp" để xem còn sheet nào đang khóa báo giá hay không.'
                ) : !clarifications || !resultSummary ? (
                  'Đang kiểm tra việc còn phải làm…'
                ) : requiredQuestions + rulesToCheck === 0 ? (
                  'Không còn việc bắt buộc. Bạn xem lại giá rồi chốt duyệt.'
                ) : (
                  <>
                    Bắt buộc trước khi chốt duyệt: <strong>{requiredQuestions}</strong> câu hỏi và{' '}
                    <strong>{rulesToCheck}</strong> phụ phí cần kiểm.
                  </>
                )}
              </div>
              {uploadResult.ingestionMode === 'RULE_ONLY_NO_AI' && uploadResult.aiWarning && (
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-950 text-[11px] flex items-start gap-2">
                  <Cpu className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                  <span>{uploadResult.aiWarning}</span>
                </div>
              )}
              <div className="text-[11px] text-emerald-700 break-all bg-white/70 p-2 rounded border border-emerald-200">
                Mã kiểm tra (SHA-256): {uploadResult.fileSha256}
              </div>
              <Button variant="primary"
                type="button"
                onClick={onClose}
                className="w-full mt-2"
              >
                Xử lý tiếp →
              </Button>
            </div>
          )}
        </div>
      </Modal>
  );
}
