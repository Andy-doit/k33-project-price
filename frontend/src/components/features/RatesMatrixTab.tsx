'use client';

import { Button, Input, Select } from '@/components/ui';
import { Table } from '@radix-ui/themes';
import React, { useState } from 'react';
import { isLocalDelivery } from '@/lib/public-quote';
import { Search, Download, Calculator } from 'lucide-react';
import { useRates } from '@/hooks/usePricingQueries';
import { TableSkeletonRows, QueryErrorRow } from '@/components/primitives/TableSkeletonRows';
import { formatFuelStatus, formatRegionName } from '@/lib/labels';

const PAGE_SIZE = 100;
const REGIONS = ['ALL', 'USA', 'AU', 'CANADA', 'UK', 'EU', 'MULTI_ZONE'] as const;

interface RatesMatrixTabProps {
  onQuickQuote?: (prefill: { region: string; serviceCode: string; weightKg: number }) => void;
}

export function RatesMatrixTab({ onQuickQuote }: RatesMatrixTabProps = {}) {
  const [selectedRegion, setSelectedRegion] = useState<string>('ALL');
  const [searchText, setSearchText] = useState<string>('');
  const [exportMarkup, setExportMarkup] = useState<number>(0);
  const [page, setPage] = useState<number>(0);
  const { data: ratesList = [], isLoading, isError, error, refetch } = useRates(selectedRegion, true);

  const [showLocal, setShowLocal] = useState<boolean>(false);
  const localCount = ratesList.filter((r) => isLocalDelivery(r.dest_zone)).length;
  const listed = ratesList.filter((r) => isLocalDelivery(r.dest_zone) === showLocal);

  const filteredRates = searchText.trim()
    ? listed.filter((r) => {
        const q = searchText.trim().toLowerCase();
        return (
          r.service_name.toLowerCase().includes(q) ||
          r.partner_name.toLowerCase().includes(q) ||
          (r.dest_zone || '').toLowerCase().includes(q) ||
          (r.provenance?.sheet_name || '').toLowerCase().includes(q)
        );
      })
    : listed;

  const pageCount = Math.max(1, Math.ceil(filteredRates.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const visibleRates = filteredRates.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const handleExportCsv = () => {
    const header = [
      'Doi Tac',
      'Tuyen',
      'Dich Vu',
      'Muc Can (kg)',
      'Don Vi',
      'Cuoc Goc (VND)',
      'PPXD',
      'Trang Thai',
      'Gia Xuat (VND)',
      'Sheet Nguon',
    ];
    const lines = [header.join(',')];
    for (const r of filteredRates) {
      const base = r.base_rate ?? 0;
      const isEligible =
        r.fuel_status !== 'UNKNOWN' && r.baseline_allin !== null && r.baseline_allin !== undefined;
      const statusLabel = isEligible
        ? 'Du dieu kien su dung'
        : r.fuel_status === 'UNKNOWN'
          ? 'Tam khoa - Chua ro PPXD'
          : 'Tam khoa - Thieu % PPXD';
      const exportPriceLabel = isEligible
        ? String(Math.round((r.baseline_allin ?? base) * (1 + exportMarkup / 100)))
        : 'Tam khoa (Chua du dieu kien)';
      const cells = [
        r.partner_name,
        formatRegionName(r.region),
        r.dest_zone || r.service_name,
        String(r.weight_kg),
        r.rate_unit === 'PER_KG' ? 'VND/kg' : r.rate_unit === 'PER_STEP' ? 'VND moi 0,5kg them' : 'Theo moc',
        String(base),
        formatFuelStatus(r.fuel_status),
        statusLabel,
        exportPriceLabel,
        `${r.provenance?.sheet_name || ''} (${r.provenance?.cell_address || ''})`,
      ].map((c) => `"${String(c).replace(/"/g, '""')}"`);
      lines.push(cells.join(','));
    }

    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `K33_BangGia_${selectedRegion}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
      <div className="p-5 border-b border-slate-200 bg-slate-50/70 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {REGIONS.map((reg) => (
            <Button variant="plain"
              key={reg}
              type="button"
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
              onChange={(e) => {
                setSearchText(e.target.value);
                setPage(0);
              }}
              placeholder="Tìm đối tác, dịch vụ, vùng..."
              className="pl-8 w-56"
            />
          </div>

          <Select
            aria-label="Biên lãi khi xuất bảng giá"
            value={exportMarkup}
            onChange={(e) => setExportMarkup(parseFloat(e.target.value) || 0)}
          >
            <option value={0}>Xuất giá P0 (0%)</option>
            <option value={8}>Xuất B2B (+8%)</option>
            <option value={15}>Xuất Khách lẻ (+15%)</option>
          </Select>

          <Button variant="dark"
            type="button"
            disabled={filteredRates.length === 0}
            onClick={handleExportCsv}
          >
            <Download className="w-3.5 h-3.5" /> Xuất Excel (.csv)
          </Button>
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
      <div className="overflow-x-auto max-h-[540px]" aria-busy={isLoading}>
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
              <Table.ColumnHeaderCell scope="col" className="text-right">ALL-IN Cơ Bản</Table.ColumnHeaderCell>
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
            ) : filteredRates.length === 0 ? (
              <Table.Row>
                <Table.Cell colSpan={10} className="text-center text-slate-400 italic">
                  Chưa có bảng giá đang áp dụng cho {formatRegionName(selectedRegion)}. Hãy nạp và duyệt bảng giá ở mục Kiểm duyệt.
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
                    <div>{r.weight_kg} kg</div>
                    {r.min_billable_weight ? (
                      <div className="text-[10px] font-bold text-indigo-700">Min {r.min_billable_weight}kg</div>
                    ) : null}
                  </Table.Cell>
                  <Table.Cell className="text-right font-bold text-slate-800 tabular-nums whitespace-nowrap">
                    {(r.base_rate ?? 0).toLocaleString('vi-VN')}{' '}
                    {r.currency && r.currency !== 'VND' ? r.currency : 'đ'}
                  </Table.Cell>
                  <Table.Cell className="text-center whitespace-nowrap">
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-semibold">
                      {r.rate_unit === 'PER_KG'
                        ? `${r.currency && r.currency !== 'VND' ? r.currency : 'đ'}/kg`
                        : r.rate_unit === 'PER_STEP'
                          ? 'mỗi 0,5 kg thêm'
                          : 'Theo mốc'}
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
                      {formatFuelStatus(r.fuel_status)}
                    </span>
                    {r.vat_status === 'UNKNOWN' && (
                      <div className="text-[10px] font-medium text-amber-700 mt-0.5">Chưa rõ VAT</div>
                    )}
                  </Table.Cell>
                  <Table.Cell className="text-right font-bold text-emerald-700 tabular-nums whitespace-nowrap">
                    {r.baseline_allin
                      ? `${r.baseline_allin.toLocaleString('vi-VN')} ${r.currency && r.currency !== 'VND' ? r.currency : 'đ'}`
                      : 'Tạm khóa'}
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
      {filteredRates.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/70 px-4 py-2.5 text-xs text-slate-600">
          <span className="tabular-nums">
            Dòng {(safePage * PAGE_SIZE + 1).toLocaleString('vi-VN')}–
            {Math.min((safePage + 1) * PAGE_SIZE, filteredRates.length).toLocaleString('vi-VN')} /{' '}
            {filteredRates.length.toLocaleString('vi-VN')} dòng giá. Nút Xuất CSV lấy đủ {filteredRates.length.toLocaleString('vi-VN')} dòng.
          </span>
          <span className="flex items-center gap-2">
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
