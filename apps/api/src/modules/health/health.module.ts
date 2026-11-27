import { Controller, Get, Module } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RedisService } from '../../common/redis/redis.service';
import { Public } from '../../common/decorators/auth.decorators';

@ApiTags('Health & Monitoring')
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  @Public()
  @Get()
  async check() {
    const [db, redis] = await Promise.all([
      this.prisma.healthCheck(),
      this.redis.healthCheck(),
    ]);
    return {
      status: db ? 'ok' : 'degraded',
      brand: 'VK Shop',
      version: '1.0.0',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.round(process.uptime()),
      dependencies: {
        postgresql: db ? 'up' : 'down',
        redis,
      },
    };
  }
}

@Module({
  controllers: [HealthController],
})
export class HealthModule {}
