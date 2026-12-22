'use client';

import { Button } from '@/components/ui';
import React from 'react';
import { Tooltip } from '@radix-ui/themes';
import { ChevronDown, KeyRound, LogOut, PanelLeftClose, PanelLeftOpen, UserRound, type LucideIcon } from 'lucide-react';

export interface SidebarItem<Id extends string> {
  id: Id;
  label: string;
  icon: LucideIcon;
  badge?: string | number;
  /** warn: huy hiệu cảnh báo (vàng), mặc định là số đếm (xanh) */
  badgeTone?: 'count' | 'warn';
}

interface AppSidebarProps<Id extends string> {
  groups: Array<{ group: string; items: Array<SidebarItem<Id>>; /** Nhóm gập được, mặc định đóng */ foldable?: boolean }>;
  activeId: Id;
  onSelect: (id: Id) => void;
  collapsed: boolean;
  /** Không truyền thì không có nút thu gọn (menu trượt trên màn nhỏ). */
  onToggle?: () => void;
  /** pending: chưa nhận được trả lời lần đầu (chấm xám, chưa kết luận) */
  serverStatus: { ok: boolean; pending?: boolean; text: string };
  /** Người đang đăng nhập và nút đăng xuất */
  account?: { name: string; role: string; onLogout: () => void; onChangePassword?: () => void };
}

/** Bọc phần tử bằng chú thích khi menu thu gọn; menu mở thì giữ nguyên. */
function Hint({ show, label, children }: { show: boolean; label: string; children: React.ReactElement }) {
  if (!show) return children;
  return (
    <Tooltip content={label} side="right">
      {children}
    </Tooltip>
  );
}

/** Nút icon nhỏ: luôn có chú thích, viền rõ khi dùng bàn phím */
function SideIconButton({ label, onClick, children, expanded }: { label: string; onClick: () => void; children: React.ReactNode; expanded?: boolean }) {
  return (
    <Tooltip content={label} side="right">
      <Button
        variant="plain"
        type="button"
        onClick={onClick}
        aria-label={label}
        aria-expanded={expanded}
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
      >
        {children}
      </Button>
    </Tooltip>
  );
}

export function AppSidebar<Id extends string>({
  groups,
  activeId,
  onSelect,
  collapsed,
  onToggle,
  serverStatus,
  account,
}: AppSidebarProps<Id>) {
  const toggleLabel = collapsed ? 'Mở rộng menu' : 'Thu gọn menu';
  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose;

  // Nhóm gập được: nhớ trạng thái mở theo máy; nhóm chứa mục đang mở thì luôn mở
  const [openFolds, setOpenFolds] = React.useState<string[]>([]);
  React.useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem('k33.nav.folds') ?? '[]');
      if (Array.isArray(saved)) setOpenFolds(saved.filter((x): x is string => typeof x === 'string'));
    } catch {
      /* bỏ qua giá trị hỏng */
    }
  }, []);
  const toggleFold = (group: string) => {
    setOpenFolds((prev) => {
      const next = prev.includes(group) ? prev.filter((g) => g !== group) : [...prev, group];
      window.localStorage.setItem('k33.nav.folds', JSON.stringify(next));
      return next;
    });
  };

  return (
    <div className={`flex h-full shrink-0 flex-col border-r border-slate-200 bg-white text-slate-700 ${collapsed ? 'w-14' : 'w-56'}`}>
      <div className={`flex items-center py-3 ${collapsed ? 'flex-col gap-2' : 'gap-2 px-4'}`}>
        <div className={`flex shrink-0 items-center ${collapsed ? 'h-8 w-10 justify-center' : 'mr-auto h-9'}`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- ảnh tĩnh nhỏ, không cần tối ưu ảnh */}
          <img src="/brand/k33-logo.png" alt="K33 Express & Logistics" className={collapsed ? 'h-auto w-10' : 'h-8 w-auto'} />
        </div>
        {onToggle && (
          <SideIconButton label={toggleLabel} onClick={onToggle} expanded={!collapsed}>
            <ToggleIcon className="h-5 w-5" aria-hidden="true" />
          </SideIconButton>
        )}
      </div>

      <nav aria-label="Điều hướng chính" className="flex-1 overflow-y-auto px-2 pb-3 [scrollbar-width:thin]">
        {groups.map((section, index) => {
          const hasActive = section.items.some((item) => item.id === activeId);
          const open = collapsed || !section.foldable || hasActive || openFolds.includes(section.group);
          const hiddenBadge = !open && section.items.some((item) => item.badge !== undefined);
          return (
            <div key={section.group} className={index > 0 ? 'mt-4' : 'mt-1'}>
              {collapsed ? (
                index > 0 && <div className="mx-2 mb-3 border-t border-slate-200" />
              ) : section.foldable ? (
                <Button
                  variant="plain"
                  type="button"
                  aria-expanded={open}
                  disabled={hasActive}
                  onClick={() => toggleFold(section.group)}
                  className="mb-1 flex w-full items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:cursor-default disabled:hover:text-slate-500"
                >
                  <span>{section.group}</span>
                  {hiddenBadge && <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-label="có mục cần chú ý" />}
                  {!hasActive && <ChevronDown className={`ml-auto h-3.5 w-3.5 transition-transform ${open ? '' : '-rotate-90'}`} aria-hidden="true" />}
                </Button>
              ) : (
                <div className="mb-1 px-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{section.group}</div>
              )}
              {open && (
                <ul className="space-y-0.5">
                  {section.items.map((item) => {
                    const Icon = item.icon;
                    const active = activeId === item.id;
                    const warn = item.badgeTone === 'warn';
                    const name = item.badge === undefined ? item.label : `${item.label} (${item.badge})`;
                    return (
                      <li key={item.id}>
                        <Hint show={collapsed} label={name}>
                          <Button
                            variant="plain"
                            type="button"
                            aria-current={active ? 'page' : undefined}
                            aria-label={collapsed ? name : undefined}
                            onClick={() => onSelect(item.id)}
                            className={`relative flex w-full items-center gap-2.5 rounded-md py-1.5 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                              collapsed ? 'justify-center' : 'px-2'
                            } ${active ? 'bg-blue-50 font-semibold text-blue-700' : 'font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}
                          >
                            {/* Vạch cam K33: mục đang mở (không chỉ dựa vào màu nền) */}
                            {active && <span className="absolute inset-y-1 left-0 w-[3px] rounded-r bg-k33-orange" aria-hidden="true" />}
                            <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-blue-700' : 'text-slate-400'}`} aria-hidden="true" />
                            {!collapsed && <span className="truncate">{item.label}</span>}
                            {item.badge !== undefined &&
                              (collapsed ? (
                                <span className={`absolute right-1.5 top-1 h-2 w-2 rounded-full ring-2 ring-white ${warn ? 'bg-amber-500' : 'bg-blue-600'}`} />
                              ) : (
                                <span
                                  className={`ml-auto shrink-0 rounded-full px-1.5 text-[11px] font-semibold leading-4 tabular-nums ${
                                    warn ? 'bg-amber-100 text-amber-800' : 'bg-blue-600 text-white'
                                  }`}
                                >
                                  {item.badge}
                                </span>
                              ))}
                          </Button>
                        </Hint>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </nav>

      {account && (
        <div className={`flex items-center gap-1 border-t border-slate-200 py-2 ${collapsed ? 'flex-col' : 'px-3'}`}>
          <Hint show={collapsed} label={`${account.name} · ${account.role}`}>
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <UserRound className="h-[18px] w-[18px] shrink-0 text-slate-400" aria-hidden="true" />
              {collapsed ? (
                <span className="sr-only">{`${account.name} · ${account.role}`}</span>
              ) : (
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-slate-900">{account.name}</div>
                  <div className="truncate text-[11px] text-slate-500">{account.role}</div>
                </div>
              )}
            </div>
          </Hint>
          {account.onChangePassword && (
            <SideIconButton label="Đổi mật khẩu" onClick={account.onChangePassword}>
              <KeyRound className="h-4 w-4" aria-hidden="true" />
            </SideIconButton>
          )}
          <SideIconButton label="Đăng xuất" onClick={account.onLogout}>
            <LogOut className="h-4 w-4" aria-hidden="true" />
          </SideIconButton>
        </div>
      )}

      <Hint show={collapsed} label={serverStatus.text}>
        <div
          className={`flex items-center gap-2 border-t border-slate-200 py-2.5 text-[11px] font-medium ${
            collapsed ? 'justify-center' : 'px-3'
          } ${serverStatus.ok ? 'text-slate-500' : 'text-rose-700'}`}
        >
          <span className={`h-2 w-2 shrink-0 rounded-full ${serverStatus.pending ? 'bg-slate-300' : serverStatus.ok ? 'bg-emerald-500' : 'bg-rose-500'}`} />
          {collapsed ? <span className="sr-only">{serverStatus.text}</span> : <span>{serverStatus.text}</span>}
        </div>
      </Hint>
    </div>
  );
}
