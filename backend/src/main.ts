import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { ValidationPipe, Logger } from '@nestjs/common';
import * as express from 'express';
import * as path from 'path';
import { backupDatabase, backupLiveDatabase } from './infrastructure/backup/db-backup';
import { PrismaService } from './infrastructure/prisma/prisma.service';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { publicRateLimit, securityHeaders, writeRateLimit } from './common/http/security.middleware';

async function bootstrap() {
  process.env.K33_AI_CACHE_DIR ??= path.resolve(__dirname, '..', '..', 'data', 'ai-cache');
  // Câu trả lời quy tắc có sẵn theo đại lý (chứa tên đại lý nên để ở data, không đưa lên git)
  process.env.K33_RULE_PRESETS_FILE ??= path.resolve(__dirname, '..', '..', 'data', 'rule-presets.json');
  const logger = new Logger('Bootstrap');
  const dataDir = path.resolve(__dirname, '..', '..', 'data');
  const backup = backupDatabase(path.join(dataDir, 'k33_pricing.db'), path.join(dataDir, 'backups'));
  if (backup) logger.log(`Đã sao lưu DB: ${path.basename(backup)}`);
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks(); // Ctrl+C / tắt máy: đóng kết nối DB gọn, không để file giữa chừng

  // Máy chạy nhiều ngày vẫn có bản sao mới, không chỉ lúc khởi động
  const prisma = app.get(PrismaService);
  setInterval(() => {
    backupLiveDatabase((sql) => prisma.$executeRawUnsafe(sql), path.join(dataDir, 'k33_pricing.db'), path.join(dataDir, 'backups'))
      .then((file) => file && logger.log(`Đã sao lưu DB: ${path.basename(file)}`))
      .catch((error: Error) => logger.error(`Sao lưu DB định kỳ lỗi: ${error.message}`));
  }, 6 * 60 * 60 * 1000).unref();

  app.use(securityHeaders);
  // Giới hạn thao tác ghi: tránh vòng lặp lỗi hoặc script làm đầy hàng đợi đọc file
  app.use(writeRateLimit(Number(process.env.WRITE_RATE_LIMIT) || 300, 60_000));
  // Link báo giá cho khách không cần đăng nhập: chặn dò token hàng loạt
  app.use(publicRateLimit(Number(process.env.PUBLIC_RATE_LIMIT) || 60, 60_000));
  app.useGlobalFilters(new AllExceptionsFilter());

  // Support raw buffer for stream uploads
  app.use(express.raw({ type: 'application/octet-stream', limit: '30mb' }));
  app.use(express.json({ limit: '10mb' }));

  // CORS
  app.enableCors({
    // Chưa có đăng nhập: chỉ giao diện của chính ứng dụng được đọc dữ liệu giá
    origin: (process.env.CORS_ORIGIN || 'http://localhost:3000,http://127.0.0.1:3000').split(','),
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

  // Swagger OpenAPI Documentation (Rule be-api)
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

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, document);

  const PORT = process.env.PORT || 3001;
  // Chưa có đăng nhập nên mặc định chỉ nhận kết nối từ chính máy này
  await app.listen(PORT, process.env.HOST || '127.0.0.1');
  logger.log(`🚀 NestJS Backend is RUNNING on http://127.0.0.1:${PORT}`);
  logger.log(`📚 Swagger OpenAPI Documentation: http://127.0.0.1:${PORT}/api/docs`);
}

bootstrap();
