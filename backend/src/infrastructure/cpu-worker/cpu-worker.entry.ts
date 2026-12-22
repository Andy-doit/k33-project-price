import { parentPort } from 'node:worker_threads';
import { CPU_TASKS, CpuTaskName } from './cpu-tasks';

/** Điểm vào của worker thread: nhận { id, task, args }, trả { id, result } hoặc { id, error }. */
parentPort?.on('message', (msg: { id: number; task: CpuTaskName; args: unknown[] }) => {
  try {
    const result = (CPU_TASKS[msg.task] as (...a: unknown[]) => unknown)(...msg.args);
    parentPort?.postMessage({ id: msg.id, result });
  } catch (e) {
    const err = e as NodeJS.ErrnoException;
    // Gửi cả mã lỗi (vd. ERR_BUFFER_TOO_LARGE khi file nén hỏng) để phía chính biết là lỗi của file
    parentPort?.postMessage({ id: msg.id, error: { message: err?.message ?? String(e), stack: err?.stack, code: err?.code } });
  }
});
