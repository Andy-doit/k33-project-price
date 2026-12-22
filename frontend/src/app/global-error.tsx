'use client';

/**
 * Lỗi ngay ở khung ngoài cùng (layout): thay cả trang, nên không dùng được Radix hay Tailwind.
 * Giữ giao diện tối giản bằng style viết sẵn.
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="vi">
      <body style={{ margin: 0, fontFamily: 'system-ui, sans-serif', background: '#f8fafc', color: '#0f172a' }}>
        <main style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <div role="alert" style={{ maxWidth: 420, background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, padding: 24, textAlign: 'center' }}>
            <h1 style={{ fontSize: 18, margin: 0 }}>Hệ thống bảng giá K33 gặp lỗi</h1>
            <p style={{ fontSize: 14, color: '#475569' }}>Dữ liệu đã lưu không bị ảnh hưởng. Bấm thử lại hoặc tải lại trang.</p>
            {error.digest && <p style={{ fontSize: 12, color: '#64748b', fontFamily: 'monospace' }}>Mã lỗi: {error.digest}</p>}
            <button
              type="button"
              onClick={reset}
              style={{ marginTop: 8, background: '#004b89', color: '#fff', border: 0, borderRadius: 6, padding: '8px 16px', fontSize: 14, cursor: 'pointer' }}
            >
              Thử lại
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
