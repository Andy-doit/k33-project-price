// Nạp backend/.env trước mọi module khác (xem load-env-file.ts)
import './load-env-file';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { ValidationPipe, Logger } from '@nestjs/common';
import * as express from 'express';
import * as path from 'path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { backupDatabase, backupLiveDatabase } from './infrastructure/backup/db-backup';
import { PrismaService } from './infrastructure/prisma/prisma.service';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { positiveNumberEnv } from './common/config/env-number';
import { publicRateLimit, sameOriginWrites, securityHeaders, writeRateLimit } from './common/http/security.middleware';

async function bootstrap() {
  process.env.K33_AI_CACHE_DIR ??= path.resolve(__dirname, '..', '..', 'data', 'ai-cache');
  // Câu trả lời quy tắc có sẵn theo đại lý (chứa tên đại lý nên để ở data, không đưa lên git)
  process.env.K33_RULE_PRESETS_FILE ??= path.resolve(__dirname, '..', '..', 'data', 'rule-presets.json');
  const logger = new Logger('Bootstrap');
  const dataDir = path.resolve(__dirname, '..', '..', 'data');
  const backup = await backupDatabase(path.join(dataDir, 'k33_pricing.db'), path.join(dataDir, 'backups')).catch((error: Error) => {
    logger.error(`Sao lưu DB lúc khởi động lỗi: ${error.message}`);
    return null;
  });
  if (backup) logger.log(`Đã sao lưu DB: ${path.basename(backup)}`);
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.enableShutdownHooks(); // Ctrl+C / tắt máy: đóng kết nối DB gọn, không để file giữa chừng

  // Máy chạy nhiều ngày vẫn có bản sao mới, không chỉ lúc khởi động
  const prisma = app.get(PrismaService);
  // Lúc khởi động mà bản chép file bị bỏ qua (còn file -wal) thì sao lưu ngay bằng SQLite
  if (!backup) {
    await backupLiveDatabase((sql) => prisma.$executeRawUnsafe(sql), path.join(dataDir, 'k33_pricing.db'), path.join(dataDir, 'backups'))
      .then((file) => file && logger.log(`Đã sao lưu DB: ${path.basename(file)}`))
      .catch((error: Error) => logger.error(`Sao lưu DB lúc khởi động lỗi: ${error.message}`));
  }
  setInterval(() => {
    backupLiveDatabase((sql) => prisma.$executeRawUnsafe(sql), path.join(dataDir, 'k33_pricing.db'), path.join(dataDir, 'backups'))
      .then((file) => file && logger.log(`Đã sao lưu DB: ${path.basename(file)}`))
      .catch((error: Error) => logger.error(`Sao lưu DB định kỳ lỗi: ${error.message}`));
  }, 6 * 60 * 60 * 1000).unref();

  // Chạy sau nginx và Next (cùng máy): IP thật của người dùng nằm trong X-Forwarded-For.
  // Chỉ tin máy trung gian ở 127.0.0.1, để giới hạn số lần gọi tính theo từng người chứ không chung một địa chỉ.
  const trustProxy = process.env.TRUST_PROXY?.trim() || 'loopback';
  app.set('trust proxy', trustProxy === 'off' ? false : trustProxy);

  app.use(securityHeaders);
  const corsOrigins = (process.env.CORS_ORIGIN || 'http://localhost:3000,http://127.0.0.1:3000').split(',');
  // Chặn thao tác ghi do trang khác gửi kèm cookie (CSRF)
  app.use(sameOriginWrites(corsOrigins));
  // Giới hạn thao tác ghi: tránh vòng lặp lỗi hoặc script làm đầy hàng đợi đọc file
  app.use(writeRateLimit(positiveNumberEnv('WRITE_RATE_LIMIT', 300), 60_000));
  // Link báo giá cho khách không cần đăng nhập: chặn dò token hàng loạt
  app.use(publicRateLimit(positiveNumberEnv('PUBLIC_RATE_LIMIT', 60), 60_000));
  app.useGlobalFilters(new AllExceptionsFilter());

  // Support raw buffer for stream uploads
  app.use(express.raw({ type: 'application/octet-stream', limit: '30mb' }));
  app.use(express.json({ limit: '10mb' }));

  // CORS
  app.enableCors({
    // Chỉ giao diện của chính ứng dụng được gọi API kèm cookie đăng nhập
    origin: corsOrigins,
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    credentials: true,
  });

  // Validation Pipe (Rule BE-14)
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: false,
    }),
  );

  // Swagger: bản production tắt mặc định (lộ danh sách API ra ngoài qua proxy); SWAGGER=on để bật
  const swaggerOn = process.env.SWAGGER?.trim() === 'on' || (process.env.NODE_ENV !== 'production' && process.env.SWAGGER?.trim() !== 'off');
  const config = new DocumentBuilder()
    .setTitle('K33 Pricing Core — Enterprise NestJS API')
    .setDescription('Hệ thống Quản trị Nguồn giá, Bóc tách RAW đa định dạng (Excel, CSV, PDF, Ảnh) & Bàn giao Candidate P0')
    .setVersion('2.0.0')
    .addTag('Module M01: Ingestion Pipeline & Ops Review Gate')
    .addTag('Module M01: Bảng Cước & Soi Vết Đối Soát')
    .addTag('Module M01: Mô Phỏng Báo Giá Thực Tế (3 Cấp Độ Giá)')
    .addTag('Module M01: Danh Mục & Bản Đồ Bảng Giá')
    .addTag('Health & Monitoring (BE-22)')
    .build();

  if (swaggerOn) SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, config));

  const PORT = process.env.PORT || 3001;
  // Mặc định chỉ nhận kết nối từ chính máy này; ra ngoài đi qua nginx và giao diện
  await app.listen(PORT, process.env.HOST || '127.0.0.1');
  logger.log(`🚀 NestJS Backend is RUNNING on http://127.0.0.1:${PORT}`);
  if (swaggerOn) logger.log(`📚 Swagger OpenAPI Documentation: http://127.0.0.1:${PORT}/api/docs`);
}

bootstrap();
