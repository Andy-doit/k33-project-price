import { describe, expect, it } from 'vitest';
import { auditDetailText, auditTargetText } from '@/components/features/admin/AuditScreen';

// Dữ liệu tự tạo (TEST): chi tiết nhật ký đúng dạng máy chủ ghi
describe('F236: Nhật ký ghi chi tiết bằng chữ, không tên trường nội bộ', () => {
  it('tạo tài khoản Sales', () => {
    expect(auditDetailText({ role: 'SALES', can_see_cost: false, customer_id: null })).toBe('vai trò: Kinh doanh (Sales), xem giá vốn: không');
  });
  it('khóa / mở khóa tài khoản', () => {
    expect(auditDetailText({ active: false })).toBe('khóa tài khoản');
    expect(auditDetailText({ active: true })).toBe('mở khóa');
  });
  it('đặt mức lời và tự áp dụng bảng hẹn ngày', () => {
    expect(auditDetailText({ markup_percent: 12.5 })).toBe('mức lời: 12.5%');
    expect(auditDetailText({ partner_name: 'Đại lý TEST', effective_from: '2099-03-01', superseded_batches_count: 1 })).toBe(
      'đại lý: Đại lý TEST, hiệu lực từ: 01/03/2099, số bảng cũ được thay: 1',
    );
  });
  it('trường lạ vẫn hiện, không mất', () => {
    expect(auditDetailText({ new_field: 'x' })).toBe('new_field: x');
  });
});

describe('R123: Nhật ký hiện tên thay cho mã máy', () => {
  const id = '11111111-2222-4333-8444-555555555555';
  it('cột Đối tượng: mã có tên thì hiện tên, không có thì giữ mã', () => {
    expect(auditTargetText(id, { [id]: 'tài khoản sale.test' })).toBe('tài khoản sale.test');
    expect(auditTargetText(`${id}, 7`, { [id]: 'bảng TEST-01' })).toBe('bảng TEST-01, 7');
    expect(auditTargetText(id, {})).toBe(id);
    expect(auditTargetText(null)).toBe('—');
    expect(auditTargetText('QT-TEST-1', undefined)).toBe('QT-TEST-1');
  });
  it('chi tiết "thuộc khách" hiện tên khách', () => {
    expect(auditDetailText({ role: 'CUSTOMER', customer_id: id }, { [id]: 'khách Công ty TEST (KH0001)' })).toBe(
      'vai trò: Khách hàng, thuộc khách: Công ty TEST (KH0001)',
    );
  });
});
