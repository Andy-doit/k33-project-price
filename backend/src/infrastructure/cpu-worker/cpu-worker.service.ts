import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Worker } from 'node:worker_threads';
import { CpuRunner, CpuTaskArgs, CpuTaskName, CpuTaskResult, INLINE_CPU } from './cpu-tasks';
import { positiveNumberEnv } from '../../common/config/env-number';

interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timer: NodeJS.Timeout;
}

/** Một file đọc quá lâu (file hỏng, vòng lặp) thì dừng worker, không để hàng đợi kẹt mãi */
const TASK_TIMEOUT_MS = positiveNumberEnv('K33_CPU_TASK_TIMEOUT_MS', 180_000);
/** Mã lỗi khi một việc đọc file chạy quá giờ */
export const CPU_TASK_TIMEOUT = 'CPU_TASK_TIMEOUT';
/** Giới hạn bộ nhớ của worker: file quá nặng làm worker dừng chứ không làm sập cả máy chủ */
const WORKER_HEAP_MB = positiveNumberEnv('K33_CPU_WORKER_HEAP_MB', 1024);

/**
 * Một worker thread dùng chung cho việc đọc Excel. Hàng đợi nạp file đã chạy lần lượt,
 * nên một worker là đủ; worker hỏng thì lần sau tạo lại.
 * K33_CPU_WORKER=off hoặc thiếu file worker đã build (chạy từ .ts) thì chạy thẳng trên luồng chính.
 */
@Injectable()
export class CpuWorkerService implements CpuRunner, OnModuleDestroy {
  private readonly logger = new Logger(CpuWorkerService.name);
  private worker: Worker | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private readonly entry = path.join(__dirname, 'cpu-worker.entry.js');

  private get inline(): boolean {
    return process.env.K33_CPU_WORKER === 'off' || !fs.existsSync(this.entry);
  }

  run<K extends CpuTaskName>(task: K, ...args: CpuTaskArgs<K>): Promise<CpuTaskResult<K>> {
    if (this.inline) return INLINE_CPU.run(task, ...args);
    const worker = this.ensureWorker();
    const id = this.nextId++;
    return new Promise<CpuTaskResult<K>>((resolve, reject) => {
      const timer = setTimeout(() => {
        // Worker đang kẹt: dừng hẳn; các việc đang chờ cùng worker bị báo lỗi, lần sau tạo worker mới
        this.logger.error(`Đọc file quá ${Math.round(TASK_TIMEOUT_MS / 1000)} giây (${task}), dừng worker.`);
        // Gắn mã lỗi để phía nạp file biết là do file (đọc lại cũng quá giờ), không thử lại vô ích
        const timeout: NodeJS.ErrnoException = new Error(`Đọc file quá ${Math.round(TASK_TIMEOUT_MS / 1000)} giây nên đã dừng. File có thể quá lớn hoặc bị hỏng.`);
        timeout.code = CPU_TASK_TIMEOUT;
        this.failAll(worker, timeout);
        void worker.terminate();
      }, TASK_TIMEOUT_MS);
      timer.unref();
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      worker.postMessage({ id, task, args });
    });
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(this.entry, { resourceLimits: { maxOldGenerationSizeMb: WORKER_HEAP_MB } });
    worker.on('message', (msg: { id: number; result?: unknown; error?: { message: string; stack?: string; code?: string } }) => {
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) {
        const err: NodeJS.ErrnoException = new Error(msg.error.message);
        if (msg.error.stack) err.stack = msg.error.stack;
        if (msg.error.code) err.code = msg.error.code;
        p.reject(err);
      } else p.resolve(msg.result);
      // Hết việc thì bỏ worker: bộ nhớ đọc file lớn (gần 1 GB) được trả lại ngay, không dồn qua nhiều file
      // làm pm2 (max_memory_restart) khởi động lại máy chủ giữa lúc đang đọc file sau (F173).
      if (this.pending.size === 0 && this.worker === worker) {
        this.worker = null;
        void worker.terminate();
      }
    });
    const fail = (err: Error) => {
      this.logger.error(`Worker đọc file dừng: ${err.message}`);
      this.failAll(worker, err);
    };
    worker.on('error', fail);
    worker.on('exit', (code) => {
      if (this.worker === worker && code !== 0) fail(new Error(`worker thoát với mã ${code}`));
      if (this.worker === worker) this.worker = null;
    });
    // Không giữ tiến trình sống chỉ vì worker đang rảnh
    worker.unref();
    this.worker = worker;
    return worker;
  }

  /** Báo lỗi mọi việc đang chờ và bỏ worker này (lần gọi sau tạo worker mới) */
  private failAll(worker: Worker, err: Error): void {
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(err);
    }
    this.pending.clear();
    if (this.worker === worker) this.worker = null;
  }

  async onModuleDestroy() {
    const w = this.worker;
    this.worker = null;
    if (w) await w.terminate();
  }
}
