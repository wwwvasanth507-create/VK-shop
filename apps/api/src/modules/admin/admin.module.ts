import {
  Body,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString } from 'class-validator';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RedisService } from '../../common/redis/redis.service';
import { AuditService } from '../audit/audit.module';
import { NotificationsService } from '../notifications/notifications.module';
import { RealtimeService } from '../realtime/realtime.module';
import { StorageService } from '../storage/storage.service';
import { StorageModule } from '../storage/storage.module';
import {
  AuthenticatedPrincipal,
  CurrentUser,
  RequirePermissions,
  Roles,
} from '../../common/decorators/auth.decorators';
import { SellerTenantGuard } from '../../common/guards/auth.guards';
import { RealtimeEventType, ShopStatus, UserRole, UserStatus } from '@vkshop/types';
import { Prisma } from '@prisma/client';

class UpdateShopStatusDto {
  @IsIn(Object.values(ShopStatus))
  status!: ShopStatus;

  @IsOptional()
  @IsString()
  reason?: string;
}

class UpdateUserStatusDto {
  @IsIn(Object.values(UserStatus))
  status!: UserStatus;
}

class CreateCategoryDto {
  @IsString()
  slug!: string;

  @IsString()
  nameEn!: string;

  @IsString()
  nameTa!: string;

  @IsOptional()
  @IsInt()
  sortOrder?: number;
}

class CreateCouponDto {
  @IsString()
  code!: string;

  @IsIn(['PERCENT', 'FLAT'])
  type!: 'PERCENT' | 'FLAT';

  @IsInt()
  value!: number;

  @IsOptional()
  @IsInt()
  maxDiscountPaise?: number;

  @IsOptional()
  @IsInt()
  minOrderPaise?: number;

  @IsOptional()
  @IsInt()
  usageLimit?: number;

  @IsString()
  startsAt!: string;

  @IsString()
  endsAt!: string;
}

class CreateBannerDto {
  @IsString()
  titleEn!: string;

  @IsString()
  titleTa!: string;

  @IsString()
  imageUrl!: string;

  @IsOptional()
  @IsString()
  linkUrl?: string;

  @IsOptional()
  @IsInt()
  sortOrder?: number;
}

class CreateSupportTicketDto {
  @IsString()
  subject!: string;

  @IsString()
  description!: string;

  @IsOptional()
  @IsString()
  orderId?: string;
}

class UpdateSystemSettingDto {
  @IsString()
  key!: string;

  valueJson!: Record<string, unknown>;

  @IsOptional()
  @IsBoolean()
  isPublic?: boolean;
}

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly auditService: AuditService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeService,
    private readonly storageService: StorageService,
  ) {}

  async getDashboardMetrics() {
    const [
      totalUsers,
      totalShops,
      pendingShops,
      totalProducts,
      totalOrders,
      pendingOrders,
      revenueAgg,
      refundAgg,
      buckets,
      failedUploads,
      dbOk,
      redisHealth,
    ] = await Promise.all([
      this.prisma.user.count({ where: { deletedAt: null } }),
      this.prisma.shop.count({ where: { deletedAt: null } }),
      this.prisma.shop.count({ where: { status: 'PENDING', deletedAt: null } }),
      this.prisma.product.count({ where: { deletedAt: null } }),
      this.prisma.order.count(),
      this.prisma.sellerOrder.count({ where: { status: { in: ['NEW', 'CONFIRMED', 'PROCESSING'] } } }),
      this.prisma.payment.aggregate({ where: { status: 'CAPTURED' }, _sum: { amountPaise: true } }),
      this.prisma.refund.aggregate({ where: { status: 'PROCESSED' }, _sum: { amountPaise: true } }),
      this.storageService.listBuckets(),
      this.prisma.storageUpload.count({ where: { status: 'FAILED' } }),
      this.prisma.healthCheck(),
      this.redis.healthCheck(),
    ]);

    return {
      kpis: {
        totalUsers,
        totalShops,
        pendingShops,
        totalProducts,
        totalOrders,
        pendingOrders,
        totalRevenuePaise: revenueAgg._sum.amountPaise ?? 0,
        totalRefundsPaise: refundAgg._sum.amountPaise ?? 0,
        failedUploads,
      },
      storage: {
        bucketCount: buckets.length,
        healthyBuckets: buckets.filter((b) => b.health === 'HEALTHY').length,
        buckets,
      },
      systemHealth: {
        api: 'UP',
        database: dbOk ? 'UP' : 'DOWN',
        redis: redisHealth,
      },
    };
  }

  async listShops() {
    return this.prisma.shop.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: 'desc' },
      include: {
        owner: { select: { id: true, email: true, fullName: true } },
        storageAssignments: { where: { isActive: true }, include: { bucket: { select: { id: true, bucketName: true } } } },
        _count: { select: { products: true, sellerOrders: true } },
      },
    });
  }

  async updateShopStatus(actorId: string, shopId: string, dto: UpdateShopStatusDto) {
    const shop = await this.prisma.shop.findUnique({ where: { id: shopId } });
    if (!shop) throw new NotFoundException('Shop not found');

    const updated = await this.prisma.shop.update({
      where: { id: shopId },
      data: { status: dto.status },
    });

    let storageAllocation = null;
    if (dto.status === ShopStatus.APPROVED) {
      storageAllocation = await this.storageService.assignBucketForSeller(shopId, undefined, actorId);
    }

    await this.auditService.log({
      actorId,
      action: `ADMIN_SHOP_${dto.status}`,
      entityType: 'shop',
      entityId: shopId,
      shopId,
      details: { reason: dto.reason, storageAllocation },
    });

    await this.realtime.publishEvent({
      type: RealtimeEventType.SHOP_STATUS_UPDATED,
      aggregateType: 'shop',
      aggregateId: shopId,
      tenantShopId: shopId,
      targetUserId: shop.ownerId,
      payload: { shopId, status: dto.status, storageAllocation },
    });

    await this.notifications.notifyUser({
      userId: shop.ownerId,
      eventType: `SHOP_${dto.status}`,
      titleEn: `Shop ${shop.name} is now ${dto.status}`,
      titleTa: `${shop.name} கடை நிலை: ${dto.status}`,
      bodyEn:
        dto.status === ShopStatus.APPROVED
          ? 'Your seller shop has been approved and storage is allocated.'
          : `Shop status updated to ${dto.status}.`,
      bodyTa: `உங்கள் கடை நிலை ${dto.status} என மாற்றப்பட்டுள்ளது.`,
    });

    return { shop: updated, storageAllocation };
  }

  async listUsers() {
    return this.prisma.user.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        status: true,
        emailVerified: true,
        mfaEnabled: true,
        createdAt: true,
        userRoles: { include: { role: { select: { code: true } } } },
      },
    });
  }

  async updateUserStatus(actorId: string, userId: string, dto: UpdateUserStatusDto) {
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { status: dto.status },
      select: { id: true, email: true, status: true },
    });
    if (dto.status !== UserStatus.ACTIVE) {
      await this.prisma.userSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    await this.auditService.log({
      actorId,
      action: `ADMIN_USER_STATUS_${dto.status}`,
      entityType: 'user',
      entityId: userId,
    });
    return updated;
  }

  async createCategory(actorId: string, dto: CreateCategoryDto) {
    const cat = await this.prisma.category.create({ data: dto });
    await this.redis.del('catalog:home:v1');
    await this.auditService.log({
      actorId,
      action: 'ADMIN_CATEGORY_CREATED',
      entityType: 'category',
      entityId: cat.id,
    });
    return cat;
  }

  async createCoupon(actorId: string, dto: CreateCouponDto) {
    const coupon = await this.prisma.coupon.create({
      data: {
        code: dto.code.toUpperCase().trim(),
        type: dto.type,
        value: dto.value,
        maxDiscountPaise: dto.maxDiscountPaise,
        minOrderPaise: dto.minOrderPaise,
        usageLimit: dto.usageLimit,
        startsAt: new Date(dto.startsAt),
        endsAt: new Date(dto.endsAt),
      },
    });
    await this.auditService.log({
      actorId,
      action: 'ADMIN_COUPON_CREATED',
      entityType: 'coupon',
      entityId: coupon.id,
    });
    return coupon;
  }

  async createBanner(actorId: string, dto: CreateBannerDto) {
    const banner = await this.prisma.banner.create({ data: dto });
    await this.redis.del('catalog:home:v1');
    await this.auditService.log({
      actorId,
      action: 'ADMIN_BANNER_CREATED',
      entityType: 'banner',
      entityId: banner.id,
    });
    return banner;
  }

  async listAuditLogs() {
    return this.prisma.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { actor: { select: { email: true, fullName: true } } },
    });
  }

  async upsertSetting(actorId: string, dto: UpdateSystemSettingDto) {
    const setting = await this.prisma.systemSetting.upsert({
      where: { key: dto.key },
      update: {
        valueJson: dto.valueJson as Prisma.InputJsonValue,
        isPublic: dto.isPublic ?? false,
        updatedBy: actorId,
      },
      create: {
        key: dto.key,
        valueJson: dto.valueJson as Prisma.InputJsonValue,
        isPublic: dto.isPublic ?? false,
        updatedBy: actorId,
      },
    });
    await this.realtime.publishEvent({
      type: RealtimeEventType.SYSTEM_CONFIG_UPDATED,
      aggregateType: 'system_setting',
      aggregateId: dto.key,
      payload: setting,
    });
    return setting;
  }

  // ---- SELLER ANALYTICS & SHOP PROFILE ----

  async getSellerDashboard(shopId: string) {
    const [shop, productCount, orderStats, lowStockCount, storage] = await Promise.all([
      this.prisma.shop.findUniqueOrThrow({ where: { id: shopId } }),
      this.prisma.product.count({ where: { shopId, deletedAt: null } }),
      this.prisma.sellerOrder.aggregate({
        where: { shopId, status: { not: 'CANCELLED' } },
        _sum: { sellerPayoutPaise: true, subtotalPaise: true },
        _count: true,
      }),
      this.prisma.inventory.count({
        where: { shopId, stockOnHand: { lte: 5 } },
      }),
      this.storageService.getSellerStorageStatus(shopId),
    ]);

    return {
      shop,
      metrics: {
        productCount,
        totalOrders: orderStats._count,
        grossSalesPaise: orderStats._sum.subtotalPaise ?? 0,
        netPayoutPaise: orderStats._sum.sellerPayoutPaise ?? 0,
        lowStockCount,
      },
      storage,
    };
  }

  // ---- SUPPORT TICKETS ----

  async createTicket(userId: string, dto: CreateSupportTicketDto) {
    return this.prisma.supportTicket.create({
      data: {
        ticketNumber: `TKT-${Date.now().toString(36).toUpperCase()}`,
        userId,
        orderId: dto.orderId,
        subject: dto.subject,
        description: dto.description,
      },
    });
  }

  async listTickets(isAdmin: boolean, userId: string) {
    return this.prisma.supportTicket.findMany({
      where: isAdmin ? {} : { userId },
      orderBy: { createdAt: 'desc' },
    });
  }
}

@ApiTags('Admin & Seller Control')
@ApiBearerAuth()
@Controller()
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Get('admin/dashboard')
  dashboard() {
    return this.adminService.getDashboardMetrics();
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Get('admin/shops')
  listShops() {
    return this.adminService.listShops();
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @RequirePermissions('sellers:approve')
  @Patch('admin/shops/:id/status')
  updateShopStatus(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('id') id: string,
    @Body() dto: UpdateShopStatusDto,
  ) {
    return this.adminService.updateShopStatus(user.userId, id, dto);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Get('admin/users')
  listUsers() {
    return this.adminService.listUsers();
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @RequirePermissions('users:manage')
  @Patch('admin/users/:id/status')
  updateUserStatus(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('id') id: string,
    @Body() dto: UpdateUserStatusDto,
  ) {
    return this.adminService.updateUserStatus(user.userId, id, dto);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Post('admin/categories')
  createCategory(@CurrentUser() user: AuthenticatedPrincipal, @Body() dto: CreateCategoryDto) {
    return this.adminService.createCategory(user.userId, dto);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Post('admin/coupons')
  createCoupon(@CurrentUser() user: AuthenticatedPrincipal, @Body() dto: CreateCouponDto) {
    return this.adminService.createCoupon(user.userId, dto);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Post('admin/banners')
  createBanner(@CurrentUser() user: AuthenticatedPrincipal, @Body() dto: CreateBannerDto) {
    return this.adminService.createBanner(user.userId, dto);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Get('admin/audit-logs')
  auditLogs() {
    return this.adminService.listAuditLogs();
  }

  @Roles(UserRole.SUPER_ADMIN)
  @Post('admin/settings')
  upsertSetting(@CurrentUser() user: AuthenticatedPrincipal, @Body() dto: UpdateSystemSettingDto) {
    return this.adminService.upsertSetting(user.userId, dto);
  }

  @UseGuards(SellerTenantGuard)
  @Roles(UserRole.SELLER)
  @Get('seller/dashboard')
  sellerDashboard(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.adminService.getSellerDashboard(user.shopId!);
  }

  @Post('support/tickets')
  createTicket(@CurrentUser() user: AuthenticatedPrincipal, @Body() dto: CreateSupportTicketDto) {
    return this.adminService.createTicket(user.userId, dto);
  }

  @Get('support/tickets')
  listTickets(@CurrentUser() user: AuthenticatedPrincipal) {
    const isAdmin =
      user.roles.includes(UserRole.SUPER_ADMIN) ||
      user.roles.includes(UserRole.ADMIN) ||
      user.roles.includes(UserRole.SUPPORT);
    return this.adminService.listTickets(isAdmin, user.userId);
  }
}

@Module({
  imports: [StorageModule],
  controllers: [AdminController],
  providers: [AdminService],
  exports: [AdminService],
})
export class AdminModule {}
