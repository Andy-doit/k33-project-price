import { describe, expect, it } from 'vitest';
import { partnerReasonText } from '@/components/features/assistant/PartnerPickCard';

// Câu đúng như máy chủ gửi (intake.service.ts), tên đại lý là TEST
describe('Thẻ "File này của đại lý nào?" gọi đúng tên mục trong danh sách', () => {
  it('không nhận ra đại lý: chỉ tới mục "Đại lý mới…" đang có trong danh sách', () => {
    expect(partnerReasonText('Không nhận ra nhà cung cấp từ file. Hãy chọn nhà cung cấp, hoặc chọn "Nhà cung cấp mới" và nhập tên.')).toBe(
      'Không nhận ra đại lý từ file. Hãy chọn đại lý, hoặc chọn "Đại lý mới…" và nhập tên.',
    );
  });
  it('tên gần giống đại lý đã có', () => {
    expect(partnerReasonText('"Dai ly TEST" gần giống nhà cung cấp đã có (DAI LY TEST X). Hãy chọn nhà cung cấp đó.')).toBe(
      '"Dai ly TEST" gần giống đại lý đã có (DAI LY TEST X). Hãy chọn đại lý đó.',
    );
  });
  it('không đổi "nhà cung cấp AI"', () => {
    expect(partnerReasonText('Nhà cung cấp AI đang lỗi tạm thời.')).toBe('Nhà cung cấp AI đang lỗi tạm thời.');
  });
});
