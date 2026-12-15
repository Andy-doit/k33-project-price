'use client';

import { formatAmount } from '@/lib/money';
import { AREA_NOTE, dependsOnArea, publicDeliveryTime, publicServiceName } from '@/lib/public-quote';
import { topServices, type ServiceGroup, type TransportMode } from '@/lib/top-options';
import type { CompareQuoteOption } from '@/types/pricing';

const TITLES: Record<TransportMode, string> = { AIR: 'Đường bay', SEA: 'Đường biển', ROAD: 'Đường bộ' };

interface TopServicesProps {
  options: CompareQuoteOption[];
  showInternal: boolean;
}

function Row({ group, rank, showInternal, areaOnly }: { group: ServiceGroup; rank: number; showInternal: boolean; areaOnly: boolean }) {
  const { best, min, max, zones, currency } = group;
  return (
    <li className="flex items-start justify-between gap-3 py-2">
      <div className="min-w-0">
        <div className="font-semibold text-slate-800">
          {rank}. {publicServiceName([best.dest_zone, best.sheet_name, best.service_name])}
          <span className="font-normal text-slate-500"> · {publicDeliveryTime(best.dest_zone) ?? 'chưa rõ thời gian'}</span>
        </div>
        {areaOnly && <div className="text-[11px] text-amber-800">{AREA_NOTE}</div>}
        {showInternal && (
          <div className="truncate text-[11px] text-slate-500" title={`${best.partner_name} · ${best.sheet_name} · ${best.dest_zone}`}>
            {best.partner_name} · {best.sheet_name} · {best.dest_zone}
          </div>
        )}
      </div>
      <div className="shrink-0 text-right tabular-nums">
        <div className="font-bold text-slate-900">
          {min === max ? formatAmount(min, currency) : `${formatAmount(min, currency)} – ${formatAmount(max, currency)}`}
        </div>
        {zones > 1 && <div className="text-[11px] text-amber-800">{zones} vùng giá, tùy địa chỉ nhận</div>}
      </div>
    </li>
  );
}

export function TopServices({ options, showInternal }: TopServicesProps) {
  const top = topServices(options);
  const modes = (['AIR', 'ROAD', 'SEA'] as const).filter((mode) => top[mode].length > 0);
  if (modes.length === 0) return null;
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
      {modes.map((mode) => (
        <section key={mode} aria-label={`Top ${TITLES[mode]}`} className="bg-white rounded-lg border border-slate-200 p-4 text-xs">
          <h3 className="font-bold text-slate-800">
            {TITLES[mode]}: {top[mode].length} dịch vụ rẻ nhất
          </h3>
          <ul className="divide-y divide-slate-100">
            {top[mode].map((group, i) => (
              <Row key={group.key} group={group} rank={i + 1} showInternal={showInternal} areaOnly={dependsOnArea(group.best, options)} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
