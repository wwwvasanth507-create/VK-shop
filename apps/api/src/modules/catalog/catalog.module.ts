import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import * as crypto from 'node:crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RedisService } from '../../common/redis/redis.service';
import { RealtimeService } from '../realtime/realtime.module';
import { NotificationsService } from '../notifications/notifications.module';
import {
  AuthenticatedPrincipal,
  CurrentUser,
  Public,
  Roles,
} from '../../common/decorators/auth.decorators';
import { SellerTenantGuard } from '../../common/guards/auth.guards';
import { RealtimeEventType, UserRole } from '@vkshop/types';
import { sanitizeSlug } from '@vkshop/shared';

class CreateVariantDto {
  @IsString()
  sku!: string;

  @IsOptional()
  @IsString()
  barcode?: string;

  @IsString()
  title!: string;

  @IsOptional()
  @IsString()
  size?: string;

  @IsOptional()
  @IsString()
  color?: string;

  @IsInt()
  @Min(100)
  pricePaise!: number;

  @IsInt()
  @Min(100)
  mrpPaise!: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  discountPaise?: number;

  @IsInt()
  @Min(0)
  initialStock!: number;
}

class CreateProductDto {
  @IsString()
  categoryId!: string;

  @IsOptional()
  @IsString()
  brandId?: string;

  @IsString()
  titleEn!: string;

  @IsOptional()
  @IsString()
  titleTa?: string;

  @IsString()
  descriptionEn!: string;

  @IsOptional()
  @IsString()
  descriptionTa?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(5000)
  taxRateBps?: number;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateVariantDto)
  variants!: CreateVariantDto[];

  @IsOptional()
  @IsArray()
  images?: Array<{ objectKey: string; url: string; thumbnailUrl?: string; isPrimary?: boolean }>;
}

class UpdateProductDto {
  @IsOptional()
  @IsString()
  titleEn?: string;

  @IsOptional()
  @IsString()
  titleTa?: string;

  @IsOptional()
  @IsString()
  descriptionEn?: string;

  @IsOptional()
  @IsString()
  descriptionTa?: string;

  @IsOptional()
  @IsString()
  status?: 'DRAFT' | 'PUBLISHED' | 'SUSPENDED';

  @IsOptional()
  @IsBoolean()
  isFeatured?: boolean;
}

class UpdateVariantPriceDto {
  @IsInt()
  @Min(100)
  pricePaise!: number;

  @IsOptional()
  @IsInt()
  @Min(100)
  mrpPaise?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  discountPaise?: number;
}

class AdjustInventoryDto {
  @IsInt()
  delta!: number;

  @IsString()
  reason!: string;
}

class CreateReviewDto {
  @IsInt()
  @Min(1)
  @Max(5)
  rating!: number;

  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsString()
  comment?: string;
}

@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly realtime: RealtimeService,
    private readonly notifications: NotificationsService,
  ) {}

  async getHomeFeed() {
    const cacheKey = 'catalog:home:v1';
    const cached = await this.redis.get(cacheKey);
    if (cached) {
      return JSON.parse(cached);
    }

    const [categories, banners, featuredProducts, trendingProducts, newArrivals, popularShops] =
      await Promise.all([
        this.prisma.category.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } }),
        this.prisma.banner.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } }),
        this.prisma.product.findMany({
          where: { status: 'PUBLISHED', deletedAt: null, isFeatured: true, shop: { status: 'APPROVED' } },
          include: {
            variants: { where: { isActive: true }, include: { inventory: true }, take: 3 },
            images: { orderBy: { sortOrder: 'asc' }, take: 2 },
            shop: { select: { id: true, name: true, slug: true } },
          },
          take: 12,
        }),
        this.prisma.product.findMany({
          where: { status: 'PUBLISHED', deletedAt: null, isTrending: true, shop: { status: 'APPROVED' } },
          include: {
            variants: { where: { isActive: true }, include: { inventory: true }, take: 3 },
            images: { orderBy: { sortOrder: 'asc' }, take: 2 },
            shop: { select: { id: true, name: true, slug: true } },
          },
          take: 12,
        }),
        this.prisma.product.findMany({
          where: { status: 'PUBLISHED', deletedAt: null, shop: { status: 'APPROVED' } },
          orderBy: { createdAt: 'desc' },
          include: {
            variants: { where: { isActive: true }, include: { inventory: true }, take: 3 },
            images: { orderBy: { sortOrder: 'asc' }, take: 2 },
            shop: { select: { id: true, name: true, slug: true } },
          },
          take: 12,
        }),
        this.prisma.shop.findMany({
          where: { status: 'APPROVED', deletedAt: null },
          orderBy: { ratingAvg: 'desc' },
          select: { id: true, name: true, nameTa: true, slug: true, ratingAvg: true, logoObjectKey: true },
          take: 8,
        }),
      ]);

    const feed = { categories, banners, featuredProducts, trendingProducts, newArrivals, popularShops };
    await this.redis.set(cacheKey, JSON.stringify(feed), 30);
    return feed;
  }

  async searchProducts(params: {
    q?: string;
    categorySlug?: string;
    brandSlug?: string;
    shopId?: string;
    minPricePaise?: number;
    maxPricePaise?: number;
    inStock?: boolean;
    sort?: 'newest' | 'price_asc' | 'price_desc' | 'rating';
    cursor?: string;
    limit?: number;
  }) {
    const limit = Math.min(50, Math.max(1, params.limit ?? 20));
    const where: Record<string, unknown> = {
      status: 'PUBLISHED',
      deletedAt: null,
      shop: { status: 'APPROVED', deletedAt: null },
    };

    if (params.q) {
      where.OR = [
        { titleEn: { contains: params.q, mode: 'insensitive' } },
        { titleTa: { contains: params.q, mode: 'insensitive' } },
        { descriptionEn: { contains: params.q, mode: 'insensitive' } },
      ];
    }
    if (params.categorySlug) {
      where.category = { slug: params.categorySlug };
    }
    if (params.brandSlug) {
      where.brand = { slug: params.brandSlug };
    }
    if (params.shopId) {
      where.shopId = params.shopId;
    }

    const items = await this.prisma.product.findMany({
      where,
      take: limit + 1,
      ...(params.cursor ? { cursor: { id: params.cursor }, skip: 1 } : {}),
      orderBy:
        params.sort === 'rating'
          ? { ratingAvg: 'desc' }
          : { createdAt: 'desc' },
      include: {
        category: { select: { id: true, slug: true, nameEn: true, nameTa: true } },
        brand: { select: { id: true, slug: true, name: true } },
        shop: { select: { id: true, name: true, slug: true, ratingAvg: true } },
        variants: {
          where: {
            isActive: true,
            ...(params.minPricePaise !== undefined ? { pricePaise: { gte: params.minPricePaise } } : {}),
            ...(params.maxPricePaise !== undefined ? { pricePaise: { lte: params.maxPricePaise } } : {}),
            ...(params.inStock ? { inventory: { stockOnHand: { gt: 0 } } } : {}),
          },
          include: { inventory: true },
        },
        images: { orderBy: { sortOrder: 'asc' } },
      },
    });

    const hasMore = items.length > limit;
    const sliced = hasMore ? items.slice(0, limit) : items;
    const nextCursor = hasMore ? sliced[sliced.length - 1]?.id ?? null : null;

    if (params.sort === 'price_asc') {
      sliced.sort((a, b) => (a.variants[0]?.pricePaise ?? 0) - (b.variants[0]?.pricePaise ?? 0));
    } else if (params.sort === 'price_desc') {
      sliced.sort((a, b) => (b.variants[0]?.pricePaise ?? 0) - (a.variants[0]?.pricePaise ?? 0));
    }

    return { items: sliced, nextCursor };
  }

  async autocomplete(q: string) {
    if (!q || q.trim().length < 2) return [];
    const products = await this.prisma.product.findMany({
      where: {
        status: 'PUBLISHED',
        deletedAt: null,
        OR: [
          { titleEn: { contains: q.trim(), mode: 'insensitive' } },
          { titleTa: { contains: q.trim(), mode: 'insensitive' } },
        ],
      },
      select: { id: true, slug: true, titleEn: true, titleTa: true },
      take: 8,
    });
    return products;
  }

  async getProductBySlug(slug: string) {
    const product = await this.prisma.product.findFirst({
      where: { slug, deletedAt: null },
      include: {
        shop: { select: { id: true, name: true, nameTa: true, slug: true, ratingAvg: true, status: true } },
        category: true,
        brand: true,
        variants: { where: { isActive: true }, include: { inventory: true } },
        images: { orderBy: { sortOrder: 'asc' } },
        videos: true,
        reviews: {
          where: { isVisible: true },
          include: { user: { select: { fullName: true } } },
          orderBy: { createdAt: 'desc' },
          take: 20,
        },
      },
    });
    if (!product) throw new NotFoundException('Product not found');

    const related = await this.prisma.product.findMany({
      where: {
        categoryId: product.categoryId,
        id: { not: product.id },
        status: 'PUBLISHED',
        deletedAt: null,
      },
      include: {
        variants: { where: { isActive: true }, take: 1 },
        images: { orderBy: { sortOrder: 'asc' }, take: 1 },
      },
      take: 6,
    });

    return { product, related };
  }

  async createReview(userId: string, productId: string, dto: CreateReviewDto) {
    const review = await this.prisma.review.upsert({
      where: { productId_userId: { productId, userId } },
      update: { rating: dto.rating, title: dto.title, comment: dto.comment },
      create: { productId, userId, rating: dto.rating, title: dto.title, comment: dto.comment },
    });

    const agg = await this.prisma.review.aggregate({
      where: { productId, isVisible: true },
      _avg: { rating: true },
      _count: true,
    });
    await this.prisma.product.update({
      where: { id: productId },
      data: { ratingAvg: agg._avg.rating ?? 0, ratingCount: agg._count },
    });
    return review;
  }

  // ---- SELLER ISOLATED PRODUCT & INVENTORY OPERATIONS ----

  async listSellerProducts(shopId: string) {
    return this.prisma.product.findMany({
      where: { shopId, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      include: {
        category: true,
        variants: { include: { inventory: true } },
        images: { orderBy: { sortOrder: 'asc' } },
      },
    });
  }

  async createSellerProduct(shopId: string, dto: CreateProductDto) {
    const shop = await this.prisma.shop.findUniqueOrThrow({ where: { id: shopId } });
    if (shop.status !== 'APPROVED') {
      throw new BadRequestException('Shop must be approved by Admin before publishing products');
    }
    if (!dto.variants?.length) {
      throw new BadRequestException('At least one product variant is required');
    }

    const slug = `${sanitizeSlug(dto.titleEn) || 'product'}-${crypto.randomBytes(3).toString('hex')}`;

    const product = await this.prisma.$transaction(async (tx) => {
      const created = await tx.product.create({
        data: {
          shopId,
          categoryId: dto.categoryId,
          brandId: dto.brandId,
          slug,
          titleEn: dto.titleEn.trim(),
          titleTa: dto.titleTa?.trim(),
          descriptionEn: dto.descriptionEn.trim(),
          descriptionTa: dto.descriptionTa?.trim(),
          taxRateBps: dto.taxRateBps ?? 1800,
          status: 'PUBLISHED',
          images: dto.images?.length
            ? {
                create: dto.images.map((img, idx) => ({
                  objectKey: img.objectKey,
                  url: img.url,
                  thumbnailUrl: img.thumbnailUrl,
                  isPrimary: img.isPrimary ?? idx === 0,
                  sortOrder: idx,
                })),
              }
            : undefined,
        },
      });

      for (let i = 0; i < dto.variants.length; i++) {
        const v = dto.variants[i];
        const variant = await tx.productVariant.create({
          data: {
            productId: created.id,
            sku: v.sku.trim(),
            barcode: v.barcode?.trim(),
            title: v.title.trim(),
            size: v.size?.trim(),
            color: v.color?.trim(),
            pricePaise: v.pricePaise,
            mrpPaise: v.mrpPaise,
            discountPaise: v.discountPaise ?? 0,
            isDefault: i === 0,
          },
        });
        const inv = await tx.inventory.create({
          data: {
            variantId: variant.id,
            shopId,
            stockOnHand: v.initialStock,
            stockReserved: 0,
          },
        });
        await tx.inventoryMovement.create({
          data: {
            inventoryId: inv.id,
            shopId,
            delta: v.initialStock,
            reason: 'INITIAL_STOCK',
          },
        });
      }

      return tx.product.findUniqueOrThrow({
        where: { id: created.id },
        include: { variants: { include: { inventory: true } }, images: true },
      });
    });

    await this.redis.del('catalog:home:v1');
    await this.realtime.publishEvent({
      type: RealtimeEventType.PRODUCT_CREATED,
      aggregateType: 'product',
      aggregateId: product.id,
      tenantShopId: shopId,
      payload: product,
    });

    return product;
  }

  async updateSellerProduct(shopId: string, productId: string, dto: UpdateProductDto) {
    const existing = await this.prisma.product.findFirst({
      where: { id: productId, shopId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Product not found in your shop');

    const updated = await this.prisma.product.update({
      where: { id: productId },
      data: {
        ...(dto.titleEn !== undefined ? { titleEn: dto.titleEn } : {}),
        ...(dto.titleTa !== undefined ? { titleTa: dto.titleTa } : {}),
        ...(dto.descriptionEn !== undefined ? { descriptionEn: dto.descriptionEn } : {}),
        ...(dto.descriptionTa !== undefined ? { descriptionTa: dto.descriptionTa } : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        ...(dto.isFeatured !== undefined ? { isFeatured: dto.isFeatured } : {}),
      },
      include: { variants: { include: { inventory: true } }, images: true },
    });

    await this.redis.del('catalog:home:v1');
    await this.realtime.publishEvent({
      type: RealtimeEventType.PRODUCT_UPDATED,
      aggregateType: 'product',
      aggregateId: updated.id,
      tenantShopId: shopId,
      payload: updated,
    });
    return updated;
  }

  async updateVariantPrice(shopId: string, variantId: string, dto: UpdateVariantPriceDto) {
    const variant = await this.prisma.productVariant.findUnique({
      where: { id: variantId },
      include: { product: true },
    });
    if (!variant || variant.product.shopId !== shopId) {
      throw new NotFoundException('Variant not found in your shop');
    }

    const updated = await this.prisma.productVariant.update({
      where: { id: variantId },
      data: {
        pricePaise: dto.pricePaise,
        ...(dto.mrpPaise !== undefined ? { mrpPaise: dto.mrpPaise } : {}),
        ...(dto.discountPaise !== undefined ? { discountPaise: dto.discountPaise } : {}),
      },
    });

    await this.redis.del('catalog:home:v1');
    await this.realtime.publishEvent({
      type: RealtimeEventType.PRODUCT_UPDATED,
      aggregateType: 'product_variant',
      aggregateId: updated.id,
      tenantShopId: shopId,
      payload: {
        productId: variant.productId,
        variantId: updated.id,
        pricePaise: updated.pricePaise,
        mrpPaise: updated.mrpPaise,
      },
    });

    return updated;
  }

  async adjustInventory(shopId: string, actorId: string, variantId: string, dto: AdjustInventoryDto) {
    const inv = await this.prisma.inventory.findUnique({
      where: { variantId },
      include: { variant: { include: { product: true } } },
    });
    if (!inv || inv.shopId !== shopId) {
      throw new NotFoundException('Inventory record not found in your shop');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const nextStock = inv.stockOnHand + dto.delta;
      if (nextStock < inv.stockReserved) {
        throw new BadRequestException('Stock on hand cannot fall below active reserved stock');
      }
      const row = await tx.inventory.update({
        where: { id: inv.id },
        data: { stockOnHand: nextStock },
      });
      await tx.inventoryMovement.create({
        data: {
          inventoryId: inv.id,
          shopId,
          delta: dto.delta,
          reason: dto.reason,
          actorId,
        },
      });
      return row;
    });

    await this.realtime.publishEvent({
      type: RealtimeEventType.INVENTORY_UPDATED,
      aggregateType: 'inventory',
      aggregateId: updated.id,
      tenantShopId: shopId,
      payload: {
        variantId,
        productId: inv.variant.productId,
        stockOnHand: updated.stockOnHand,
        stockReserved: updated.stockReserved,
        availableStock: updated.stockOnHand - updated.stockReserved,
      },
    });

    if (updated.stockOnHand - updated.stockReserved <= updated.lowStockThreshold) {
      const shop = await this.prisma.shop.findUniqueOrThrow({ where: { id: shopId } });
      await this.notifications.notifyUser({
        userId: shop.ownerId,
        eventType: 'LOW_STOCK',
        titleEn: `Low Stock Alert: ${inv.variant.sku}`,
        titleTa: `குறைந்த கையிருப்பு எச்சரிக்கை: ${inv.variant.sku}`,
        bodyEn: `Remaining available units: ${updated.stockOnHand - updated.stockReserved}`,
        bodyTa: `மீதமுள்ள இருப்பு: ${updated.stockOnHand - updated.stockReserved}`,
      });
    }

    return updated;
  }

  async deleteSellerProduct(shopId: string, productId: string) {
    const res = await this.prisma.product.updateMany({
      where: { id: productId, shopId, deletedAt: null },
      data: { deletedAt: new Date(), status: 'SUSPENDED' },
    });
    if (res.count === 0) throw new NotFoundException('Product not found in your shop');
    await this.redis.del('catalog:home:v1');
    await this.realtime.publishEvent({
      type: RealtimeEventType.PRODUCT_DELETED,
      aggregateType: 'product',
      aggregateId: productId,
      tenantShopId: shopId,
      payload: { productId },
    });
    return { deleted: true, productId };
  }
}

@ApiTags('Catalog & Seller Products')
@Controller()
export class CatalogController {
  constructor(private readonly catalogService: CatalogService) {}

  @Public()
  @Get('catalog/home')
  home() {
    return this.catalogService.getHomeFeed();
  }

  @Public()
  @Get('catalog/products')
  search(
    @Query('q') q?: string,
    @Query('category') categorySlug?: string,
    @Query('brand') brandSlug?: string,
    @Query('shopId') shopId?: string,
    @Query('minPricePaise') minPricePaise?: string,
    @Query('maxPricePaise') maxPricePaise?: string,
    @Query('inStock') inStock?: string,
    @Query('sort') sort?: 'newest' | 'price_asc' | 'price_desc' | 'rating',
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    return this.catalogService.searchProducts({
      q,
      categorySlug,
      brandSlug,
      shopId,
      minPricePaise: minPricePaise ? Number(minPricePaise) : undefined,
      maxPricePaise: maxPricePaise ? Number(maxPricePaise) : undefined,
      inStock: inStock === 'true',
      sort,
      cursor,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Public()
  @Get('catalog/autocomplete')
  autocomplete(@Query('q') q: string) {
    return this.catalogService.autocomplete(q);
  }

  @Public()
  @Get('catalog/products/:slug')
  productDetail(@Param('slug') slug: string) {
    return this.catalogService.getProductBySlug(slug);
  }

  @ApiBearerAuth()
  @Post('catalog/products/:id/reviews')
  createReview(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('id') productId: string,
    @Body() dto: CreateReviewDto,
  ) {
    return this.catalogService.createReview(user.userId, productId, dto);
  }

  // ---- SELLER TENANT-ISOLATED ENDPOINTS ----

  @ApiBearerAuth()
  @UseGuards(SellerTenantGuard)
  @Roles(UserRole.SELLER)
  @Get('seller/products')
  listSellerProducts(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.catalogService.listSellerProducts(user.shopId!);
  }

  @ApiBearerAuth()
  @UseGuards(SellerTenantGuard)
  @Roles(UserRole.SELLER)
  @Post('seller/products')
  createSellerProduct(@CurrentUser() user: AuthenticatedPrincipal, @Body() dto: CreateProductDto) {
    return this.catalogService.createSellerProduct(user.shopId!, dto);
  }

  @ApiBearerAuth()
  @UseGuards(SellerTenantGuard)
  @Roles(UserRole.SELLER)
  @Patch('seller/products/:id')
  updateSellerProduct(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('id') id: string,
    @Body() dto: UpdateProductDto,
  ) {
    return this.catalogService.updateSellerProduct(user.shopId!, id, dto);
  }

  @ApiBearerAuth()
  @UseGuards(SellerTenantGuard)
  @Roles(UserRole.SELLER)
  @Patch('seller/variants/:variantId/price')
  updateVariantPrice(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('variantId') variantId: string,
    @Body() dto: UpdateVariantPriceDto,
  ) {
    return this.catalogService.updateVariantPrice(user.shopId!, variantId, dto);
  }

  @ApiBearerAuth()
  @UseGuards(SellerTenantGuard)
  @Roles(UserRole.SELLER)
  @Post('seller/variants/:variantId/inventory')
  adjustInventory(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('variantId') variantId: string,
    @Body() dto: AdjustInventoryDto,
  ) {
    return this.catalogService.adjustInventory(user.shopId!, user.userId, variantId, dto);
  }

  @ApiBearerAuth()
  @UseGuards(SellerTenantGuard)
  @Roles(UserRole.SELLER)
  @Delete('seller/products/:id')
  deleteSellerProduct(@CurrentUser() user: AuthenticatedPrincipal, @Param('id') id: string) {
    return this.catalogService.deleteSellerProduct(user.shopId!, id);
  }
}

@Module({
  controllers: [CatalogController],
  providers: [CatalogService],
  exports: [CatalogService],
})
export class CatalogModule {}
