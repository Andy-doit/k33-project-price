import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { AuditService } from '@modules/audit/audit.service';
import { CandidateService } from './candidate.service';

/** Kiểm 5 phút một lần: bảng cũ hết hạn lúc 0h thì bảng mới lên dùng chậm nhất vài phút sau */
const EVERY_MS = 5 * 60 * 1000;

/**
 * Đưa bảng giá đã hẹn ngày vào dùng khi tới ngày hiệu lực.
 * Máy chủ chỉ chạy một tiến trình (ecosystem.config.js) nên không cần khóa chạy chung;
 * activateDueScheduled vẫn tự nhận việc theo trạng thái để hai lần chạy chồng nhau không làm hai lần.
 */
@Injectable()
export class ScheduledActivationService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ScheduledActivationService.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly candidates: CandidateService,
    private readonly audit: AuditService,
  ) {}

  onApplicationBootstrap() {
    void this.tick();
    this.timer = setInterval(() => void this.tick(), EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async tick(now: Date = new Date()) {
    if (this.running) return [];
    this.running = true;
    try {
      const activated = await this.candidates.activateDueScheduled(now);
      for (const a of activated) {
        this.logger.log(`Đã tự áp dụng bảng giá ${a.partner_name} từ ${a.effective_from} (thay ${a.superseded_batches_count} bảng cũ).`);
        await this.audit.record({
          username: 'he-thong',
          action: 'Tự áp dụng bảng giá đã hẹn ngày',
          target: a.batch_id,
          status: 200,
          detail: a,
        });
      }
      return activated;
    } catch (error) {
      this.logger.error(`Tự áp dụng bảng giá đã hẹn ngày lỗi: ${(error as Error).message}`);
      return [];
    } finally {
      this.running = false;
    }
  }
}
