import { isRequiredRule } from '@/lib/rule-review';
import { ambiguousForeignAmount, formatPercent, parseMoney, parsePercent } from '@/lib/money';
import { type ToastNotice, type ReplaceMode, type CandidateItem } from '@/types/pricing';
import { useBatches, useAiConfig, useGeneratePartnerSkillMutation, useBatchSheets, useBatchSummary, useBatchDiff, useBatchItems, useAllSheetItems, useSheetHeaders, useItemLogs, useEditItemMutation, useBulkEditItemsMutation, useReviewSurchargeRuleMutation, useBatchClarifications, useApproveBatchMutation, useActivateBatchMutation, useRejectBatchMutation, useCloneRevisionMutation, useReparseBatchMutation, useFindingReviewMutation, type ItemExpectedValues } from '@/hooks/usePricingQueries';
import { useState, useRef, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui';
import { formatFuelStatus, formatVatStatus } from '@/lib/labels';
import { type RuleEdits } from '../PolicyRuleActions';
import { PAGE_LIMIT } from './constants';
import { rememberReviewer } from '@/lib/assistant';
import { buildInterview } from '@/lib/interview';
import { useConfirm } from '@/components/blocks/ConfirmDialog';
import { saveWithUnusualConfirm } from '@/lib/unusual-confirm';
import { vnTodayIso } from '@/lib/datetime';
import { noteText, noteWithTags } from '@/lib/note-tags';

export interface IntakeGateTabProps {
  selectedBatchId: string;
  onSelectBatch: (id: string) => void;
  onOpenUpload: () => void;
  onOpenAiConfig: () => void;
  onNotify: (notice: ToastNotice) => void;
  onOpenRates: () => void;
  onOpenQuote: () => void;
  /** Câu hỏi trả lời ở Trợ lý bảng giá */
  onOpenAssistant: () => void;
}

export function useIntakeGate({
  selectedBatchId,
  onSelectBatch,
  onOpenUpload,
  onOpenAiConfig,
  onNotify,
  onOpenRates,
  onOpenQuote,
  onOpenAssistant,
}: IntakeGateTabProps) {
  const confirm = useConfirm();
  const { data: batches = [] } = useBatches();
  const { data: aiConfig } = useAiConfig();
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [selectedSheet, setSelectedSheet] = useState<string>('');
  const [viewMode, setViewMode] = useState<'matrix' | 'list'>('matrix');
  const pickedAllSheets = useRef(false);
  const [showDiff, setShowDiff] = useState<boolean>(false);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [pageIndex, setPageIndex] = useState<number>(0);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showAiInsightsInspector, setShowAiInsightsInspector] = useState<boolean>(false);
  /** Ở bước xem giá, mỗi lúc chỉ hiện một thứ. */
  const [reviewView, setReviewView] = useState<'prices' | 'check' | 'fees'>('prices');
  const [focusCell, setFocusCell] = useState<string | null>(null);
  useEffect(() => {
    setReviewView('prices');
    setFocusCell(null);
  }, [selectedBatchId]);
  const [policySheetFilter, setPolicySheetFilter] = useState<string>('');
  const [policyCatFilter, setPolicyCatFilter] = useState<string>('');
  const [policySearch, setPolicySearch] = useState<string>('');
  const [policyOnlyNeedReview, setPolicyOnlyNeedReview] = useState(false);
  const [isBulkReviewing, setIsBulkReviewing] = useState(false);
  const [step, setStep] = useState<'tasks' | 'review' | 'apply'>('review');
  const stepSetFor = useRef<string>('');
  const generateSkillMutation = useGeneratePartnerSkillMutation();
  const [replaceMode, setReplaceMode] = useState<ReplaceMode>('REPLACE_SAME');
  const [effectiveFrom, setEffectiveFrom] = useState<string>(() => vnTodayIso());
  const [effectiveTo, setEffectiveTo] = useState<string>('');
  const [confirmAction, setConfirmAction] = useState<'APPROVE' | 'ACTIVATE' | 'REJECT' | null>(null);
  // Ai duyệt / áp dụng / từ chối: người dùng tự gõ, không ghi tên thay
  const [reviewerName, setReviewerName] = useState('');
  const [agreed, setAgreed] = useState(false);
  // Lúc duyệt: dùng câu trả lời của bảng này cho file sau của đại lý (mặc định bật)
  const [rememberAnswers, setRememberAnswers] = useState(true);
  // Cam kết và lựa chọn ghi nhớ là của từng bảng: đổi bảng thì về mặc định
  useEffect(() => {
    setAgreed(false);
    setRememberAnswers(true);
  }, [selectedBatchId]);
  const signer = reviewerName.trim();

  const [editingItem, setEditingItem] = useState<CandidateItem | null>(null);
  const [editRate, setEditRate] = useState<string>('');
  const [editFuel, setEditFuel] = useState<string>('INCLUDED');
  const [editFuelPercent, setEditFuelPercent] = useState<string>('');
  const [editVat, setEditVat] = useState<string>('UNKNOWN');
  const [editVatPercent, setEditVatPercent] = useState<string>('');
  const [bulkFuelPercent, setBulkFuelPercent] = useState<string>('18');
  const [bulkVatPercent, setBulkVatPercent] = useState<string>('8');
  const [editNotes, setEditNotes] = useState<string>('');
  const [editError, setEditError] = useState<string | null>(null);
  const [inspectingItem, setInspectingItem] = useState<CandidateItem | null>(null);
  const [auditItemId, setAuditItemId] = useState<string | null>(null);
  const lastTriggerRef = useRef<HTMLElement | null>(null);

  const closeModals = () => {
    setEditingItem(null);
    setInspectingItem(null);
    setAuditItemId(null);
    lastTriggerRef.current?.focus();
    lastTriggerRef.current = null;
  };

  const jumpToPolicySheet = (sheetName: string) => {
    setStep('review');
    setPolicySheetFilter(sheetName);
    setPolicyCatFilter('');
    setReviewView('fees');
  };

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchTerm), 250);
    return () => clearTimeout(t);
  }, [searchTerm]);

  useEffect(() => {
    if (!selectedBatchId && batches.length > 0) {
      const preferred = batches.find((b) => b.batch_status === 'PENDING_REVIEW') || batches[0];
      onSelectBatch(preferred.id);
    }
  }, [batches, selectedBatchId, onSelectBatch]);

  useEffect(() => {
    setPageIndex(0);
    setConfirmAction(null);
    setSelectedIds([]);
  }, [selectedBatchId, statusFilter, debouncedSearch, selectedSheet]);

  useEffect(() => {
    setSelectedSheet('');
  }, [selectedBatchId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Radix đã xử lý phím này (đóng danh sách chọn đang mở, hoặc hộp đang lưu không cho đóng) thì thôi
      if (e.key === 'Escape' && !e.defaultPrevented && (editingItem || inspectingItem || auditItemId)) {
        closeModals();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingItem, inspectingItem, auditItemId]);

  const currentBatch = batches.find((b) => b.id === selectedBatchId);
  const isBatchLocked = currentBatch ? currentBatch.batch_status !== 'PENDING_REVIEW' : false;
  // Cùng một file (đại lý + tên file): bản sửa đang chờ duyệt thì mở lại, không tạo thêm bản song song.
  // Số bản mới tính như máy chủ: bản lớn nhất của file + 1 (F272)
  const sameFile = currentBatch
    ? batches.filter((b) => b.partner_id === currentBatch.partner_id && (b.source_filename ?? '') === (currentBatch.source_filename ?? ''))
    : [];
  // Bản sửa của chính bảng này là bản mã "<gốc>-REV<n>-<6 ký tự>" Chờ duyệt hoặc AI chưa đọc được, như máy chủ chặn (F274);
  // bản nạp mới cùng file không tính
  const revisionBase = currentBatch ? currentBatch.batch_code.replace(/-REV\d+-[A-Z0-9]{6}$/, '') : '';
  const openRevision = currentBatch
    ? sameFile
        .filter(
          (b) =>
            b.id !== currentBatch.id &&
            ['PENDING_REVIEW', 'AI_UNAVAILABLE'].includes(b.batch_status) &&
            b.batch_code.startsWith(revisionBase) &&
            /^-REV\d+-[A-Z0-9]{6}$/.test(b.batch_code.slice(revisionBase.length)),
        )
        .sort((a, b) => (b.version_number ?? 1) - (a.version_number ?? 1))[0]
    : undefined;
  const nextRevisionVersion = Math.max(1, ...sameFile.map((b) => b.version_number ?? 1)) + 1;
  const revisionLabel = openRevision
    ? `Mở bản v${openRevision.version_number ?? nextRevisionVersion - 1} đang sửa`
    : `Tạo bản chỉnh sửa (v${nextRevisionVersion})`;

  // Bảng vừa lưu xong (hết INGESTING): giá, sheet, câu hỏi đã tải lúc đang lưu là bản dở, tải lại
  const queryClient = useQueryClient();
  const currentStatus = currentBatch?.batch_status;
  const prevStatus = useRef(currentStatus);
  useEffect(() => {
    const before = prevStatus.current;
    prevStatus.current = currentStatus;
    if (before === 'INGESTING' && currentStatus && currentStatus !== 'INGESTING' && selectedBatchId) {
      void queryClient.invalidateQueries({ predicate: (q) => q.queryKey.includes(selectedBatchId) });
    }
  }, [currentStatus, selectedBatchId, queryClient]);

  useEffect(() => {
    if (currentBatch?.effective_from) {
      setEffectiveFrom(currentBatch.effective_from);
    } else {
      setEffectiveFrom(vnTodayIso());
    }
    setEffectiveTo(currentBatch?.effective_to || '');
  }, [currentBatch?.id, currentBatch?.effective_from, currentBatch?.effective_to]);

  const { data: batchSheets = [] } = useBatchSheets(selectedBatchId);
  // Mở sẵn sheet đầu tiên: xem từng sheet dạng bảng ngắn gọn thay vì cuộn một danh sách dài
  useEffect(() => {
    if (batchSheets.length > 0 && selectedSheet === '' && !pickedAllSheets.current) setSelectedSheet(batchSheets[0].sheetName);
  }, [batchSheets, selectedSheet]);
  const { data: batchSummary } = useBatchSummary(selectedBatchId);
  const { data: diffData } = useBatchDiff(selectedBatchId, showDiff);

  const {
    data: itemsResponse,
    isLoading: isLoadingItems,
    isError: isItemsError,
    error: itemsError,
    refetch: refetchItems,
  } = useBatchItems(
    selectedBatchId,
    statusFilter,
    debouncedSearch,
    selectedSheet,
    pageIndex * PAGE_LIMIT,
    PAGE_LIMIT,
  );
  const [toolsOpen, setToolsOpen] = useState<boolean>(false);
  const viewActions = (
    <div className="flex items-center gap-2">
      <Button variant={showDiff ? 'primary' : 'secondary'} type="button" aria-pressed={showDiff} onClick={() => setShowDiff((v) => !v)}>
        So với bản cũ
      </Button>
      <Button variant="secondary" type="button" aria-expanded={toolsOpen} onClick={() => setToolsOpen((v) => !v)}>
        Tìm &amp; công cụ {toolsOpen ? '▴' : '▾'}
      </Button>
    </div>
  );
  const showMatrix = viewMode === 'matrix' && selectedSheet !== '';
  const { data: matrixItems = [], isLoading: isLoadingMatrix } = useAllSheetItems(
    selectedBatchId,
    selectedSheet,
    showMatrix && step !== 'apply',
  );
  const { data: sheetHeaders } = useSheetHeaders(selectedBatchId, selectedSheet, showMatrix && step !== 'apply');
  const { data: itemLogs = [], isLoading: isLoadingLogs } = useItemLogs(auditItemId);

  const editMutation = useEditItemMutation();
  const bulkMutation = useBulkEditItemsMutation();
  const reviewRuleMutation = useReviewSurchargeRuleMutation();
  const { data: clarificationData } = useBatchClarifications(selectedBatchId);
  const requiredQuestionCount = clarificationData?.summary?.blocker_open ?? 0;
  const rulesToCheckCount = (batchSummary?.mandatory_surcharges || []).filter(isRequiredRule).length;

  const requiredCount = requiredQuestionCount + rulesToCheckCount;
  /** Cùng con số với Trợ lý bảng giá (gồm cả câu quy tắc theo sheet) */
  const assistantQuestionCount = buildInterview(clarificationData?.questions ?? []).openCount;
  const mustConfirmCount = (batchSummary?.validator_findings ?? []).filter((f) => f.must_confirm && !f.reviewed).length;

  useEffect(() => {
    if (!currentBatch || !batchSummary || clarificationData?.batch_id !== currentBatch.id) return;
    if (stepSetFor.current === currentBatch.id) return;
    stepSetFor.current = currentBatch.id;
    setStep(currentBatch.batch_status === 'PENDING_REVIEW' && requiredCount > 0 ? 'tasks' : 'review');
  }, [currentBatch, batchSummary, clarificationData, requiredCount]);

  // Bảng đã khóa thì không còn "việc cần làm"; còn việc thì chưa sang "áp dụng" được
  const activeStep =
    step === 'tasks' && isBatchLocked ? 'review' : step === 'apply' && !isBatchLocked && requiredCount > 0 ? 'tasks' : step;
  const approveMutation = useApproveBatchMutation();
  const activateMutation = useActivateBatchMutation();
  const rejectMutation = useRejectBatchMutation();
  const cloneMutation = useCloneRevisionMutation();
  const reparseMutation = useReparseBatchMutation();

  const handleReparseBatch = async () => {
    if (!selectedBatchId) return;
    if (
      currentBatch?.batch_status === 'PENDING_REVIEW' &&
      !(await confirm(
        'Đọc lại file sẽ dựng lại toàn bộ giá và phụ phí. Câu đã trả lời, giá sửa tay và phụ phí đã duyệt được giữ nếu file vẫn đọc ra đúng số cũ; chỗ nào đọc ra số khác sẽ được báo để sửa lại. Tiếp tục?',
        { confirmLabel: 'Đọc lại', danger: true },
      ))
    ) {
      return;
    }
    try {
      const res = await reparseMutation.mutateAsync(selectedBatchId);
      onNotify({
        type: res.ingestionMode === 'AI_UNAVAILABLE' ? 'error' : res.skippedEdits?.length ? 'info' : 'success',
        message: res.message,
      });
    } catch (err) {
      onNotify({
        type: 'error',
        message: `Không thể đọc lại file: ${err instanceof Error ? err.message : 'Lỗi không xác định'}`,
      });
    }
  };

  const handleCloneRevision = async () => {
    if (!selectedBatchId) return;
    if (openRevision) {
      onSelectBatch(openRevision.id);
      onNotify({ type: 'info', message: `Đã mở bản v${openRevision.version_number ?? ''} chưa duyệt của file này để làm tiếp.` });
      return;
    }
    try {
      const res = await cloneMutation.mutateAsync(selectedBatchId);
      onSelectBatch(res.id);
      onNotify({ type: 'success', message: res.message });
    } catch (err) {
      onNotify({
        type: 'error',
        message: `Không thể tạo bản chỉnh sửa: ${err instanceof Error ? err.message : 'Lỗi không xác định'}`,
      });
    }
  };

  const candidateItems = itemsResponse?.items || [];
  const totalItems = itemsResponse?.total || 0;
  const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_LIMIT));

  const allOnPageSelected =
    candidateItems.length > 0 && candidateItems.every((it) => selectedIds.includes(it.id));

  const toggleSelectAllPage = () => {
    setSelectedIds(allOnPageSelected ? [] : candidateItems.map((it) => it.id));
  };

  const toggleRow = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const expectedForSelected = () => {
    const seen: Record<string, ItemExpectedValues> = {};
    for (const it of candidateItems) {
      if (!selectedIds.includes(it.id)) continue;
      seen[it.id] = {
        fuel_status: it.fuel_status,
        fuel_rate_percent: it.fuel_rate_percent ?? null,
        vat_status: it.vat_status ?? null,
        vat_rate_percent: it.vat_rate_percent ?? null,
      };
    }
    return seen;
  };

  const handleBulkUpdate = async (
    fuelStatus?: 'INCLUDED' | 'EXCL' | 'UNKNOWN',
    targetSheet?: string,
    fuelRatePercent?: number,
    vatStatus?: 'INCLUDED' | 'EXCL' | 'UNKNOWN',
    vatRatePercent?: number | null,
  ) => {
    if (!selectedBatchId) return;
    if (!targetSheet && selectedIds.length === 0) return;
    if (Number.isNaN(fuelRatePercent) || Number.isNaN(vatRatePercent)) {
      onNotify({ type: 'error', message: 'Tỷ lệ % phải là số, VD: 18 hoặc 8,5. Chưa đổi dòng nào.' });
      return;
    }
    try {
      const res = await bulkMutation.mutateAsync({
        batchId: selectedBatchId,
        itemIds: targetSheet ? undefined : selectedIds,
        sheetName: targetSheet,
        fuelStatus,
        fuelRatePercent,
        vatStatus,
        vatRatePercent,
        // chỉ sửa các dòng đã chọn mới so được với giá trị đang thấy; cả sheet thì không có danh sách để so
        expectedItems: targetSheet ? undefined : expectedForSelected(),
      });
      setSelectedIds([]);
      const parts: string[] = [];
      if (fuelStatus) {
        parts.push(
          `PPXD "${formatFuelStatus(fuelStatus)}"${fuelRatePercent ? ` (+${formatPercent(fuelRatePercent)})` : ''}`,
        );
      }
      if (vatStatus) {
        parts.push(
          `VAT "${formatVatStatus(vatStatus)}"${
            vatRatePercent !== undefined && vatRatePercent !== null ? ` (${formatPercent(vatRatePercent)})` : ''
          }`,
        );
      }
      onNotify({
        type: 'success',
        message: `Đã cập nhật hàng loạt ${res.updatedCount} dòng: ${parts.join(' · ')}.`,
      });
    } catch (err) {
      onNotify({
        type: 'error',
        message: `Lỗi cập nhật hàng loạt: ${err instanceof Error ? err.message : 'Không xác định'}`,
      });
    }
  };

  const handleReviewRule = async (
    ruleId: string,
    ruleStatus: 'APPROVED' | 'HOLD' | 'PENDING_REVIEW' | 'NEED_REVIEW',
    edits?: RuleEdits,
  ): Promise<boolean> => {
    if (!selectedBatchId) return false;
    try {
      const res = await reviewRuleMutation.mutateAsync({
        ruleId,
        batchId: selectedBatchId,
        rule_status: ruleStatus,
        ...edits,
      });
      onNotify({ type: 'success', message: res.message });
      return true;
    } catch (err) {
      onNotify({
        type: 'error',
        message: `Không thể cập nhật quy tắc: ${err instanceof Error ? err.message : 'Không xác định'}`,
      });
      return false;
    }
  };

  const handleBulkReview = async (ruleIds: string[], ruleStatus: 'APPROVED' | 'HOLD', sheetName: string) => {
    if (!selectedBatchId || ruleIds.length === 0) return;
    const action = ruleStatus === 'APPROVED' ? 'DUYỆT' : 'GIỮ LẠI (HOLD)';
    if (!(await confirm(`${action} ${ruleIds.length} khoản cần kiểm của sheet "${sheetName}"? Hãy chắc bạn đã đọc hết các dòng đang hiện.`, { confirmLabel: ruleStatus === 'APPROVED' ? 'Duyệt' : 'Giữ lại' }))) {
      return;
    }
    setIsBulkReviewing(true);
    let done = 0;
    try {
      for (const ruleId of ruleIds) {
        await reviewRuleMutation.mutateAsync({ ruleId, batchId: selectedBatchId, rule_status: ruleStatus });
        done += 1;
      }
      onNotify({ type: 'success', message: `Đã cập nhật ${done} khoản.` });
    } catch (err) {
      onNotify({
        type: 'error',
        message: `Dừng sau ${done}/${ruleIds.length} khoản: ${err instanceof Error ? err.message : 'Không xác định'}`,
      });
    } finally {
      setIsBulkReviewing(false);
    }
  };

  const reviewMutation = useFindingReviewMutation();
  const handleReview = async (keys: string[], done: boolean) => {
    try {
      await reviewMutation.mutateAsync({ batchId: selectedBatchId, keys, done });
    } catch (err) {
      onNotify({ type: 'error', message: `Chưa lưu được: ${err instanceof Error ? err.message : 'Không xác định'}` });
    }
  };

  const openEdit = (it: CandidateItem) => {
    setEditingItem(it);
    setEditRate(String(it.base_rate));
    setEditFuel(it.fuel_status);
    setEditFuelPercent(
      it.fuel_rate_percent !== null && it.fuel_rate_percent !== undefined ? String(it.fuel_rate_percent) : '',
    );
    setEditVat(it.vat_status || 'UNKNOWN');
    setEditVatPercent(
      it.vat_rate_percent !== null && it.vat_rate_percent !== undefined ? String(it.vat_rate_percent) : '',
    );
    setEditNotes(noteText(it.footnote_text));
    setEditError(null);
  };

  /** "Sửa giá" ở danh sách cần kiểm: tải giá của sheet đó rồi mở đúng ô. */
  const [pendingEdit, setPendingEdit] = useState<{ sheet: string; cell: string } | null>(null);
  const { data: editSheetItems } = useAllSheetItems(selectedBatchId, pendingEdit?.sheet ?? '', Boolean(pendingEdit));
  useEffect(() => {
    if (!pendingEdit || !editSheetItems) return;
    if (editSheetItems.length > 0 && editSheetItems[0].source_sheet_name !== pendingEdit.sheet) return;
    const item = editSheetItems.find((i) => i.source_cell_address === pendingEdit.cell);
    setPendingEdit(null);
    if (item) openEdit(item);
    else onNotify({ type: 'info', message: `Ô ${pendingEdit.cell} không có giá nào để sửa.` });
    // openEdit và onNotify tạo mới mỗi lần vẽ; chỉ cần chạy khi có yêu cầu hoặc dữ liệu
  }, [pendingEdit, editSheetItems]);

  const handleSaveEdit = async () => {
    if (!editingItem) return;
    // Ô còn đúng số điền sẵn thì giữ số gốc: String(4.125) là "4.125", đọc kiểu Việt sẽ thành 4125
    const unchanged = editRate.trim() === String(editingItem.base_rate);
    const parsedRate = unchanged ? editingItem.base_rate : parseMoney(editRate);
    if (!Number.isFinite(parsedRate) || parsedRate <= 0) {
      setEditError('Cước gốc phải là số dương lớn hơn 0.');
      return;
    }
    const ask = unchanged ? null : ambiguousForeignAmount(editRate, editingItem.currency ?? 'VND');
    if (ask) {
      setEditError(ask);
      return;
    }
    const parsedPct = editFuelPercent.trim() ? parsePercent(editFuelPercent) ?? NaN : undefined;
    const parsedVatPct = editVat === 'EXCL' && editVatPercent.trim() ? parsePercent(editVatPercent) ?? NaN : null;
    if (Number.isNaN(parsedPct) || Number.isNaN(parsedVatPct)) {
      setEditError('Tỷ lệ % phải là số, VD: 18 hoặc 8,5.');
      return;
    }
    setEditError(null);
    const save = (confirmUnusual: boolean) =>
      editMutation.mutateAsync({
        id: editingItem.id,
        base_rate: parsedRate,
        fuel_status: editFuel,
        fuel_rate_percent: parsedPct,
        vat_status: editVat as 'INCLUDED' | 'EXCL' | 'UNKNOWN',
        vat_rate_percent: Number.isFinite(parsedVatPct as number) ? parsedVatPct : null,
        notes: noteWithTags(editNotes, editingItem.footnote_text),
        // giá trị lúc mở ô: người khác vừa đổi thì máy chủ từ chối, không ghi đè
        expected: {
          base_rate: editingItem.base_rate,
          fuel_status: editingItem.fuel_status,
          fuel_rate_percent: editingItem.fuel_rate_percent ?? null,
          vat_status: editingItem.vat_status ?? null,
          vat_rate_percent: editingItem.vat_rate_percent ?? null,
        },
        confirm_unusual: confirmUnusual || undefined,
      });
    try {
      // Giá lệch xa giá đang có (thừa/thiếu số 0): máy chủ báo bất thường, hỏi lại rồi mới lưu
      const result = await saveWithUnusualConfirm(save, (message) => confirm(`${message}\n\nVẫn lưu số này?`, { confirmLabel: 'Vẫn lưu' }));
      if (!result.saved) {
        setEditError(result.message);
        return;
      }
      closeModals();
      onNotify({ type: 'success', message: 'Đã lưu chỉnh sửa và ghi nhận lịch sử.' });
    } catch (err) {
      onNotify({
        type: 'error',
        message: `Lỗi cập nhật: ${err instanceof Error ? err.message : 'Không xác định'}`,
      });
    }
  };

  const handleApproveBatch = async (): Promise<boolean> => {
    if (!selectedBatchId) return false;
    try {
      if (!signer || !agreed) return false;
      const res = await approveMutation.mutateAsync({
        batchId: selectedBatchId,
        replaceMode,
        effectiveFrom: effectiveFrom || undefined,
        effectiveTo: effectiveTo || undefined,
        reviewerName: signer,
      });
      rememberReviewer(signer);
      setConfirmAction(null);
      onNotify({ type: 'success', message: res.handoff_message });
      generateSkillMutation.mutate(
        { batchId: selectedBatchId, created_by: signer, activate: rememberAnswers },
        { onError: () => onNotify({ type: 'info', message: 'Đã duyệt, nhưng chưa ghi nhớ được cách đọc cho lần sau.' }) },
      );
      return true;
    } catch (err) {
      setConfirmAction(null);
      onNotify({
        type: 'error',
        message: `Không thể phê duyệt: ${err instanceof Error ? err.message : 'Không xác định'}`,
      });
      return false;
    }
  };

  const handleActivateBatch = async () => {
    if (!selectedBatchId) return;
    try {
      if (!signer) return;
      const res = await activateMutation.mutateAsync({
        batchId: selectedBatchId,
        replaceMode,
        effectiveFrom: effectiveFrom || undefined,
        effectiveTo: effectiveTo || undefined,
        reviewerName: signer,
        // Màn hình đang thấy trạng thái nào thì gửi kèm: người khác vừa hẹn ngày/áp dụng thì máy chủ báo, không ghi đè
        expectedStatus: currentBatch?.batch_status === 'APPROVED' || currentBatch?.batch_status === 'SCHEDULED' ? currentBatch.batch_status : undefined,
      });
      rememberReviewer(signer);
      setConfirmAction(null);
      onNotify({ type: 'success', message: res.handoff_message });
    } catch (err) {
      setConfirmAction(null);
      onNotify({
        type: 'error',
        message: `Không thể áp dụng bảng giá: ${err instanceof Error ? err.message : 'Không xác định'}`,
      });
    }
  };

  const handleRejectBatch = async () => {
    if (!selectedBatchId) return;
    try {
      if (!signer) return;
      const res = await rejectMutation.mutateAsync({ batchId: selectedBatchId, reviewerName: signer });
      rememberReviewer(signer);
      setConfirmAction(null);
      onNotify({ type: 'info', message: res.message });
    } catch (err) {
      setConfirmAction(null);
      onNotify({
        type: 'error',
        message: `Lỗi hủy bảng giá: ${err instanceof Error ? err.message : 'Không xác định'}`,
      });
    }
  };

  /** Bước xem giá nằm gọn trong một màn hình: chỉ phần nội dung cuộn. */
  const fitScreen = activeStep === 'review' && (showMatrix || reviewView !== 'prices');
  const fitTasks = activeStep === 'tasks';

  return {
    fitScreen, fitTasks,
    selectedBatchId, onSelectBatch, onOpenUpload, onOpenAiConfig, onNotify, onOpenRates, onOpenQuote, onOpenAssistant,
    batches, aiConfig, statusFilter, setStatusFilter, selectedSheet, setSelectedSheet, viewMode,
    setViewMode, pickedAllSheets, showDiff, setShowDiff, searchTerm, setSearchTerm, debouncedSearch,
    setDebouncedSearch, pageIndex, setPageIndex, selectedIds, setSelectedIds, showAiInsightsInspector,
    setShowAiInsightsInspector, reviewView, setReviewView, focusCell, setFocusCell, policySheetFilter,
    setPolicySheetFilter, policyCatFilter, setPolicyCatFilter, policySearch, setPolicySearch,
    policyOnlyNeedReview, setPolicyOnlyNeedReview, isBulkReviewing, setIsBulkReviewing, step, setStep,
    stepSetFor, generateSkillMutation, replaceMode, setReplaceMode, effectiveFrom, setEffectiveFrom,
    effectiveTo, setEffectiveTo, confirmAction, setConfirmAction, editingItem, setEditingItem, editRate,
    setEditRate, editFuel, setEditFuel, editFuelPercent, setEditFuelPercent, editVat, setEditVat,
    editVatPercent, setEditVatPercent, bulkFuelPercent, setBulkFuelPercent, bulkVatPercent,
    setBulkVatPercent, editNotes, setEditNotes, editError, setEditError, inspectingItem,
    setInspectingItem, auditItemId, setAuditItemId, lastTriggerRef, closeModals, jumpToPolicySheet,
    currentBatch, isBatchLocked, batchSheets, batchSummary, diffData, itemsResponse, isLoadingItems,
    isItemsError, itemsError, refetchItems, toolsOpen, setToolsOpen, viewActions, showMatrix,
    matrixItems, isLoadingMatrix, sheetHeaders, itemLogs, isLoadingLogs, editMutation, bulkMutation,
    reviewRuleMutation, clarificationData, requiredQuestionCount, rulesToCheckCount, requiredCount, assistantQuestionCount,
    mustConfirmCount, activeStep, approveMutation, activateMutation, rejectMutation, cloneMutation,
    reparseMutation, handleReparseBatch, handleCloneRevision, revisionLabel, candidateItems, totalItems, totalPages,
    allOnPageSelected, toggleSelectAllPage, toggleRow, handleBulkUpdate, handleReviewRule,
    handleBulkReview, reviewMutation, handleReview, openEdit, pendingEdit, setPendingEdit,
    editSheetItems, handleSaveEdit, handleApproveBatch, handleActivateBatch, handleRejectBatch,
    reviewerName, setReviewerName, agreed, setAgreed, signer, rememberAnswers, setRememberAnswers,
  };
}

export type IntakeGateModel = ReturnType<typeof useIntakeGate>;
