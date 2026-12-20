const API_BASE = typeof window !== 'undefined' ? '' : 'http://127.0.0.1:3001';

/** Lỗi từ máy chủ, giữ mã HTTP để màn hình biết khi nào cần tải lại (409 = người khác vừa sửa) */
export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Phát ra khi máy chủ trả 401: phiên đăng nhập đã hết */
export const SESSION_EXPIRED_EVENT = 'k33:session-expired';

export const isEditConflict = (err: unknown): boolean => err instanceof ApiError && err.status === 409;

/** Lời nhắn khi câu trả lời không phải của máy chủ K33 (proxy/nginx trả trang lỗi HTML, máy chủ đang khởi động lại...) */
export const SERVER_DOWN_MESSAGE = 'Không kết nối được máy chủ. Có thể máy chủ đang khởi động lại, thử lại sau ít phút.';
export const NETWORK_DOWN_MESSAGE = 'Mất kết nối mạng hoặc không tới được máy chủ. Kiểm tra mạng rồi thử lại.';

function fallbackMessage(status: number): string {
  if (status >= 500) return SERVER_DOWN_MESSAGE;
  if (status === 413) return 'File hoặc dữ liệu gửi lên quá lớn.';
  if (status === 429) return 'Thao tác quá nhanh, vui lòng thử lại sau ít phút.';
  return `Yêu cầu không thực hiện được (mã ${status}).`;
}

export async function fetchApi<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const url = `${API_BASE}${endpoint.startsWith('/') ? endpoint : '/' + endpoint}`;
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;

  let res: Response;
  try {
    res = await fetch(url, {
      ...options,
      headers: isFormData
        ? options.headers
        : {
            'Content-Type': 'application/json',
            ...options.headers,
          },
    });
  } catch (error) {
    // Người dùng tự hủy (đổi trang, gõ tiếp) thì để nguyên cho React Query bỏ qua
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError(NETWORK_DOWN_MESSAGE, 0);
  }

  // Phiên hết hạn giữa chừng: báo cho app hiện lại màn đăng nhập (trừ chính các lệnh đăng nhập)
  if (res.status === 401 && typeof window !== 'undefined' && !endpoint.includes('/api/v1/auth/')) {
    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
  }

  if (!res.ok) {
    // Chỉ tin lời nhắn trong JSON của máy chủ; chữ thô (trang lỗi HTML của nginx, "Internal Server Error") không hiện cho người dùng
    let errorMessage = '';
    const rawText = await res.text().catch(() => '');
    try {
      const parsed = JSON.parse(rawText) as { message?: string | string[] };
      if (Array.isArray(parsed.message)) errorMessage = parsed.message.join(', ');
      else if (typeof parsed.message === 'string') errorMessage = parsed.message;
    } catch {
      /* không phải JSON */
    }
    throw new ApiError(errorMessage.trim() || fallbackMessage(res.status), res.status);
  }

  return res.json() as Promise<T>;
}
