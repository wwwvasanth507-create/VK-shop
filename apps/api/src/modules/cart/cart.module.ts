import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Injectable,
  Module,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, IsString, Min } from 'class-validator';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RealtimeService } from '../realtime/realtime.module';
import {
  AuthenticatedPrincipal,
  CurrentUser,
  OptionalAuth,
} from '../../common/decorators/auth.decorators';
import { RealtimeEventType } from '@vkshop/types';
import { calculateOrderPricing } from '@vkshop/shared';

class UpsertCartItemDto {
  @IsString()
  variantId!: string;

  @IsInt()
  @Min(1)
  quantity!: number;
}

class CreateAddressDto {
  @IsString()
  label!: string;

  @IsString()
  fullName!: string;

  @IsString()
  phone!: string;

  @IsString()
  addressLine1!: string;

  @IsOptional()
  @IsString()
  addressLine2?: string;

  @IsString()
  city!: string;

  @IsString()
  state!: string;

  @IsString()
  pincode!: string;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}

@Injectable()
export class CartService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
  ) {}

  private async resolveOrCreateCart(userId?: string, guestToken?: string) {
    if (userId) {
      let cart = await this.prisma.cart.findFirst({ where: { userId } });
      if (!cart) {
        cart = await this.prisma.cart.create({ data: { userId } });
      }
      if (guestToken) {
        await this.mergeGuestCartIntoUser(cart.id, guestToken);
      }
      return cart;
    }
    if (!guestToken) {
      throw new BadRequestException('Either authentication or x-guest-token header is required');
    }
    let cart = await this.prisma.cart.findUnique({ where: { guestToken } });
    if (!cart) {
      cart = await this.prisma.cart.create({ data: { guestToken } });
    }
    return cart;
  }

  private async mergeGuestCartIntoUser(userCartId: string, guestToken: string) {
    const guestCart = await this.prisma.cart.findUnique({
      where: { guestToken },
      include: { items: true },
    });
    if (!guestCart || guestCart.items.length === 0) return;

    for (const item of guestCart.items) {
      await this.prisma.cartItem.upsert({
        where: { cartId_variantId: { cartId: userCartId, variantId: item.variantId } },
        update: { quantity: { increment: item.quantity } },
        create: { cartId: userCartId, variantId: item.variantId, quantity: item.quantity },
      });
    }
    await this.prisma.cart.delete({ where: { id: guestCart.id } });
  }

  async getCart(userId?: string, guestToken?: string, couponCode?: string) {
    const cart = await this.resolveOrCreateCart(userId, guestToken);
    const items = await this.prisma.cartItem.findMany({
      where: { cartId: cart.id },
      include: {
        variant: {
          include: {
            inventory: true,
            product: {
              include: {
                shop: { select: { id: true, name: true, slug: true, status: true } },
                images: { orderBy: { sortOrder: 'asc' }, take: 1 },
              },
            },
          },
        },
      },
    });

    const lines = items.map((item) => ({
      unitPricePaise: item.variant.pricePaise,
      discountPaise: item.variant.discountPaise,
      quantity: item.quantity,
      taxRateBps: item.variant.product.taxRateBps,
    }));

    let couponInput = null;
    if (couponCode) {
      const now = new Date();
      const coupon = await this.prisma.coupon.findFirst({
        where: {
          code: couponCode.toUpperCase().trim(),
          isActive: true,
          startsAt: { lte: now },
          endsAt: { gte: now },
        },
      });
      if (coupon && (!coupon.usageLimit || coupon.usedCount < coupon.usageLimit)) {
        couponInput = {
          type: coupon.type as 'PERCENT' | 'FLAT',
          value: coupon.value,
          maxDiscountPaise: coupon.maxDiscountPaise,
          minOrderPaise: coupon.minOrderPaise,
        };
      }
    }

    const shippingPaise = lines.length > 0 ? 4900 : 0;
    const summary = calculateOrderPricing(lines, shippingPaise, couponInput);

    return { cartId: cart.id, items, summary };
  }

  async upsertItem(userId: string | undefined, guestToken: string | undefined, dto: UpsertCartItemDto) {
    const variant = await this.prisma.productVariant.findUnique({
      where: { id: dto.variantId },
      include: { inventory: true, product: { include: { shop: true } } },
    });
    if (!variant || !variant.isActive || variant.product.status !== 'PUBLISHED') {
      throw new BadRequestException('Product variant unavailable');
    }
    const available =
      (variant.inventory?.stockOnHand ?? 0) - (variant.inventory?.stockReserved ?? 0);
    if (available < dto.quantity) {
      throw new BadRequestException(`Insufficient stock. Available: ${Math.max(0, available)}`);
    }

    const cart = await this.resolveOrCreateCart(userId, guestToken);
    await this.prisma.cartItem.upsert({
      where: { cartId_variantId: { cartId: cart.id, variantId: dto.variantId } },
      update: { quantity: dto.quantity },
      create: { cartId: cart.id, variantId: dto.variantId, quantity: dto.quantity },
    });

    const updated = await this.getCart(userId, guestToken);
    if (userId) {
      await this.realtime.publishEvent({
        type: RealtimeEventType.CART_SYNCED,
        aggregateType: 'cart',
        aggregateId: cart.id,
        targetUserId: userId,
        payload: updated,
      });
    }
    return updated;
  }

  async removeItem(userId: string | undefined, guestToken: string | undefined, variantId: string) {
    const cart = await this.resolveOrCreateCart(userId, guestToken);
    await this.prisma.cartItem.deleteMany({
      where: { cartId: cart.id, variantId },
    });
    return this.getCart(userId, guestToken);
  }

  async getWishlist(userId: string) {
    let wl = await this.prisma.wishlist.findUnique({
      where: { userId },
      include: {
        items: {
          include: {
            product: {
              include: {
                variants: { where: { isActive: true }, take: 1 },
                images: { orderBy: { sortOrder: 'asc' }, take: 1 },
              },
            },
          },
        },
      },
    });
    if (!wl) {
      wl = await this.prisma.wishlist.create({
        data: { userId },
        include: { items: { include: { product: { include: { variants: true, images: true } } } } },
      });
    }
    return wl;
  }

  async toggleWishlist(userId: string, productId: string) {
    const wl = await this.getWishlist(userId);
    const existing = await this.prisma.wishlistItem.findUnique({
      where: { wishlistId_productId: { wishlistId: wl.id, productId } },
    });
    if (existing) {
      await this.prisma.wishlistItem.delete({ where: { id: existing.id } });
      return { saved: false, productId };
    }
    await this.prisma.wishlistItem.create({ data: { wishlistId: wl.id, productId } });
    return { saved: true, productId };
  }

  async listAddresses(userId: string) {
    return this.prisma.address.findMany({
      where: { userId },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async createAddress(userId: string, dto: CreateAddressDto) {
    if (dto.isDefault) {
      await this.prisma.address.updateMany({ where: { userId }, data: { isDefault: false } });
    }
    return this.prisma.address.create({
      data: { userId, ...dto },
    });
  }

  async deleteAddress(userId: string, id: string) {
    await this.prisma.address.deleteMany({ where: { id, userId } });
    return { deleted: true };
  }
}

@ApiTags('Cart, Wishlist & Addresses')
@Controller()
export class CartController {
  constructor(private readonly cartService: CartService) {}

  @OptionalAuth()
  @Get('cart')
  getCart(
    @CurrentUser() user: AuthenticatedPrincipal | undefined,
    @Headers('x-guest-token') guestToken?: string,
    @Query('couponCode') couponCode?: string,
  ) {
    return this.cartService.getCart(user?.userId, guestToken, couponCode);
  }

  @OptionalAuth()
  @Post('cart/items')
  upsertItem(
    @CurrentUser() user: AuthenticatedPrincipal | undefined,
    @Headers('x-guest-token') guestToken: string | undefined,
    @Body() dto: UpsertCartItemDto,
  ) {
    return this.cartService.upsertItem(user?.userId, guestToken, dto);
  }

  @OptionalAuth()
  @Delete('cart/items/:variantId')
  removeItem(
    @CurrentUser() user: AuthenticatedPrincipal | undefined,
    @Headers('x-guest-token') guestToken: string | undefined,
    @Param('variantId') variantId: string,
  ) {
    return this.cartService.removeItem(user?.userId, guestToken, variantId);
  }

  @ApiBearerAuth()
  @Get('wishlist')
  getWishlist(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.cartService.getWishlist(user.userId);
  }

  @ApiBearerAuth()
  @Post('wishlist/:productId')
  toggleWishlist(@CurrentUser() user: AuthenticatedPrincipal, @Param('productId') productId: string) {
    return this.cartService.toggleWishlist(user.userId, productId);
  }

  @ApiBearerAuth()
  @Get('addresses')
  listAddresses(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.cartService.listAddresses(user.userId);
  }

  @ApiBearerAuth()
  @Post('addresses')
  createAddress(@CurrentUser() user: AuthenticatedPrincipal, @Body() dto: CreateAddressDto) {
    return this.cartService.createAddress(user.userId, dto);
  }

  @ApiBearerAuth()
  @Patch('addresses/:id/delete')
  @Delete('addresses/:id')
  deleteAddress(@CurrentUser() user: AuthenticatedPrincipal, @Param('id') id: string) {
    return this.cartService.deleteAddress(user.userId, id);
  }
}

@Module({
  controllers: [CartController],
  providers: [CartService],
  exports: [CartService],
})
export class CartModule {}
