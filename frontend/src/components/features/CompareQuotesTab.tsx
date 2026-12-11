'use client';

import { Button, Checkbox, Input, Select } from '@/components/ui';
import { Table } from '@radix-ui/themes';
import React, { useState } from 'react';
import { ArrowUpDown, Copy, Check, AlertTriangle, FileText } from 'lucide-react';
import {
  useCommodities,
  useCompareQuotesMutation,
  useSimulateQuoteMutation,
} from '@/hooks/usePricingQueries';
import { MarkupControl } from '@/components/primitives/MarkupControl';
import { formatFuelStatus, formatRegionName } from '@/lib/labels';
import { formatAmount } from '@/lib/money';
import { publicDeliveryTime, publicServiceName } from '@/lib/public-quote';
import type { CompareQuoteOption, ToastNotice } from '@/types/pricing';
import { estimateNote, missingForFinalPrice } from '@/lib/export-gate';

interface CompareQuotesTabProps {
  onNotify: (notice: ToastNotice) => void;
  onOpenSnapshot?: (snapshotCode: string) => void;
}

const REGIONS = ['ALL', 'USA', 'AU', 'CANADA', 'UK', 'EU', 'MULTI_ZONE'] as const;

/** Cảnh báo cho biết giá đang THIẾU khoản nào so với file gốc */
const MISSING_COST_CODES = ['HELD_SURCHARGES_NOT_CHARGED', 'UNREAD_FEE_TEXT', 'UNREAD_FEE_CELLS', 'DIM_NOT_CHECKED', 'DESTINATION_UNCONFIRMED'];

export function CompareQuotesTab({ onNotify, onOpenSnapshot }: CompareQuotesTabProps) {
  const [region, setRegion] = useState<string>('ALL');
  const [country, setCountry] = useState<string>('');
  const [weightKg, setWeightKg] = useState<number>(5.0);
  const [destinationZip, setDestinationZip] = useState<string>('');
  const [commodityCode, setCommodityCode] = useState<string>('GENERAL');
  const [markupPercent, setMarkupPercent] = useState<number>(0);
  const [requireVat, setRequireVat] = useState<boolean>(true);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [creatingCode, setCreatingCode] = useState<string | null>(null);
  /** Giá mua và tên đại lý: gập sẵn; sau này phân quyền chỉ cần tắt khối này. */
  const [showInternal, setShowInternal] = useState<boolean>(false);

  const { data: commoditiesList = [] } = useCommodities();
  const compareMutation = useCompareQuotesMutation();
  const [packageCountInput, setPackageCountInput] = useState('');
  const packageCount = Math.min(Math.max(Math.trunc(Number(packageCountInput)) || 0, 0), 1000) || undefined;
  const simulateMutation = useSimulateQuoteMutation();

  const handleCreateSnapshot = async (opt: CompareQuoteOption) => {
    setCreatingCode(opt.service_code);
    try {
      const res = await simulateMutation.mutateAsync({
        service_code: opt.service_code,
        region: opt.region,
        weight_kg: weightKg,
        package_count: packageCount,
        country: country.trim() || undefined,
        commodity_code: commodityCode,
        destination_zip: destinationZip.trim() || undefined,
        require_vat: requireVat,
        markup_percent: markupPercent,
      });
      onNotify({
        type: 'success',
        message: `Đã lưu phiếu báo giá ${res.snapshot_code ?? ''}.`,
      });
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

  const handleCompare = async () => {
    try {
      await compareMutation.mutateAsync({
        region,
        country: country.trim() || undefined,
        weight_kg: weightKg,
        package_count: packageCount,
        destination_zip: destinationZip.trim() || undefined,
        commodity_code: commodityCode,
        require_vat: requireVat,
        markup_percent: markupPercent,
      });
    } catch (err) {
      onNotify({
        type: 'error',
        message: `Lỗi so sánh giá: ${err instanceof Error ? err.message : 'Không xác định'}`,
      });
    }
  };

  const handleCopyQuote = async (opt: CompareQuoteOption) => {
    const customerPrice = opt.sell_price ?? opt.level3_final_allin;
    const finalPrice = customerPrice
      ? formatAmount(customerPrice, opt.currency)
      : 'Liên hệ';
    const mayLackFees = (opt.assumptions ?? []).some((a) => MISSING_COST_CODES.includes(a.code));
    // Màn so sánh không nhập kích thước nên giá copy từ đây luôn là tạm tính
    const missing = missingForFinalPrice({ country, destinationZip });
    const msg = [
      `[K33 EXPRESS — BÁO GIÁ VẬN CHUYỂN]`,
      `• Dịch vụ: ${publicServiceName([opt.dest_zone, opt.sheet_name, opt.service_name])}`,
      publicDeliveryTime(opt.dest_zone) ? `• Thời gian: ${publicDeliveryTime(opt.dest_zone)}` : null,
      `• Trọng lượng tính cước: ${opt.chargeable_weight_kg} kg`,
      country.trim() ? `• Quốc gia nhận: ${country.trim()}` : null,
      destinationZip.trim() ? `• Mã bưu chính: ${destinationZip.trim()}` : null,
      `• Tổng cước (${requireVat ? 'Đã gồm VAT' : 'Chưa VAT'}): ${finalPrice}`,
      `• ${estimateNote(missing)}`,
      mayLackFees ? '• Chưa gồm phụ phí phát sinh theo hàng hóa, kích thước và địa chỉ nhận (nếu có)' : null,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      await navigator.clipboard.writeText(msg);
      setCopiedCode(opt.service_code);
      onNotify({ type: 'success', message: 'Đã copy mẫu báo giá gửi Zalo/Email.' });
      setTimeout(() => setCopiedCode(null), 2500);
    } catch {
      onNotify({ type: 'error', message: 'Trình duyệt không cho phép copy tự động.' });
    }
  };

  const result = compareMutation.data;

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
              {REGIONS.map((r) => (
                <option key={r} value={r}>
                  {formatRegionName(r)}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <label htmlFor="cmp-country" className="font-semibold text-slate-700 block mb-1">
              Nước nhận (tìm Zone):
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
              type="number"
              step="any"
              min="0.1"
              value={weightKg}
              onChange={(e) => setWeightKg(parseFloat(e.target.value) || 0.5)}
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
              Loại hàng:
            </label>
            <Select
              id="cmp-comm"
              value={commodityCode}
              onChange={(e) => setCommodityCode(e.target.value)}
              className="w-full"
            >
              <option value="GENERAL">Hàng thường</option>
              {commoditiesList.map((c, idx) => (
                <option key={`${c.partner_id}_${c.commodity_code || idx}`} value={c.commodity_code || ''}>
                  {c.commodity_name_vi}{c.source_sheet_name ? ` · ${c.source_sheet_name}` : ''}
                </option>
              ))}
            </Select>
          </div>

          <div className="flex flex-col justify-end gap-2">
            <MarkupControl id="cmp-markup" value={markupPercent} onChange={setMarkupPercent} />
            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
              <Checkbox
                checked={requireVat}
                onChange={(e) => setRequireVat(e.target.checked)}
                className="w-3.5"
              />
              Gồm VAT
            </label>
            <Button variant="dark"
              type="submit"
              disabled={compareMutation.isPending}
              className="w-full"
            >
              <ArrowUpDown className="w-3.5 h-3.5" />
              {compareMutation.isPending ? 'Đang so sánh...' : 'So sánh giá'}
            </Button>
          </div>
        </div>

        {result && result.matched_zones.length > 0 && (
          <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 px-3 py-2 rounded-lg">
            Đã tự động nhận diện nước <strong>{country}</strong> thuộc:{' '}
            <strong>{result.matched_zones.join(', ')}</strong>
          </div>
        )}
      </form>

      {/* Best-Buy Horizontal Bar Chart (fe-viz: Top 6 quotable options, zero baseline, direct labels) */}
      {result &&
        (() => {
          const priced = result.options.filter(
            (o) => o.is_quotable && (o.sell_price ?? o.level3_final_allin) !== null,
          );
          // Không so tiền khác loại với nhau
          const chartCurrency = priced.some((o) => o.currency === 'VND') ? 'VND' : priced[0]?.currency;
          const quotable = priced.filter((o) => o.currency === chartCurrency).slice(0, 6);
          if (quotable.length < 2) return null;
          const prices = quotable.map((o) => o.sell_price ?? o.level3_final_allin ?? 0);
          const minPrice = Math.min(...prices);
          const maxPrice = Math.max(...prices);
          const cheapest = quotable[0];
          return (
            <div
              role="img"
              aria-label={`Biểu đồ so sánh ${quotable.length} tuyến rẻ nhất đi ${country}. Rẻ nhất là ${cheapest.partner_name} (${cheapest.service_name}) với ${formatAmount(minPrice, chartCurrency)}.`}
              className="bg-white rounded-lg border border-slate-200 p-4 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-slate-800">
                  So Sánh Nhanh Top {quotable.length} Tuyến Rẻ Nhất (Giá Bán Khách)
                </h3>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  Đơn vị: {chartCurrency} · Chênh lệch tối đa:{' '}
                  <strong>+{formatAmount(maxPrice - minPrice, chartCurrency)}</strong>
                </span>
              </div>
              <div className="space-y-2">
                {quotable.map((opt, idx) => {
                  const price = opt.sell_price ?? opt.level3_final_allin ?? 0;
                  const pct = maxPrice > 0 ? Math.max((price / maxPrice) * 100, 6) : 0;
                  const isBest = idx === 0;
                  return (
                    <div key={`${opt.partner_id}-${opt.service_code}-${idx}`} className="grid grid-cols-12 items-center gap-2 text-[11px]">
                      <div className="col-span-4 sm:col-span-3 truncate font-semibold text-slate-700" title={showInternal ? `${opt.partner_name} · ${opt.service_name}` : opt.dest_zone || opt.service_name}>
                        {isBest && (
                          <span className="inline-block mr-1 px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 text-[9px] font-extrabold">
                            Rẻ nhất
                          </span>
                        )}
                        {showInternal ? `${opt.partner_name} · ` : ''}{opt.dest_zone || opt.service_name}
                      </div>
                      <div className="col-span-5 sm:col-span-6 bg-slate-100 rounded h-4 overflow-hidden">
                        <div
                          className={`h-full rounded transition-all ${
                            isBest ? 'bg-emerald-600' : 'bg-slate-400'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="col-span-3 text-right font-bold tabular-nums text-slate-900">
                        {formatAmount(price, opt.currency)}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}

      <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
        <Checkbox checked={showInternal} onChange={(e) => setShowInternal(e.target.checked)} />
        Hiện thông tin nội bộ (đại lý, giá mua, ô trong file) — không đưa cho khách xem
      </label>

      {/* Results Table */}
      <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <Table.Root size="1" variant="surface">
            <Table.Header className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
              <Table.Row>
                <Table.ColumnHeaderCell scope="col" className="text-center w-14">Hạng</Table.ColumnHeaderCell>
                {showInternal && <Table.ColumnHeaderCell scope="col">Đại lý</Table.ColumnHeaderCell>}
                <Table.ColumnHeaderCell scope="col">Dịch Vụ / Vùng</Table.ColumnHeaderCell>
                {showInternal && <Table.ColumnHeaderCell scope="col" className="text-right">Cước gốc</Table.ColumnHeaderCell>}
                <Table.ColumnHeaderCell scope="col" className="text-center">PPXD</Table.ColumnHeaderCell>
                {showInternal && <Table.ColumnHeaderCell scope="col" className="text-right">Giá mua</Table.ColumnHeaderCell>}
                <Table.ColumnHeaderCell scope="col" className="text-right">Giá Bán Khách</Table.ColumnHeaderCell>
                <Table.ColumnHeaderCell scope="col" className="text-right">Thao Tác</Table.ColumnHeaderCell>
              </Table.Row>
            </Table.Header>
            <Table.Body className="divide-y divide-slate-100">
              {!result ? (
                <Table.Row>
                  <Table.Cell colSpan={showInternal ? 8 : 5} className="text-center text-slate-400">
                    Nhập thông số kiện hàng ở trên rồi bấm <strong>So sánh giá</strong> để xếp hạng các hãng từ rẻ nhất.
                  </Table.Cell>
                </Table.Row>
              ) : result.options.length === 0 ? (
                <Table.Row>
                  <Table.Cell colSpan={showInternal ? 8 : 5} className="text-center text-slate-400 italic">
                    Không tìm thấy tuyến phù hợp trong Kho P0. Vui lòng kiểm tra lại tuyến hoặc phê duyệt bảng giá.
                  </Table.Cell>
                </Table.Row>
              ) : (
                result.options.map((opt, idx) => {
                  const isBest = idx === 0 && opt.is_quotable;
                  return (
                    <Table.Row key={opt.service_code} className={isBest ? 'bg-emerald-50/40' : 'hover:bg-slate-50'}>
                      <Table.Cell className="text-center font-bold tabular-nums">
                        {opt.is_quotable ? (
                          isBest ? (
                            <span className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[11px]">
                              #1 Tốt nhất
                            </span>
                          ) : (
                            `#${idx + 1}`
                          )
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </Table.Cell>
                      {showInternal && (
                      <Table.Cell className="font-bold text-slate-800 whitespace-nowrap">
                        {opt.partner_name}
                      </Table.Cell>
                      )}
                      <Table.Cell>
                        <div className="font-semibold text-slate-800">{opt.dest_zone || opt.service_name}</div>
                        <div className="text-[11px] text-slate-500">
                          {formatRegionName(opt.region)}
                          {showInternal ? ` · Sheet ${opt.sheet_name} (${opt.cell_address})` : ''}
                        </div>
                        {opt.is_quotable && (opt.assumptions ?? [])
                          .filter((a) => MISSING_COST_CODES.includes(a.code))
                          .map((a) => (
                            <div key={a.code} className="mt-0.5 flex max-w-xs items-start gap-1 text-[11px] text-amber-800">
                              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                              <span>{a.messageVi}</span>
                            </div>
                          ))}
                      </Table.Cell>
                      {showInternal && (
                      <Table.Cell className="text-right font-semibold text-slate-700 tabular-nums whitespace-nowrap">
                        {formatAmount(opt.level1_raw_rate, opt.currency)}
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
                          {formatFuelStatus(opt.fuel_status)}
                        </span>
                      </Table.Cell>
                      {showInternal && (
                      <Table.Cell className="text-right font-semibold text-slate-600 tabular-nums whitespace-nowrap">
                        {opt.is_quotable && opt.level3_final_allin !== null ? (
                          formatAmount(opt.level3_final_allin, opt.currency)
                        ) : (
                          <span className="inline-flex items-center gap-1 text-rose-700 text-[11px]">
                            <AlertTriangle className="w-3.5 h-3.5" /> Tạm khóa
                          </span>
                        )}
                      </Table.Cell>
                      )}
                      <Table.Cell className="text-right font-bold tabular-nums whitespace-nowrap">
                        {opt.is_quotable && (opt.sell_price ?? opt.level3_final_allin) !== null ? (
                          <span className="text-emerald-700 text-sm">
                            {formatAmount(opt.sell_price ?? opt.level3_final_allin ?? 0, opt.currency)}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </Table.Cell>
                      <Table.Cell className="text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          <Button variant="secondary" size="1"
                            type="button"
                            disabled={!opt.is_quotable}
                            onClick={() => void handleCopyQuote(opt)}
                          >
                            {copiedCode === opt.service_code ? (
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
                            disabled={!opt.is_quotable || creatingCode === opt.service_code}
                            onClick={() => void handleCreateSnapshot(opt)}
                          >
                            <FileText className="w-3.5 h-3.5" />
                            {creatingCode === opt.service_code ? 'Đang lưu...' : 'Tạo phiếu'}
                          </Button>
                        </div>
                      </Table.Cell>
                    </Table.Row>
                  );
                })
              )}
            </Table.Body>
          </Table.Root>
        </div>
      </div>
    </div>
  );
}
