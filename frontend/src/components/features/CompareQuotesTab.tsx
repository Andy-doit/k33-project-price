'use client';

import { Button, Checkbox, InfoTip, Input, Select, TERM_HINTS } from '@/components/ui';
import { Table } from '@radix-ui/themes';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { fetchApi } from '@/lib/api-client';
import type { QuoteRequest } from '@/hooks/useQuoteRequests';
import { ArrowUpDown, Copy, Check, AlertTriangle, FileText } from 'lucide-react';
import {
  useCommodities,
  useCompareQuotesMutation,
  useQuoteRegions,
  usePricingPolicies,
  policyPercentFor,
  useSimulateQuoteMutation,
} from '@/hooks/usePricingQueries';
import { MarkupControl, MarkupPolicyNote } from '@/components/primitives/MarkupControl';
import { useMe } from '@/hooks/useAuth';
import { useCustomers } from '@/hooks/useCustomers';
import { formatFuelInPrice, formatRegionName } from '@/lib/labels';
import { goodsOptions } from '@/lib/goods-options';
import { formatAmount } from '@/lib/money';
import type { CompareQuoteOption, ToastNotice } from '@/types/pricing';
import { TopServices } from '@/components/features/TopServices';
import { publicCommodity } from '@/lib/public-quote';
import { formatKg, MAX_PACKAGES, MIN_WEIGHT_KG, parsePackageCount, parseSizeCm, parseWeightKg, WEIGHT_HINT, weightText } from '@/lib/weight';
import { ManualFeesEditor } from '@/components/blocks/ManualFeesEditor';
import { readManualFees, type ManualFeeRow } from '@/lib/manual-fees';

/** Kích thước một kiện (cm): cùng luật với ô cân ("30,5" được, "1.200" hay "50cm" phải gõ lại) */
const cm = (v: string) => parseSizeCm(v) ?? undefined;
const DIMS_ERROR = `Kích thước gõ số cm, không kèm chữ. ${WEIGHT_HINT}`;

/** Loại hàng ghi trên dòng giá; dòng không ghi loại hàng là giá chung, luôn giữ lại khi lọc */
const commoditiesOf = (opt: CompareQuoteOption) => publicCommodity(opt.dest_zone)?.split(', ') ?? [];
/** Giống máy chủ (MAX_ITEM_COUNT) */
const MAX_ITEM_COUNT = 100000;
const parseItemCount = (text: string) => {
  const t = text.trim();
  if (!/^\d+$/.test(t)) return undefined;
  const n = Number(t);
  return n >= 1 && n <= MAX_ITEM_COUNT ? n : undefined;
};
/** Phụ thu tính theo món / chai / cái (đơn vị PER_ITEM hoặc bậc theo số món; Sales không xem giá vốn chỉ nhận cờ needs_item_count) */
const countsItems = (c: { surcharge_unit: string; tiers_json?: string | null; needs_item_count?: boolean }) => {
  if (c.needs_item_count || c.surcharge_unit === 'PER_ITEM') return true;
  try {
    return Boolean(c.tiers_json && (JSON.parse(c.tiers_json) as { requiresItemCount?: boolean }).requiresItemCount);
  } catch {
    return false;
  }
};

interface CompareQuotesTabProps {
  onNotify: (notice: ToastNotice) => void;
  onOpenSnapshot?: (snapshotCode: string) => void;
  /** Báo giá cho một yêu cầu của khách: điền sẵn thông tin, phiếu lưu ra tự gắn vào yêu cầu */
  fromRequest?: QuoteRequest | null;
  onLeaveRequest?: () => void;
}

const sizeText = (v: number | null) => (v ? weightText(v) : '');

const WEIGHT_ERROR = `Trọng lượng phải là số từ 0,1 kg trở lên. ${WEIGHT_HINT}`;

/**
 * Tên lựa chọn. Cột giá mà file không ghi tiêu đề mang tên tạm "Cột Q": nói rõ là chưa rõ tên tuyến,
 * kẻo người báo giá tưởng đó là tên dịch vụ. Tên sheet chỉ hiện cho người được xem nguồn.
 */
const optionTitle = (opt: CompareQuoteOption, showInternal: boolean) => {
  const col = /^Cột ([A-Z]+)$/.exec(opt.dest_zone ?? '')?.[1];
  if (!col) return opt.dest_zone || opt.service_name;
  return showInternal && opt.sheet_name ? `${opt.sheet_name} · cột ${col} (file không ghi tên)` : `Chưa rõ tên tuyến (cột ${col})`;
};

/** Tên dịch vụ ("UPS", "DHL EXPRESS") đặt trước vùng ở dòng phụ, khi tiêu đề dòng chỉ là vùng (F239) */
const servicePrefix = (opt: CompareQuoteOption, showInternal: boolean) =>
  opt.service_name && opt.service_name !== optionTitle(opt, showInternal) ? `${opt.service_name} · ` : '';

/** Cảnh báo cho biết giá đang THIẾU khoản nào so với file gốc */
/** Khóa của một lựa chọn: mã lựa chọn (người không xem giá vốn) hoặc mã dịch vụ */
const optionKey = (o: CompareQuoteOption) => o.option_ref ?? o.service_code ?? `${o.region}|${o.dest_zone}`;

/** Vẽ một lần chừng này dòng rẻ nhất (đủ 25 bảng đang dùng có thể ra gần 600 lựa chọn, vẽ hết làm trình duyệt khựng) */
const PAGE_ROWS = 100;

const MISSING_COST_CODES = ['HELD_SURCHARGES_NOT_CHARGED', 'UNREAD_FEE_TEXT', 'UNREAD_FEE_CELLS', 'DIM_NOT_CHECKED', 'DESTINATION_UNCONFIRMED', 'REMOTE_AREA_UNCHECKED', 'MANDATORY_FEE_NOT_CHARGED', 'WEIGHT_BOUNDARY_AMBIGUOUS', 'FLUCTUATION_FEE_NOT_INCLUDED', 'TRUCKING_FEE_NOT_INCLUDED', 'PARALLEL_PRICE_TABLES', 'REMOTE_ZIP_PROVISIONAL'];

export function CompareQuotesTab({ onNotify, onOpenSnapshot, fromRequest = null, onLeaveRequest }: CompareQuotesTabProps) {
  const queryClient = useQueryClient();
  const [region, setRegion] = useState<string>('ALL');
  /** '' = khách lẻ */
  const [customerId, setCustomerId] = useState<string>(fromRequest?.customer_id ?? '');
  const { data: customers = [] } = useCustomers();
  const [country, setCountry] = useState<string>(fromRequest?.country ?? '');
  // Giữ chữ người gõ: xoá trắng ô để gõ số mới không tự nhảy thành 0,5 kg; nhận cả 30,5 và 30.5
  const [weightInput, setWeightInput] = useState<string>(weightText(fromRequest?.weight_kg ?? 5));
  const weightKg = parseWeightKg(weightInput);
  const weightInvalid = weightKg === null || weightKg < MIN_WEIGHT_KG;
  const [destinationZip, setDestinationZip] = useState<string>(fromRequest?.destination_zip ?? '');
  const [commodityCode, setCommodityCode] = useState<string>('GENERAL');
  const [itemCountInput, setItemCountInput] = useState<string>('');
  /** null = chưa chỉnh: máy chủ tự áp mức lời theo chính sách của từng tuyến */
  const [chosenMarkup, setChosenMarkup] = useState<number | null>(null);
  const [requireVat, setRequireVat] = useState<boolean>(true);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [creatingCode, setCreatingCode] = useState<string | null>(null);
  /** Giá mua và tên đại lý: gập sẵn; sau này phân quyền chỉ cần tắt khối này. */
  const [showInternal, setShowInternal] = useState<boolean>(false);
  const [dims, setDims] = useState({
    length: sizeText(fromRequest?.length_cm ?? null),
    width: sizeText(fromRequest?.width_cm ?? null),
    height: sizeText(fromRequest?.height_cm ?? null),
  });
  const [goodsFilter, setGoodsFilter] = useState<string>('ALL');
  const [rowLimit, setRowLimit] = useState(PAGE_ROWS);
  // Lần "Xem thêm" cuối làm nút đó biến mất: đưa tiêu điểm sang nút Thu gọn ngay cạnh
  const toggleRowsRef = useRef<HTMLButtonElement | null>(null);
  const focusToggle = useRef(false);
  useEffect(() => {
    if (!focusToggle.current) return;
    focusToggle.current = false;
    toggleRowsRef.current?.focus();
  }, [rowLimit]);
  const dimsPayload = {
    length_cm: cm(dims.length),
    width_cm: cm(dims.width),
    height_cm: cm(dims.height),
  };
  const dimsComplete = Boolean(dimsPayload.length_cm && dimsPayload.width_cm && dimsPayload.height_cm);
  const dimsBad = (['length', 'width', 'height'] as const).some((k) => dims[k].trim() !== '' && !cm(dims[k]));
  const dimsPartial = !dimsBad && !dimsComplete && Boolean(dims.length || dims.width || dims.height);

  const { data: commoditiesList = [] } = useCommodities();
  const goods = useMemo(() => goodsOptions(commoditiesList, countsItems), [commoditiesList]);
  // Ô chọn giữ khóa loại hàng; máy chủ nhận mã + khóa
  const chosenGoods = goods.find((g) => g.value === commodityCode);
  // Danh sách tải lại (loại hàng vừa duyệt, đổi tên hay bị gỡ) mà khóa đang chọn không còn: về "Hàng thường" và báo,
  // không gửi khóa cũ thay cho mã (mọi đại lý sẽ bị khóa giá vì "không có phụ thu cho loại hàng")
  const goodsGone = commodityCode !== 'GENERAL' && !chosenGoods;
  useEffect(() => {
    if (!goodsGone) return;
    setCommodityCode('GENERAL');
    onNotify({
      type: 'info',
      message: 'Loại hàng vừa chọn đã thay đổi trong danh sách (vừa được duyệt, đổi tên hoặc gỡ). Hãy chọn lại ở "Loại hàng & phụ thu".',
    });
  }, [goodsGone, onNotify]);
  // Loại hàng tính phụ thu theo món / chai / cái: máy chủ cần số lượng, thiếu thì mọi đại lý có loại hàng đó bị khóa giá
  const requiresItemCount = Boolean(chosenGoods?.countsItems);
  const itemCount = requiresItemCount ? parseItemCount(itemCountInput) : undefined;
  // Chỉ cho chọn tuyến đang có giá
  const { data: activeRegions = [] } = useQuoteRegions();
  const regionOptions = ['ALL', ...activeRegions.slice().sort((a, b) => formatRegionName(a).localeCompare(formatRegionName(b), 'vi'))];
  const me = useMe().data;
  const seesCost = me?.sees_cost ?? false;
  // Phí nhập tay: chỉ Quản trị và Ops (máy chủ cũng chặn Sales)
  const entersManualFees = me?.role === 'ADMIN' || me?.role === 'OPS';
  const [manualFeeRows, setManualFeeRows] = useState<ManualFeeRow[]>([]);
  const manual = entersManualFees ? readManualFees(manualFeeRows) : { fees: [], error: null };
  const { data: policyTiers } = usePricingPolicies();
  const policyPercent = policyPercentFor(policyTiers, region, customerId || null);
  // Ô biên lãi hiện mức theo chính sách cho tới khi người dùng tự chọn, để không lỡ báo giá 0%
  const markupPercent = chosenMarkup ?? policyPercent ?? 0;
  const markupPayload = chosenMarkup === null ? {} : { markup_percent: chosenMarkup };
  const customerPayload = customerId ? { customer_id: customerId } : {};
  const compareMutation = useCompareQuotesMutation();
  const comparedCustomerId = compareMutation.variables?.customer_id ?? '';
  const comparedCustomer = customers.find((c) => c.id === comparedCustomerId);
  const [packageCountInput, setPackageCountInput] = useState(fromRequest?.package_count ? String(fromRequest.package_count) : '');
  // Không tự cắt: 2000 kiện mà tính 1000 kiện là thiếu phụ phí theo kiện
  const parsedPackages = parsePackageCount(packageCountInput);
  const packageCount = parsedPackages ?? undefined;
  const simulateMutation = useSimulateQuoteMutation();

  const handleCreateSnapshot = async (opt: CompareQuoteOption) => {
    // Phiếu theo đúng thông số của lần so sánh đang hiện: sửa ô cân, kích thước, khách… sau khi so
    // không được đổi giá đã thấy (phiếu gắn yêu cầu đi thẳng tới cổng khách)
    const compared = compareMutation.variables;
    if (!compared) return;
    setCreatingCode(optionKey(opt));
    try {
      const res = await simulateMutation.mutateAsync({
        // Không xem giá vốn thì máy chủ không đưa mã dịch vụ, chỉ đưa mã lựa chọn
        ...(opt.option_ref ? { option_ref: opt.option_ref } : { service_code: opt.service_code, region: opt.region }),
        weight_kg: compared.weight_kg,
        package_count: compared.package_count,
        length_cm: compared.length_cm,
        width_cm: compared.width_cm,
        height_cm: compared.height_cm,
        country: compared.country,
        commodity_code: compared.commodity_code,
        ...(compared.commodity_key ? { commodity_key: compared.commodity_key } : {}),
        item_count: compared.item_count,
        destination_zip: compared.destination_zip,
        require_vat: compared.require_vat,
        ...(compared.markup_percent === undefined ? {} : { markup_percent: compared.markup_percent }),
        ...(compared.customer_id ? { customer_id: compared.customer_id } : {}),
        ...(compared.manual_fees?.length ? { manual_fees: compared.manual_fees } : {}),
        ...(fromRequest ? { request_id: fromRequest.id } : {}),
      });
      if (fromRequest) {
        // Máy chủ chỉ gắn phiếu vào yêu cầu khi phiếu gửi khách được: hỏi lại để báo đúng
        const quoted = await fetchApi<QuoteRequest[]>('/api/v1/quote-requests?status=QUOTED').catch(() => []);
        const linked = quoted.some((r) => r.id === fromRequest.id && r.snapshot_code === res.snapshot_code);
        void queryClient.invalidateQueries({ queryKey: ['quote-requests'] });
        void queryClient.invalidateQueries({ queryKey: ['notifications'] });
        onNotify(
          linked
            ? { type: 'success', message: `Đã lưu phiếu ${res.snapshot_code} và gửi cho khách qua cổng khách (yêu cầu ${fromRequest.code}).` }
            : { type: 'error', message: `Đã lưu phiếu ${res.snapshot_code} nhưng phiếu chưa gửi khách được, nên yêu cầu ${fromRequest.code} vẫn đang chờ. Xem lý do trên phiếu.` },
        );
        if (linked) onLeaveRequest?.();
      } else {
        onNotify({
          type: 'success',
          message: `Đã lưu phiếu báo giá ${res.snapshot_code ?? ''}.`,
        });
      }
      if (res.snapshot_code) {
        onOpenSnapshot?.(res.snapshot_code);
      }
    } catch (err) {
      onNotify({
        type: 'error',
        message: `Không thể tạo phiếu báo giá: ${err instanceof Error ? err.message : 'Lỗi không xác định'}`,
      });
    } finally {
      setCreatingCode(null);
    }
  };

  // Thông số đang nhập, đúng dạng gửi lên: dùng để gửi và để biết bảng đang hiện còn là giá của các ô này không
  const currentRequest = {
    region,
    country: country.trim() || undefined,
    weight_kg: weightKg,
    package_count: packageCount,
    ...(dimsComplete ? dimsPayload : {}),
    destination_zip: destinationZip.trim() || undefined,
    commodity_code: chosenGoods?.code ?? 'GENERAL',
    ...(chosenGoods?.key ? { commodity_key: chosenGoods.key } : {}),
    ...(itemCount ? { item_count: itemCount } : {}),
    require_vat: requireVat,
    ...markupPayload,
    ...customerPayload,
    ...(manual.fees.length > 0 ? { manual_fees: manual.fees } : {}),
  };
  const { customer_id: _shownCustomer, ...shownInputs } = compareMutation.variables ?? {};
  const { customer_id: _typedCustomer, ...typedInputs } = currentRequest;
  const inputsChanged = Boolean(compareMutation.variables) && JSON.stringify(shownInputs) !== JSON.stringify(typedInputs);

  const handleCompare = async () => {
    if (weightInvalid) {
      onNotify({ type: 'error', message: WEIGHT_ERROR });
      return;
    }
    if (dimsBad) {
      onNotify({ type: 'error', message: DIMS_ERROR });
      return;
    }
    if (parsedPackages === null) {
      onNotify({ type: 'error', message: `Số kiện là số nguyên từ 1 đến ${MAX_PACKAGES}, viết liền. Để trống nếu là 1 kiện.` });
      return;
    }
    if (dimsPartial) {
      onNotify({ type: 'error', message: 'Nhập đủ Dài, Rộng, Cao (cm) của một kiện, hoặc để trống cả ba.' });
      return;
    }
    if (requiresItemCount && !itemCount) {
      onNotify({ type: 'error', message: `Loại hàng này tính phụ thu theo món / chai / cái: nhập số lượng (số nguyên từ 1 đến ${MAX_ITEM_COUNT.toLocaleString('vi-VN')}).` });
      return;
    }
    if (manual.error) {
      onNotify({ type: 'error', message: manual.error });
      return;
    }
    setGoodsFilter('ALL');
    setRowLimit(PAGE_ROWS);
    try {
      await compareMutation.mutateAsync({ ...currentRequest, weight_kg: weightKg });
    } catch (err) {
      onNotify({
        type: 'error',
        message: `Lỗi so sánh giá: ${err instanceof Error ? err.message : 'Không xác định'}`,
      });
    }
  };

  const handleCopyQuote = async (opt: CompareQuoteOption) => {
    const msg = opt.customer_message;
    if (!msg) return;

    try {
      await navigator.clipboard.writeText(msg);
      setCopiedCode(optionKey(opt));
      onNotify({ type: 'success', message: 'Đã copy mẫu báo giá gửi Zalo/Email.' });
      setTimeout(() => setCopiedCode(null), 2500);
    } catch {
      onNotify({ type: 'error', message: 'Trình duyệt không cho phép copy tự động.' });
    }
  };

  const result = compareMutation.data;
  const goodsKinds = Array.from(new Set((result?.options ?? []).flatMap(commoditiesOf))).sort((a, b) => a.localeCompare(b, 'vi'));
  const shownOptions = (result?.options ?? []).filter((o) => {
    if (goodsFilter === 'ALL') return true;
    const kinds = commoditiesOf(o);
    return kinds.length === 0 || kinds.includes(goodsFilter);
  });
  const visibleOptions = shownOptions.slice(0, rowLimit);
  const hiddenRows = shownOptions.length - visibleOptions.length;
  /** Cảnh báo giống hệt nhau ở mọi dòng báo được: hiện một lần trên bảng, không lặp từng dòng */
  const quotable = shownOptions.filter((o) => o.is_quotable);
  const missingOf = (o: CompareQuoteOption) => (o.assumptions ?? []).filter((a) => MISSING_COST_CODES.includes(a.code));
  const sharedNotes =
    quotable.length > 1
      ? missingOf(quotable[0]).filter((a) => quotable.every((o) => missingOf(o).some((b) => b.code === a.code && b.messageVi === a.messageVi)))
      : [];
  const isShared = (a: { code: string; messageVi: string }) => sharedNotes.some((b) => b.code === a.code && b.messageVi === a.messageVi);

  // Dùng chung cho bảng (màn rộng) và thẻ (điện thoại)
  const renderNotes = (opt: CompareQuoteOption) => (
      <>
        {!opt.is_quotable && opt.unquotable_reason && (
          <div className="mt-0.5 flex max-w-md items-start gap-1 text-[11px] text-rose-700">
            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
            <span>{opt.unquotable_reason}</span>
          </div>
        )}
        {opt.is_quotable && missingOf(opt)
          .filter((a) => !isShared(a))
          .map((a, i) => (
            <div key={`${a.code}-${i}`} className="mt-0.5 flex max-w-xs items-start gap-1 text-[11px] text-amber-800">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{a.messageVi}</span>
            </div>
          ))}
        {opt.is_quotable && (opt.assumptions ?? [])
          .filter((a) => a.code === 'BREAK_WEIGHT_CHEAPER')
          .map((a, i) => (
            <div key={`${a.code}-${i}`} className="mt-0.5 max-w-md text-[11px] text-blue-800">
              Gợi ý: {a.messageVi}
            </div>
          ))}
      </>
    );
  // So với cân của lần so sánh đang hiện, không phải ô cân vừa sửa
  const comparedWeight = compareMutation.variables?.weight_kg;
  const renderPrice = (opt: CompareQuoteOption) => (
      <>
        {opt.is_quotable && (opt.sell_price ?? opt.level3_final_allin) !== null ? (
          <>
            <span className="text-emerald-700 text-sm">
              {formatAmount(opt.sell_price ?? opt.level3_final_allin ?? 0, opt.currency)}
            </span>
            {(opt.vat_note || opt.chargeable_weight_kg !== comparedWeight) && (
              <div className="text-[11px] font-normal text-slate-500">
                {[opt.chargeable_weight_kg !== comparedWeight ? `tính theo ${formatKg(opt.chargeable_weight_kg)}` : null, opt.vat_note]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            )}
          </>
        ) : (
          <span className="text-slate-500">—</span>
        )}
      </>
    );
  const renderActions = (opt: CompareQuoteOption) => (
      <>
        <div className="inline-flex items-center justify-end gap-1">
          <Button variant="secondary" size="1"
            type="button"
            disabled={!opt.customer_message}
            title={opt.export_block_reason ?? undefined}
            onClick={() => void handleCopyQuote(opt)}
          >
            {copiedCode === optionKey(opt) ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" /> Đã copy
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" /> Copy
              </>
            )}
          </Button>
          <Button variant="secondary" size="1"
            type="button"
            disabled={!opt.is_quotable || creatingCode === optionKey(opt)}
            onClick={() => void handleCreateSnapshot(opt)}
          >
            <FileText className="w-3.5 h-3.5" />
            {creatingCode === optionKey(opt) ? 'Đang lưu...' : 'Tạo phiếu'}
          </Button>
        </div>
      </>
    );

  return (
    <div className="space-y-4">
      {/* Filter / Input Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleCompare();
        }}
        className="bg-white p-5 rounded-lg border border-slate-200 space-y-4"
      >
        {fromRequest && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900">
            <span>
              Đang báo giá cho yêu cầu <strong>{fromRequest.code}</strong> của <strong>{fromRequest.customer_name ?? 'khách'}</strong>
              {fromRequest.goods ? ` · hàng: ${fromRequest.goods}` : ''}
              {fromRequest.note ? ` · ghi chú: ${fromRequest.note}` : ''}. Phiếu bạn tạo sẽ hiện ở cổng của khách.
            </span>
            <Button variant="secondary" size="1" type="button" onClick={onLeaveRequest}>
              Báo giá thường
            </Button>
          </div>
        )}
        <div className="flex flex-wrap items-end gap-3 text-xs">
          <div className="w-full sm:w-80">
            <label htmlFor="cmp-customer" className="font-semibold text-slate-700 block mb-1">
              Khách hàng:
            </label>
            <Select id="cmp-customer" value={customerId} onChange={(e) => setCustomerId(e.target.value)} className="w-full">
              <option value="">Khách lẻ (chưa chọn khách)</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {c.code}
                </option>
              ))}
            </Select>
          </div>
          <p className="pb-2 text-[11px] text-slate-500">Chọn khách để áp mức lời riêng của khách và lưu phiếu vào lịch sử của khách đó.</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
          <div>
            <label htmlFor="cmp-region" className="font-semibold text-slate-700 block mb-1">
              Tuyến:
            </label>
            <Select
              id="cmp-region"
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              className="w-full"
            >
              {regionOptions.map((r) => (
                <option key={r} value={r}>
                  {formatRegionName(r)}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <label htmlFor="cmp-country" className="font-semibold text-slate-700 block mb-1">
              Nước nhận:
            </label>
            <Input
              id="cmp-country"
              type="text"
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              placeholder="VD: Australia, France..."
              className="w-full"
            />
          </div>

          <div>
            <label htmlFor="cmp-weight" className="font-semibold text-slate-700 block mb-1">
              Trọng lượng (kg):
            </label>
            <Input
              id="cmp-weight"
              type="text"
              inputMode="decimal"
              value={weightInput}
              onChange={(e) => setWeightInput(e.target.value)}
              aria-invalid={weightInvalid || undefined}
              placeholder="VD: 0,5 hoặc 30,5"
              className="w-full"
            />
          </div>

          <div>
            <label htmlFor="cmp-packages" className="font-semibold text-slate-700 block mb-1">
              Số kiện:
            </label>
            <Input
              id="cmp-packages"
              type="number"
              min="1"
              step="1"
              value={packageCountInput}
              onChange={(e) => setPackageCountInput(e.target.value)}
              placeholder="Để trống = 1"
              className="w-full"
            />
          </div>

          <div>
            <label htmlFor="cmp-zip" className="font-semibold text-slate-700 block mb-1">
              Zipcode / Postcode:
            </label>
            <Input
              id="cmp-zip"
              type="text"
              value={destinationZip}
              onChange={(e) => setDestinationZip(e.target.value)}
              placeholder="VD: 01002"
              className="w-full"
            />
          </div>

          <div>
            <label htmlFor="cmp-comm" className="font-semibold text-slate-700 block mb-1">
              Loại hàng & phụ thu:
            </label>
            <Select
              id="cmp-comm"
              value={commodityCode}
              onChange={(e) => setCommodityCode(e.target.value)}
              className="w-full"
            >
              <option value="GENERAL">Hàng thường</option>
              {goods.map((g) => (
                <option key={g.value} value={g.value}>
                  {g.label}
                </option>
              ))}
            </Select>
            {requiresItemCount && (
              <div className="mt-2">
                <label htmlFor="cmp-item-count" className="font-semibold text-amber-800 block mb-1">
                  Số lượng món / chai / cái (bắt buộc với loại hàng này):
                </label>
                <Input
                  id="cmp-item-count"
                  type="number"
                  min="1"
                  step="1"
                  value={itemCountInput}
                  onChange={(e) => setItemCountInput(e.target.value)}
                  placeholder="VD: 3 hoặc 5"
                  className="w-full"
                />
              </div>
            )}
          </div>

          <div className="flex flex-col justify-end gap-2">
            <MarkupControl id="cmp-markup" value={markupPercent} onChange={setChosenMarkup} />
            <MarkupPolicyNote policyPercent={policyPercent} restricted={!seesCost} chosen={markupPercent} />
            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
              <Checkbox
                checked={requireVat}
                onChange={(e) => setRequireVat(e.target.checked)}
                className="w-3.5"
              />
              Xuất hóa đơn VAT
            </label>
          </div>
        </div>

        <fieldset className="text-xs">
          <legend className="font-semibold text-slate-700 mb-1">
            Kích thước mỗi kiện (cm), các kiện cùng cỡ. Có đủ thì tính cân quy đổi, giá không còn là tạm tính:<InfoTip text={TERM_HINTS.dim} label="Cân quy đổi" />
          </legend>
          <div className="grid grid-cols-3 gap-3 sm:max-w-md">
            {(['length', 'width', 'height'] as const).map((k) => (
              <Input
                key={k}
                inputMode="decimal"
                aria-label={k === 'length' ? 'Dài (cm)' : k === 'width' ? 'Rộng (cm)' : 'Cao (cm)'}
                placeholder={k === 'length' ? 'Dài' : k === 'width' ? 'Rộng' : 'Cao'}
                value={dims[k]}
                onChange={(e) => setDims((d) => ({ ...d, [k]: e.target.value }))}
                aria-invalid={(dimsBad || dimsPartial) && !cm(dims[k])}
                aria-describedby={dimsBad ? 'compare-dims-error' : undefined}
              />
            ))}
          </div>
          {dimsBad && <p id="compare-dims-error" className="mt-1 text-rose-700">{DIMS_ERROR}</p>}
          {dimsPartial && <p className="mt-1 text-rose-700">Cần đủ cả Dài, Rộng, Cao, hoặc để trống cả ba.</p>}
        </fieldset>

        {entersManualFees && <ManualFeesEditor idPrefix="cmp" rows={manualFeeRows} onChange={setManualFeeRows} />}

        <Button variant="dark" type="submit" disabled={compareMutation.isPending} className="w-full sm:w-56">
          <ArrowUpDown className="w-3.5 h-3.5" />
          {compareMutation.isPending ? 'Đang so sánh...' : 'So sánh giá'}
        </Button>

        {result && result.matched_zones.length > 0 && (
          <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 px-3 py-2 rounded-lg">
            Đã tự động nhận diện nước <strong>{country}</strong> thuộc:{' '}
            <strong>{result.matched_zones.join(', ')}</strong>
          </div>
        )}
      </form>

      {result && goodsKinds.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900" role="group" aria-label="Lọc theo loại hàng">
          <span className="font-semibold">Bảng giá có giá riêng theo loại hàng. Chọn đúng loại hàng của khách:</span>
          {['ALL', ...goodsKinds].map((k) => (
            <Button
              key={k}
              type="button"
              variant={goodsFilter === k ? 'dark' : 'secondary'}
              size="1"
              aria-pressed={goodsFilter === k}
              onClick={() => {
                setGoodsFilter(k);
                setRowLimit(PAGE_ROWS);
              }}
            >
              {k === 'ALL' ? 'Tất cả' : k}
            </Button>
          ))}
        </div>
      )}

      {result && (
        <p className="text-xs text-slate-600" role="status">
          Giá cho: <strong>{comparedCustomer ? `${comparedCustomer.name} (${comparedCustomer.code})` : 'khách lẻ'}</strong>
          {comparedCustomerId !== customerId
            ? ' — bạn vừa đổi khách, bấm "So sánh giá" lại để tính theo khách mới.'
            : inputsChanged
              ? ' — bạn vừa đổi thông số (cân, kiện, nước, mức lời…), giá dưới đây là của lần so sánh trước: bấm "So sánh giá" lại để tính theo thông số mới.'
              : ''}
        </p>
      )}
      {result && <TopServices options={shownOptions} showInternal={showInternal} />}

      {sharedNotes.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900" role="note">
          <p className="font-semibold">Lưu ý chung cho các giá dưới đây:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {sharedNotes.map((a) => (
              <li key={a.code}>{a.messageVi}</li>
            ))}
          </ul>
        </div>
      )}

      {seesCost && (
        <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
          <Checkbox checked={showInternal} onChange={(e) => setShowInternal(e.target.checked)} />
          Hiện thông tin nội bộ (đại lý, giá mua, ô trong file) — không đưa cho khách xem
        </label>
      )}

      {/* Điện thoại: mỗi lựa chọn một thẻ, giá bán nằm ngay dưới tên */}
      {result && shownOptions.length > 0 && (
        <ul className="space-y-2 sm:hidden">
          {visibleOptions.map((opt, idx) => {
            const isBest = idx === 0 && opt.is_quotable;
            return (
              <li
                key={optionKey(opt)}
                className={`rounded-lg border p-3 text-xs ${isBest ? 'border-emerald-300 bg-emerald-50/40' : 'border-slate-200 bg-white'}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-800">
                      {opt.is_quotable && <span className="mr-1 tabular-nums text-slate-500">#{idx + 1}</span>}
                      {optionTitle(opt, showInternal)}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {servicePrefix(opt, showInternal)}
                      {formatRegionName(opt.region)}
                      {opt.origin ? ` · gửi từ kho ${opt.origin}` : ''} · {formatFuelInPrice(opt.fuel_status, opt.is_quotable)}
                      {showInternal ? ` · ${opt.partner_name} · Sheet ${opt.sheet_name} (${opt.cell_address})` : ''}
                    </div>
                  </div>
                  {isBest && (
                    <span className="shrink-0 rounded bg-emerald-700 px-2 py-0.5 text-[11px] font-bold text-white">Tốt nhất</span>
                  )}
                </div>
                <div className="mt-2 text-right font-bold tabular-nums">{renderPrice(opt)}</div>
                {renderNotes(opt)}
                <div className="mt-2 flex justify-end">{renderActions(opt)}</div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Results Table */}
      <div className={`bg-white rounded-lg border border-slate-200 overflow-hidden ${result && shownOptions.length > 0 ? 'hidden sm:block' : ''}`}>
        <div className="overflow-x-auto">
          <Table.Root size="1" variant="surface">
            <Table.Header className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
              <Table.Row>
                <Table.ColumnHeaderCell scope="col" className="text-center w-14">Hạng</Table.ColumnHeaderCell>
                {showInternal && <Table.ColumnHeaderCell scope="col">Đại lý</Table.ColumnHeaderCell>}
                <Table.ColumnHeaderCell scope="col">Dịch Vụ / Vùng</Table.ColumnHeaderCell>
                {showInternal && <Table.ColumnHeaderCell scope="col" className="text-right">Cước gốc<InfoTip text={TERM_HINTS.base} /></Table.ColumnHeaderCell>}
                <Table.ColumnHeaderCell scope="col" className="text-center">PPXD<InfoTip text={TERM_HINTS.ppxd} /></Table.ColumnHeaderCell>
                {showInternal && <Table.ColumnHeaderCell scope="col" className="text-right">Giá mua<InfoTip text={TERM_HINTS.allin} /></Table.ColumnHeaderCell>}
                <Table.ColumnHeaderCell scope="col" className="text-right">Giá Bán Khách<InfoTip text={TERM_HINTS.sell} /></Table.ColumnHeaderCell>
                <Table.ColumnHeaderCell scope="col" className="text-right">Thao Tác</Table.ColumnHeaderCell>
              </Table.Row>
            </Table.Header>
            <Table.Body className="divide-y divide-slate-100">
              {!result ? (
                <Table.Row>
                  <Table.Cell colSpan={showInternal ? 8 : 5} className="text-center text-slate-500">
                    Nhập thông số kiện hàng ở trên rồi bấm <strong>So sánh giá</strong> để xếp hạng các hãng từ rẻ nhất.
                  </Table.Cell>
                </Table.Row>
              ) : shownOptions.length === 0 ? (
                <Table.Row>
                  <Table.Cell colSpan={showInternal ? 8 : 5} className="text-center text-slate-500 italic">
                    {country.trim()
                      ? `Chưa có giá đi "${country.trim()}" trong các bảng giá đang dùng. Xóa ô Nước nhận để xem các tuyến đang có, hoặc báo Ops nạp bảng giá cho nước này.`
                      : 'Chưa có giá cho tuyến này trong các bảng giá đang dùng. Chọn "Tất cả tuyến" để xem các tuyến đang có, hoặc báo Ops nạp bảng giá.'}
                  </Table.Cell>
                </Table.Row>
              ) : (
                visibleOptions.map((opt, idx) => {
                  const isBest = idx === 0 && opt.is_quotable;
                  return (
                    <Table.Row key={optionKey(opt)} className={isBest ? 'bg-emerald-50/40' : 'hover:bg-slate-50'}>
                      <Table.Cell className="text-center font-bold tabular-nums">
                        {opt.is_quotable ? (
                          isBest ? (
                            <span className="px-2 py-0.5 whitespace-nowrap rounded bg-emerald-700 text-white text-[11px]">
                              #1 Tốt nhất
                            </span>
                          ) : (
                            `#${idx + 1}`
                          )
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
                      </Table.Cell>
                      {showInternal && (
                      <Table.Cell className="font-bold text-slate-800 whitespace-nowrap">
                        {opt.partner_name}
                      </Table.Cell>
                      )}
                      <Table.Cell>
                        <div className="font-semibold text-slate-800">{optionTitle(opt, showInternal)}</div>
                        <div className="text-[11px] text-slate-500">
                          {servicePrefix(opt, showInternal)}
                          {formatRegionName(opt.region)}
                          {opt.origin ? ` · gửi từ kho ${opt.origin}` : ''}
                          {showInternal ? ` · Sheet ${opt.sheet_name} (${opt.cell_address})` : ''}
                        </div>
                        {renderNotes(opt)}
                      </Table.Cell>
                      {showInternal && (
                      <Table.Cell className="text-right font-semibold text-slate-700 tabular-nums whitespace-nowrap">
                        {formatAmount(opt.level1_raw_rate ?? 0, opt.currency)}
                      </Table.Cell>
                      )}
                      <Table.Cell className="text-center whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${
                            opt.fuel_status === 'INCLUDED'
                              ? 'text-emerald-700'
                              : opt.fuel_status === 'EXCL'
                                ? 'text-blue-700'
                                : 'text-amber-700'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              opt.fuel_status === 'INCLUDED'
                                ? 'bg-emerald-500'
                                : opt.fuel_status === 'EXCL'
                                  ? 'bg-blue-500'
                                  : 'bg-amber-500'
                            }`}
                          />
                          {formatFuelInPrice(opt.fuel_status, opt.is_quotable)}
                        </span>
                      </Table.Cell>
                      {showInternal && (
                      <Table.Cell className="text-right font-semibold text-slate-600 tabular-nums whitespace-nowrap">
                        {opt.is_quotable && opt.level3_final_allin !== null ? (
                          formatAmount(opt.level3_final_allin ?? 0, opt.currency)
                        ) : (
                          <span className="inline-flex items-center gap-1 text-rose-700 text-[11px]">
                            <AlertTriangle className="w-3.5 h-3.5" /> Tạm khóa
                          </span>
                        )}
                      </Table.Cell>
                      )}
                      <Table.Cell className="text-right font-bold tabular-nums whitespace-nowrap">
                        {renderPrice(opt)}
                      </Table.Cell>
                      <Table.Cell className="text-right whitespace-nowrap">
                        {renderActions(opt)}
                      </Table.Cell>
                    </Table.Row>
                  );
                })
              )}
            </Table.Body>
          </Table.Root>
        </div>
      </div>

      {result && shownOptions.length > PAGE_ROWS && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
          <span role="status" className="tabular-nums">
            Đang hiện {visibleOptions.length} / {shownOptions.length} lựa chọn, xếp từ rẻ nhất.
          </span>
          {hiddenRows > 0 && (
            <Button
              variant="secondary"
              size="1"
              type="button"
              onClick={() => {
                focusToggle.current = hiddenRows <= PAGE_ROWS;
                setRowLimit((n) => n + PAGE_ROWS);
              }}
            >
              Xem thêm {Math.min(PAGE_ROWS, hiddenRows)}
            </Button>
          )}
          <Button
            ref={toggleRowsRef}
            variant="secondary"
            size="1"
            type="button"
            onClick={() => setRowLimit(hiddenRows > 0 ? shownOptions.length : PAGE_ROWS)}
          >
            {hiddenRows > 0 ? `Xem tất cả (${shownOptions.length})` : `Thu gọn về ${PAGE_ROWS} dòng`}
          </Button>
        </div>
      )}
    </div>
  );
}
