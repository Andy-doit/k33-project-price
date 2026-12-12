import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  async onModuleInit() {
    await this.$connect();
    // Hai thao tác ghi cùng lúc thì chờ tối đa 10 giây thay vì báo lỗi "database is locked"
    await this.$queryRawUnsafe('PRAGMA busy_timeout = 10000');
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
