'use client';

import { Button } from '@/components/ui';
import React from 'react';
import { KeyRound, Cpu, ArrowLeft } from 'lucide-react';
import { AiConfigPanel } from '@/components/blocks/AiConfigPanel';
import type { ToastNotice } from '@/types/pricing';

interface AiSettingsTabProps {
  onNotify: (notice: ToastNotice) => void;
  onGoToIntake: () => void;
}

export function AiSettingsTab({ onNotify, onGoToIntake }: AiSettingsTabProps) {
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
          <Button variant="secondary"
            type="button"
            onClick={onGoToIntake}
            className="shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Về Kiểm duyệt
          </Button>
        </div>

        <AiConfigPanel onNotify={onNotify} />
      </div>

      <aside className="bg-white rounded-xl border border-slate-200 p-5 space-y-3 text-xs text-slate-700 shadow-sm">
        <div className="flex items-center gap-2 font-bold text-slate-900">
          <Cpu className="w-4 h-4 text-blue-600 shrink-0" />
          <span>Cơ chế bảo vệ dữ liệu K33</span>
        </div>
        <div className="space-y-2 text-[11px] leading-relaxed">
          <p>
            <strong>1. Bảo mật Key:</strong> Key gửi lên được lưu riêng ở cấu hình máy chủ (<code>mvp-v1/backend/.env</code>).
            Giao diện chỉ nhận lại bản che (ví dụ <code>sk-a••••xxxx</code>) để kiểm chứng trạng thái.
          </p>
          <p>
            <strong>2. Khi có API Key:</strong> AI đang chọn đọc file Ảnh/PDF scan (kèm tọa độ hộp bao đối soát) và sẵn sàng cho lớp AI Semantic Reader đọc ghi chú Excel ở bước tiếp theo.
          </p>
          <p>
            <strong>3. Khi thiếu / gỡ API Key:</strong> Hệ thống không im lặng — mọi file Excel/CSV đều gắn thẻ cảnh báo{' '}
            <em>&ldquo;Hệ thống tự làm (RULE_ONLY_NO_AI)&rdquo;</em>; còn Ảnh/PDF khóa an toàn ở <em>Chờ AI đọc lại</em> (0 dòng giả) cho tới khi bạn cấp key và bấm đọc lại từ file RAW.
          </p>
        </div>
      </aside>
    </div>
  );
}
