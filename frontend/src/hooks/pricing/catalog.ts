'use client';

/** Tìm trong file gốc, bảng giá đang dùng, danh mục, tỷ giá, vùng */
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { fetchApi } from '@/lib/api-client';
import type { ImportModelOption, RatesPageResponse, RateExportItem, ActiveMandatoryFeeItem, RegionsServicesResponse, CountryZoneItem, CommodityRuleItem, FxRateConfigItem, ExcelNoteItem } from '@/types/pricing';
import { pricingKeys } from './keys';

export interface SourceSearchResponse {
  sheets: Array<{ name: string; rows: number }>;
  results: Array<{ sheet: string; row: number; cells: Array<{ address: string; value: string }> }>;
  total: number;
  offset: number;
  limit: number;
}

/** Tìm chữ hoặc xem từng dòng của file Excel gốc. */
export function useSourceSearch(batchId: string, query: { q: string; sheet: string; offset: number; row: number }) {
  return useQuery({
    queryKey: ['source-search', batchId, query] as const,
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ q: query.q, sheet: query.sheet, offset: String(query.offset), row: String(query.row) });
      return fetchApi<SourceSearchResponse>(`/api/v1/intake/batches/${batchId}/source-search?${params.toString()}`, { signal });
    },
    placeholderData: (previous) => previous,
  });
}

export interface RatesFilter {
  region: string;
  q: string;
  local: boolean;
}

function ratesParams(filter: RatesFilter): URLSearchParams {
  return new URLSearchParams({ region: filter.region, q: filter.q.trim(), local: filter.local ? '1' : '0' });
}

/** Một trang của "Bảng giá đang dùng": máy chủ lọc và chia trang, không tải mọi giá một lần */
export function useRatesPage(filter: RatesFilter, offset: number, limit: number) {
  return useQuery({
    queryKey: pricingKeys.ratesPage(filter.region, filter.q.trim(), filter.local, offset, limit),
    queryFn: ({ signal }) => {
      const params = ratesParams(filter);
      params.set('offset', String(offset));
      params.set('limit', String(limit));
      return fetchApi<RatesPageResponse>(`/api/v1/rates/page?${params.toString()}`, { signal });
    },
    placeholderData: (previous) => previous,
  });
}

/** Mọi dòng đã lọc, chỉ cột cần cho file CSV (gọi khi bấm Xuất) */
export function fetchRatesExport(filter: RatesFilter) {
  return fetchApi<{ items: RateExportItem[]; total: number }>(`/api/v1/rates/export?${ratesParams(filter).toString()}`);
}

export function useActiveMandatoryFees(enabled: boolean) {
  return useQuery({
    queryKey: pricingKeys.mandatoryFees,
    queryFn: ({ signal }) => fetchApi<ActiveMandatoryFeeItem[]>('/api/v1/rates/mandatory-fees', { signal }),
    enabled,
  });
}

export function useCommodities(draftBatchId = '') {
  return useQuery({
    queryKey: ['commodities', draftBatchId] as const,
    queryFn: ({ signal }) =>
      fetchApi<CommodityRuleItem[]>(
        `/api/v1/catalog/surcharges/commodities${draftBatchId ? `?batch_id=${encodeURIComponent(draftBatchId)}` : ''}`,
        { signal },
      ),
  });
}

export function useFxRates() {
  return useQuery({
    queryKey: ['fx-rates'] as const,
    queryFn: ({ signal }) => fetchApi<FxRateConfigItem[]>('/api/v1/catalog/fx-rates', { signal }),
  });
}

export function useUpsertFxRateMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: { currency: string; rate_to_vnd: number; actor_name?: string; confirm_unusual?: boolean }) =>
      fetchApi<FxRateConfigItem>(`/api/v1/catalog/fx-rates/${encodeURIComponent(payload.currency)}`, {
        method: 'PUT',
        body: JSON.stringify({ rate_to_vnd: payload.rate_to_vnd, actor_name: payload.actor_name, confirm_unusual: payload.confirm_unusual }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['fx-rates'] });
    },
  });
}

export function useExcelNotes(partnerId?: string, sheetName?: string, enabled = true) {
  return useQuery({
    queryKey: ['excel-notes', partnerId || '', sheetName || ''] as const,
    queryFn: ({ signal }) => {
      const params = new URLSearchParams();
      if (partnerId?.trim()) params.set('partner_id', partnerId.trim());
      if (sheetName?.trim()) params.set('sheet_name', sheetName.trim());
      return fetchApi<ExcelNoteItem[]>(`/api/v1/catalog/excel-notes?${params.toString()}`, { signal });
    },
    enabled,
  });
}

export function useRegionServices(draftBatchId = '') {
  return useQuery({
    queryKey: [...pricingKeys.regionServices, draftBatchId],
    queryFn: ({ signal }) =>
      fetchApi<RegionsServicesResponse>(
        `/api/v1/rates/regions${draftBatchId ? `?batch_id=${encodeURIComponent(draftBatchId)}` : ''}`,
        { signal },
      ),
  });
}

export function useCountryZones(country: string, carrier: string, enabled: boolean) {
  return useQuery({
    queryKey: pricingKeys.zones(country, carrier),
    queryFn: ({ signal }) => {
      const params = new URLSearchParams();
      if (country.trim()) params.set('country', country.trim());
      if (carrier && carrier !== 'ALL') params.set('carrier', carrier);
      return fetchApi<CountryZoneItem[]>(`/api/v1/catalog/zones?${params.toString()}`, { signal });
    },
    enabled,
  });
}

/** Nhà cung cấp có sẵn và nhà từng nạp file, mã đúng như lúc đọc file giá. */
export function usePartners() {
  return useQuery({
    queryKey: ['partners'],
    queryFn: () => fetchApi<Array<{ id: string; name: string }>>('/api/v1/guidance/partners'),
  });
}

export function useImportModels() {
  return useQuery({
    queryKey: ['import-models'],
    queryFn: () => fetchApi<ImportModelOption[]>('/api/v1/system/ai-config/import-models'),
  });
}
