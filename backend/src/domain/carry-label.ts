/** Đánh dấu việc được giữ lại khi "Đọc lại file"; đọc lại nhiều lần vẫn chỉ ghi một lần */
export const CARRY_SUFFIX = ' · giữ từ lần đọc trước';

export const withoutCarrySuffix = (name: string) => name.split(CARRY_SUFFIX).join('');

export const withCarrySuffix = (name: string) => `${withoutCarrySuffix(name)}${CARRY_SUFFIX}`;
