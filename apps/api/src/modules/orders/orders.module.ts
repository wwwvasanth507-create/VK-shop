import {
  BadRequestException,
  Body,
  ConflictException,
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
import { IsIn, IsOptional, IsString } from 'class-validator';
import * as crypto from 'node:crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RealtimeService } from '../realtime/realtime.module';
import { NotificationsService } from '../notifications/notifications.module';
import { AuthenticatedPrincipal, CurrentUser, Roles } from '../../common/decorators/auth.decorators';
import { SellerTenantGuard } from '../../common/guards/auth.guards';
import { RealtimeEventType, SellerOrderStatus, UserRole } from '@vkshop/types';
import { calculateOrderPricing } from '@vkshop/shared';
import { Prisma } from '@prisma/client';

class CreateOrderDto {
  @IsString()
  addressId!: string;

  @IsString()
  idempotencyKey!: string;

  @IsOptional()
  @IsString()
  couponCode?: string;

  @IsOptional()
  @IsIn(['STANDARD', 'EXPRESS'])
  deliveryMethod?: string;
}

class UpdateSellerOrderStatusDto {
  @IsIn(Object.values(SellerOrderStatus))
  status!: SellerOrderStatus;

  @IsOptional()
  @IsString()
  carrier?: string;

  @IsOptional()
  @IsString()
  trackingNumber?: string;

  @IsOptional()
  @IsString()
  reason?: string;
}

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
    private readonly notifications: NotificationsService,
  ) {}

  async createOrderFromCart(customerId: string, dto: CreateOrderDto) {
    const existing = await this.prisma.order.findUnique({
      where: { idempotencyKey: dto.idempotencyKey },
      include: { sellerOrders: { include: { items: true } } },
    });
    if (existing) {
      if (existing.customerId !== customerId) {
        throw new ConflictException('Idempotency key belongs to another user');
      }
      return existing;
    }

    const address = await this.prisma.address.findFirst({
      where: { id: dto.addressId, userId: customerId },
    });
    if (!address) {
      throw new NotFoundException('Delivery address not found');
    }

    const createdOrder = await this.prisma.$transaction(async (tx) => {
      const cart = await tx.cart.findFirst({
        where: { userId: customerId },
        include: {
          items: {
            include: {
              variant: {
                include: {
                  product: { include: { shop: true } },
                },
              },
            },
          },
        },
      });
      if (!cart || cart.items.length === 0) {
        throw new BadRequestException('Cart is empty');
      }

      // Lock inventory rows in deterministic order to prevent deadlocks & overselling
      const sortedItems = [...cart.items].sort((a, b) => a.variantId.localeCompare(b.variantId));
      for (const item of sortedItems) {
        if (item.variant.product.shop.status !== 'APPROVED') {
          throw new BadRequestException(`Shop ${item.variant.product.shop.name} is not active`);
        }

        const invRows = await tx.$queryRaw<
          Array<{ id: string; stock_on_hand: number; stock_reserved: number }>
        >`
          SELECT id, stock_on_hand, stock_reserved
          FROM inventory
          WHERE variant_id = ${item.variantId}::uuid
          FOR UPDATE
        `;
        const inv = invRows[0];
        const available = inv ? inv.stock_on_hand - inv.stock_reserved : 0;
        if (!inv || available < item.quantity) {
          throw new ConflictException(
            `Insufficient inventory for SKU ${item.variant.sku} (available: ${Math.max(0, available)})`,
          );
        }

        await tx.inventory.update({
          where: { id: inv.id },
          data: { stockReserved: { increment: item.quantity } },
        });
        await tx.inventoryMovement.create({
          data: {
            inventoryId: inv.id,
            shopId: item.variant.product.shopId,
            delta: -item.quantity,
            reason: 'ORDER_RESERVATION',
            actorId: customerId,
          },
        });
      }

      // Authoritative backend pricing
      let couponRecord = null;
      let couponInput = null;
      if (dto.couponCode) {
        const now = new Date();
        couponRecord = await tx.coupon.findFirst({
          where: {
            code: dto.couponCode.toUpperCase().trim(),
            isActive: true,
            startsAt: { lte: now },
            endsAt: { gte: now },
          },
        });
        if (couponRecord && (!couponRecord.usageLimit || couponRecord.usedCount < couponRecord.usageLimit)) {
          couponInput = {
            type: couponRecord.type as 'PERCENT' | 'FLAT',
            value: couponRecord.value,
            maxDiscountPaise: couponRecord.maxDiscountPaise,
            minOrderPaise: couponRecord.minOrderPaise,
          };
        }
      }

      const shippingPaise = dto.deliveryMethod === 'EXPRESS' ? 9900 : 4900;
      const pricing = calculateOrderPricing(
        sortedItems.map((i) => ({
          unitPricePaise: i.variant.pricePaise,
          discountPaise: i.variant.discountPaise,
          quantity: i.quantity,
          taxRateBps: i.variant.product.taxRateBps,
        })),
        shippingPaise,
        couponInput,
      );

      // Group items by shopId into seller suborders
      const byShop = new Map<string, typeof sortedItems>();
      for (const item of sortedItems) {
        const sid = item.variant.product.shopId;
        const list = byShop.get(sid) ?? [];
        list.push(item);
        byShop.set(sid, list);
      }

      const orderNumber = `VK-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

      const order = await tx.order.create({
        data: {
          orderNumber,
          customerId,
          idempotencyKey: dto.idempotencyKey,
          status: 'PENDING_PAYMENT',
          subtotalPaise: pricing.subtotalPaise,
          discountPaise: pricing.itemDiscountPaise,
          couponDiscountPaise: pricing.couponDiscountPaise,
          taxPaise: pricing.taxPaise,
          shippingPaise: pricing.shippingPaise,
          totalPaise: pricing.totalPaise,
          couponCode: couponRecord?.code,
          deliveryMethod: dto.deliveryMethod || 'STANDARD',
          shippingAddressJson: address as unknown as Prisma.InputJsonValue,
        },
      });

      if (couponRecord) {
        await tx.coupon.update({
          where: { id: couponRecord.id },
          data: { usedCount: { increment: 1 } },
        });
        await tx.couponUsage.create({
          data: { couponId: couponRecord.id, orderId: order.id, userId: customerId },
        });
      }

      let subIdx = 1;
      for (const [shopId, shopItems] of byShop.entries()) {
        const shopPricing = calculateOrderPricing(
          shopItems.map((i) => ({
            unitPricePaise: i.variant.pricePaise,
            discountPaise: i.variant.discountPaise,
            quantity: i.quantity,
            taxRateBps: i.variant.product.taxRateBps,
          })),
          Math.round(shippingPaise / byShop.size),
        );
        const shop = shopItems[0].variant.product.shop;
        const commissionPaise = Math.round(
          ((shopPricing.subtotalPaise - shopPricing.itemDiscountPaise) * shop.commissionBps) / 10000,
        );
        const sellerPayoutPaise = Math.max(0, shopPricing.totalPaise - commissionPaise);

        await tx.sellerOrder.create({
          data: {
            orderId: order.id,
            shopId,
            subOrderNumber: `${orderNumber}-S${subIdx++}`,
            status: SellerOrderStatus.NEW,
            subtotalPaise: shopPricing.subtotalPaise,
            taxPaise: shopPricing.taxPaise,
            shippingPaise: shopPricing.shippingPaise,
            commissionPaise,
            sellerPayoutPaise,
            items: {
              create: shopItems.map((i) => ({
                variantId: i.variantId,
                productTitle: i.variant.product.titleEn,
                variantTitle: i.variant.title,
                sku: i.variant.sku,
                quantity: i.quantity,
                unitPricePaise: i.variant.pricePaise,
                discountPaise: i.variant.discountPaise,
                taxPaise: Math.round(
                  ((i.variant.pricePaise - i.variant.discountPaise) * i.quantity * i.variant.product.taxRateBps) /
                    10000,
                ),
                lineTotalPaise: (i.variant.pricePaise - i.variant.discountPaise) * i.quantity,
              })),
            },
          },
        });
      }

      await tx.cartItem.deleteMany({ where: { cartId: cart.id } });

      return tx.order.findUniqueOrThrow({
        where: { id: order.id },
        include: { sellerOrders: { include: { items: true, shop: true } } },
      });
    });

    // Notify customer & every seller in real-time
    await this.notifications.notifyUser({
      userId: customerId,
      eventType: 'ORDER_PLACED',
      titleEn: `Order ${createdOrder.orderNumber} Created`,
      titleTa: `ஆர்டர் ${createdOrder.orderNumber} உருவாக்கப்பட்டது`,
      bodyEn: 'Complete payment to confirm fulfillment with sellers.',
      bodyTa: 'ஆர்டரை உறுதிப்படுத்த பணம் செலுத்தவும்.',
      data: { orderId: createdOrder.id },
    });

    for (const so of createdOrder.sellerOrders) {
      await this.realtime.publishEvent({
        type: RealtimeEventType.ORDER_CREATED,
        aggregateType: 'seller_order',
        aggregateId: so.id,
        tenantShopId: so.shopId,
        payload: so,
      });
      await this.notifications.notifyUser({
        userId: so.shop.ownerId,
        eventType: 'SELLER_NEW_ORDER',
        titleEn: `New Suborder ${so.subOrderNumber}`,
        titleTa: `புதிய ஆர்டர் ${so.subOrderNumber}`,
        bodyEn: `Received new multi-vendor suborder with ${so.items.length} item(s).`,
        bodyTa: `${so.items.length} பொருட்களுடன் புதிய ஆர்டர் கிடைத்துள்ளது.`,
        data: { sellerOrderId: so.id },
      });
    }

    return createdOrder;
  }

  async listCustomerOrders(customerId: string) {
    return this.prisma.order.findMany({
      where: { customerId },
      orderBy: { createdAt: 'desc' },
      include: {
        sellerOrders: {
          include: {
            items: true,
            shipments: true,
            shop: { select: { id: true, name: true, slug: true } },
          },
        },
        payments: true,
      },
    });
  }

  async listSellerOrders(shopId: string) {
    return this.prisma.sellerOrder.findMany({
      where: { shopId },
      orderBy: { createdAt: 'desc' },
      include: {
        order: { select: { id: true, orderNumber: true, status: true, shippingAddressJson: true, createdAt: true } },
        items: true,
        shipments: true,
      },
    });
  }

  async updateSellerOrderStatus(
    shopId: string,
    sellerOrderId: string,
    dto: UpdateSellerOrderStatusDto,
  ) {
    const so = await this.prisma.sellerOrder.findFirst({
      where: { id: sellerOrderId, shopId },
      include: { order: true, items: true },
    });
    if (!so) throw new NotFoundException('Seller suborder not found');

    const updated = await this.prisma.$transaction(async (tx) => {
      const next = await tx.sellerOrder.update({
        where: { id: so.id },
        data: {
          status: dto.status,
          ...(dto.reason ? { cancellationReason: dto.reason } : {}),
        },
      });

      if (dto.status === SellerOrderStatus.SHIPPED && dto.trackingNumber) {
        await tx.shipment.create({
          data: {
            sellerOrderId: so.id,
            carrier: dto.carrier || 'IndiaPost / Delhivery',
            trackingNumber: dto.trackingNumber,
            status: 'IN_TRANSIT',
            shippedAt: new Date(),
          },
        });
      }

      if (dto.status === SellerOrderStatus.DELIVERED) {
        await tx.shipment.updateMany({
          where: { sellerOrderId: so.id },
          data: { status: 'DELIVERED', deliveredAt: new Date() },
        });
        // Commit reserved inventory -> deduct stockOnHand
        for (const item of so.items) {
          await tx.inventory.updateMany({
            where: { variantId: item.variantId, shopId },
            data: {
              stockOnHand: { decrement: item.quantity },
              stockReserved: { decrement: item.quantity },
            },
          });
        }
      }

      if (dto.status === SellerOrderStatus.CANCELLED) {
        for (const item of so.items) {
          await tx.inventory.updateMany({
            where: { variantId: item.variantId, shopId },
            data: { stockReserved: { decrement: item.quantity } },
          });
        }
      }

      return next;
    });

    await this.realtime.publishEvent({
      type: RealtimeEventType.ORDER_STATUS_UPDATED,
      aggregateType: 'seller_order',
      aggregateId: so.id,
      tenantShopId: shopId,
      targetUserId: so.order.customerId,
      payload: updated,
    });

    await this.notifications.notifyUser({
      userId: so.order.customerId,
      eventType: `ORDER_${dto.status}`,
      titleEn: `Order ${so.subOrderNumber} is ${dto.status}`,
      titleTa: `ஆர்டர் ${so.subOrderNumber} நிலை: ${dto.status}`,
      bodyEn: `Seller updated your order status to ${dto.status}.`,
      bodyTa: `உங்கள் ஆர்டர் நிலை ${dto.status} என புதுப்பிக்கப்பட்டது.`,
      data: { sellerOrderId: so.id, orderId: so.orderId },
    });

    return updated;
  }
}

@ApiTags('Orders & Fulfillment')
@ApiBearerAuth()
@Controller()
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post('orders')
  createOrder(@CurrentUser() user: AuthenticatedPrincipal, @Body() dto: CreateOrderDto) {
    return this.ordersService.createOrderFromCart(user.userId, dto);
  }

  @Get('orders/my')
  listCustomerOrders(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.ordersService.listCustomerOrders(user.userId);
  }

  @UseGuards(SellerTenantGuard)
  @Roles(UserRole.SELLER)
  @Get('seller/orders')
  listSellerOrders(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.ordersService.listSellerOrders(user.shopId!);
  }

  @UseGuards(SellerTenantGuard)
  @Roles(UserRole.SELLER)
  @Patch('seller/orders/:id/status')
  updateSellerOrderStatus(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('id') id: string,
    @Body() dto: UpdateSellerOrderStatusDto,
  ) {
    return this.ordersService.updateSellerOrderStatus(user.shopId!, id, dto);
  }
}

@Module({
  controllers: [OrdersController],
  providers: [OrdersService],
  exports: [OrdersService],
})
export class OrdersModule {}
