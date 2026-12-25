'use client';

import { Input, Select } from '@/components/ui';
import { Table } from '@radix-ui/themes';
import React, { useState, useEffect } from 'react';
import { Search } from 'lucide-react';
import { useBatches, useCountryZones } from '@/hooks/usePricingQueries';
import { TableSkeletonRows, QueryErrorRow } from '@/components/primitives/TableSkeletonRows';
import { FuelSurchargePanel } from '@/components/features/FuelSurchargePanel';
import { formatBatchStatus } from '@/lib/labels';
import { formatPlainDate } from '@/lib/datetime';

export function CatalogAndZonesTab() {
  const { data: batches = [] } = useBatches();
  const [countrySearch, setCountrySearch] = useState<string>('');
  const [debouncedCountry, setDebouncedCountry] = useState<string>('');
  const [carrierFilter, setCarrierFilter] = useState<string>('ALL');

  useEffect(() => {
    const t = setTimeout(() => setDebouncedCountry(countrySearch), 250);
    return () => clearTimeout(t);
  }, [countrySearch]);

  const {
    data: zones = [],
    isLoading: isLoadingZones,
    isError: isZonesError,
    error: zonesError,
    refetch: refetchZones,
  } = useCountryZones(debouncedCountry, carrierFilter, true);

  const badgeClass = (status: string) => {
    if (status === 'ACTIVE') return 'bg-emerald-100 text-emerald-800';
    if (status === 'APPROVED') return 'bg-blue-100 text-blue-800';
    if (status === 'SCHEDULED') return 'bg-indigo-100 text-indigo-800';
    if (status === 'SUPERSEDED') return 'bg-slate-200 text-slate-600';
    if (status === 'REJECTED') return 'bg-rose-100 text-rose-800';
    return 'bg-amber-100 text-amber-800';
  };

  return (
    <div className="space-y-6">
      {/* Uploaded Batches Catalog */}
      <div className="bg-white p-5 rounded-lg border border-slate-200 space-y-4">
        <h2 className="text-base font-bold text-slate-800">Các phiên bản bảng giá đối tác</h2>
        <p className="text-xs text-slate-500">
          Theo dõi toàn bộ các phiên bản (v1, v2) và trạng thái áp dụng của từng nhà cung cấp.
        </p>

        {batches.length === 0 ? (
          <div className="p-8 text-center bg-slate-50 border border-slate-200 rounded-lg text-slate-500 text-xs">
            Chưa có bảng giá nào được nạp vào hệ thống.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            {batches.map((b) => (
              <div key={b.id} className="p-4 bg-slate-50 border border-slate-200 rounded-xl h-full flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-sm text-slate-900 min-w-0 truncate">{b.partner_name}</span>
                  <span className={`px-2 py-0.5 rounded text-[11px] font-bold shrink-0 ${badgeClass(b.batch_status === 'ACTIVE' && !formatBatchStatus(b.batch_status, b).startsWith('Đang') ? 'NOT_IN_EFFECT' : b.batch_status)}`}>
                    {formatBatchStatus(b.batch_status, b)}
                  </span>
                </div>
                <div className="text-slate-600 text-[11px] tabular-nums">
                  Phiên bản v{b.version_number ?? 1} · {b.source_filename || b.batch_code}
                </div>
                {b.effective_from && (
                  <div className="text-[11px] text-slate-600 tabular-nums">
                    Hiệu lực: {formatPlainDate(b.effective_from)} → {b.effective_to ? formatPlainDate(b.effective_to) : 'chưa có ngày hết hạn'}
                  </div>
                )}
                <div className="text-blue-600 font-extrabold pt-2 mt-auto text-base tabular-nums">
                  {(b.total_rows_extracted ?? 0).toLocaleString('vi-VN')} dòng cước
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Country-to-Zone Mapping Lookup */}
      <div className="bg-white p-5 rounded-lg border border-slate-200 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-800">
              Tra nước → zone (DHL / UPS)
            </h2>
            <p className="text-xs text-slate-500">
              Lấy từ sheet Zone trong các bảng giá đang dùng (bảng chờ duyệt xem ở Kiểm duyệt).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-0 flex-1 sm:flex-none">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" aria-hidden="true" />
              <Input
                type="text"
                value={countrySearch}
                onChange={(e) => setCountrySearch(e.target.value)}
                aria-label="Tìm tên nước"
                placeholder="Tìm tên nước (VD: Australia, France)..."
                className="pl-8 w-full sm:w-56"
              />
            </div>
            <Select
              aria-label="Lọc theo hãng vận chuyển"
              value={carrierFilter}
              onChange={(e) => setCarrierFilter(e.target.value)}
            >
              <option value="ALL">Tất cả hãng</option>
              <option value="DHL">DHL</option>
              <option value="UPS">UPS</option>
            </Select>
          </div>
        </div>

        <div className="border border-slate-200 rounded-lg overflow-x-auto max-h-80" aria-busy={isLoadingZones}>
          <Table.Root size="1" variant="surface">
            <Table.Header className="bg-slate-50 text-slate-600 font-bold sticky top-0 border-b border-slate-200">
              <Table.Row>
                <Table.ColumnHeaderCell scope="col">Đại lý</Table.ColumnHeaderCell>
                <Table.ColumnHeaderCell scope="col">Hãng</Table.ColumnHeaderCell>
                <Table.ColumnHeaderCell scope="col">Dịch vụ</Table.ColumnHeaderCell>
                <Table.ColumnHeaderCell scope="col">Nước / vùng lãnh thổ</Table.ColumnHeaderCell>
                <Table.ColumnHeaderCell scope="col" className="text-center">Mã nước</Table.ColumnHeaderCell>
                <Table.ColumnHeaderCell scope="col" className="text-center">Zone</Table.ColumnHeaderCell>
                <Table.ColumnHeaderCell scope="col">Sheet nguồn</Table.ColumnHeaderCell>
              </Table.Row>
            </Table.Header>
            <Table.Body className="divide-y divide-slate-100">
              {isZonesError ? (
                <QueryErrorRow
                  colSpan={7}
                  message={zonesError instanceof Error ? zonesError.message : undefined}
                  onRetry={() => void refetchZones()}
                />
              ) : isLoadingZones ? (
                <TableSkeletonRows columns={7} rows={5} />
              ) : zones.length === 0 ? (
                <Table.Row>
                  <Table.Cell colSpan={7} className="text-center text-slate-500 italic">
                    Chưa có dữ liệu Zone hoặc không tìm thấy quốc gia phù hợp.
                  </Table.Cell>
                </Table.Row>
              ) : (
                zones.map((z) => (
                  <Table.Row key={z.id} className="hover:bg-slate-50">
                    <Table.Cell className="text-slate-700">{z.partnerName || '-'}</Table.Cell>
                    <Table.Cell className="font-bold text-slate-800">{z.carrierCode}</Table.Cell>
                    <Table.Cell className="text-slate-600">{z.serviceName || 'Chuẩn'}</Table.Cell>
                    <Table.Cell className="font-medium text-slate-800">{z.countryName}</Table.Cell>
                    <Table.Cell className="text-center text-slate-500">{z.countryCode || '-'}</Table.Cell>
                    <Table.Cell className="text-center">
                      <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 font-bold text-[11px]">
                        {z.zoneCode === 'NOT_SERVICED' ? 'Không phục vụ' : z.zoneCode}
                      </span>
                    </Table.Cell>
                    <Table.Cell className="text-[11px] text-slate-500">{z.sourceSheetName}</Table.Cell>
                  </Table.Row>
                ))
              )}
            </Table.Body>
          </Table.Root>
        </div>
      </div>

      <FuelSurchargePanel />
    </div>
  );
}
