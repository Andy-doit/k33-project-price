'use client';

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
import { useAiConfig, useImportModels, useBatchClarifications, useBatchSummary, useUploadFileMutation } from '@/hooks/usePricingQueries';
import { AiConfigPanel } from '@/components/blocks/AiConfigPanel';
import type { ToastNotice, UploadResponse } from '@/types/pricing';

interface UploadDrawerProps {
  open: boolean;
  onClose: () => void;
  onUploaded: (batchId: string) => void;
  onOpenAiConfig: () => void;
  onNotify: (notice: ToastNotice) => void;
}

export function UploadDrawer({
  open,
  onClose,
  onUploaded,
  onOpenAiConfig,
  onNotify,
}: UploadDrawerProps) {
  const [uploadPartnerId, setUploadPartnerId] = useState<string>('AUTO');
  const [newPartnerName, setNewPartnerName] = useState<string>('');
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [showInlineAiForm, setShowInlineAiForm] = useState<boolean>(false);
  const [uploadResult, setUploadResult] = useState<UploadResponse | null>(null);
  const uploadMutation = useUploadFileMutation();
  const [uploadError, setUploadError] = useState<string>('');
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const isUploading = uploadMutation.isPending;
  const [pickedFile, setPickedFile] = useState<File | null>(null);
  const [modelChoice, setModelChoice] = useState<string>('');
  const { data: models = [] } = useImportModels();
  const model = modelChoice || models[0]?.id || '';
  // Việc còn phải làm của file vừa đọc xong
  const resultBatchId = uploadResult?.batchId || '';
  const { data: clarifications } = useBatchClarifications(resultBatchId);
  const { data: resultSummary } = useBatchSummary(resultBatchId);
  const requiredQuestions = clarifications?.summary.blocker_open ?? 0;
  const rulesToCheck = (resultSummary?.mandatory_surcharges || []).filter((r) => r.rule_status === 'NEED_REVIEW').length;

  useEffect(() => {
    if (!isUploading) return;
    setElapsedSeconds(0);
    const timer = setInterval(() => setElapsedSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [isUploading]);
  const { data: aiConfig } = useAiConfig();

  useEffect(() => {
    if (!open) {
      setUploadResult(null);
      setShowInlineAiForm(false);
      setUploadError('');
      setPickedFile(null);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isUploading) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, isUploading]);

  if (!open) return null;

  const isAiReady = Boolean(aiConfig?.configured && aiConfig.lastStatus === 'READY');

  const handleFileUpload = async (file: File) => {
    if (isUploading) return;
    setUploadResult(null);
    setUploadError('');
    const isNewPartner = uploadPartnerId === 'NEW';
    if (isNewPartner && !newPartnerName.trim()) {
      onNotify({ type: 'error', message: 'Hãy nhập tên nhà cung cấp mới trước khi tải file.' });
      return;
    }
    try {
      const data = await uploadMutation.mutateAsync({
        file,
        partnerId: isNewPartner ? newPartnerName.trim() : uploadPartnerId,
        model: model || undefined,
      });
      setUploadResult(data);
      onUploaded(data.batchId);
      onNotify({
        type:
          data.ingestionMode === 'AI_UNAVAILABLE'
            ? 'error'
            : data.aiStatus === 'MISSING_KEY'
              ? 'info'
              : 'success',
        message: data.message,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Không xác định';
      setUploadError(message);
      onNotify({ type: 'error', message: `Lỗi tải file: ${message}` });
    }
  };

  return (
    <Modal onClose={onClose} dismissable={!isUploading} side="drawer" className="!max-w-lg flex flex-col">
        {/* Header */}
        <div className="px-6 py-5 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <ModalTitle id="upload-drawer-title" className="text-base font-bold text-slate-900">
                Nạp Bảng Giá Mới
              </ModalTitle>
              <p className="text-xs text-slate-500">Excel (.xlsx), CSV, PDF hoặc ảnh chụp</p>
            </div>
          </div>
          <Button variant="icon"
            type="button"
            onClick={onClose}
            disabled={isUploading}
            aria-label="Đóng cửa sổ nạp file"
          >
            <X className="w-5 h-5" />
          </Button>
        </div>

        {/* Body */}
        <div className="p-6 flex-1 overflow-y-auto space-y-5">
          {/* AI Missing / Fallback Warning Banner */}
          {aiConfig && !isAiReady && models.length === 0 && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs space-y-2"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-bold">
                    Cảnh báo: Chưa có AI Key — Hệ thống chạy chế độ tự làm (Không có AI)
                  </div>
                  <p className="text-[11px] leading-relaxed text-amber-900">
                    Excel/CSV vẫn bóc được bằng bộ Quy tắc chuẩn nhưng <strong>chưa có AI đọc ghi chú</strong>.
                    File Ảnh/PDF sẽ giữ file gốc ở trạng thái <em>Chờ AI đọc lại</em> (không sinh dữ liệu giả).
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="warn" size="1"
                  type="button"
                  onClick={() => setShowInlineAiForm((v) => !v)}
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  {showInlineAiForm ? 'Ẩn ô nhập API Key' : 'Nhập AI API Key ngay tại đây'}
                </Button>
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
                  AI Vision ({aiConfig?.model}) đã sẵn sàng ({aiConfig?.maskedKey})
                </span>
                <Button variant="link"
                  type="button"
                  onClick={() => setShowInlineAiForm((v) => !v)}
                  className="shrink-0"
                >
                  {showInlineAiForm ? 'Đóng' : 'Đổi / Gỡ Key'}
                </Button>
              </div>
              {showInlineAiForm && (
                <div className="pt-2 border-t border-emerald-200">
                  <AiConfigPanel
                    compact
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
              <option value="LOGASIA">LOGASIA LOGISTICS</option>
              <option value="SPT">SPT EXPRESS</option>
              <option value="NAM_DE">NAM ĐẾ LOGISTICS</option>
              <option value="KANGO">KANGO LOGISTICS</option>
              <option value="MKLOG">MKLOG LOGISTICS</option>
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
              const droppedFile = e.dataTransfer.files?.[0];
              if (droppedFile) {
                setPickedFile(droppedFile);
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
            <div className="font-bold text-sm text-slate-800">
              {isUploading ? `Đang đọc file… ${elapsedSeconds} giây` : pickedFile ? pickedFile.name : 'Kéo & thả file vào đây'}
            </div>
            <p className="text-xs text-slate-500 mt-1">
              {isUploading
                ? 'File nhiều sheet có thể mất vài phút. Vui lòng giữ cửa sổ này mở.'
                : pickedFile
                  ? 'Bấm để chọn file khác'
                  : 'hoặc bấm để chọn từ máy tính (.xlsx, .csv, .pdf, .png, .jpg)'}
            </p>
          </Button>
          <input
            id="drawer-file-input"
            type="file"
            accept=".xlsx,.csv,.pdf,.png,.jpg,.jpeg"
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files[0]) {
                setPickedFile(e.target.files[0]);
                setUploadResult(null);
                e.target.value = '';
              }
            }}
          />

          {models.length > 0 && (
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
              <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                Nội dung file được gửi tới nhà cung cấp AI của model đã chọn. AI đọc ghi chú và cấu trúc; giá trong
                bảng Excel do hệ thống đọc trực tiếp, đổi model không đổi giá.
              </p>
            </fieldset>
          )}

          <Button variant="primary"
            type="button"
            disabled={!pickedFile || isUploading}
            onClick={() => pickedFile && void handleFileUpload(pickedFile)}
            className="w-full"
          >
            {isUploading ? 'Đang phân tích…' : 'Phân tích file'}
          </Button>

          {uploadError && (
            <div role="alert" className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900">
              <div className="font-bold">Chưa nhận được file</div>
              <p className="mt-1 text-[11px] leading-relaxed">{uploadError}</p>
            </div>
          )}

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
                <span>Đã đọc xong: {uploadResult.filename}</span>
              </div>
              <div className="text-emerald-800">
                Đối tác: <strong>{uploadResult.partnerName}</strong> ·{' '}
                <strong>{uploadResult.totalRows.toLocaleString('vi-VN')}</strong> dòng cước (
                <strong>{uploadResult.validRows.toLocaleString('vi-VN')}</strong> đã đủ thông tin,{' '}
                <strong>{uploadResult.warningRows.toLocaleString('vi-VN')}</strong> chưa rõ phụ phí nhiên liệu)
              </div>
              <div className="rounded-lg border border-emerald-200 bg-white p-2.5 text-[11px] text-slate-800">
                {!clarifications || !resultSummary ? (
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
