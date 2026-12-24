import { HttpException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { IntakeService, storageDir } from './intake.service';

export type UploadJobStatus = 'QUEUED' | 'RUNNING' | 'DONE' | 'FAILED';

export interface UploadJob {
  id: string;
  fileSha256: string;
  filename: string;
  mimeType: string;
  partnerId?: string;
  model?: string;
  status: UploadJobStatus;
  attempts: number;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  error: string | null;
  result: Awaited<ReturnType<IntakeService['processUpload']>> | null;
}

/** Lỗi do máy (database bận, mất mạng tới AI) thử thêm một lần; lỗi do file thì không. */
const MAX_ATTEMPTS = 2;
const KEPT_FINISHED_JOBS = 20;
/** File xong trong 24 giờ luôn còn trong danh sách: gửi nhiều file một lúc thì khung tiến độ vẫn kịp báo kết quả và hỏi đại lý cho từng file */
const KEPT_FINISHED_MS = 24 * 60 * 60 * 1000;
/** Trần cứng để danh sách (giao diện hỏi lại mỗi 1,5 giây khi đang đọc) không phình mãi */
const MAX_FINISHED_JOBS = 200;

/**
 * Nạp file chạy nền, mỗi lúc một file vì SQLite chỉ cho một người ghi.
 * File chờ đọc nằm trên đĩa nên tắt máy giữa chừng thì khởi động lại sẽ đọc tiếp.
 */
@Injectable()
export class UploadQueueService implements OnModuleInit {
  private readonly logger = new Logger(UploadQueueService.name);
  private jobs: UploadJob[] = [];
  private running: Promise<void> | null = null;

  constructor(private intakeService: IntakeService) {}

  onModuleInit() {
    const dir = this.dir();
    for (const name of fs.readdirSync(dir).filter((n) => n.endsWith('.json'))) {
      let job: UploadJob;
      try {
        job = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')) as UploadJob;
      } catch (error) {
        // File ghi dở (tắt máy đúng lúc ghi): không để cả máy chủ không khởi động được, giữ lại file để xem
        const message = error instanceof Error ? error.message : String(error);
        this.logger.warn(`Bỏ qua phiếu hàng đợi hỏng ${name}: ${message}. Đã đổi tên thành .bad, file gốc (nếu có) vẫn giữ.`);
        fs.renameSync(path.join(dir, name), path.join(dir, `${name}.bad`));
        continue;
      }
      // File làm sập máy chủ nhiều lần thì dừng, không để khởi động lại mãi
      if (job.attempts >= MAX_ATTEMPTS) {
        this.jobs.push({ ...job, status: 'FAILED', error: 'Đọc file này bị dừng giữa chừng nhiều lần.' });
        this.discard(job);
      } else {
        this.jobs.push({ ...job, status: 'QUEUED' });
      }
    }
    this.pump();
  }

  submit(file: { buffer: Buffer; filename: string; mimeType: string; partnerId?: string; model?: string }): UploadJob {
    const fileSha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');
    const active = this.jobs.find((j) => j.fileSha256 === fileSha256 && (j.status === 'QUEUED' || j.status === 'RUNNING'));
    if (active) return active;

    const job: UploadJob = {
      id: crypto.randomUUID(),
      fileSha256,
      filename: file.filename,
      mimeType: file.mimeType,
      partnerId: file.partnerId,
      model: file.model,
      status: 'QUEUED',
      attempts: 0,
      createdAt: new Date().toISOString(),
      startedAt: null,
      finishedAt: null,
      error: null,
      result: null,
    };
    fs.writeFileSync(this.fileOf(job, 'bin'), file.buffer);
    this.save(job);
    this.jobs.push(job);
    this.pump();
    return job;
  }

  list(): UploadJob[] {
    return [...this.jobs].reverse();
  }

  /** Chờ hàng đợi chạy hết, dùng trong test. */
  async idle(): Promise<void> {
    while (this.running) await this.running;
  }

  private pump() {
    if (this.running) return;
    const job = this.jobs.find((j) => j.status === 'QUEUED');
    if (!job) return;
    this.running = this.run(job).finally(() => {
      this.running = null;
      this.pump();
    });
  }

  private async run(job: UploadJob) {
    job.status = 'RUNNING';
    job.attempts += 1;
    job.startedAt = new Date().toISOString();
    try {
      // Ghi số lần thử trước khi đọc, để lần khởi động sau biết file này đã làm sập mấy lần
      this.save(job);
      const buffer = fs.readFileSync(this.fileOf(job, 'bin'));
      job.result = await this.intakeService.processUpload(buffer, job.filename, job.mimeType, job.partnerId, job.model);
      job.status = 'DONE';
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Nạp ${job.filename} lỗi (lần ${job.attempts}): ${message}`);
      const badFile = error instanceof HttpException && error.getStatus() < 500;
      if (!badFile && job.attempts < MAX_ATTEMPTS) {
        job.status = 'QUEUED';
        return;
      }
      job.status = 'FAILED';
      job.error = badFile ? message : 'Hệ thống lỗi khi đọc file. Hãy nạp lại file này.';
    }
    job.finishedAt = new Date().toISOString();
    this.discard(job);
    const finished = this.jobs.filter((j) => j.status === 'DONE' || j.status === 'FAILED');
    const cutoff = Date.now() - KEPT_FINISHED_MS;
    const dropped = new Set(
      finished.filter((j, i) => {
        const olderThan = finished.length - i; // vị trí tính từ file mới nhất (1 = mới nhất)
        if (olderThan <= KEPT_FINISHED_JOBS) return false;
        return olderThan > MAX_FINISHED_JOBS || Date.parse(j.finishedAt ?? j.createdAt) < cutoff;
      }),
    );
    this.jobs = this.jobs.filter((j) => !dropped.has(j));
  }

  private dir(): string {
    const dir = path.join(storageDir(), '_queue');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  private fileOf(job: UploadJob, extension: 'bin' | 'json') {
    return path.join(this.dir(), `${job.fileSha256}.${extension}`);
  }

  /** Ghi ra file tạm rồi đổi tên, để tắt máy giữa chừng không để lại phiếu ghi dở */
  private save(job: UploadJob) {
    const target = this.fileOf(job, 'json');
    fs.writeFileSync(`${target}.tmp`, JSON.stringify({ ...job, result: null }));
    fs.renameSync(`${target}.tmp`, target);
  }

  private discard(job: UploadJob) {
    fs.rmSync(this.fileOf(job, 'bin'), { force: true });
    fs.rmSync(this.fileOf(job, 'json'), { force: true });
  }
}
