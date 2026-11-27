import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { authenticator } from 'otplib';
import * as crypto from 'node:crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CryptoService } from '../../common/crypto/crypto.service';
import { AuditService } from '../audit/audit.module';
import { NotificationsService } from '../notifications/notifications.module';
import { UserRole } from '@vkshop/types';
import { sanitizeSlug } from '@vkshop/shared';

export interface AuthTokensResponse {
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
  user: {
    id: string;
    email: string;
    fullName: string;
    preferredLocale: string;
    roles: string[];
    mfaEnabled: boolean;
  };
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cryptoService: CryptoService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly auditService: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  async registerCustomer(input: {
    email: string;
    password: string;
    fullName: string;
    phone?: string;
    preferredLocale?: string;
    ipAddress?: string;
  }): Promise<AuthTokensResponse> {
    const email = input.email.toLowerCase().trim();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException('Email is already registered');
    }

    const passwordHash = await this.cryptoService.hashPassword(input.password);
    const customerRole = await this.prisma.role.findUniqueOrThrow({
      where: { code: UserRole.CUSTOMER },
    });

    const user = await this.prisma.user.create({
      data: {
        email,
        phone: input.phone?.trim() || null,
        passwordHash,
        fullName: input.fullName.trim(),
        preferredLocale: input.preferredLocale === 'ta' ? 'ta' : 'en',
        status: 'ACTIVE',
        userRoles: {
          create: { roleId: customerRole.id },
        },
        wishlists: { create: {} },
      },
    });

    await this.auditService.log({
      actorId: user.id,
      actorRole: UserRole.CUSTOMER,
      action: 'AUTH_REGISTER_CUSTOMER',
      entityType: 'user',
      entityId: user.id,
      ipAddress: input.ipAddress,
    });

    await this.notifications.notifyUser({
      userId: user.id,
      eventType: 'REGISTRATION',
      titleEn: 'Welcome to VK Shop!',
      titleTa: 'VK Shop-க்கு நல்வரவு!',
      bodyEn: 'Your customer account is active. Start exploring verified sellers.',
      bodyTa: 'உங்கள் வாடிக்கையாளர் கணக்கு தயாராக உள்ளது.',
    });

    return this.issueSessionTokens(user.id, input.ipAddress);
  }

  async registerSeller(input: {
    email: string;
    password: string;
    fullName: string;
    phone?: string;
    shopName: string;
    shopDescription?: string;
    city?: string;
    state?: string;
    pincode?: string;
    gstin?: string;
    preferredLocale?: string;
    ipAddress?: string;
  }) {
    const email = input.email.toLowerCase().trim();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException('Email is already registered');
    }

    const passwordHash = await this.cryptoService.hashPassword(input.password);
    const sellerRole = await this.prisma.role.findUniqueOrThrow({
      where: { code: UserRole.SELLER },
    });
    const customerRole = await this.prisma.role.findUniqueOrThrow({
      where: { code: UserRole.CUSTOMER },
    });

    const baseSlug = sanitizeSlug(input.shopName) || 'shop';
    const slug = `${baseSlug}-${crypto.randomBytes(3).toString('hex')}`;

    const result = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          phone: input.phone?.trim() || null,
          passwordHash,
          fullName: input.fullName.trim(),
          preferredLocale: input.preferredLocale === 'ta' ? 'ta' : 'en',
          status: 'ACTIVE',
          userRoles: {
            create: [{ roleId: sellerRole.id }, { roleId: customerRole.id }],
          },
          wishlists: { create: {} },
        },
      });

      const shop = await tx.shop.create({
        data: {
          ownerId: user.id,
          slug,
          name: input.shopName.trim(),
          description: input.shopDescription?.trim(),
          contactEmail: email,
          contactPhone: input.phone?.trim(),
          city: input.city?.trim(),
          state: input.state?.trim(),
          pincode: input.pincode?.trim(),
          gstin: input.gstin?.trim(),
          status: 'PENDING',
          members: {
            create: { userId: user.id, role: 'OWNER', isActive: true },
          },
        },
      });

      return { user, shop };
    });

    await this.auditService.log({
      actorId: result.user.id,
      actorRole: UserRole.SELLER,
      action: 'AUTH_REGISTER_SELLER',
      entityType: 'shop',
      entityId: result.shop.id,
      shopId: result.shop.id,
      ipAddress: input.ipAddress,
    });

    await this.notifications.notifyAdmins({
      eventType: 'SELLER_PENDING_APPROVAL',
      titleEn: `New Seller Application: ${result.shop.name}`,
      titleTa: `புதிய விற்பனையாளர் விண்ணப்பம்: ${result.shop.name}`,
      bodyEn: 'Review and approve the seller shop in the Admin Console.',
      bodyTa: 'நிர்வாகப் பலகையில் விற்பனையாளர் கடையைச் சரிபார்க்கவும்.',
      data: { shopId: result.shop.id },
    });

    const tokens = await this.issueSessionTokens(result.user.id, input.ipAddress);
    return { ...tokens, shop: result.shop };
  }

  async login(input: {
    email: string;
    password: string;
    mfaCode?: string;
    deviceKey?: string;
    platform?: string;
    ipAddress?: string;
    userAgent?: string;
  }): Promise<AuthTokensResponse> {
    const email = input.email.toLowerCase().trim();
    const user = await this.prisma.user.findUnique({
      where: { email },
      include: { userRoles: { include: { role: true } } },
    });

    if (!user || user.deletedAt) {
      throw new UnauthorizedException('Invalid email or password');
    }
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new ForbiddenException('Account temporarily locked due to repeated failed attempts');
    }
    if (user.status !== 'ACTIVE') {
      throw new ForbiddenException('Account is suspended or inactive');
    }

    const valid = await this.cryptoService.verifyPassword(user.passwordHash, input.password);
    if (!valid) {
      const nextAttempts = user.failedLoginAttempts + 1;
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: nextAttempts,
          lockedUntil: nextAttempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null,
        },
      });
      throw new UnauthorizedException('Invalid email or password');
    }

    if (user.mfaEnabled && user.mfaSecretEncrypted) {
      if (!input.mfaCode) {
        throw new UnauthorizedException('MFA_REQUIRED');
      }
      const secret = this.cryptoService.decryptSecret(user.mfaSecretEncrypted);
      if (!authenticator.verify({ token: input.mfaCode, secret })) {
        throw new UnauthorizedException('Invalid MFA code');
      }
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
    });

    let deviceId: string | undefined;
    if (input.deviceKey) {
      const device = await this.prisma.userDevice.upsert({
        where: { userId_deviceKey: { userId: user.id, deviceKey: input.deviceKey } },
        update: { lastSeenAt: new Date(), platform: input.platform || 'WEB' },
        create: {
          userId: user.id,
          deviceKey: input.deviceKey,
          platform: input.platform || 'WEB',
        },
      });
      deviceId = device.id;
    }

    return this.issueSessionTokens(user.id, input.ipAddress, input.userAgent, deviceId);
  }

  async refreshTokens(refreshToken: string, ipAddress?: string): Promise<AuthTokensResponse> {
    const hash = this.cryptoService.hashToken(refreshToken);
    const session = await this.prisma.userSession.findFirst({
      where: { refreshTokenHash: hash },
    });

    if (!session) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    // Refresh token reuse detection -> revoke entire token family!
    if (session.revokedAt || session.expiresAt < new Date()) {
      await this.prisma.userSession.updateMany({
        where: { tokenFamily: session.tokenFamily, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.auditService.log({
        actorId: session.userId,
        action: 'AUTH_REFRESH_REUSE_DETECTED',
        entityType: 'user_session',
        entityId: session.id,
        ipAddress,
      });
      throw new UnauthorizedException('Session compromised or expired; please login again');
    }

    await this.prisma.userSession.update({
      where: { id: session.id },
      data: { revokedAt: new Date() },
    });

    return this.issueSessionTokens(
      session.userId,
      ipAddress,
      session.userAgent ?? undefined,
      session.deviceId ?? undefined,
      session.tokenFamily,
    );
  }

  async logout(sessionId: string): Promise<{ loggedOut: boolean }> {
    await this.prisma.userSession.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { loggedOut: true };
  }

  async listSessions(userId: string) {
    return this.prisma.userSession.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, ipAddress: true, userAgent: true, createdAt: true, expiresAt: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async revokeSession(userId: string, sessionId: string) {
    await this.prisma.userSession.updateMany({
      where: { id: sessionId, userId },
      data: { revokedAt: new Date() },
    });
    return { revoked: true };
  }

  async requestOtp(userId: string) {
    const code = String(crypto.randomInt(100000, 999999));
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        otpCodeHash: this.cryptoService.hashToken(code),
        otpExpiresAt: new Date(Date.now() + 10 * 60 * 1000),
      },
    });
    return {
      sent: true,
      expiresInSeconds: 600,
      ...(process.env.APP_ENV === 'test' ? { testOtp: code } : {}),
    };
  }

  async verifyOtp(userId: string, code: string, channel: 'email' | 'phone') {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (
      !user.otpCodeHash ||
      !user.otpExpiresAt ||
      user.otpExpiresAt < new Date() ||
      user.otpCodeHash !== this.cryptoService.hashToken(code)
    ) {
      throw new BadRequestException('Invalid or expired verification code');
    }
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        otpCodeHash: null,
        otpExpiresAt: null,
        ...(channel === 'email' ? { emailVerified: true } : { phoneVerified: true }),
      },
    });
    return { verified: true, channel };
  }

  async setupAdminMfa(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const secret = authenticator.generateSecret();
    const encrypted = this.cryptoService.encryptSecret(secret);
    await this.prisma.user.update({
      where: { id: userId },
      data: { mfaSecretEncrypted: encrypted },
    });
    return {
      otpauthUrl: authenticator.keyuri(user.email, 'VK Shop Admin', secret),
      manualKey: secret,
    };
  }

  async enableAdminMfa(userId: string, code: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.mfaSecretEncrypted) {
      throw new BadRequestException('MFA setup not initiated');
    }
    const secret = this.cryptoService.decryptSecret(user.mfaSecretEncrypted);
    if (!authenticator.verify({ token: code, secret })) {
      throw new BadRequestException('Invalid TOTP code');
    }
    await this.prisma.user.update({
      where: { id: userId },
      data: { mfaEnabled: true },
    });
    return { mfaEnabled: true };
  }

  async deleteOwnAccount(userId: string) {
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { status: 'DELETED', deletedAt: new Date() },
      }),
      this.prisma.userSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
    return { deleted: true };
  }

  async getMe(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: {
        userRoles: { include: { role: true } },
        ownedShops: {
          where: { deletedAt: null },
          select: { id: true, name: true, slug: true, status: true },
        },
      },
    });
    return {
      id: user.id,
      email: user.email,
      phone: user.phone,
      fullName: user.fullName,
      preferredLocale: user.preferredLocale,
      emailVerified: user.emailVerified,
      phoneVerified: user.phoneVerified,
      mfaEnabled: user.mfaEnabled,
      roles: user.userRoles.map((ur) => ur.role.code),
      shops: user.ownedShops,
    };
  }

  private async issueSessionTokens(
    userId: string,
    ipAddress?: string,
    userAgent?: string,
    deviceId?: string,
    existingFamily?: string,
  ): Promise<AuthTokensResponse> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: { userRoles: { include: { role: true } } },
    });

    const rawRefreshToken = this.cryptoService.generateRandomToken(48);
    const refreshTokenHash = this.cryptoService.hashToken(rawRefreshToken);
    const tokenFamily = existingFamily || crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    const session = await this.prisma.userSession.create({
      data: {
        userId: user.id,
        refreshTokenHash,
        tokenFamily,
        deviceId,
        ipAddress,
        userAgent,
        expiresAt,
      },
    });

    const roles = user.userRoles.map((ur) => ur.role.code);
    const accessToken = await this.jwtService.signAsync(
      { sub: user.id, sid: session.id, email: user.email },
      {
        secret: this.configService.get<string>('JWT_ACCESS_SECRET') || 'dev-access-secret',
        expiresIn: '15m',
      },
    );

    return {
      accessToken,
      refreshToken: rawRefreshToken,
      expiresInSeconds: 900,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        preferredLocale: user.preferredLocale,
        roles,
        mfaEnabled: user.mfaEnabled,
      },
    };
  }
}
