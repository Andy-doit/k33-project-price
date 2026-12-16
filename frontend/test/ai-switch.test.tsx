import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { AiConfigPanel } from '@/components/blocks/AiConfigPanel';

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const status = (enabled: boolean) => ({
  enabled,
  configured: enabled,
  provider: 'gemini',
  providers: [{ id: 'gemini', label: 'Gemini', model: 'm', keyHint: '', configured: true, maskedKey: 'AIza…1234' }],
  model: 'm',
  maskedKey: 'AIza…1234',
  source: 'SERVER_CONFIG',
  lastStatus: enabled ? 'READY' : 'MISSING_KEY',
  lastErrorMessage: enabled ? null : 'AI đang tắt trên máy chủ: hệ thống tự đọc bằng quy tắc, không gửi dữ liệu ra ngoài.',
  lastCheckedAt: null,
  fallbackModeLabel: '',
});

describe('công tắc AI', () => {
  it('bấm gạt thì gửi lệnh tắt, màn hình chuyển sang "AI đang tắt"', async () => {
    let enabled = true;
    const sent: unknown[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (url.endsWith('/ai-config/enabled')) {
        const body = JSON.parse(String(init?.body)) as { enabled: boolean };
        sent.push(body);
        enabled = body.enabled;
        return new Response(JSON.stringify(status(enabled)));
      }
      if (url.includes('/ai-config/models')) return new Response('[]');
      return new Response(JSON.stringify(status(enabled)));
    });
    const notices: string[] = [];
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Theme>
          <AiConfigPanel onNotify={(n) => notices.push(n.message)} />
        </Theme>
      </QueryClientProvider>,
    );

    const toggle = await screen.findByRole('switch', { name: 'AI đọc file' });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(toggle);

    await waitFor(() => expect(sent).toEqual([{ enabled: false }]));
    await waitFor(() => expect(screen.getByRole('switch', { name: 'AI đọc file' }).getAttribute('aria-checked')).toBe('false'));
    expect(await screen.findByText('AI đang tắt. Hệ thống đọc file bằng quy tắc.')).toBeTruthy();
    expect(notices[0]).toContain('không gửi dữ liệu ra ngoài');
  });
});
