'use client';

import { bulkKeepGroup } from '@/lib/bulk-keep';
import { isRequiredRule } from '@/lib/rule-review';
import { Button, Checkbox, Input, Select } from '@/components/ui';
import React, { useState, useEffect, useRef } from 'react';
import {
  Sparkles,
  Send,
  CheckCircle2,
  BookOpen,
  Download,
  ShieldCheck,
  Play,
  Wand2,
  User,
  SkipForward,
  Lock,
  RefreshCw,
} from 'lucide-react';
import {
  useBatchClarifications,
  useAnswerClarificationMutation,
  useGeneratePartnerSkillMutation,
} from '@/hooks/usePricingQueries';
import type {
  BatchItem,
  BatchSummaryResponse,
  ClarificationQuestionItem,
  PartnerSkillItem,
  ReplaceMode,
  ToastNotice,
} from '@/types/pricing';

interface GuidedIntakeWizardProps {
  batch: BatchItem;
  batchSummary: BatchSummaryResponse;
  selectedSheet: string;
  isBatchLocked: boolean;
  onSelectSheet: (sheetName: string) => void;
  onReviewRule: (
    ruleId: string,
    status: 'APPROVED' | 'HOLD' | 'PENDING_REVIEW' | 'NEED_REVIEW',
  ) => Promise<void>;
  isReviewRulePending: boolean;
  effectiveFrom: string;
  onChangeEffectiveFrom: (val: string) => void;
  replaceMode: ReplaceMode;
  onChangeReplaceMode: (val: ReplaceMode) => void;
  onApproveBatch: () => Promise<boolean>;
  onActivateBatch: () => Promise<void>;
  onCloneRevision: () => Promise<void>;
  onReparseBatch?: () => Promise<void>;
  isApproving: boolean;
  isActivating: boolean;
  isCloning: boolean;
  isReparsing?: boolean;
  onShowRulesToCheck: () => void;
  onNotify: (notice: ToastNotice) => void;
}

export function GuidedIntakeWizard({
  batch,
  batchSummary,
  selectedSheet,
  isBatchLocked,
  effectiveFrom,
  onChangeEffectiveFrom,
  replaceMode,
  onChangeReplaceMode,
  onApproveBatch,
  onActivateBatch,
  onCloneRevision,
  onReparseBatch,
  isApproving,
  isActivating,
  isCloning,
  isReparsing = false,
  onShowRulesToCheck,
  onNotify,
}: GuidedIntakeWizardProps) {
  const {
    data: clarifications,
    isLoading: isClarLoading,
    isError: isClarError,
    refetch: refetchClar,
  } = useBatchClarifications(batch.id);
  const answerMut = useAnswerClarificationMutation();
  const generateSkillMut = useGeneratePartnerSkillMutation();

  const [inputValue, setInputValue] = useState<string>('');
  const [chatError, setChatError] = useState<string | null>(null);
  const [saveToSkill, setSaveToSkill] = useState<boolean>(true);
  const [applyAllSameCat, setApplyAllSameCat] = useState<boolean>(false);
  const [autoSaveSkillOnApprove, setAutoSaveSkillOnApprove] = useState<boolean>(true);
  const [skipOffset, setSkipOffset] = useState<number>(0);
  const [confirmBulkKeep, setConfirmBulkKeep] = useState<boolean>(false);
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const isWorkflowActive = ['PENDING_REVIEW', 'APPROVED', 'SCHEDULED'].includes(batch.batch_status);
  const [generatedSkill, setGeneratedSkill] = useState<PartnerSkillItem | null>(null);
  const [chatExpanded, setChatExpanded] = useState<boolean>(isWorkflowActive);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setInputValue('');
    setSkipOffset(0);
    setGeneratedSkill(null);
    setChatExpanded(['PENDING_REVIEW', 'APPROVED', 'SCHEDULED'].includes(batch.batch_status));
  }, [batch.id]);

  useEffect(() => {
    if (['APPROVED', 'SCHEDULED'].includes(batch.batch_status)) {
      setChatExpanded(true);
    } else if (batch.batch_status === 'ACTIVE') {
      setChatExpanded(false);
    }
  }, [batch.batch_status]);

  const allQuestions = clarifications?.questions || [];
  // Scope questions to selectedSheet when user clicks a specific Sheet tab
  const questions = selectedSheet
    ? allQuestions.filter((q) => !q.target_sheet || q.target_sheet === selectedSheet)
    : allQuestions;
  const openQuestions = questions.filter((q) => q.status === 'OPEN');
  const systemExtractedCount = questions.filter(
    (q) => q.status !== 'OPEN' && q.answered_by === 'SYSTEM_EXTRACTOR',
  ).length;
  const answeredQuestions = questions.filter(
    (q) => q.status !== 'OPEN' && q.answered_by !== 'SYSTEM_EXTRACTOR',
  );
  const totalResolvedCount = questions.filter((q) => q.status !== 'OPEN').length;
  const blockerOpenCount = allQuestions.filter(
    (q) => q.status === 'OPEN' && q.severity === 'BLOCKER',
  ).length;

  // Phụ phí cần kiểm cũng chặn chốt duyệt, không chỉ câu hỏi
  const rulesToCheckCount = isBatchLocked
    ? 0
    : batchSummary.mandatory_surcharges.filter(isRequiredRule).length;
  const requiredLeft = blockerOpenCount + rulesToCheckCount;

  const editingQuestion = editingQuestionId
    ? questions.find((q) => q.id === editingQuestionId) || null
    : null;
  const currentQuestion: ClarificationQuestionItem | null =
    editingQuestion || (openQuestions.length > 0 ? openQuestions[skipOffset % openQuestions.length] : null);
  const sameCategoryOpenCount = currentQuestion
    ? openQuestions.filter((q) => q.category === currentQuestion.category).length
    : 0;
  const canApplyAllSameCat = Boolean(
    currentQuestion &&
      (currentQuestion.category === 'FUEL' || currentQuestion.category === 'VAT') &&
      sameCategoryOpenCount > 1,
  );
  const keepGroup = bulkKeepGroup(currentQuestion, openQuestions);
  const progressPercent =
    questions.length > 0 ? Math.round((totalResolvedCount / questions.length) * 100) : 0;

  useEffect(() => {
    setConfirmBulkKeep(false);
  }, [currentQuestion?.id]);

  useEffect(() => {
    if (chatExpanded && chatEndRef.current) {
      chatEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [answeredQuestions.length, currentQuestion?.id, chatExpanded]);

  const handleQuickOption = async (q: ClarificationQuestionItem, optionValue: string) => {
    try {
      const optLabel = q.suggested_options.find((o) => o.value === optionValue)?.label || optionValue;
      await answerMut.mutateAsync({
        batchId: batch.id,
        questionId: q.id,
        selected_option_value: optionValue,
        save_to_skill: saveToSkill,
        apply_to_all_same_category: canApplyAllSameCat && applyAllSameCat,
      });
      setSkipOffset(0);
      setEditingQuestionId(null);
      setApplyAllSameCat(false);
      onNotify({
        type: 'success',
        message:
          canApplyAllSameCat && applyAllSameCat
            ? `Đã áp dụng cho toàn bộ ${sameCategoryOpenCount} sheet (${q.category}): ${optLabel}`
            : `Đã sửa trực tiếp ${q.target_sheet || q.category}: ${optLabel}`,
      });
    } catch (err) {
      onNotify({
        type: 'error',
        message: err instanceof Error ? err.message : 'Không thể cập nhật.',
      });
    }
  };

  const handleBulkKeep = async () => {
    if (!keepGroup) return;
    setConfirmBulkKeep(false);
    let done = 0;
    try {
      for (const item of keepGroup.questions) {
        await answerMut.mutateAsync({
          batchId: batch.id,
          questionId: item.id,
          selected_option_value: keepGroup.optionValue,
          save_to_skill: false,
        });
        done += 1;
      }
      setSkipOffset(0);
      onNotify({ type: 'success', message: `Đã giữ lại ${done} mục: ${keepGroup.optionLabel}` });
    } catch (err) {
      onNotify({
        type: 'error',
        message: `Mới xử lý ${done}/${keepGroup.questions.length} mục. ${err instanceof Error ? err.message : 'Không thể cập nhật.'}`,
      });
    }
  };

  const handleSendText = async () => {
    const text = inputValue.trim();
    if (!text || !currentQuestion) return;
    setChatError(null);
    try {
      await answerMut.mutateAsync({
        batchId: batch.id,
        questionId: currentQuestion.id,
        free_text_answer: text,
        save_to_skill: saveToSkill,
        apply_to_all_same_category: canApplyAllSameCat && applyAllSameCat,
      });
      setInputValue('');
      setSkipOffset(0);
      setEditingQuestionId(null);
      setApplyAllSameCat(false);
      onNotify({
        type: 'success',
        message:
          canApplyAllSameCat && applyAllSameCat
            ? `AI đã hiểu & áp dụng cho toàn bộ ${sameCategoryOpenCount} sheet (${currentQuestion.category})`
            : `AI đã hiểu & cập nhật ${currentQuestion.target_sheet || currentQuestion.category}`,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'AI chưa hiểu rõ câu trả lời, thử nhập rõ hơn nhé.';
      setChatError(msg);
      onNotify({
        type: 'error',
        message: msg,
      });
    }
  };

  const handleGenerateSkill = async () => {
    try {
      const skill = await generateSkillMut.mutateAsync({ batchId: batch.id });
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
    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden text-xs">
      {/* Gemini-style Chat Header */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-full bg-indigo-500/30 border border-indigo-400/40 flex items-center justify-center">
            <Sparkles className="w-4 h-4 text-indigo-200" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-sm">Trợ lý AI Đọc &amp; Chốt Bảng Giá</span>
              {clarifications?.applied_skill && (
                <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/30 border border-indigo-400/40 px-2 py-0.5 text-[11px] font-semibold text-indigo-100">
                  <Wand2 className="w-3 h-3" />
                  {clarifications.applied_skill.skill_code}
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-300">
              {selectedSheet ? `Sheet ${selectedSheet}` : batch.partner_name} ·{' '}
              {batch.total_rows_extracted.toLocaleString('vi-VN')} dòng cước ·{' '}
              {isClarLoading || !clarifications
                ? 'Đang phân tích các điểm còn thiếu...'
                : openQuestions.length > 0
                  ? `Còn ${openQuestions.length} câu hỏi${blockerOpenCount > 0 ? ` (${blockerOpenCount} bắt buộc)` : ''}${rulesToCheckCount > 0 ? ` · ${rulesToCheckCount} phụ phí cần kiểm` : ''}`
                  : requiredLeft > 0
                    ? `Còn việc bắt buộc: ${blockerOpenCount} câu hỏi, ${rulesToCheckCount} phụ phí cần kiểm`
                    : 'Đã đủ thông tin'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {batch.batch_status === 'PENDING_REVIEW' && onReparseBatch && (
            <Button variant="secondary" size="1"
              type="button"
              disabled={isReparsing}
              onClick={() => void onReparseBatch()}
            >
              <RefreshCw className={`w-3 h-3 ${isReparsing ? 'animate-spin' : ''}`} />
              {isReparsing ? 'Đang đọc lại...' : 'Đọc lại từ RAW'}
            </Button>
          )}
          <Button variant="secondary" size="1"
            type="button"
            onClick={() => void handleGenerateSkill()}
            disabled={generateSkillMut.isPending}
          >
            <BookOpen className="w-3.5 h-3.5" />
            {generateSkillMut.isPending ? 'Đang đóng gói...' : 'Tạo Bộ Skill'}
          </Button>
          <Button variant="secondary" size="1"
            type="button"
            onClick={() => setChatExpanded((v) => !v)}
          >
            {chatExpanded ? 'Thu gọn' : 'Mở chat'}
          </Button>
        </div>
      </div>

      {chatExpanded && (
        <>
          {rulesToCheckCount > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-amber-950">
              <span>
                Còn <strong>{rulesToCheckCount}</strong> phụ phí cần kiểm. Mỗi khoản phải được Duyệt hoặc HOLD thì mới
                chốt duyệt được.
              </span>
              <Button variant="warn" size="1"
                type="button"
                onClick={onShowRulesToCheck}
              >
                Mở danh sách cần kiểm →
              </Button>
            </div>
          )}

          {/* Progress Bar */}
          {clarifications && questions.length > 0 && (
            <div className="bg-slate-100 px-4 py-1.5 border-b border-slate-200 flex items-center gap-3">
              <div className="flex-1 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    progressPercent === 100 ? 'bg-emerald-500' : 'bg-indigo-600'
                  }`}
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
              <span className="text-[11px] font-semibold text-slate-600 tabular-nums shrink-0">
                {totalResolvedCount}/{questions.length} mục ({progressPercent}%)
              </span>
            </div>
          )}

          {/* Scrollable Chat History */}
          <div className="p-4 space-y-4 max-h-[460px] overflow-y-auto bg-slate-50/60">
            {/* Message 1: AI Initial File Review */}
            <div className="flex items-start gap-2.5 max-w-3xl">
              <div className="w-7 h-7 rounded-full bg-indigo-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                <Sparkles className="w-3.5 h-3.5" />
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl rounded-tl-sm px-4 py-3 shadow-sm space-y-2 text-slate-800">
                <p className="leading-relaxed">
                  Mình đã đọc xong file của <strong>{batch.partner_name}</strong> (
                  <strong>{batch.total_rows_extracted.toLocaleString('vi-VN')} dòng cước</strong>
                  {batchSummary.country_zones_count > 0
                    ? `, ${batchSummary.country_zones_count.toLocaleString('vi-VN')} tuyến Zone`
                    : ''}
                  {batchSummary.mandatory_surcharges.length > 0
                    ? `, ${batchSummary.mandatory_surcharges.length} phụ phí/lưu ý`
                    : ''}
                  ).
                </p>

                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {batchSummary.component_checklist.map((c) => {
                    const cls =
                      c.status === 'INCLUDED'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : c.status === 'EXCLUDED'
                          ? 'bg-rose-50 border-rose-200 text-rose-800'
                          : 'bg-amber-50 border-amber-200 text-amber-800';
                    const tag =
                      c.status === 'INCLUDED'
                        ? 'Đã gồm'
                        : c.status === 'EXCLUDED'
                          ? 'Chưa gồm'
                          : 'Chưa rõ';
                    return (
                      <span key={c.code} className={`border rounded-full px-2.5 py-0.5 text-[11px] font-medium ${cls}`}>
                        {c.label_vi}: <strong>{tag}</strong>
                      </span>
                    );
                  })}
                </div>

                {systemExtractedCount > 0 && (
                  <p className="text-[11px] text-slate-500">
                    ✓ Đã tự nhận diện sẵn <strong>{systemExtractedCount}</strong> mục rõ ràng từ file gốc.
                  </p>
                )}

                {isClarLoading || (!clarifications && !isClarError) ? (
                  <p className="text-indigo-700 font-medium pt-1">
                    Đang phân tích các điểm còn thiếu để đặt câu hỏi cho bạn...
                  </p>
                ) : isClarError ? (
                  <div className="flex items-center gap-2 pt-1 text-rose-700" role="alert">
                    <span>Không tải được danh sách câu hỏi.</span>
                    <Button variant="link"
                      type="button"
                      onClick={() => void refetchClar()}
                    >
                      Thử lại
                    </Button>
                  </div>
                ) : openQuestions.length > 0 ? (
                  <p className="text-slate-600 pt-1">
                    Hiện còn <strong>{openQuestions.length} điểm chưa rõ</strong>. Mình sẽ hỏi từng câu bên dưới để sửa thẳng vào bảng giá giúp bạn nhé!
                  </p>
                ) : requiredLeft > 0 ? (
                  <p className="text-amber-800 font-semibold pt-1">
                    Đã hết câu hỏi ở phần này, nhưng bảng giá vẫn còn việc bắt buộc trước khi duyệt.
                  </p>
                ) : (
                  <p className="text-emerald-700 font-semibold pt-1">
                    Tất cả thông tin đều đã rõ ràng! Bạn có thể đóng gói Bộ Skill và duyệt bảng giá ngay bên dưới.
                  </p>
                )}
              </div>
            </div>

            {/* Answered Q&A Turns */}
            {answeredQuestions.map((q) => (
              <div key={q.id} className="space-y-2">
                <div className="flex items-start gap-2.5 max-w-2xl">
                  <div className="w-7 h-7 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0 mt-0.5">
                    <Sparkles className="w-3.5 h-3.5" />
                  </div>
                  <div className="bg-white border border-slate-200 rounded-2xl rounded-tl-sm px-3.5 py-2 text-slate-600">
                    {q.question_vi}
                  </div>
                </div>

                <div className="flex items-start justify-end gap-2.5">
                  <div className="bg-indigo-600 text-white rounded-2xl rounded-tr-sm px-3.5 py-2 shadow-sm max-w-xl">
                    <div className="font-medium">{q.answer_raw || 'Đã xác nhận'}</div>
                    <div className="text-[11px] text-indigo-200 mt-0.5 flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" />
                        {q.status === 'AUTO_RESOLVED_BY_SKILL'
                          ? `Skill tự điền vào bản nháp v${batch.version_number ?? 1}`
                          : `Đã cập nhật bản nháp v${batch.version_number ?? 1} · File gốc giữ nguyên`}
                      </span>
                      {!isBatchLocked && (
                        <Button variant="link"
                          type="button"
                          onClick={() => setEditingQuestionId(q.id)}
                        >
                          Sửa lại
                        </Button>
                      )}
                    </div>
                  </div>
                  <div className="w-7 h-7 rounded-full bg-slate-200 text-slate-700 flex items-center justify-center shrink-0 mt-0.5">
                    <User className="w-3.5 h-3.5" />
                  </div>
                </div>
              </div>
            ))}

            {/* Current Active Question Bubble */}
            {!isBatchLocked && currentQuestion && (
              <div className="flex items-start gap-2.5 max-w-3xl">
                <div className="w-7 h-7 rounded-full bg-indigo-600 text-white flex items-center justify-center shrink-0 mt-0.5 animate-pulse">
                  <Sparkles className="w-3.5 h-3.5" />
                </div>
                <div className="bg-white border-2 border-indigo-200 rounded-2xl rounded-tl-sm px-4 py-3 shadow-sm space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wide text-indigo-600">
                      Câu hỏi {answeredQuestions.length + 1} / {questions.length}
                      {currentQuestion.target_sheet ? ` · Sheet ${currentQuestion.target_sheet}` : ''}
                    </span>
                    {openQuestions.length > 1 && (
                      <Button variant="plain" size="1"
                        type="button"
                        onClick={() => setSkipOffset((s) => s + 1)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-indigo-700"
                      >
                        <SkipForward className="w-3 h-3" />
                        Đổi câu khác
                      </Button>
                    )}
                  </div>

                  <p className="text-sm font-semibold text-slate-900 leading-snug">
                    {currentQuestion.question_vi}
                  </p>
                  {currentQuestion.context_vi && (
                    <p className="whitespace-pre-line text-[11px] text-slate-500">{currentQuestion.context_vi}</p>
                  )}

                  {canApplyAllSameCat && (
                    <label className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-50/80 border border-indigo-200 px-2.5 py-1 text-[11px] font-semibold text-indigo-800 cursor-pointer">
                      <Checkbox
                        checked={applyAllSameCat}
                        onChange={(e) => setApplyAllSameCat(e.target.checked)}
                      />
                      Áp dụng câu trả lời này cho tất cả {sameCategoryOpenCount} sheet còn thiếu {currentQuestion.category}
                    </label>
                  )}

                  {currentQuestion.suggested_options.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {currentQuestion.suggested_options.map((opt) => (
                        <Button variant="secondary" size="1"
                          key={opt.value}
                          type="button"
                          disabled={answerMut.isPending}
                          onClick={() => void handleQuickOption(currentQuestion, opt.value)}
                        >
                          {opt.label}
                        </Button>
                      ))}
                    </div>
                  )}

                  {keepGroup && (
                    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/80 px-2.5 py-1.5 text-[11px] text-amber-900">
                      <span>
                        Còn {keepGroup.questions.length} mục cùng loại. Chỉ dùng khi anh/chị đã xem hết danh sách và tất cả đều đúng.
                      </span>
                      <Button
                        variant={confirmBulkKeep ? 'warn' : 'secondary'}
                        size="1"
                        type="button"
                        disabled={answerMut.isPending}
                        onClick={() => (confirmBulkKeep ? void handleBulkKeep() : setConfirmBulkKeep(true))}
                      >
                        {confirmBulkKeep
                          ? `Bấm lần nữa để giữ lại cả ${keepGroup.questions.length} mục`
                          : `Giữ lại cả ${keepGroup.questions.length} mục cùng loại`}
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* AI Thinking / Saving Feedback (>100ms visibility of status) */}
            {answerMut.isPending && (
              <div className="flex items-center gap-2 text-[11px] font-medium text-indigo-700 px-2">
                <Sparkles className="w-3.5 h-3.5 animate-spin" />
                <span>AI đang suy luận &amp; cập nhật trực tiếp vào bảng giá...</span>
              </div>
            )}

            {/* Final Completion / Approve Bubble ONLY when clarifications loaded and 0 OPEN questions */}
            {Boolean(clarifications) && !isClarLoading && openQuestions.length === 0 && (
              <div className="flex items-start gap-2.5 max-w-3xl">
                <div className="w-7 h-7 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                </div>
                <div className="bg-white border border-emerald-200 rounded-2xl rounded-tl-sm px-4 py-3 shadow-sm space-y-3 w-full">
                  <div>
                    <div className="font-bold text-sm text-emerald-900">
                      {requiredLeft > 0
                        ? 'Chưa duyệt được: còn việc bắt buộc'
                        : 'Hoàn tất! Bản cuối đã sẵn sàng để đóng gói Skill & Duyệt'}
                    </div>
                    <p className="text-slate-600 mt-0.5">
                      {batch.valid_rows_count.toLocaleString('vi-VN')} dòng đạt chuẩn ·{' '}
                      {batch.warning_rows_count.toLocaleString('vi-VN')} dòng cảnh báo ·{' '}
                      {batch.batch_status}
                    </p>
                  </div>

                  {!isBatchLocked && (
                    <div className="space-y-2 pt-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1">
                          <label htmlFor="chat-eff-from" className="font-semibold text-slate-600">
                            Hiệu lực:
                          </label>
                          <Input
                            id="chat-eff-from"
                            type="date"
                            value={effectiveFrom}
                            onChange={(e) => onChangeEffectiveFrom(e.target.value)}
                          />
                        </div>
                        <Select
                          aria-label="Chế độ thay thế"
                          value={replaceMode}
                          onChange={(e) => onChangeReplaceMode(e.target.value as ReplaceMode)}
                        >
                          <option value="REPLACE_SAME">Thay bảng cũ cùng dịch vụ</option>
                          <option value="REPLACE_ALL">Thay mọi bảng của đại lý này</option>
                          <option value="KEEP_OLD">Giữ bảng cũ</option>
                        </Select>
                      </div>
                      <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-indigo-800 cursor-pointer">
                        <Checkbox
                          checked={autoSaveSkillOnApprove}
                          onChange={(e) => setAutoSaveSkillOnApprove(e.target.checked)}
                        />
                        Tự động tạo bộ Skill (Nháp) khi bấm Duyệt Bản Cuối
                      </label>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Button variant="secondary"
                      type="button"
                      onClick={() => void handleGenerateSkill()}
                      disabled={generateSkillMut.isPending}
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      {generateSkillMut.isPending ? 'Đang tạo Skill...' : 'Đóng gói Bộ Skill'}
                    </Button>

                    {generatedSkill && (
                      <>
                        <a
                          href={`/api/v1/skills/${generatedSkill.id}/export?format=md`}
                          download={`${generatedSkill.skill_code}.md`}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 font-semibold text-emerald-800 hover:bg-emerald-100"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Tải .md
                        </a>
                        <a
                          href={`/api/v1/skills/${generatedSkill.id}/export?format=json`}
                          download={`${generatedSkill.skill_code}.json`}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 font-semibold text-emerald-800 hover:bg-emerald-100"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Tải .json
                        </a>
                      </>
                    )}

                    {!isBatchLocked && (
                      <div className="inline-flex flex-wrap items-center gap-2">
                        <Button variant="success"
                          type="button"
                          disabled={isApproving || requiredLeft > 0}
                          onClick={() => {
                            void (async () => {
                              const ok = await onApproveBatch();
                              if (ok && autoSaveSkillOnApprove && !generatedSkill) {
                                await handleGenerateSkill();
                              }
                            })();
                          }}
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          {isApproving ? 'Đang duyệt...' : 'Duyệt Bản Cuối'}
                        </Button>
                        {requiredLeft > 0 && (
                          <span className="text-[11px] font-medium text-amber-700">
                            Còn {blockerOpenCount} câu bắt buộc, {rulesToCheckCount} phụ phí cần kiểm
                          </span>
                        )}
                      </div>
                    )}

                    {['APPROVED', 'SCHEDULED'].includes(batch.batch_status) && (
                      <Button variant="primary"
                        type="button"
                        disabled={isActivating}
                        onClick={() => void onActivateBatch()}
                      >
                        <Play className="w-3.5 h-3.5" />
                        {isActivating ? 'Đang kích hoạt...' : 'Áp dụng bảng giá'}
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            )}

            <div ref={chatEndRef} />
          </div>

          {/* Bottom Gemini-style Chat Input Bar */}
          <div className="border-t border-slate-200 bg-white p-3">
            {isBatchLocked ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2 text-amber-900">
                <div className="flex items-center gap-2">
                  <Lock className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>
                    Bảng giá đang ở trạng thái <strong>{batch.batch_status}</strong> (đã khóa sửa).
                  </span>
                </div>
                <Button variant="dark"
                  type="button"
                  disabled={isCloning}
                  onClick={() => void onCloneRevision()}
                >
                  {isCloning
                    ? 'Đang mở...'
                    : `Tạo bản chỉnh sửa (v${(batch.version_number ?? 1) + 1}) để chat tiếp →`}
                </Button>
              </div>
            ) : currentQuestion ? (
              <div className="space-y-1.5">
                {chatError && (
                  <div className="text-[11px] font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-1.5">
                    {chatError}
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2">
                <Input
                  type="text"
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleSendText();
                    }
                  }}
                  placeholder={`Trả lời cho AI (VD: 18%, đã gồm VAT, 2026-11-01, 500k/lô, HOLD)...`}
                  className="flex-1 min-w-[220px]"
                />
                {canApplyAllSameCat && (
                  <label className="flex items-center gap-1.5 text-[11px] font-semibold text-indigo-700 cursor-pointer px-1">
                    <Checkbox
                      checked={applyAllSameCat}
                      onChange={(e) => setApplyAllSameCat(e.target.checked)}
                    />
                    Áp dụng cả {sameCategoryOpenCount} sheet
                  </label>
                )}
                <label className="flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer px-1">
                  <Checkbox
                    checked={saveToSkill}
                    onChange={(e) => setSaveToSkill(e.target.checked)}
                  />
                  Nhớ vào Skill
                </label>
                <Button variant="secondary"
                  type="button"
                  disabled={answerMut.isPending || !inputValue.trim()}
                  onClick={() => void handleSendText()}
                >
                  <Send className="w-3.5 h-3.5" />
                  Gửi
                </Button>
                </div>
              </div>
            ) : (
              <div className="text-center text-[11px] text-slate-500 py-1">
                {requiredLeft > 0 ? (
                  'Không còn câu hỏi ở phần này. Xử lý các việc bắt buộc còn lại để duyệt.'
                ) : (
                  <>
                    Không còn câu hỏi nào — bạn có thể bấm <strong>Đóng gói Bộ Skill</strong> hoặc{' '}
                    <strong>Duyệt Bản Cuối</strong> ở trên.
                  </>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
