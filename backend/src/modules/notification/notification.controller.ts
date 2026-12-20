import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Roles, STAFF, type AuthUser } from '@modules/auth/roles';
import { CurrentUser } from '@modules/auth/current-user.decorator';
import { NotificationService } from './notification.service';

@ApiTags('Thông báo')
@Roles(...STAFF)
@Controller('api/v1/notifications')
export class NotificationController {
  constructor(private readonly notifications: NotificationService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.notifications.forUser(user);
  }
}
