'use client';

import { Button, Input, Select } from '@/components/ui';
import { Table } from '@radix-ui/themes';
import React, { useEffect, useState } from 'react';
import { Search, Download, Calculator } from 'lucide-react';
import { fetchRatesExport, useRatesPage } from '@/hooks/usePricingQueries';
import { TableSkeletonRows, QueryErrorRow } from '@/components/primitives/TableSkeletonRows';
import { formatFuelRate, formatRegionName, perStepLabel } from '@/lib/labels';
import type { RateExportItem, RateItem } from '@/types/pricing';
import { vnTodayIso } from '@/lib/datetime';
import { useMe } from '@/hooks/useAuth';
import { csvCell } from '@/lib/csv';
import { addPercent, formatPercent, moneyDecimals } from '@/lib/money';
import { formatKg } from '@/lib/weight';

const PAGE_SIZE = 100;
/** Chờ người dùng gõ xong rồi mới hỏi máy chủ */
const SEARCH_DELAY_MS = 300;

function unitLabel(r: RateExportItem): string {
  const cur = r.currency && r.currency !== 'VND' ? r.currency : 'đ';
  if (r.rate_unit === 'PER_KG') return `${cur}/kg`;
  if (r.rate_unit === 'PER_STEP') return perStepLabel(r.weight_step);
  return 'Theo mốc';
}

function vatLabel(r: RateExportItem): string {
  if (r.vat_status === 'INCLUDED') return 'Đã gồm VAT';
  if (r.vat_status === 'EXCL') return r.vat_rate_percent === null || r.vat_rate_percent === undefined ? 'Thiếu % VAT' : `VAT +${formatPercent(r.vat_rate_percent)}`;
  return 'Chưa rõ VAT';
}
/** Giá trọn gói, hoặc lý do bị khóa */
function allinText(r: RateItem): string | null {
  return r.unit_allin !== null && r.unit_allin !== undefined
    ? `${r.unit_allin.toLocaleString('vi-VN')} ${r.currency && r.currency !== 'VND' ? r.currency : 'đ'}`
    : null;
}

interface RatesMatrixTabProps {
  onQuickQuote?: (prefill: { region: string; serviceCode: string; weightKg: number }) => void;
}

export function RatesMatrixTab({ onQuickQuote }: RatesMatrixTabProps = {}) {
  const me = useMe().data;
  // Chỉ Quản trị/Ops có màn nạp và duyệt bảng giá (R124)
  const editsPrices = me?.role === 'ADMIN' || me?.role === 'OPS';
  const [selectedRegion, setSelectedRegion] = useState<string>('ALL');
  const [searchText, setSearchText] = useState<string>('');
  const [query, setQuery] = useState<string>('');
  const [exportMarkup, setExportMarkup] = useState<number>(0);
  const [page, setPage] = useState<number>(0);
  const [showLocal, setShowLocal] = useState<boolean>(false);
  const [exporting, setExporting] = useState<boolean>(false);
  const [exportError, setExportError] = useState<string>('');

  // Chỉ khi chữ tìm thật sự đổi mới về trang 1 (lúc mới mở màn không chạy, kẻo kéo người vừa bấm Trang sau về trang 1)
  useEffect(() => {
    if (searchText === query) return;
    const t = setTimeout(() => {
      setQuery(searchText);
      setPage(0);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(t);
  }, [searchText, query]);

  const filter = { region: selectedRegion, q: query, local: showLocal };
  const { data, isLoading, isFetching, isPlaceholderData, isError, error, refetch } = useRatesPage(filter, page * PAGE_SIZE, PAGE_SIZE);
  // Đang chờ trang/bộ lọc mới: làm mờ dòng cũ để không tưởng là kết quả mới
  const stale = isFetching && isPlaceholderData ? 'opacity-60 transition-opacity' : 'transition-opacity';
  const visibleRates: RateItem[] = data?.items ?? [];
  const total = data?.total ?? 0;
  const localCount = data?.local_count ?? 0;
  // Tab chỉ gồm các tuyến đang có giá, để không bấm vào tab trống
  const regions = ['ALL', ...[...(data?.regions ?? [])].sort((a, b) => formatRegionName(a).localeCompare(formatRegionName(b), 'vi'))];
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);

  // Bảng vừa đổi (vd. hết hiệu lực) làm trang đang xem không còn dòng: về trang cuối còn dòng
  useEffect(() => {
    if (data && data.items.length === 0 && data.total > 0 && page > 0) setPage(Math.max(0, Math.ceil(data.total / PAGE_SIZE) - 1));
  }, [data, page]);

  const handleExportCsv = async () => {
    setExportError('');
    setExporting(true);
    let rows: RateExportItem[];
    try {
      rows = (await fetchRatesExport(filter)).items;
    } catch (e) {
      setExportError(e instanceof Error ? e.message : 'Không tải được dữ liệu để xuất. Thử lại.');
      return;
    } finally {
      setExporting(false);
    }
    const header = [
      'Đối tác',
      'Tuyến',
      'Dịch vụ / Vùng',
      'Mức cân đến (kg)',
      'Đơn vị',
      'Cước gốc',
      'PPXD',
      'VAT',
      'Đơn giá trọn gói (gồm PPXD + VAT)',
      exportMarkup ? `Giá bán (+${formatPercent(exportMarkup)})` : 'Giá bán',
      'Tiền tệ',
      'Ghi chú',
      'Vị trí trong file',
    ];
    const lines = [header.map(csvCell).join(',')];
    for (const r of rows) {
      const allin = r.unit_allin ?? null;
      const sell = allin === null ? '' : String(addPercent(allin, exportMarkup, moneyDecimals(r.currency)));
      const cells = [
        r.partner_name,
        formatRegionName(r.region),
        r.dest_zone || r.service_name,
        String(r.weight_kg),
        unitLabel(r),
        String(r.base_rate ?? ''),
        formatFuelRate(r.fuel_status, r.fuel_rate_percent),
        vatLabel(r),
        allin === null ? '' : String(allin),
        sell,
        r.currency || 'VND',
        allin === null ? `Tạm khóa: ${r.allin_lock_reason || 'chưa đủ thông tin'}` : 'Chưa gồm phí cố định theo lô (nếu có)',
        `${r.provenance?.sheet_name || ''} (${r.provenance?.cell_address || ''})`,
      ].map(csvCell);
      lines.push(cells.join(','));
    }

    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `K33_BangGia_${selectedRegion}_${vnTodayIso()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
      <div className="p-5 border-b border-slate-200 bg-slate-50/70 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {regions.length > 2 && regions.map((reg) => (
            <Button variant="plain"
              key={reg}
              type="button"
              aria-pressed={selectedRegion === reg}
              onClick={() => {
                setSelectedRegion(reg);
                setPage(0);
              }}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg border transition ${
                selectedRegion === reg
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              {formatRegionName(reg)}
            </Button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" aria-hidden="true" />
            <Input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              aria-label="Tìm trong bảng giá"
              placeholder="Tìm đối tác, dịch vụ, vùng..."
              className="pl-8 w-full sm:w-56"
            />
          </div>

          <Select
            aria-label="Biên lãi khi xuất bảng giá"
            value={exportMarkup}
            onChange={(e) => setExportMarkup(parseFloat(e.target.value) || 0)}
          >
            <option value={0}>Giá vốn (0%)</option>
            <option value={8}>Xuất B2B (+8%)</option>
            <option value={15}>Xuất Khách lẻ (+15%)</option>
          </Select>

          <Button variant="dark"
            type="button"
            disabled={total === 0 || exporting}
            onClick={() => void handleExportCsv()}
          >
            <Download className="w-3.5 h-3.5" /> {exporting ? 'Đang xuất…' : 'Xuất Excel (.csv)'}
          </Button>
          {exportError && (
            <p role="alert" className="w-full text-xs font-medium text-red-700 lg:w-auto">
              {exportError}
            </p>
          )}
        </div>
      </div>

      {(localCount > 0 || showLocal) && (
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs text-slate-700">
          {showLocal
            ? 'Đang xem phí giao nội địa (không phải cước vận chuyển quốc tế).'
            : `${localCount.toLocaleString('vi-VN')} dòng phí giao nội địa được tách khỏi bảng cước.`}
          <Button variant="link"
            type="button"
            onClick={() => {
              setShowLocal((v) => !v);
              setPage(0);
            }}
          >
            {showLocal ? 'Quay lại bảng cước' : 'Xem phí giao nội địa'}
          </Button>
        </div>
      )}
      {/* Điện thoại: mỗi dòng giá là một thẻ để luôn thấy giá */}
      {!isError && !isLoading && visibleRates.length > 0 && (
        <ul className={`divide-y divide-slate-100 sm:hidden ${stale}`} aria-busy={isFetching}>
          {visibleRates.map((r) => (
            <li key={r.id} className="flex items-start justify-between gap-3 px-4 py-3 text-xs">
              <div className="min-w-0">
                <p className="font-semibold text-slate-800 [overflow-wrap:anywhere]">{r.dest_zone || r.service_name}</p>
                <p className="mt-0.5 text-slate-500">
                  {r.partner_name} · {formatRegionName(r.region)} · <span className="tabular-nums">{formatKg(r.weight_kg)}</span>
                </p>
                <p className="mt-0.5 text-slate-500">{formatFuelRate(r.fuel_status, r.fuel_rate_percent)} · {vatLabel(r)}</p>
              </div>
              <div className="shrink-0 text-right">
                {allinText(r) ? (
                  <p className="text-sm font-bold tabular-nums text-emerald-700">{allinText(r)}</p>
                ) : (
                  <p className="max-w-[9rem] font-semibold text-amber-700">Tạm khóa</p>
                )}
                {onQuickQuote && (
                  <Button
                    variant="secondary"
                    size="1"
                    type="button"
                    className="mt-1"
                    onClick={() => onQuickQuote({ region: r.region, serviceCode: r.service_code, weightKg: r.weight_kg })}
                  >
                    <Calculator className="w-3.5 h-3.5" /> Tính giá
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className={`overflow-x-auto max-h-[540px] ${stale} ${!isError && !isLoading && visibleRates.length > 0 ? 'hidden sm:block' : ''}`} aria-busy={isFetching}>
        <Table.Root size="1" variant="surface">
          <Table.Header className="bg-slate-50 text-slate-600 font-bold sticky top-0 border-b border-slate-200">
            <Table.Row>
              <Table.ColumnHeaderCell scope="col">Đối Tác</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col">Dịch Vụ / Vùng</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col" className="text-center">Tuyến</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col" className="text-center">Mức Cân</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col" className="text-right">Cước Gốc</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col" className="text-center">Đơn Vị</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col" className="text-center">PPXD</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col" className="text-right" title="Giá gốc + PPXD + VAT. Chưa gồm phí cố định theo lô (phí giao, chứng từ…)">
                Đơn giá trọn gói
              </Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col" className="text-center">Vị Trí File</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col" className="text-right">Thao Tác</Table.ColumnHeaderCell>
            </Table.Row>
          </Table.Header>
          <Table.Body className="divide-y divide-slate-100">
            {isError ? (
              <QueryErrorRow
                colSpan={10}
                message={error instanceof Error ? error.message : undefined}
                onRetry={() => void refetch()}
              />
            ) : isLoading ? (
              <TableSkeletonRows columns={10} rows={6} />
            ) : total === 0 ? (
              <Table.Row>
                <Table.Cell colSpan={10} className="text-center text-slate-500 italic">
                  {query.trim()
                    ? `Không có dòng giá nào khớp "${query.trim()}".`
                    : `Chưa có bảng giá đang áp dụng cho ${formatRegionName(selectedRegion)}. ${editsPrices ? 'Hãy nạp và duyệt bảng giá ở Trợ lý bảng giá.' : 'Nhờ Ops nạp và duyệt bảng giá.'}`}
                </Table.Cell>
              </Table.Row>
            ) : (
              visibleRates.map((r) => (
                <Table.Row key={r.id} className="hover:bg-slate-50">
                  <Table.Cell className="font-bold text-slate-800 whitespace-nowrap">{r.partner_name}</Table.Cell>
                  <Table.Cell className="text-slate-700">
                    <div className="font-semibold text-slate-800">{r.dest_zone || r.service_name}</div>
                    <div className="text-[11px] text-slate-500">{r.service_name}</div>
                  </Table.Cell>
                  <Table.Cell className="text-center font-semibold text-blue-700 whitespace-nowrap">
                    {formatRegionName(r.region)}
                  </Table.Cell>
                  <Table.Cell className="text-center font-semibold tabular-nums whitespace-nowrap">
                    <div>{formatKg(r.weight_kg)}</div>
                    {r.min_billable_weight ? (
                      <div className="text-[11px] font-bold text-indigo-700">Min {r.min_billable_weight}kg</div>
                    ) : null}
                  </Table.Cell>
                  <Table.Cell className="text-right font-bold text-slate-800 tabular-nums whitespace-nowrap">
                    {(r.base_rate ?? 0).toLocaleString('vi-VN')}{' '}
                    {r.currency && r.currency !== 'VND' ? r.currency : 'đ'}
                  </Table.Cell>
                  <Table.Cell className="text-center whitespace-nowrap">
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-semibold">
                      {unitLabel(r)}
                    </span>
                  </Table.Cell>
                  <Table.Cell className="text-center whitespace-nowrap">
                    <span
                      className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${
                        r.fuel_status === 'INCLUDED'
                          ? 'text-emerald-700'
                          : r.fuel_status === 'EXCL'
                            ? 'text-blue-700'
                            : 'text-amber-700'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          r.fuel_status === 'INCLUDED'
                            ? 'bg-emerald-500'
                            : r.fuel_status === 'EXCL'
                              ? 'bg-blue-500'
                              : 'bg-amber-500'
                        }`}
                      />
                      {formatFuelRate(r.fuel_status, r.fuel_rate_percent)}
                    </span>
                    <div className={`text-[11px] font-medium mt-0.5 ${r.vat_status === 'UNKNOWN' ? 'text-amber-700' : 'text-slate-500'}`}>
                      {vatLabel(r)}
                    </div>
                  </Table.Cell>
                  <Table.Cell className="text-right font-bold text-emerald-700 tabular-nums whitespace-nowrap">
                    {allinText(r) ?? (
                      <span className="font-semibold text-amber-700">Tạm khóa: {r.allin_lock_reason || 'chưa đủ thông tin'}</span>
                    )}
                  </Table.Cell>
                  <Table.Cell className="text-center text-[11px] text-slate-500 whitespace-nowrap">
                    {r.provenance?.sheet_name} ({r.provenance?.cell_address})
                  </Table.Cell>
                  <Table.Cell className="text-right whitespace-nowrap">
                    {onQuickQuote && (
                      <Button variant="secondary" size="1"
                        type="button"
                        onClick={() =>
                          onQuickQuote({
                            region: r.region,
                            serviceCode: r.service_code,
                            weightKg: r.weight_kg,
                          })
                        }
                      >
                        <Calculator className="w-3.5 h-3.5" /> Tính giá
                      </Button>
                    )}
                  </Table.Cell>
                </Table.Row>
              ))
            )}
          </Table.Body>
        </Table.Root>
      </div>
      {total > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/70 px-4 py-2.5 text-xs text-slate-600">
          <span className="tabular-nums">
            Dòng {(safePage * PAGE_SIZE + 1).toLocaleString('vi-VN')}–
            {Math.min((safePage + 1) * PAGE_SIZE, total).toLocaleString('vi-VN')} /{' '}
            {total.toLocaleString('vi-VN')} dòng giá. Nút Xuất CSV lấy đủ {total.toLocaleString('vi-VN')} dòng.
          </span>
          <span className="flex items-center gap-2">
            {/* Không khoá nút khi đang tải: khoá nút đang có tiêu điểm làm bàn phím rơi về đầu trang (FOCUS-4); dòng cũ đã mờ đi */}
            <Button variant="secondary" size="1" type="button" disabled={safePage === 0} onClick={() => setPage(safePage - 1)}>
              Trang trước
            </Button>
            <span className="tabular-nums">Trang {safePage + 1}/{pageCount}</span>
            <Button variant="secondary" size="1" type="button" disabled={safePage >= pageCount - 1} onClick={() => setPage(safePage + 1)}>
              Trang sau
            </Button>
          </span>
        </div>
      )}
    </div>
  );
}
