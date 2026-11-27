import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Global, Injectable, Logger, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { Server, Socket } from 'socket.io';
import * as crypto from 'node:crypto';
import { RealtimeEventEnvelope, RealtimeEventType } from '@vkshop/types';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RedisService } from '../../common/redis/redis.service';
import { Prisma } from '@prisma/client';

const REALTIME_CHANNEL = 'vkshop:realtime:v1';

@Injectable()
export class RealtimeService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RealtimeService.name);
  private server: Server | null = null;
  private unsubscribeLocal: (() => void) | null = null;
  private outboxTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  setServer(server: Server): void {
    this.server = server;
  }

  onModuleInit(): void {
    this.unsubscribeLocal = this.redis.subscribeLocal(REALTIME_CHANNEL, (raw) => {
      try {
        const envelope = JSON.parse(raw) as RealtimeEventEnvelope;
        this.deliverToSockets(envelope);
      } catch (err) {
        this.logger.warn(`Failed to parse realtime envelope: ${String(err)}`);
      }
    });

    if (process.env.SKIP_DB_CONNECT !== 'true' && process.env.DISABLE_OUTBOX_POLLER !== 'true') {
      this.outboxTimer = setInterval(() => {
        void this.flushPendingOutbox().catch((err) => {
          this.logger.debug(`Outbox flush notice: ${err instanceof Error ? err.message : String(err)}`);
        });
      }, 2000);
      this.outboxTimer.unref();
    }
  }

  onModuleDestroy(): void {
    if (this.outboxTimer) clearInterval(this.outboxTimer);
    if (this.unsubscribeLocal) this.unsubscribeLocal();
  }

  async publishEvent<T>(params: {
    type: RealtimeEventType;
    aggregateType: string;
    aggregateId: string;
    payload: T;
    tenantShopId?: string;
    targetUserId?: string;
  }): Promise<RealtimeEventEnvelope<T>> {
    const envelope: RealtimeEventEnvelope<T> = {
      version: '1.0',
      eventId: crypto.randomUUID(),
      type: params.type,
      timestamp: new Date().toISOString(),
      tenantShopId: params.tenantShopId,
      targetUserId: params.targetUserId,
      payload: params.payload,
    };

    try {
      await this.prisma.outboxEvent.create({
        data: {
          id: envelope.eventId,
          eventType: params.type,
          aggregateType: params.aggregateType,
          aggregateId: params.aggregateId,
          tenantShopId: params.tenantShopId,
          targetUserId: params.targetUserId,
          payloadJson: envelope as unknown as Prisma.InputJsonValue,
          status: 'PUBLISHED',
          publishedAt: new Date(),
        },
      });
    } catch (err) {
      this.logger.warn(`Outbox persistence skipped: ${err instanceof Error ? err.message : String(err)}`);
    }

    await this.redis.publish(REALTIME_CHANNEL, JSON.stringify(envelope));
    return envelope;
  }

  async flushPendingOutbox(): Promise<number> {
    const pending = await this.prisma.outboxEvent.findMany({
      where: { status: 'PENDING' },
      orderBy: { createdAt: 'asc' },
      take: 50,
    });
    for (const row of pending) {
      await this.redis.publish(REALTIME_CHANNEL, JSON.stringify(row.payloadJson));
      await this.prisma.outboxEvent.update({
        where: { id: row.id },
        data: { status: 'PUBLISHED', publishedAt: new Date(), attempts: { increment: 1 } },
      });
    }
    return pending.length;
  }

  private deliverToSockets(envelope: RealtimeEventEnvelope): void {
    if (!this.server) return;
    if (envelope.targetUserId) {
      this.server.to(`user:${envelope.targetUserId}`).emit('vkshop.event', envelope);
    }
    if (envelope.tenantShopId) {
      this.server.to(`shop:${envelope.tenantShopId}`).emit('vkshop.event', envelope);
    }
    if (
      envelope.type === RealtimeEventType.PRODUCT_UPDATED ||
      envelope.type === RealtimeEventType.PRODUCT_CREATED ||
      envelope.type === RealtimeEventType.PRODUCT_DELETED ||
      envelope.type === RealtimeEventType.INVENTORY_UPDATED ||
      envelope.type === RealtimeEventType.SHOP_STATUS_UPDATED ||
      envelope.type === RealtimeEventType.SYSTEM_CONFIG_UPDATED
    ) {
      this.server.to('public:catalog').emit('vkshop.event', envelope);
    }
    if (
      envelope.type === RealtimeEventType.STORAGE_ALERT ||
      envelope.type === RealtimeEventType.SHOP_STATUS_UPDATED ||
      envelope.type === RealtimeEventType.ORDER_CREATED
    ) {
      this.server.to('role:ADMIN').emit('vkshop.event', envelope);
    }
  }
}

@WebSocketGateway({
  namespace: '/ws',
  cors: { origin: true, credentials: true },
})
export class RealtimeGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(RealtimeGateway.name);

  constructor(
    private readonly realtimeService: RealtimeService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  afterInit(server: Server): void {
    this.realtimeService.setServer(server);
  }

  async handleConnection(client: Socket): Promise<void> {
    await client.join('public:catalog');

    const token =
      (client.handshake.auth?.token as string | undefined) ||
      (client.handshake.headers.authorization?.replace(/^Bearer\s+/i, '') ?? undefined);

    if (!token) {
      client.data.authenticated = false;
      return;
    }

    try {
      const payload = await this.jwtService.verifyAsync<{ sub: string; sid: string }>(token, {
        secret: this.configService.get<string>('JWT_ACCESS_SECRET') || 'dev-access-secret',
      });

      const user = await this.prisma.user.findUnique({
        where: { id: payload.sub },
        include: {
          userRoles: { include: { role: true } },
          ownedShops: { select: { id: true } },
          shopMemberships: { where: { isActive: true }, select: { shopId: true } },
        },
      });

      if (!user || user.status !== 'ACTIVE' || user.deletedAt) {
        client.disconnect(true);
        return;
      }

      client.data.userId = user.id;
      client.data.authenticated = true;
      await client.join(`user:${user.id}`);

      const roles = user.userRoles.map((ur) => ur.role.code);
      if (roles.includes('ADMIN') || roles.includes('SUPER_ADMIN')) {
        await client.join('role:ADMIN');
      }
      for (const shop of user.ownedShops) {
        await client.join(`shop:${shop.id}`);
      }
      for (const m of user.shopMemberships) {
        await client.join(`shop:${m.shopId}`);
      }
    } catch {
      this.logger.debug(`Unauthenticated socket fallback for ${client.id}`);
      client.data.authenticated = false;
    }
  }

  handleDisconnect(_client: Socket): void {
    // Socket.IO cleans up room memberships automatically on disconnect
  }

  @SubscribeMessage('heartbeat')
  handleHeartbeat(@ConnectedSocket() client: Socket, @MessageBody() body?: { ts?: number }) {
    return {
      serverTime: new Date().toISOString(),
      echoTs: body?.ts ?? null,
      socketId: client.id,
    };
  }
}

@Global()
@Module({
  providers: [RealtimeService, RealtimeGateway],
  exports: [RealtimeService],
})
export class RealtimeModule {}
