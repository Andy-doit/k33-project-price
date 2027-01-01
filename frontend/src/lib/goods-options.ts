import type { CommodityRuleItem } from '@/types/pricing';

export interface GoodsOption {
  /** Giá trị của ô chọn: khóa loại hàng (mã + tên) nếu máy chủ có gửi, không thì mã */
  value: string;
  code: string;
  /** goods_key gửi kèm So sánh giá: đại lý trùng mã mà khác tên không bị cộng phí của mình */
  key?: string;
  label: string;
  countsItems: boolean;
}

/**
 * Mỗi loại hàng một dòng. Ảnh nhiều bảng dùng chung một mã cho mọi bảng: gộp, ghi các bảng.
 * Hai đại lý trùng mã theo số dòng ("FEE_12") mà khác tên: tách thành hai dòng.
 */
export function goodsOptions(list: CommodityRuleItem[], countsItems: (c: CommodityRuleItem) => boolean): GoodsOption[] {
  const byValue = new Map<string, GoodsOption & { name: string; sheets: string[] }>();
  for (const c of list) {
    const code = c.commodity_code || '';
    const value = c.goods_key || code;
    const known = byValue.get(value);
    if (known) {
      known.countsItems = known.countsItems || countsItems(c);
      if (c.source_sheet_name && !known.sheets.includes(c.source_sheet_name)) known.sheets.push(c.source_sheet_name);
      continue;
    }
    byValue.set(value, {
      value,
      code,
      key: c.goods_key || undefined,
      label: '',
      countsItems: countsItems(c),
      name: c.commodity_name_vi || code,
      sheets: c.source_sheet_name ? [c.source_sheet_name] : [],
    });
  }
  return Array.from(byValue.values()).map(({ name, sheets, ...option }) => ({
    ...option,
    label: sheets.length > 0 ? `${name} · ${sheets.join(', ')}` : name,
  }));
}
