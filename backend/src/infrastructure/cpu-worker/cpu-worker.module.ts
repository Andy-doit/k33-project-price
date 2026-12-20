import { Global, Module } from '@nestjs/common';
import { CpuWorkerService } from './cpu-worker.service';

@Global()
@Module({
  providers: [CpuWorkerService],
  exports: [CpuWorkerService],
})
export class CpuWorkerModule {}
