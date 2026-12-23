// @vitest-environment node
import { describe, expect, it } from 'vitest';
import nextConfig from '../next.config.mjs';

// Máy chủ nhận file tới 25 MB. proxy.ts chạy trên /api nên Next chỉ chuyển tiếp proxyClientMaxBodySize đầu
// của body (mặc định 10 MB): thấp hơn 25 MB thì file 10–25 MB bị cắt cụt và nạp hỏng.
const SERVER_LIMIT = 25 * 1024 * 1024;

function bytes(limit: unknown): number {
  if (typeof limit === 'number') return limit;
  const m = String(limit).trim().toLowerCase().match(/^(\d+(?:\.\d+)?)\s*(kb|mb|gb)?$/);
  if (!m) throw new Error(`Không hiểu giới hạn ${String(limit)}`);
  const unit = { kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3 }[m[2] as 'kb' | 'mb' | 'gb'] ?? 1;
  return Number(m[1]) * unit;
}

describe('F78 giới hạn body qua proxy của Next', () => {
  it('cho đi đủ file 25 MB tới máy chủ', () => {
    const limit = (nextConfig as { experimental?: { proxyClientMaxBodySize?: unknown } }).experimental?.proxyClientMaxBodySize;
    expect(limit, 'chưa đặt proxyClientMaxBodySize: Next mặc định 10 MB').toBeDefined();
    expect(bytes(limit)).toBeGreaterThan(SERVER_LIMIT);
  });
});
