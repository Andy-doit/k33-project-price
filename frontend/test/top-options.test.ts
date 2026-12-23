import { describe, expect, it } from 'vitest';
import { topServices } from '@/lib/top-options';
import type { CompareQuoteOption } from '@/types/pricing';

const option = (sheet_name: string, dest_zone: string, sell_price: number): CompareQuoteOption => ({
  partner_id: 'P', partner_name: 'P', service_code: `${sheet_name}-${dest_zone}`, service_name: 'S', dest_zone, sheet_name,
  region: 'USA', currency: 'VND', chargeable_weight_kg: 5, level1_raw_rate: sell_price, level2_baseline_allin: sell_price,
  level3_final_allin: sell_price, sell_price, fuel_status: 'INCLUDED', is_quotable: true, unquotable_reason: null, export_block_reason: null, customer_message: null,
});

describe('top dịch vụ', () => {
  it('gom các vùng của một dịch vụ và tách đường biển', () => {
    const top = topServices(
      [option('SEA US', 'Zipcode 9 , 8', 200), option('SEA US', 'Zipcode 4', 180), option('AIR US', 'UST - Cali 7 - 15 Ngày', 300), option('AIR US', 'UST - Ngoài Cali', 320)],
    );
    expect(top.SEA.map((g) => [g.min, g.max, g.zones])).toEqual([[180, 200, 2]]);
    expect(top.AIR.map((g) => [g.min, g.max, g.zones])).toEqual([[300, 320, 2]]);
  });

  it('F83 Sales không có tên sheet: dùng đường vận chuyển máy chủ gửi', () => {
    const sales = { ...option('', 'ZONE 1', 1900), sheet_name: undefined, transport_mode: 'SEA' as const };
    const top = topServices([sales]);
    expect(top.SEA.length).toBe(1);
    expect(top.AIR.length).toBe(0);
  });

  it('hai dịch vụ khác số ngày không bị gộp thành hai vùng giá', () => {
    const top = topServices([option('Ảnh · China', 'Dịch vụ 5-7 ngày', 405), option('Ảnh · China', 'Dịch vụ 3-5 ngày', 469)]);
    expect(top.AIR.map((g) => [g.min, g.zones])).toEqual([[405, 1], [469, 1]]);
  });

  it('chữ chỉ ghi ở dòng đầu không làm một dịch vụ bị tách đôi', () => {
    const top = topServices(
      [
        option('AIR US', 'USA Hàng Tạp Hóa · CHANNEL : UST - Cali 7 - 15 Ngày Ups Ground', 100),
        option('AIR US', 'USA Hàng Tạp Hóa · CHANNEL : UST - Ngoài Cali', 110),
        option('SEA ÚC', 'TOLL · 21-30kg /Kiện - Delivery by Toll · Metro', 200),
        option('SEA ÚC', 'TOLL · Remote 1', 220),
        option('AIR US', 'USA Hàng Khó · CHANNEL : USK 7 - 15 Ngày Ups Ground', 130),
      ],
    );
    expect(top.AIR.map((g) => g.zones)).toEqual([2, 1]);
    expect(top.SEA.map((g) => g.zones)).toEqual([2]);
  });
});
