import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useUploadFileMutation, UPLOAD_MAX_BYTES } from '@/hooks/pricing/uploads';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const fileOfSize = (size: number) => {
  const f = new File(['x'], 'TEST-bang-gia.xlsx');
  Object.defineProperty(f, 'size', { value: size });
  return f;
};

const setup = () => {
  const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ id: 'job-TEST', status: 'QUEUED' })));
  vi.stubGlobal('fetch', fetchSpy);
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useUploadFileMutation(), { wrapper });
  return { result, fetchSpy };
};

describe('F211 chặn file quá 25 MB trước khi gửi', () => {
  it('file lớn hơn giới hạn: báo ngay, không gửi lên máy chủ', async () => {
    const { result, fetchSpy } = setup();
    await expect(
      result.current.mutateAsync({ file: fileOfSize(UPLOAD_MAX_BYTES + 1), partnerId: 'AUTO' }),
    ).rejects.toThrow('File quá lớn: tối đa 25 MB mỗi file.');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('file đúng bằng giới hạn vẫn được gửi', async () => {
    const { result, fetchSpy } = setup();
    await result.current.mutateAsync({ file: fileOfSize(UPLOAD_MAX_BYTES), partnerId: 'AUTO' });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
