'use client';

import { Button, Input } from '@/components/ui';
import React, { useState } from 'react';
import { Tabs } from '@radix-ui/themes';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  useAiConfig,
  useAiModels,
  useClearAiKeyMutation,
  useSaveAiKeyMutation,
  useSetAiEnabledMutation,
  useTestAiConfigMutation,
} from '@/hooks/usePricingQueries';
import type { AiProviderId, ToastNotice } from '@/types/pricing';
import { useConfirm } from '@/components/blocks/ConfirmDialog';

interface AiConfigPanelProps {
  onNotify: (notice: ToastNotice) => void;
  compact?: boolean;
  onSaved?: () => void;
  /** false: chỉ hiện công tắc và trạng thái (vai không phải Quản trị không lưu được key) */
  keyEditable?: boolean;
}

export function AiConfigPanel({ onNotify, compact = false, onSaved, keyEditable = true }: AiConfigPanelProps) {
  const confirm = useConfirm();
  const { data: aiConfig, isLoading } = useAiConfig();
  const saveMutation = useSaveAiKeyMutation();
  const testMutation = useTestAiConfigMutation();
  const clearMutation = useClearAiKeyMutation();
  const switchMutation = useSetAiEnabledMutation();
  const aiOn = aiConfig?.enabled !== false;

  const [picked, setPicked] = useState<AiProviderId | null>(null);
  const [apiKeyInput, setApiKeyInput] = useState<string>('');
  const [modelInput, setModelInput] = useState<string | null>(null);
  const [showKey, setShowKey] = useState<boolean>(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const selectedId = picked ?? aiConfig?.provider ?? 'gemini';
  const selected = aiConfig?.providers.find((p) => p.id === selectedId);
  const isActive = aiConfig?.provider === selectedId;
  const isReady = Boolean(aiConfig?.configured && aiConfig.lastStatus === 'READY');
  const activeLabel = aiConfig?.providers.find((p) => p.id === aiConfig.provider)?.label ?? '';
  const { data: models = [] } = useAiModels(selectedId, Boolean(selected?.configured));
  const fieldPrefix = compact ? 'inline-ai' : 'ai';

  const pick = (id: string) => {
    setPicked(id as AiProviderId);
    setApiKeyInput('');
    setModelInput(null);
    setLocalError(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const key = apiKeyInput.trim();
    if (!key && !selected?.configured) {
      setLocalError(`Vui lòng dán API Key của ${selected?.label ?? 'nhà cung cấp'}.`);
      return;
    }
    setLocalError(null);
    try {
      const updated = await saveMutation.mutateAsync({
        provider: selectedId,
        ...(key ? { apiKey: key } : {}),
        ...(modelInput?.trim() ? { model: modelInput.trim() } : {}),
        validateConnection: true,
      });
      setApiKeyInput('');
      setModelInput(null);
      onNotify({
        type: updated.lastStatus === 'READY' ? 'success' : 'info',
        message:
          updated.lastStatus === 'READY'
            ? `Đang dùng ${selected?.label} (${updated.model}).`
            : `Đã lưu, nhưng chưa kết nối được: ${updated.lastErrorMessage || updated.lastStatus}`,
      });
      onSaved?.();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Không thể lưu cấu hình AI.');
    }
  };

  const handleTest = async () => {
    setLocalError(null);
    try {
      const res = await testMutation.mutateAsync();
      onNotify({
        type: res.lastStatus === 'READY' ? 'success' : 'error',
        message:
          res.lastStatus === 'READY'
            ? `Kết nối ${activeLabel} (${res.model}) hoạt động bình thường.`
            : res.lastErrorMessage || 'Kiểm tra kết nối AI không thành công.',
      });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Lỗi kiểm tra kết nối.');
    }
  };

  const handleSwitch = async () => {
    setLocalError(null);
    try {
      const res = await switchMutation.mutateAsync(!aiOn);
      onNotify({
        type: 'info',
        message: res.enabled
          ? 'Đã bật AI. Key đã lưu được dùng lại.'
          : 'Đã tắt AI. Hệ thống chỉ đọc file bằng quy tắc, không gửi dữ liệu ra ngoài.',
      });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Không đổi được trạng thái AI.');
    }
  };

  const handleClear = async () => {
    if (!(await confirm(`Gỡ API Key của ${selected?.label} khỏi máy chủ?`, { confirmLabel: 'Gỡ Key', danger: true }))) return;
    setLocalError(null);
    try {
      await clearMutation.mutateAsync(selectedId);
      onNotify({ type: 'info', message: `Đã gỡ API Key của ${selected?.label}.` });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Không thể gỡ API Key.');
    }
  };

  return (
    <div className="space-y-4 text-sm">
      {aiConfig && (
        <div className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2.5">
          <div>
            <p id={`${fieldPrefix}-switch-label`} className="font-semibold text-slate-900">AI đọc file</p>
            <p className="mt-0.5 text-xs text-slate-600">
              Tắt: chỉ đọc Excel/CSV bằng quy tắc, không gửi dữ liệu ra ngoài. Key vẫn giữ nguyên.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={aiOn}
            aria-labelledby={`${fieldPrefix}-switch-label`}
            disabled={switchMutation.isPending}
            onClick={handleSwitch}
            className={`inline-flex h-7 min-w-[4.5rem] shrink-0 items-center justify-center rounded-full px-3 text-xs font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-60 ${
              aiOn ? 'bg-emerald-600 text-white hover:bg-emerald-700' : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
            }`}
          >
            {switchMutation.isPending ? '...' : aiOn ? 'BẬT' : 'TẮT'}
          </button>
        </div>
      )}

      <div
        role="status"
        className={`rounded-lg border px-3 py-2.5 ${
          isReady ? 'border-emerald-200 bg-emerald-50 text-emerald-950' : 'border-amber-300 bg-amber-50 text-amber-950'
        }`}
      >
        <p className="flex items-center gap-2 font-semibold">
          {isReady ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
          )}
          {isLoading
            ? 'Đang kiểm tra...'
            : isReady
              ? `Đang dùng ${activeLabel} · ${aiConfig?.model}`
              : !aiOn
                ? 'AI đang tắt. Hệ thống đọc file bằng quy tắc.'
                : 'AI chưa chạy được. Hệ thống vẫn đọc file bằng quy tắc.'}
        </p>
        {aiConfig?.lastErrorMessage && <p className="mt-1 text-xs">{aiConfig.lastErrorMessage}</p>}
      </div>

      {keyEditable && (
      <Tabs.Root value={selectedId} onValueChange={pick}>
        <Tabs.List aria-label="Nhà cung cấp AI">
          {aiConfig?.providers.map((p) => (
            <Tabs.Trigger
              key={p.id}
              value={p.id}
            >
              {p.label}
              {aiConfig.provider === p.id && <span className="ml-1.5 rounded bg-emerald-100 px-1.5 text-xs text-emerald-800">{aiOn ? 'đang dùng' : 'đã chọn'}</span>}
              {aiConfig.provider !== p.id && p.configured && <span className="ml-1.5 text-xs font-normal text-slate-500">có key</span>}
            </Tabs.Trigger>
          ))}
        </Tabs.List>

        <Tabs.Content value={selectedId} className="pt-4">
          <form onSubmit={(e) => void handleSave(e)} className="space-y-3">
            <div>
              <label htmlFor={`${fieldPrefix}-key`} className="mb-1 block font-semibold text-slate-700">
                API Key
              </label>
              <div className="relative">
                <Input
                  id={`${fieldPrefix}-key`}
                  type={showKey ? 'text' : 'password'}
                  value={apiKeyInput}
                  onChange={(e) => {
                    setApiKeyInput(e.target.value);
                    setLocalError(null);
                  }}
                  placeholder={
                    selected?.configured
                      ? `Đã lưu ${selected.maskedKey} — để trống nếu giữ nguyên`
                      : `Dán key bắt đầu bằng ${selected?.keyHint ?? ''}`
                  }
                  autoComplete="off"
                  className="w-full pr-10 font-mono"
                />
                <Button variant="plain"
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  aria-label={showKey ? 'Ẩn API Key' : 'Hiện API Key'}
                  className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-slate-500 hover:text-slate-700"
                >
                  {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </Button>
              </div>
            </div>
            <div>
              <label htmlFor={`${fieldPrefix}-model`} className="mb-1 block font-semibold text-slate-700">
                Mô hình
              </label>
              <Input
                id={`${fieldPrefix}-model`}
                list={`${fieldPrefix}-models`}
                value={modelInput ?? selected?.model ?? ''}
                onChange={(e) => setModelInput(e.target.value)}
                className="w-full font-mono"
              />
              <datalist id={`${fieldPrefix}-models`}>
                {models.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
              <p className="mt-1 text-xs text-slate-500">
                {selected?.configured ? 'Xóa trống ô để thấy danh sách mô hình key này dùng được.' : 'Lưu key xong sẽ có danh sách để chọn.'}
              </p>
            </div>

            {localError && (
              <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 font-semibold text-rose-800">
                {localError}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary"
                type="submit"
                disabled={saveMutation.isPending || !selected}
              >
                {saveMutation.isPending ? 'Đang kiểm tra...' : isActive ? 'Lưu' : `Lưu và dùng ${selected?.label ?? ''}`}
              </Button>
              {isActive && selected?.configured && (
                <Button variant="secondary" type="button" disabled={testMutation.isPending} onClick={() => void handleTest()}>
                  <RefreshCw className={`h-4 w-4 ${testMutation.isPending ? 'animate-spin' : ''}`} aria-hidden="true" />
                  Kiểm tra lại
                </Button>
              )}
              {selected?.configured && (
                <Button variant="softDanger"
                  type="button"
                  disabled={clearMutation.isPending}
                  onClick={() => void handleClear()}
                  className="ml-auto"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  Gỡ key
                </Button>
              )}
            </div>
          </form>
        </Tabs.Content>
      </Tabs.Root>
      )}

      {!compact && (
        <p className="text-xs text-slate-500">
          Khi AI chạy, nội dung file bảng giá được gửi tới nhà cung cấp đang chọn. Chi phí tính theo tài khoản của key.
        </p>
      )}
    </div>
  );
}
