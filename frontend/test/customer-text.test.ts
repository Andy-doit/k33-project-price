// Chữ và tiền đưa cho khách: không lộ chữ của đại lý, không tự đoán loại tiền.
import { describe, expect, it } from 'vitest';
import { formatAmount } from '@/lib/money';
import { isLocalDelivery, publicDeliveryTime, publicServiceName } from '@/lib/public-quote';

describe('báo giá gửi khách', () => {
  it('chỉ giữ tên hãng đã biết, bỏ tên đại lý', () => {
    expect(publicServiceName(['MKLOG UPS SAVER giá đại lý'])).toBe('UPS');
    expect(publicServiceName(['MKLOG AIR UK chuyên tuyến'])).toBe('Chuyển phát quốc tế');
    expect(publicServiceName([null, 'Fed Ex IP'])).toBe('FedEx');
  });

  it('chỉ lấy thời gian giao khi file ghi rõ khoảng ngày', () => {
    expect(publicDeliveryTime('Thời gian 7 - 10 ngày, liên hệ đại lý X')).toBe('7–10 ngày');
    expect(publicDeliveryTime('đi nhanh')).toBeNull();
  });

  it('không biết loại tiền thì nói ra, không coi là đồng', () => {
    expect(formatAmount(1200, null)).toBe('1.200 (chưa rõ loại tiền)');
    expect(formatAmount(1200, 'VND')).toBe('1.200 đ');
    expect(formatAmount(90, 'GBP')).toBe('90 GBP');
  });

  it('nhận ra phí giao nội địa', () => {
    expect(isLocalDelivery('Giao nội địa')).toBe(true);
    expect(isLocalDelivery('Zone 3')).toBe(false);
  });
});
