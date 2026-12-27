import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { UploadDrawer } from '@/components/features/UploadDrawer';

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => undefined;
  Element.prototype.scrollIntoView ??= () => undefined;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('F255: Escape trong danh sách chọn không đóng cả hộp', () => {
  it('Escape lần đầu chỉ đóng danh sách đang mở; lần sau mới đóng ngăn nạp file, và chỉ đóng một lần', async () => {
    vi.stubGlobal('fetch', async () => new Response('[]'));
    const onClose = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <Theme>
          <UploadDrawer open onClose={onClose} onUploaded={() => undefined} onOpenAiConfig={() => undefined} onNotify={() => undefined} />
        </Theme>
      </QueryClientProvider>,
    );
    fireEvent.keyDown((await screen.findAllByRole('combobox'))[0], { key: 'ArrowDown' });
    expect((await screen.findAllByRole('option')).length).toBeGreaterThan(0);

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
