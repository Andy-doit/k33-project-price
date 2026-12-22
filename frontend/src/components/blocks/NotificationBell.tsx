'use client';

import React, { useEffect, useState } from 'react';
import { Popover } from '@radix-ui/themes';
import { AlertTriangle, Bell, CircleAlert, Info } from 'lucide-react';
import { Button } from '@/components/ui';
import { useNotifications, type AppNotification } from '@/hooks/useWorkspace';

const LOOK: Record<AppNotification['level'], { icon: typeof Info; cls: string }> = {
  danger: { icon: CircleAlert, cls: 'text-rose-600' },
  warn: { icon: AlertTriangle, cls: 'text-amber-600' },
  info: { icon: Info, cls: 'text-blue-600' },
};

const seenKey = (username: string) => `k33.seen-notices.${username}`;

/**
 * Chuông thông báo trên đầu trang. Số đỏ là số việc mới từ lần mở chuông trước
 * (nhớ trên máy này theo tài khoản); danh sách luôn hiện đủ việc đang còn.
 */
export function NotificationBell({ username, onOpenItem }: { username: string; onOpenItem: (n: AppNotification) => void }) {
  const { data: items = [], isError } = useNotifications();
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState<string[]>([]);

  useEffect(() => {
    try {
      setSeen(JSON.parse(window.localStorage.getItem(seenKey(username)) ?? '[]') as string[]);
    } catch {
      setSeen([]);
    }
  }, [username]);

  const unseen = items.filter((n) => !seen.includes(n.id)).length;

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (next && items.length) {
      // Chỉ nhớ các việc còn đang có, để danh sách đã xem không phình mãi
      const ids = items.map((n) => n.id);
      setSeen(ids);
      window.localStorage.setItem(seenKey(username), JSON.stringify(ids));
    }
  };

  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger>
        <Button variant="secondary" type="button" aria-label={unseen ? `Thông báo, ${unseen} việc mới` : 'Thông báo'} className="relative shrink-0">
          <Bell className="size-4" aria-hidden="true" />
          {unseen > 0 && (
            <span aria-hidden="true" className="absolute -right-1.5 -top-1.5 min-w-[18px] rounded-full bg-rose-600 px-1 text-center text-[11px] font-bold leading-[18px] text-white tabular-nums">
              {unseen > 9 ? '9+' : unseen}
            </span>
          )}
        </Button>
      </Popover.Trigger>
      <Popover.Content aria-label="Việc cần để ý" align="end" sideOffset={6} className="w-[min(24rem,calc(100vw-2rem))] !p-0">
        <div className="border-b border-slate-200 px-3 py-2 text-xs font-bold text-slate-800">Việc cần để ý</div>
        {isError ? (
          <p className="px-3 py-3 text-xs text-rose-700">Chưa tải được thông báo. Sẽ thử lại sau ít phút.</p>
        ) : items.length === 0 ? (
          <p className="px-3 py-3 text-xs text-slate-500">Không có việc gì cần để ý lúc này.</p>
        ) : (
          <ul className="max-h-[60vh] divide-y divide-slate-100 overflow-y-auto">
            {items.map((n) => {
              const { icon: Icon, cls } = LOOK[n.level];
              return (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onOpenItem(n);
                    }}
                    className="flex w-full items-start gap-2 px-3 py-2.5 text-left hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none"
                  >
                    <Icon className={`mt-0.5 size-4 shrink-0 ${cls}`} aria-hidden="true" />
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold text-slate-900 [overflow-wrap:anywhere]">{n.title}</span>
                      <span className="block text-[11px] text-slate-600">{n.detail}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Popover.Content>
    </Popover.Root>
  );
}
