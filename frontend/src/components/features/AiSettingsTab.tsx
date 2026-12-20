'use client';

import React from 'react';
import { KeyRound, Cpu } from 'lucide-react';
import { AiConfigPanel } from '@/components/blocks/AiConfigPanel';
import type { ToastNotice } from '@/types/pricing';

interface AiSettingsTabProps {
  onNotify: (notice: ToastNotice) => void;
}

export function AiSettingsTab({ onNotify }: AiSettingsTabProps) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
      <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-6 space-y-5 shadow-sm">
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Chọn AI đọc bảng giá
              </h2>
              <p className="text-xs text-slate-500">
                Key lưu trên máy chủ, không lưu ở trình duyệt.
              </p>
            </div>
          </div>
        </div>

        <AiConfigPanel onNotify={onNotify} />
      </div>

      <aside className="bg-white rounded-xl border border-slate-200 p-5 space-y-3 text-xs text-slate-700 shadow-sm">
        <div className="flex items-center gap-2 font-bold text-slate-900">
          <Cpu className="w-4 h-4 text-blue-600 shrink-0" />
          <span>Key được giữ thế nào</span>
        </div>
        <div className="space-y-2 text-[11px] leading-relaxed">
          <p>
            <strong>1. Bảo mật Key:</strong> Key chỉ lưu trên máy chủ. Màn hình chỉ hiện bản che (ví dụ{' '}
            <code>sk-a••••xxxx</code>) để biết đã có key.
          </p>
          <p>
            <strong>2. Khi có API Key:</strong> AI đọc ảnh/PDF bảng giá và ghi chú trong file Excel.
          </p>
          <p>
            <strong>3. Khi chưa có / gỡ API Key:</strong> File Excel/CSV vẫn đọc bằng quy tắc và được ghi rõ &ldquo;chưa có AI
            đọc ghi chú&rdquo;. Ảnh/PDF chờ ở trạng thái <em>Chờ AI đọc lại</em>, không tạo giá giả, cho tới khi có key và bấm đọc lại.
          </p>
        </div>
      </aside>
    </div>
  );
}
