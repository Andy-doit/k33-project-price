'use client';

import { Button, Modal, ModalTitle } from '@/components/ui';
import React from 'react';
import { KeyRound, X } from 'lucide-react';
import { AiConfigPanel } from '@/components/blocks/AiConfigPanel';
import type { ToastNotice } from '@/types/pricing';

interface AiConfigModalProps {
  open: boolean;
  onClose: () => void;
  onNotify: (notice: ToastNotice) => void;
}

export function AiConfigModal({ open, onClose, onNotify }: AiConfigModalProps) {
  if (!open) return null;

  return (
    <Modal onClose={onClose} className="max-w-lg !p-0">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-slate-900 text-white flex items-center justify-center">
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <ModalTitle id="ai-config-modal-title" className="text-sm font-bold text-slate-900">
                Cấu Hình AI API Key &amp; Chế Độ Dự Phòng
              </ModalTitle>
              <p className="text-[11px] text-slate-500">
                Chọn Gemini, OpenAI hoặc Claude. Key lưu trên máy chủ.
              </p>
            </div>
          </div>
          <Button variant="icon"
            type="button"
            onClick={onClose}
            aria-label="Đóng cài đặt AI"
          >
            <X className="w-5 h-5" />
          </Button>
        </div>

        <div className="p-6">
          <AiConfigPanel onNotify={onNotify} />
        </div>
      </Modal>
  );
}
