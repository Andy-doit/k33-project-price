'use client';

import React, { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';

export function OfflineStatusBar() {
  const [isOffline, setIsOffline] = useState<boolean>(false);

  useEffect(() => {
    setIsOffline(!navigator.onLine);

    const handleOffline = () => setIsOffline(true);
    const handleOnline = () => setIsOffline(false);

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);

    // Register minimal NetworkOnly service worker unless disabled via kill switch
    if (
      'serviceWorker' in navigator &&
      process.env.NEXT_PUBLIC_DISABLE_SW !== 'true'
    ) {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        // Ignore SW registration failure in restricted environments
      });
    }

    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  if (!isOffline) return null;

  return (
    <div
      role="alert"
      className="mb-4 p-3 rounded-xl bg-rose-600 text-white text-xs font-bold flex items-center gap-2 shadow-sm"
    >
      <WifiOff className="w-4 h-4 shrink-0" />
      <span>
        Mất kết nối mạng — Giá cước và Kho P0 không dùng dữ liệu cũ (NetworkOnly) để đảm bảo an toàn báo giá.
      </span>
    </div>
  );
}
