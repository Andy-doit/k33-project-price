'use client';

import { useEffect } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui';

/** Một màn bị lỗi khi hiển thị: báo rõ và cho thử lại, không để cả trang trắng. */
export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
      <div role="alert" className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 text-center shadow-sm">
        <AlertTriangle className="mx-auto h-8 w-8 text-amber-600" aria-hidden="true" />
        <h1 className="mt-3 text-lg font-bold text-slate-900">Màn hình này gặp lỗi</h1>
        <p className="mt-2 text-sm text-slate-600">
          Dữ liệu đã lưu không bị ảnh hưởng. Bấm thử lại; nếu vẫn lỗi, tải lại trang hoặc báo Quản trị kèm mã bên dưới.
        </p>
        {error.digest && <p className="mt-2 font-mono text-xs text-slate-500">Mã lỗi: {error.digest}</p>}
        <div className="mt-5 flex justify-center gap-2">
          <Button type="button" onClick={reset}>
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Thử lại
          </Button>
          <Button variant="secondary" type="button" onClick={() => window.location.reload()}>
            Tải lại trang
          </Button>
        </div>
      </div>
    </main>
  );
}
