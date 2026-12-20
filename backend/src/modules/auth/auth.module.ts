import { Global, Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ActorNameInterceptor } from './actor-name.interceptor';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { UsersController } from './users.controller';

/** Đăng nhập + chặn mặc định mọi API (guard toàn cục) + tên người thao tác lấy từ phiên. */
@Global()
@Module({
  controllers: [AuthController, UsersController],
  providers: [AuthService, { provide: APP_GUARD, useClass: AuthGuard }, { provide: APP_INTERCEPTOR, useClass: ActorNameInterceptor }],
  exports: [AuthService],
})
export class AuthModule {}
