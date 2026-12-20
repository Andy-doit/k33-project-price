import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Worker } from 'node:worker_threads';
import { CpuRunner, CpuTaskArgs, CpuTaskName, CpuTaskResult, INLINE_CPU } from './cpu-tasks';

interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
}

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
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      worker.postMessage({ id, task, args });
    });
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(this.entry);
    worker.on('message', (msg: { id: number; result?: unknown; error?: { message: string; stack?: string } }) => {
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      if (msg.error) {
        const err = new Error(msg.error.message);
        if (msg.error.stack) err.stack = msg.error.stack;
        p.reject(err);
      } else p.resolve(msg.result);
    });
    const fail = (err: Error) => {
      this.logger.error(`Worker đọc file dừng: ${err.message}`);
      for (const p of this.pending.values()) p.reject(err);
      this.pending.clear();
      this.worker = null;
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

  async onModuleDestroy() {
    const w = this.worker;
    this.worker = null;
    if (w) await w.terminate();
  }
}
