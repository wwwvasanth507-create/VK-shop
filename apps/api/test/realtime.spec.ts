import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { io as ioClient, Socket } from 'socket.io-client';
import { AppModule } from '../src/app.module';
import { R2_ADAPTER } from '../src/modules/storage/r2.adapter';
import { RealtimeService } from '../src/modules/realtime/realtime.module';
import { PrismaService } from '../src/common/prisma/prisma.service';
import { CryptoService } from '../src/common/crypto/crypto.service';
import { InMemoryR2Adapter } from './helpers/in-memory-r2.adapter';
import { getInitialMigrationPath, PGliteServerHandle, startPGliteServer } from './helpers/pglite-server';
import { RealtimeEventType, UserRole } from '@vkshop/types';

(BigInt.prototype as unknown as { toJSON: () => string }).toJSON = function () {
  return this.toString();
};

describe('VK Shop Realtime WebSocket & Outbox Sync', () => {
  jest.setTimeout(30000);
  let pg: PGliteServerHandle;
  let app: INestApplication;
  let realtimeService: RealtimeService;
  let port: number;

  beforeAll(async () => {
    pg = await startPGliteServer(getInitialMigrationPath());
    process.env.DATABASE_URL = pg.databaseUrl;
    process.env.USE_IN_MEMORY_REDIS = 'true';
    process.env.DISABLE_OUTBOX_POLLER = 'true';
    process.env.JWT_ACCESS_SECRET = 'test-ws-secret-64-chars-long-abcdefghijklmnopqrstuvwxyz1234';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(R2_ADAPTER)
      .useValue(new InMemoryR2Adapter())
      .compile();

    app = moduleRef.createNestApplication();
    await app.listen(0, '127.0.0.1');
    const addr = app.getHttpServer().address() as { port: number };
    port = addr.port;
    realtimeService = app.get(RealtimeService);

    const prisma = app.get(PrismaService);
    const cryptoService = app.get(CryptoService);
    const role = await prisma.role.create({ data: { code: UserRole.CUSTOMER, name: 'Customer' } });
    await prisma.user.create({
      data: {
        email: 'wsuser@vkshop.test',
        passwordHash: await cryptoService.hashPassword('WsPass!2026'),
        fullName: 'WS User',
        status: 'ACTIVE',
        userRoles: { create: { roleId: role.id } },
      },
    });
  });

  afterAll(async () => {
    if (app) await app.close();
    if (pg) await pg.close();
  });

  it('delivers versioned product.updated events and heartbeats to connected clients', async () => {
    const client: Socket = ioClient(`http://127.0.0.1:${port}/ws`, {
      transports: ['websocket'],
      forceNew: true,
    });

    try {
      await new Promise<void>((resolve, reject) => {
        client.on('connect', () => resolve());
        client.on('connect_error', reject);
      });

      const receivedPromise = new Promise<{ version: string; type: string; payload: { pricePaise: number } }>(
        (resolve) => {
          client.on('vkshop.event', (env) => resolve(env));
        },
      );

      // Small tick to ensure async handleConnection room join completed
      await new Promise((r) => setTimeout(r, 100));

      await realtimeService.publishEvent({
        type: RealtimeEventType.PRODUCT_UPDATED,
        aggregateType: 'product_variant',
        aggregateId: 'v-1',
        tenantShopId: '11111111-1111-4111-8111-111111111111',
        payload: { pricePaise: 99900 },
      });

      const received = await receivedPromise;
      expect(received.version).toBe('1.0');
      expect(received.type).toBe(RealtimeEventType.PRODUCT_UPDATED);
      expect(received.payload.pricePaise).toBe(99900);

      const ack = await new Promise<{ serverTime: string }>((resolve) => {
        client.emit('heartbeat', { ts: 12345 }, (res: { serverTime: string }) => resolve(res));
      });
      expect(ack.serverTime).toBeDefined();
    } finally {
      client.disconnect();
    }
  });
});
