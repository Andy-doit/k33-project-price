import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  async onModuleInit() {
    await this.$connect();
    // Hai thao tác ghi cùng lúc thì chờ tối đa 10 giây thay vì báo lỗi "database is locked".
    // Lệnh này chỉ tới một kết nối trong pool; mọi kết nối nhận 10 giây nhờ socket_timeout trong URL (schema.prisma)
    await this.$queryRawUnsafe('PRAGMA busy_timeout = 10000');
    // WAL: đang ghi lô lớn (nạp file nặng) thì người khác vẫn đọc được, không phải chờ vài giây.
    // Ghi nằm ở file -wal trước khi dồn vào .db: sao lưu phải dùng VACUUM INTO, không chép thẳng file.
    await this.$queryRawUnsafe('PRAGMA journal_mode = WAL');
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
