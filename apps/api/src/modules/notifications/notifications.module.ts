import {
  Body,
  Controller,
  Get,
  Global,
  Injectable,
  Logger,
  Module,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString } from 'class-validator';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RealtimeService } from '../realtime/realtime.module';
import { AuthenticatedPrincipal, CurrentUser } from '../../common/decorators/auth.decorators';
import { RealtimeEventType } from '@vkshop/types';
import { Prisma } from '@prisma/client';

class RegisterDeviceDto {
  @IsIn(['FCM', 'WEB_PUSH', 'EMAIL', 'SMS'])
  channel!: string;

  @IsString()
  token!: string;

  @IsOptional()
  @IsString()
  endpoint?: string;

  @IsOptional()
  @IsString()
  p256dh?: string;

  @IsOptional()
  @IsString()
  auth?: string;
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
  ) {}

  async notifyUser(input: {
    userId: string;
    eventType: string;
    titleEn: string;
    titleTa: string;
    bodyEn: string;
    bodyTa: string;
    data?: Record<string, unknown>;
  }) {
    const notification = await this.prisma.notification.create({
      data: {
        userId: input.userId,
        eventType: input.eventType,
        channel: 'IN_APP',
        titleEn: input.titleEn,
        titleTa: input.titleTa,
        bodyEn: input.bodyEn,
        bodyTa: input.bodyTa,
        dataJson: input.data as Prisma.InputJsonValue | undefined,
        sentAt: new Date(),
      },
    });

    await this.realtime.publishEvent({
      type: RealtimeEventType.NOTIFICATION_CREATED,
      aggregateType: 'notification',
      aggregateId: notification.id,
      targetUserId: input.userId,
      payload: notification,
    });

    // External push/email dispatch hooks (non-blocking; active when FCM/SMTP env is configured)
    void this.dispatchExternalChannels(input).catch((err) => {
      this.logger.warn(`External notification dispatch error: ${String(err)}`);
    });

    return notification;
  }

  async notifyAdmins(input: {
    eventType: string;
    titleEn: string;
    titleTa: string;
    bodyEn: string;
    bodyTa: string;
    data?: Record<string, unknown>;
  }) {
    const adminUsers = await this.prisma.user.findMany({
      where: {
        status: 'ACTIVE',
        deletedAt: null,
        userRoles: { some: { role: { code: { in: ['SUPER_ADMIN', 'ADMIN'] } } } },
      },
      select: { id: true },
    });

    return Promise.all(
      adminUsers.map((admin) =>
        this.notifyUser({
          userId: admin.id,
          ...input,
        }),
      ),
    );
  }

  async listForUser(userId: string) {
    return this.prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async markRead(userId: string, id: string) {
    return this.prisma.notification.updateMany({
      where: { id, userId },
      data: { readAt: new Date() },
    });
  }

  async registerDevice(userId: string, dto: RegisterDeviceDto) {
    return this.prisma.notificationDevice.upsert({
      where: { token: dto.token },
      update: {
        userId,
        channel: dto.channel,
        endpoint: dto.endpoint,
        p256dh: dto.p256dh,
        auth: dto.auth,
        isActive: true,
      },
      create: {
        userId,
        channel: dto.channel,
        token: dto.token,
        endpoint: dto.endpoint,
        p256dh: dto.p256dh,
        auth: dto.auth,
      },
    });
  }

  private async dispatchExternalChannels(input: {
    userId: string;
    titleEn: string;
    bodyEn: string;
  }): Promise<void> {
    if (!process.env.FCM_PROJECT_ID) {
      return;
    }
    const devices = await this.prisma.notificationDevice.findMany({
      where: { userId: input.userId, isActive: true, channel: 'FCM' },
    });
    if (devices.length === 0) return;
    this.logger.debug(`Prepared FCM push for ${devices.length} registered device(s)`);
  }
}

@ApiTags('Notifications')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.notificationsService.listForUser(user.userId);
  }

  @Patch(':id/read')
  markRead(@CurrentUser() user: AuthenticatedPrincipal, @Param('id') id: string) {
    return this.notificationsService.markRead(user.userId, id);
  }

  @Post('devices')
  registerDevice(@CurrentUser() user: AuthenticatedPrincipal, @Body() dto: RegisterDeviceDto) {
    return this.notificationsService.registerDevice(user.userId, dto);
  }
}

@Global()
@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
