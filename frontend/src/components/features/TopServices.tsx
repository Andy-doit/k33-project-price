'use client';

import { formatAmount } from '@/lib/money';
import { AREA_NOTE, dependsOnArea, publicDeliveryTime, publicOptionTitle } from '@/lib/public-quote';
import { topServices, type ServiceGroup, type TransportMode } from '@/lib/top-options';
import type { CompareQuoteOption } from '@/types/pricing';

const TITLES: Record<TransportMode, string> = { AIR: 'Đường bay', SEA: 'Đường biển', ROAD: 'Đường bộ' };

interface TopServicesProps {
  options: CompareQuoteOption[];
  showInternal: boolean;
}

function Row({ group, rank, title, showInternal, areaOnly }: { group: ServiceGroup; rank: number; title: string; showInternal: boolean; areaOnly: boolean }) {
  const { best, min, max, zones, currency } = group;
  return (
    <li className="flex items-start justify-between gap-3 py-2">
      <div className="min-w-0">
        <div className="font-semibold text-slate-800">
          {rank}. {title}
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

/**
 * Tên cho khách chỉ gồm hãng + hình thức giao, nên nhiều phương án có thể trùng tên.
 * Trùng thì đánh "phương án 1, 2…" để người đọc biết đây là các giá khác nhau.
 */
function distinctTitles(groups: ServiceGroup[]): Array<{ group: ServiceGroup; title: string }> {
  const titles = groups.map((g) => publicOptionTitle([g.best.dest_zone, g.best.sheet_name, g.best.service_name]));
  // Cùng tên nhưng khác thời gian giao thì người đọc vẫn phân biệt được
  const keys = groups.map((g, i) => `${titles[i]}|${publicDeliveryTime(g.best.dest_zone) ?? ''}`);
  const total = new Map<string, number>();
  for (const k of keys) total.set(k, (total.get(k) ?? 0) + 1);
  const seen = new Map<string, number>();
  return groups.map((group, i) => {
    const k = keys[i];
    if ((total.get(k) ?? 0) < 2) return { group, title: titles[i] };
    const n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n);
    return { group, title: `${titles[i]} (phương án ${n})` };
  });
}

export function TopServices({ options, showInternal }: TopServicesProps) {
  const top = topServices(options);
  const modes = (['AIR', 'ROAD', 'SEA'] as const).filter((mode) => top[mode].length > 0);
  if (modes.length === 0) return null;
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
      {modes.map((mode) => (
        <section key={mode} aria-label={`Top ${TITLES[mode]}`} className="bg-white rounded-lg border border-slate-200 p-4 text-xs">
          <h2 className="font-bold text-slate-800">
            {TITLES[mode]}: {top[mode].length} dịch vụ rẻ nhất
          </h2>
          <ul className="divide-y divide-slate-100">
            {distinctTitles(top[mode]).map(({ group, title }, i) => (
              <Row key={group.key} group={group} rank={i + 1} title={title} showInternal={showInternal} areaOnly={dependsOnArea(group.best, options)} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
