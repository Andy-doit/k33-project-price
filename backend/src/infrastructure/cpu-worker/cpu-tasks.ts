import { ExcelParserStrategy } from '@modules/parser/strategies/excel-parser.strategy';
import { findUnreadObjects, readSourceSheets } from '@modules/intake/source-workbook';
import { workbookRowRecords } from '@modules/intake/sheet-rows';

/**
 * Việc tốn CPU khi đọc file Excel (giải nén, đọc XML từng sheet). Chạy trong worker thread
 * để máy chủ vẫn trả lời giao diện trong lúc đọc file lớn.
 * Chỉ nhận và trả dữ liệu thuần (không hàm, không class) để chuyển được giữa hai luồng.
 */
export const CPU_TASKS = {
  parseWorkbook: (file: Uint8Array, partnerName: string, partnerId: string) =>
    new ExcelParserStrategy().parseWorkbook(Buffer.from(file), partnerName, partnerId),
  unreadObjects: (file: Uint8Array) => findUnreadObjects(Buffer.from(file)),
  rowRecords: (file: Uint8Array, receiptId: string) => workbookRowRecords(Buffer.from(file), receiptId),
  /** Chữ từng dòng của file gốc cho ô tra cứu: file lớn mất ~9 giây, chạy trên luồng chính thì cả máy chủ đứng */
  sourceSheets: (file: Uint8Array) => readSourceSheets(Buffer.from(file)),
};

export type CpuTaskName = keyof typeof CPU_TASKS;
export type CpuTaskArgs<K extends CpuTaskName> = Parameters<(typeof CPU_TASKS)[K]>;
export type CpuTaskResult<K extends CpuTaskName> = ReturnType<(typeof CPU_TASKS)[K]>;

/** Chạy việc nặng. Bản chạy thẳng (không worker) dùng trong test và khi tắt worker. */
export interface CpuRunner {
  run<K extends CpuTaskName>(task: K, ...args: CpuTaskArgs<K>): Promise<CpuTaskResult<K>>;
}

export const INLINE_CPU: CpuRunner = {
  run: async (task, ...args) => (CPU_TASKS[task] as (...a: unknown[]) => never)(...args),
};
