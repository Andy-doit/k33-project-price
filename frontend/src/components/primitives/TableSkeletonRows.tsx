import { Button } from '@/components/ui';
import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface TableSkeletonRowsProps {
  columns: number;
  rows?: number;
}

export function TableSkeletonRows({ columns, rows = 6 }: TableSkeletonRowsProps) {
  return (
    <>
      <tr className="sr-only">
        <td colSpan={columns}>Đang tải dữ liệu...</td>
      </tr>
      {Array.from({ length: rows }).map((_, rIdx) => (
        <tr key={rIdx} aria-hidden="true" className="animate-pulse">
          {Array.from({ length: columns }).map((__, cIdx) => (
            <td key={cIdx} className="py-3 px-3">
              <div
                className={`h-3.5 rounded bg-slate-200 ${
                  cIdx === 0 ? 'w-3/4' : cIdx === columns - 1 ? 'w-14 ml-auto' : 'w-2/3 mx-auto'
                }`}
              />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

interface QueryErrorRowProps {
  colSpan: number;
  message?: string;
  onRetry: () => void;
}

export function QueryErrorRow({ colSpan, message, onRetry }: QueryErrorRowProps) {
  return (
    <tr>
      <td colSpan={colSpan} className="py-10 px-4 text-center">
        <div role="alert" className="inline-flex flex-col items-center gap-2 text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-xl px-5 py-4">
          <div className="flex items-center gap-2 font-bold">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>Không thể tải dữ liệu từ máy chủ</span>
          </div>
          {message && <p className="text-rose-700 max-w-md">{message}</p>}
          <Button variant="danger"
            type="button"
            onClick={onRetry}
            className="mt-1"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Thử lại
          </Button>
        </div>
      </td>
    </tr>
  );
}
