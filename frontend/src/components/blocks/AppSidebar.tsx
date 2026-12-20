'use client';

import { Button } from '@/components/ui';
import React from 'react';
import { Tooltip } from '@radix-ui/themes';
import { KeyRound, LogOut, Package, PanelLeftClose, PanelLeftOpen, UserRound, type LucideIcon } from 'lucide-react';

export interface SidebarItem<Id extends string> {
  id: Id;
  label: string;
  icon: LucideIcon;
  badge?: string | number;
}

interface AppSidebarProps<Id extends string> {
  groups: Array<{ group: string; items: Array<SidebarItem<Id>> }>;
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

  return (
      <div className={`flex h-full shrink-0 flex-col border-r border-slate-200 bg-white text-slate-700 ${collapsed ? 'w-14' : 'w-52'}`}>
        <div className={`flex items-center border-b border-slate-200 py-3 ${collapsed ? 'justify-center' : 'gap-2 px-3'}`}>
          {!collapsed && (
            <>
              <Package className="h-5 w-5 shrink-0 text-slate-900" aria-hidden="true" />
              <span className="mr-auto text-sm font-bold text-slate-900">K33 Pricing</span>
            </>
          )}
          {onToggle && (
            <Hint show={collapsed} label={toggleLabel}>
              <Button variant="icon"
                type="button"
                onClick={onToggle}
                aria-label={toggleLabel}
                aria-expanded={!collapsed}
              >
                <ToggleIcon className="h-5 w-5" aria-hidden="true" />
              </Button>
            </Hint>
          )}
        </div>

        <nav aria-label="Điều hướng chính" className="flex-1 overflow-y-auto px-2 py-3">
          {groups.map((section, index) => (
            <div key={section.group} className={index > 0 ? 'mt-3' : ''}>
              {collapsed ? (
                index > 0 && <div className="mx-1 mb-3 border-t border-slate-200" />
              ) : (
                <div className="mb-1 px-2 text-[11px] font-semibold text-slate-400">{section.group}</div>
              )}
              <ul className="space-y-0.5">
                {section.items.map((item) => {
                  const Icon = item.icon;
                  const active = activeId === item.id;
                  const name = item.badge === undefined ? item.label : `${item.label} (${item.badge})`;
                  return (
                    <li key={item.id}>
                      <Hint show={collapsed} label={name}>
                        <Button variant="plain"
                          type="button"
                          aria-current={active ? 'page' : undefined}
                          aria-label={collapsed ? name : undefined}
                          onClick={() => onSelect(item.id)}
                          className={`relative flex w-full items-center gap-2.5 rounded-lg py-2 text-xs ${
                            collapsed ? 'justify-center' : 'px-2'
                          } ${
                            active
                              ? 'bg-blue-50 font-bold text-blue-700'
                              : 'font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                          }`}
                        >
                          <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                          {!collapsed && <span className="truncate">{item.label}</span>}
                          {item.badge !== undefined &&
                            (collapsed ? (
                              <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-amber-500" />
                            ) : (
                              <span className="ml-auto shrink-0 rounded bg-amber-100 px-1.5 text-[10px] font-bold tabular-nums text-amber-800">
                                {item.badge}
                              </span>
                            ))}
                        </Button>
                      </Hint>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        {account && (
          <div className={`flex items-center gap-2 border-t border-slate-200 py-2 ${collapsed ? 'flex-col' : 'px-3'}`}>
            <Hint show={collapsed} label={`${account.name} · ${account.role}`}>
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <UserRound className="h-[18px] w-[18px] shrink-0 text-slate-500" aria-hidden="true" />
                {collapsed ? (
                  <span className="sr-only">{`${account.name} · ${account.role}`}</span>
                ) : (
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-slate-800">{account.name}</div>
                    <div className="truncate text-[11px] text-slate-500">{account.role}</div>
                  </div>
                )}
              </div>
            </Hint>
            {account.onChangePassword && (
              <Hint show label="Đổi mật khẩu">
                <Button variant="icon" type="button" aria-label="Đổi mật khẩu" onClick={account.onChangePassword}>
                  <KeyRound className="h-4 w-4" aria-hidden="true" />
                </Button>
              </Hint>
            )}
            <Hint show label="Đăng xuất">
              <Button variant="icon" type="button" aria-label="Đăng xuất" onClick={account.onLogout}>
                <LogOut className="h-4 w-4" aria-hidden="true" />
              </Button>
            </Hint>
          </div>
        )}

        <Hint show={collapsed} label={serverStatus.text}>
          <div
            className={`flex items-center gap-2 border-t border-slate-200 py-3 text-[11px] font-medium ${
              collapsed ? 'justify-center' : 'px-3'
            } ${serverStatus.ok ? 'text-slate-600' : 'text-rose-600'}`}
          >
            <span className={`h-2 w-2 shrink-0 rounded-full ${serverStatus.pending ? 'bg-slate-300' : serverStatus.ok ? 'bg-emerald-500' : 'bg-rose-500'}`} />
            {collapsed ? <span className="sr-only">{serverStatus.text}</span> : <span>{serverStatus.text}</span>}
          </div>
        </Hint>
      </div>
  );
}
