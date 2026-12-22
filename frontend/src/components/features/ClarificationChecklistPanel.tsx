'use client';

import { Button, Checkbox, Input } from '@/components/ui';
import React, { useState } from 'react';
import {
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Send,
  BookOpen,
  Download,
  Wand2,
  X,
} from 'lucide-react';
import {
  useBatchClarifications,
  useAnswerClarificationMutation,
  useGeneratePartnerSkillMutation,
} from '@/hooks/usePricingQueries';
import type { ClarificationQuestionItem, PartnerSkillItem, ToastNotice } from '@/types/pricing';

interface UnifiedSkillHeaderControlsProps {
  batchId: string;
  onNotify: (notice: ToastNotice) => void;
}

export function UnifiedSkillHeaderControls({
  batchId,
  onNotify,
}: UnifiedSkillHeaderControlsProps) {
  const { data } = useBatchClarifications(batchId);
  const generateSkillMut = useGeneratePartnerSkillMutation();
  const [generatedSkill, setGeneratedSkill] = useState<PartnerSkillItem | null>(null);

  if (!data) return null;

  const handleGenerateSkill = async () => {
    try {
      const skill = await generateSkillMut.mutateAsync({ batchId });
      setGeneratedSkill(skill);
      onNotify({
        type: 'success',
        message: `Đã tạo ${skill.skill_code} ở dạng Nháp. Bộ này chưa tự điền cho file sau cho đến khi bạn vào Ghi nhớ theo đại lý → Hệ thống tự ghi nhớ và bấm "Kích hoạt".`,
      });
    } catch (err) {
      onNotify({
        type: 'error',
        message: err instanceof Error ? err.message : 'Không thể tạo bộ Skill.',
      });
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {data.summary.blocker_open > 0 ? (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
          <AlertTriangle className="h-3 w-3" />
          Còn {data.summary.blocker_open} mục cần cập nhật
        </span>
      ) : (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
          <CheckCircle2 className="h-3 w-3" />
          Đủ thông tin
        </span>
      )}

      {data.applied_skill && (
        <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-semibold text-indigo-800">
          <Wand2 className="h-3 w-3" />
          {data.applied_skill.skill_code}
        </span>
      )}

      <Button variant="secondary" size="1"
        type="button"
        onClick={() => void handleGenerateSkill()}
        disabled={generateSkillMut.isPending}
      >
        <BookOpen className="h-3 w-3" />
        {generateSkillMut.isPending ? 'Đang tạo Skill...' : 'Tạo Bộ Skill'}
      </Button>

      {generatedSkill && (
        <div className="inline-flex items-center gap-1">
          <a
            href={`/api/v1/skills/${generatedSkill.id}/export?format=md`}
            download={`${generatedSkill.skill_code}.md`}
            className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
          >
            <Download className="h-3 w-3" />
            .md
          </a>
          <a
            href={`/api/v1/skills/${generatedSkill.id}/export?format=json`}
            download={`${generatedSkill.skill_code}.json`}
            className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
          >
            <Download className="h-3 w-3" />
            .json
          </a>
        </div>
      )}
    </div>
  );
}

interface InlineClarifyBoxProps {
  batchId: string;
  questions: ClarificationQuestionItem[];
  singleQuestionMode?: boolean;
  onClose: () => void;
  onNotify: (notice: ToastNotice) => void;
}

export function InlineClarifyBox({
  batchId,
  questions,
  singleQuestionMode = false,
  onClose,
  onNotify,
}: InlineClarifyBoxProps) {
  const answerMut = useAnswerClarificationMutation();
  const [freeTextMap, setFreeTextMap] = useState<Record<string, string>>({});
  const [saveToSkill, setSaveToSkill] = useState<boolean>(true);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [showAllOverride, setShowAllOverride] = useState<boolean>(false);
  const [lastAppliedMsg, setLastAppliedMsg] = useState<string | null>(null);

  if (questions.length === 0) return null;

  const isSingle = singleQuestionMode && !showAllOverride && questions.length > 1;
  const safeIndex = Math.min(currentIndex, questions.length - 1);
  const visibleQuestions = isSingle ? [questions[safeIndex]] : questions;

  const handleOption = async (q: ClarificationQuestionItem, optionValue: string) => {
    try {
      const optLabel = q.suggested_options.find((o) => o.value === optionValue)?.label || optionValue;
      await answerMut.mutateAsync({
        batchId,
        questionId: q.id,
        selected_option_value: optionValue,
        save_to_skill: saveToSkill,
      });
      const msg = `Đã sửa trực tiếp ${q.target_sheet ? `Sheet ${q.target_sheet}` : q.category}: ${optLabel}`;
      setLastAppliedMsg(msg);
      onNotify({ type: 'success', message: msg });
    } catch (err) {
      onNotify({
        type: 'error',
        message: err instanceof Error ? err.message : 'Không thể cập nhật.',
      });
    }
  };

  const handleFreeText = async (q: ClarificationQuestionItem) => {
    const text = (freeTextMap[q.id] || '').trim();
    if (!text) return;
    try {
      await answerMut.mutateAsync({
        batchId,
        questionId: q.id,
        free_text_answer: text,
        save_to_skill: saveToSkill,
      });
      setFreeTextMap((prev) => ({ ...prev, [q.id]: '' }));
      const msg = `AI đã suy luận & sửa trực tiếp ${q.target_sheet ? `Sheet ${q.target_sheet}` : q.category}: "${text}"`;
      setLastAppliedMsg(msg);
      onNotify({
        type: 'success',
        message: msg,
      });
    } catch (err) {
      onNotify({
        type: 'error',
        message: err instanceof Error ? err.message : 'AI chưa hiểu rõ câu trả lời.',
      });
    }
  };

  return (
    <div className="mt-2 rounded-lg border border-indigo-200 bg-white p-3.5 shadow-sm space-y-3 text-slate-800">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
        <div className="flex items-center gap-2 text-[11px] font-bold text-indigo-700">
          <Sparkles className="h-3.5 w-3.5" />
          <span>
            {isSingle
              ? `Câu hỏi ${safeIndex + 1} / ${questions.length}`
              : `AI Hỏi & Suy Luận Cập Nhật (${questions.length} câu)`}
          </span>
          {singleQuestionMode && questions.length > 1 && (
            <Button variant="secondary" size="1"
              type="button"
              onClick={() => setShowAllOverride((v) => !v)}
              className="ml-1"
            >
              {showAllOverride ? 'Hiện từng câu' : `Xem cả ${questions.length} câu`}
            </Button>
          )}
        </div>
        <div className="flex items-center gap-2">
          {isSingle && (
            <div className="flex items-center gap-1">
              <Button variant="secondary" size="1"
                type="button"
                disabled={safeIndex === 0}
                onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
              >
                ← Trước
              </Button>
              <Button variant="secondary" size="1"
                type="button"
                disabled={safeIndex >= questions.length - 1}
                onClick={() => setCurrentIndex((i) => Math.min(questions.length - 1, i + 1))}
              >
                Bỏ qua →
              </Button>
            </div>
          )}
          <label className="flex items-center gap-1 text-[11px] text-slate-600 cursor-pointer">
            <Checkbox
              checked={saveToSkill}
              onChange={(e) => setSaveToSkill(e.target.checked)}
            />
            Nhớ vào Skill
          </label>
          <Button variant="icon"
            type="button"
            onClick={onClose}
            aria-label="Đóng"
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {lastAppliedMsg && (
        <div className="flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
          <span>{lastAppliedMsg}</span>
        </div>
      )}

      {visibleQuestions.map((q) => (
        <div key={q.id} className="space-y-1.5 border-b border-slate-100 last:border-b-0 pb-2 last:pb-0">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-semibold text-slate-900">{q.question_vi}</p>
            {q.status !== 'OPEN' && (
              <span className="shrink-0 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                Đã xử lý
              </span>
            )}
          </div>
          {q.answer_raw && (
            <p className="text-[11px] text-emerald-700 font-medium">Đã chốt: {q.answer_raw}</p>
          )}
          {q.suggested_options.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {q.suggested_options.map((opt) => (
                <Button variant="secondary" size="1"
                  key={opt.value}
                  type="button"
                  disabled={answerMut.isPending}
                  onClick={() => void handleOption(q, opt.value)}
                >
                  {opt.label}
                </Button>
              ))}
            </div>
          )}
          <div className="flex items-center gap-1.5">
            <Input
              type="text"
              value={freeTextMap[q.id] || ''}
              onChange={(e) => setFreeTextMap((prev) => ({ ...prev, [q.id]: e.target.value }))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleFreeText(q);
                }
              }}
              placeholder="Nhập tự nhiên để AI suy luận (VD: 18%, đã gồm VAT, 500k/lô, HOLD)..."
              className="flex-1"
            />
            <Button variant="secondary" size="1"
              type="button"
              disabled={answerMut.isPending || !(freeTextMap[q.id] || '').trim()}
              onClick={() => void handleFreeText(q)}
            >
              <Send className="h-3 w-3" />
              AI Cập nhật
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}
