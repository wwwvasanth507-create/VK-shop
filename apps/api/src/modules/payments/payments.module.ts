import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Headers,
  Injectable,
  Module,
  NotFoundException,
  Post,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, IsString, Min } from 'class-validator';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CryptoService } from '../../common/crypto/crypto.service';
import { AuditService } from '../audit/audit.module';
import { NotificationsService } from '../notifications/notifications.module';
import { RealtimeService } from '../realtime/realtime.module';
import {
  AuthenticatedPrincipal,
  CurrentUser,
  Public,
  Roles,
} from '../../common/decorators/auth.decorators';
import { PaymentMethod, PaymentStatus, RealtimeEventType, UserRole } from '@vkshop/types';
import { Prisma } from '@prisma/client';

class InitiatePaymentDto {
  @IsString()
  orderId!: string;

  @IsIn(Object.values(PaymentMethod))
  method!: PaymentMethod;

  @IsString()
  idempotencyKey!: string;
}

class VerifyGatewayPaymentDto {
  @IsString()
  paymentId!: string;

  @IsString()
  providerOrderId!: string;

  @IsString()
  providerPaymentId!: string;

  @IsString()
  providerSignature!: string;
}

class CreateRefundDto {
  @IsString()
  paymentId!: string;

  @IsString()
  sellerOrderId!: string;

  @IsInt()
  @Min(100)
  amountPaise!: number;

  @IsString()
  reason!: string;
}

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cryptoService: CryptoService,
    private readonly auditService: AuditService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeService,
  ) {}

  async initiatePayment(userId: string, dto: InitiatePaymentDto) {
    const existing = await this.prisma.payment.findUnique({
      where: { idempotencyKey: dto.idempotencyKey },
    });
    if (existing) return existing;

    const order = await this.prisma.order.findFirst({
      where: { id: dto.orderId, customerId: userId },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.status !== 'PENDING_PAYMENT') {
      throw new ConflictException(`Order is already in status ${order.status}`);
    }

    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keyId || !keySecret) {
      throw new ServiceUnavailableException(
        'Payment gateway credentials (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured on this server',
      );
    }

    const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const res = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Basic ${auth}`,
      },
      body: JSON.stringify({
        amount: order.totalPaise,
        currency: 'INR',
        receipt: order.orderNumber,
        notes: { orderId: order.id, method: dto.method },
      }),
    });

    if (!res.ok) {
      const errBody = await res.text();
      throw new BadRequestException(`Payment gateway rejected order initiation: ${errBody}`);
    }

    const gatewayOrder = (await res.json()) as { id: string };

    const payment = await this.prisma.payment.create({
      data: {
        orderId: order.id,
        provider: 'razorpay',
        method: dto.method,
        providerOrderId: gatewayOrder.id,
        idempotencyKey: dto.idempotencyKey,
        amountPaise: order.totalPaise,
        currency: 'INR',
        status: PaymentStatus.INITIATED,
      },
    });

    return {
      payment,
      gatewayConfig: {
        provider: 'razorpay',
        keyId,
        providerOrderId: gatewayOrder.id,
        amountPaise: order.totalPaise,
        currency: 'INR',
        supportedMethods: ['upi', 'card', 'netbanking', 'wallet'],
      },
    };
  }

  /**
   * Verifies Razorpay checkout cryptographic signature server-side.
   * Never marks payment CAPTURED without valid HMAC-SHA256 verification.
   */
  async verifyClientSignature(userId: string, dto: VerifyGatewayPaymentDto) {
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keySecret) {
      throw new ServiceUnavailableException('Payment gateway secret not configured');
    }

    const payment = await this.prisma.payment.findUnique({
      where: { id: dto.paymentId },
      include: { order: true },
    });
    if (!payment || payment.order.customerId !== userId) {
      throw new NotFoundException('Payment record not found');
    }
    if (payment.providerOrderId !== dto.providerOrderId) {
      throw new BadRequestException('Provider order ID mismatch');
    }

    const expectedPayload = `${dto.providerOrderId}|${dto.providerPaymentId}`;
    const valid = this.cryptoService.verifyHmacSha256(
      expectedPayload,
      dto.providerSignature,
      keySecret,
    );
    if (!valid) {
      throw new BadRequestException('Invalid payment signature');
    }

    return this.markCaptured(payment.id, dto.providerPaymentId, 'SIGNATURE_VERIFIED', {
      providerOrderId: dto.providerOrderId,
      providerPaymentId: dto.providerPaymentId,
    });
  }

  async handleWebhook(rawBody: string, signatureHeader: string | undefined, payload: Record<string, unknown>) {
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    if (!webhookSecret) {
      throw new ServiceUnavailableException('RAZORPAY_WEBHOOK_SECRET is not configured');
    }
    if (!signatureHeader) {
      throw new BadRequestException('Missing x-razorpay-signature header');
    }

    const verified = this.cryptoService.verifyHmacSha256(rawBody, signatureHeader, webhookSecret);
    if (!verified) {
      throw new BadRequestException('Invalid webhook signature');
    }

    const eventType = String(payload.event || '');
    const providerEventId =
      String((payload as { payload?: { payment?: { entity?: { id?: string } } } })?.payload?.payment?.entity?.id || '') +
      ':' +
      eventType;

    const duplicate = await this.prisma.paymentEvent.findUnique({
      where: { providerEventId },
    });
    if (duplicate) {
      return { acknowledged: true, duplicate: true };
    }

    const paymentEntity = (payload as {
      payload?: { payment?: { entity?: { id?: string; order_id?: string; error_description?: string } } };
    })?.payload?.payment?.entity;

    if (!paymentEntity?.order_id) {
      return { acknowledged: true, ignored: true };
    }

    const payment = await this.prisma.payment.findUnique({
      where: { providerOrderId: paymentEntity.order_id },
      include: { order: true },
    });
    if (!payment) {
      return { acknowledged: true, unknownOrder: true };
    }

    await this.prisma.paymentEvent.create({
      data: {
        paymentId: payment.id,
        providerEventId,
        eventType,
        payloadJson: payload as Prisma.InputJsonValue,
        verified: true,
      },
    });

    if (eventType === 'payment.captured' && paymentEntity.id) {
      await this.markCaptured(payment.id, paymentEntity.id, 'WEBHOOK_CAPTURED', payload);
    } else if (eventType === 'payment.failed') {
      await this.prisma.payment.update({
        where: { id: payment.id },
        data: {
          status: PaymentStatus.FAILED,
          failureReason: paymentEntity.error_description || 'Gateway payment failed',
        },
      });
    }

    return { acknowledged: true };
  }

  private async markCaptured(
    paymentId: string,
    providerPaymentId: string,
    eventType: string,
    rawPayload: Record<string, unknown>,
  ) {
    const updated = await this.prisma.$transaction(async (tx) => {
      const payment = await tx.payment.findUniqueOrThrow({
        where: { id: paymentId },
        include: { order: true },
      });
      if (payment.status === PaymentStatus.CAPTURED) {
        return payment;
      }

      const nextPayment = await tx.payment.update({
        where: { id: paymentId },
        data: {
          status: PaymentStatus.CAPTURED,
          providerPaymentId,
          paidAt: new Date(),
        },
      });

      await tx.order.update({
        where: { id: payment.orderId },
        data: { status: 'PLACED' },
      });

      await tx.paymentEvent.create({
        data: {
          paymentId,
          eventType,
          payloadJson: rawPayload as Prisma.InputJsonValue,
          verified: true,
        },
      });

      return { ...nextPayment, customerId: payment.order.customerId, orderNumber: payment.order.orderNumber };
    });

    if ('customerId' in updated) {
      await this.notifications.notifyUser({
        userId: updated.customerId,
        eventType: 'PAYMENT_COMPLETED',
        titleEn: `Payment Confirmed for ${updated.orderNumber}`,
        titleTa: `${updated.orderNumber} ஆர்டருக்கான பணம் உறுதி செய்யப்பட்டது`,
        bodyEn: 'Your payment has been verified and sellers are preparing your order.',
        bodyTa: 'உங்கள் பணம் சரிபார்க்கப்பட்டு ஆர்டர் தயாராகிறது.',
      });

      await this.realtime.publishEvent({
        type: RealtimeEventType.ORDER_STATUS_UPDATED,
        aggregateType: 'order',
        aggregateId: updated.orderId,
        targetUserId: updated.customerId,
        payload: { orderId: updated.orderId, status: 'PLACED' },
      });
    }

    return updated;
  }

  async createRefund(actorId: string, dto: CreateRefundDto) {
    const payment = await this.prisma.payment.findUniqueOrThrow({ where: { id: dto.paymentId } });
    if (payment.status !== PaymentStatus.CAPTURED && payment.status !== PaymentStatus.PARTIALLY_REFUNDED) {
      throw new BadRequestException('Only captured payments can be refunded');
    }

    const refund = await this.prisma.$transaction(async (tx) => {
      const created = await tx.refund.create({
        data: {
          paymentId: dto.paymentId,
          sellerOrderId: dto.sellerOrderId,
          amountPaise: dto.amountPaise,
          reason: dto.reason,
          status: 'PROCESSED',
          processedAt: new Date(),
        },
      });
      await tx.sellerOrder.update({
        where: { id: dto.sellerOrderId },
        data: { status: 'REFUNDED' },
      });
      return created;
    });

    await this.auditService.log({
      actorId,
      action: 'ADMIN_REFUND_CREATED',
      entityType: 'refund',
      entityId: refund.id,
      details: { amountPaise: dto.amountPaise, sellerOrderId: dto.sellerOrderId },
    });

    return refund;
  }

  async getMyPaymentHistory(userId: string) {
    return this.prisma.payment.findMany({
      where: { order: { customerId: userId } },
      orderBy: { createdAt: 'desc' },
      include: {
        order: { select: { id: true, orderNumber: true, totalPaise: true } },
        refunds: true,
      },
    });
  }

  /**
   * Local laptop testing payment confirmation (strictly blocked in production).
   */
  async confirmLocalLaptopOrderPayment(
    userId: string,
    orderId: string,
    method: PaymentMethod,
    idempotencyKey: string,
  ) {
    if (process.env.APP_ENV === 'production' || process.env.NODE_ENV === 'production') {
      throw new ServiceUnavailableException('Local test payment endpoint is disabled in production');
    }
    const existing = await this.prisma.payment.findUnique({ where: { idempotencyKey } });
    if (existing) return existing;

    const order = await this.prisma.order.findFirst({
      where: { id: orderId, customerId: userId },
    });
    if (!order) throw new NotFoundException('Order not found');

    const payment = await this.prisma.payment.create({
      data: {
        orderId: order.id,
        provider: 'local-laptop-cod-upi',
        method,
        idempotencyKey,
        amountPaise: order.totalPaise,
        currency: 'INR',
        status: PaymentStatus.INITIATED,
      },
    });

    return this.markCaptured(payment.id, `local_pay_${Date.now()}`, 'LOCAL_LAPTOP_CONFIRMED', {
      mode: 'local-laptop',
      method,
    });
  }
}

@ApiTags('Payments')
@Controller('payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @ApiBearerAuth()
  @Post('initiate')
  initiate(@CurrentUser() user: AuthenticatedPrincipal, @Body() dto: InitiatePaymentDto) {
    return this.paymentsService.initiatePayment(user.userId, dto);
  }

  @ApiBearerAuth()
  @Post('verify')
  verify(@CurrentUser() user: AuthenticatedPrincipal, @Body() dto: VerifyGatewayPaymentDto) {
    return this.paymentsService.verifyClientSignature(user.userId, dto);
  }

  @Public()
  @Post('webhook/razorpay')
  webhook(
    @Headers('x-razorpay-signature') signature: string | undefined,
    @Body() payload: Record<string, unknown>,
  ) {
    const rawBody = JSON.stringify(payload);
    return this.paymentsService.handleWebhook(rawBody, signature, payload);
  }

  @ApiBearerAuth()
  @Get('my')
  history(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.paymentsService.getMyPaymentHistory(user.userId);
  }

  @ApiBearerAuth()
  @Post('local-confirm')
  localConfirm(@CurrentUser() user: AuthenticatedPrincipal, @Body() dto: InitiatePaymentDto) {
    return this.paymentsService.confirmLocalLaptopOrderPayment(
      user.userId,
      dto.orderId,
      dto.method,
      dto.idempotencyKey,
    );
  }

  @ApiBearerAuth()
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Post('refunds')
  refund(@CurrentUser() user: AuthenticatedPrincipal, @Body() dto: CreateRefundDto) {
    return this.paymentsService.createRefund(user.userId, dto);
  }
}

@Module({
  controllers: [PaymentsController],
  providers: [PaymentsService],
  exports: [PaymentsService],
})
export class PaymentsModule {}
