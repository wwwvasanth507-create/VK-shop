import { Body, Controller, Delete, Get, Module, Param, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtModule } from '@nestjs/jwt';
import { IsEmail, IsIn, IsOptional, IsString, MinLength } from 'class-validator';
import { Request } from 'express';
import { AuthService } from './auth.service';
import {
  AuthenticatedPrincipal,
  CurrentUser,
  Public,
  Roles,
} from '../../common/decorators/auth.decorators';
import { UserRole } from '@vkshop/types';

class RegisterCustomerDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(8)
  password!: string;

  @IsString()
  @MinLength(2)
  fullName!: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsIn(['en', 'ta'])
  preferredLocale?: string;
}

class RegisterSellerDto extends RegisterCustomerDto {
  @IsString()
  @MinLength(2)
  shopName!: string;

  @IsOptional()
  @IsString()
  shopDescription?: string;

  @IsOptional()
  @IsString()
  city?: string;

  @IsOptional()
  @IsString()
  state?: string;

  @IsOptional()
  @IsString()
  pincode?: string;

  @IsOptional()
  @IsString()
  gstin?: string;
}

class LoginDto {
  @IsEmail()
  email!: string;

  @IsString()
  password!: string;

  @IsOptional()
  @IsString()
  mfaCode?: string;

  @IsOptional()
  @IsString()
  deviceKey?: string;

  @IsOptional()
  @IsString()
  platform?: string;
}

class RefreshDto {
  @IsString()
  refreshToken!: string;
}

class VerifyOtpDto {
  @IsString()
  code!: string;

  @IsIn(['email', 'phone'])
  channel!: 'email' | 'phone';
}

class MfaCodeDto {
  @IsString()
  code!: string;
}

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('register')
  registerCustomer(@Body() dto: RegisterCustomerDto, @Req() req: Request) {
    return this.authService.registerCustomer({ ...dto, ipAddress: req.ip });
  }

  @Public()
  @Post('register-seller')
  registerSeller(@Body() dto: RegisterSellerDto, @Req() req: Request) {
    return this.authService.registerSeller({ ...dto, ipAddress: req.ip });
  }

  @Public()
  @Post('login')
  login(@Body() dto: LoginDto, @Req() req: Request) {
    return this.authService.login({
      ...dto,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  @Public()
  @Post('refresh')
  refresh(@Body() dto: RefreshDto, @Req() req: Request) {
    return this.authService.refreshTokens(dto.refreshToken, req.ip);
  }

  @ApiBearerAuth()
  @Post('logout')
  logout(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.authService.logout(user.sessionId);
  }

  @ApiBearerAuth()
  @Get('me')
  me(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.authService.getMe(user.userId);
  }

  @ApiBearerAuth()
  @Get('sessions')
  sessions(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.authService.listSessions(user.userId);
  }

  @ApiBearerAuth()
  @Delete('sessions/:id')
  revokeSession(@CurrentUser() user: AuthenticatedPrincipal, @Param('id') id: string) {
    return this.authService.revokeSession(user.userId, id);
  }

  @ApiBearerAuth()
  @Post('otp/request')
  requestOtp(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.authService.requestOtp(user.userId);
  }

  @ApiBearerAuth()
  @Post('otp/verify')
  verifyOtp(@CurrentUser() user: AuthenticatedPrincipal, @Body() dto: VerifyOtpDto) {
    return this.authService.verifyOtp(user.userId, dto.code, dto.channel);
  }

  @ApiBearerAuth()
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Post('mfa/setup')
  setupMfa(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.authService.setupAdminMfa(user.userId);
  }

  @ApiBearerAuth()
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Post('mfa/enable')
  enableMfa(@CurrentUser() user: AuthenticatedPrincipal, @Body() dto: MfaCodeDto) {
    return this.authService.enableAdminMfa(user.userId, dto.code);
  }

  @ApiBearerAuth()
  @Delete('account')
  deleteAccount(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.authService.deleteOwnAccount(user.userId);
  }
}

@Module({
  imports: [JwtModule.register({})],
  controllers: [AuthController],
  providers: [AuthService],
  exports: [AuthService, JwtModule],
})
export class AuthModule {}
