const API_BASE = typeof window !== 'undefined' ? '' : 'http://127.0.0.1:3001';

/** Lỗi từ máy chủ, giữ mã HTTP để màn hình biết khi nào cần tải lại (409 = người khác vừa sửa) */
export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'ApiError';
  }
}

export const isEditConflict = (err: unknown): boolean => err instanceof ApiError && err.status === 409;

export async function fetchApi<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const url = `${API_BASE}${endpoint.startsWith('/') ? endpoint : '/' + endpoint}`;
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;

  const res = await fetch(url, {
    ...options,
    headers: isFormData
      ? options.headers
      : {
          'Content-Type': 'application/json',
          ...options.headers,
        },
  });

  if (!res.ok) {
    let errorMessage = res.statusText;
    const rawText = await res.text();
    try {
      const parsed = JSON.parse(rawText) as { message?: string | string[] };
      if (Array.isArray(parsed.message)) {
        errorMessage = parsed.message.join(', ');
      } else if (parsed.message) {
        errorMessage = parsed.message;
      } else if (rawText) {
        errorMessage = rawText;
      }
    } catch {
      if (rawText) errorMessage = rawText;
    }
    throw new ApiError(errorMessage || `HTTP ${res.status}`, res.status);
  }

  return res.json() as Promise<T>;
}
