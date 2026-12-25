import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Theme } from '@radix-ui/themes';
import { QueryErrorRow } from '@/components/primitives/TableSkeletonRows';

afterEach(cleanup);

describe('khối lỗi tải dữ liệu', () => {
  it('được trình đọc màn hình báo ngay (role=alert), nêu lý do và có nút Thử lại', () => {
    const onRetry = vi.fn();
    render(
      <Theme>
        <table>
          <tbody>
            <QueryErrorRow colSpan={3} message="Không kết nối được máy chủ (TEST)." onRetry={onRetry} />
          </tbody>
        </table>
      </Theme>,
    );
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Không kết nối được máy chủ (TEST).');
    fireEvent.click(screen.getByRole('button', { name: /Thử lại/ }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});
