import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { UserRole } from '@vkshop/types';
import { PrismaService } from '../prisma/prisma.service';
import {
  AuthenticatedPrincipal,
  IS_OPTIONAL_AUTH_KEY,
  IS_PUBLIC_KEY,
  PERMISSIONS_KEY,
  ROLES_KEY,
} from '../decorators/auth.decorators';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const isOptionalAuth = this.reflector.getAllAndOverride<boolean>(IS_OPTIONAL_AUTH_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic && !isOptionalAuth) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const authHeader = request.headers.authorization;
    const cookieToken = request.cookies?.vk_access_token;
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : cookieToken;

    if (!token) {
      if (isOptionalAuth) return true;
      throw new UnauthorizedException('Authentication token required');
    }

    let payload: { sub: string; sid: string; email: string };
    try {
      payload = await this.jwtService.verifyAsync(token, {
        secret: this.configService.get<string>('JWT_ACCESS_SECRET') || 'dev-access-secret',
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired access token');
    }

    // Never trust roles or shopId from token claims alone; always load authoritative state from PostgreSQL
    const session = await this.prisma.userSession.findUnique({
      where: { id: payload.sid },
      include: {
        user: {
          include: {
            userRoles: {
              include: {
                role: {
                  include: {
                    rolePermissions: {
                      include: { permission: true },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!session || session.revokedAt || session.expiresAt < new Date()) {
      throw new UnauthorizedException('Session has been revoked or expired');
    }
    if (!session.user || session.user.deletedAt || session.user.status !== 'ACTIVE') {
      throw new ForbiddenException('Account is suspended or inactive');
    }

    const roles = session.user.userRoles.map((ur) => ur.role.code as UserRole);
    const permissions = Array.from(
      new Set(
        session.user.userRoles.flatMap((ur) =>
          ur.role.rolePermissions.map((rp) => rp.permission.code),
        ),
      ),
    );

    const principal: AuthenticatedPrincipal = {
      userId: session.user.id,
      email: session.user.email,
      roles,
      permissions,
      sessionId: session.id,
    };

    request.user = principal;
    return true;
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<UserRole[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const requiredPerms = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requiredRoles?.length && !requiredPerms?.length) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const user: AuthenticatedPrincipal | undefined = request.user;
    if (!user) {
      throw new UnauthorizedException();
    }

    if (requiredRoles?.length) {
      const hasRole = requiredRoles.some((r) => user.roles.includes(r));
      if (!hasRole) {
        throw new ForbiddenException('Insufficient role privileges');
      }
    }

    if (requiredPerms?.length) {
      const hasPerm = requiredPerms.every((p) => user.permissions.includes(p));
      if (!hasPerm && !user.roles.includes(UserRole.SUPER_ADMIN)) {
        throw new ForbiddenException('Insufficient permissions');
      }
    }

    return true;
  }
}

/**
 * Enforces strict multi-tenant seller isolation.
 * NEVER trusts client-supplied x-shop-id / shopId without verifying ownership or active membership.
 */
@Injectable()
export class SellerTenantGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const user: AuthenticatedPrincipal | undefined = request.user;
    if (!user) {
      throw new UnauthorizedException();
    }

    const requestedShopId =
      request.headers['x-shop-id'] || request.params?.shopId || request.body?.shopId;

    // Resolve authoritative shop membership for this authenticated user
    const ownedShop = await this.prisma.shop.findFirst({
      where: {
        ownerId: user.userId,
        deletedAt: null,
        ...(requestedShopId ? { id: String(requestedShopId) } : {}),
      },
      select: { id: true, status: true },
    });

    if (ownedShop) {
      if (ownedShop.status === 'SUSPENDED') {
        throw new ForbiddenException('Shop is suspended');
      }
      user.shopId = ownedShop.id;
      return true;
    }

    const membership = await this.prisma.shopMember.findFirst({
      where: {
        userId: user.userId,
        isActive: true,
        ...(requestedShopId ? { shopId: String(requestedShopId) } : {}),
        shop: { deletedAt: null },
      },
      select: { shopId: true, shop: { select: { status: true } } },
    });

    if (!membership) {
      throw new ForbiddenException('Cross-tenant access denied or no active shop membership');
    }
    if (membership.shop.status === 'SUSPENDED') {
      throw new ForbiddenException('Shop is suspended');
    }

    user.shopId = membership.shopId;
    return true;
  }
}
