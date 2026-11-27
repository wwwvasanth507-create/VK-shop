import {
  Body,
  Controller,
  Delete,
  Get,
  Module,
  Param,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { FileInterceptor } from '@nestjs/platform-express';
import { IsBoolean, IsEnum, IsInt, IsNumber, IsOptional, IsString, Min } from 'class-validator';
import {
  BucketStatus,
  MediaCategory,
  MediaVisibility,
  UserRole,
} from '@vkshop/types';
import {
  AuthenticatedPrincipal,
  CurrentUser,
  RequirePermissions,
  Roles,
} from '../../common/decorators/auth.decorators';
import { SellerTenantGuard } from '../../common/guards/auth.guards';
import { AwsSdkR2Adapter, R2_ADAPTER } from './r2.adapter';
import { LocalDiskR2Adapter } from './local-disk-r2.adapter';
import { LocalMediaController } from './local-media.controller';
import { StorageService } from './storage.service';

class AddBucketDto {
  @IsString()
  displayName!: string;

  @IsString()
  cloudflareAccountId!: string;

  @IsString()
  bucketName!: string;

  @IsString()
  endpoint!: string;

  @IsOptional()
  @IsString()
  publicBaseUrl?: string;

  @IsString()
  accessKeyId!: string;

  @IsString()
  secretAccessKey!: string;

  @IsOptional()
  @IsString()
  capacityBytes?: string;

  @IsOptional()
  @IsInt()
  priority?: number;

  @IsOptional()
  @IsBoolean()
  skipConnectivityCheck?: boolean;
}

class UpdateBucketDto {
  @IsOptional()
  @IsString()
  displayName?: string;

  @IsOptional()
  @IsEnum(BucketStatus)
  status?: BucketStatus;

  @IsOptional()
  @IsInt()
  priority?: number;

  @IsOptional()
  @IsString()
  capacityBytes?: string;

  @IsOptional()
  @IsString()
  publicBaseUrl?: string;
}

class InitiateUploadDto {
  @IsEnum(MediaCategory)
  category!: MediaCategory;

  @IsEnum(MediaVisibility)
  visibility!: MediaVisibility;

  @IsString()
  mimeType!: string;

  @IsNumber()
  @Min(1)
  sizeBytes!: number;

  @IsString()
  idempotencyKey!: string;

  @IsOptional()
  @IsBoolean()
  multipart?: boolean;
}

class CompleteUploadDto {
  @IsOptional()
  @IsString()
  sha256?: string;

  @IsOptional()
  parts?: Array<{ partNumber: number; etag: string }>;
}

class MigrateSellerDto {
  @IsString()
  shopId!: string;

  @IsString()
  targetBucketId!: string;
}

@ApiTags('Storage & Cloudflare R2')
@ApiBearerAuth()
@Controller('storage')
export class StorageController {
  constructor(private readonly storageService: StorageService) {}

  // ---- ADMIN R2 BUCKET MANAGEMENT ----

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @RequirePermissions('storage:buckets:manage')
  @Post('admin/buckets')
  addBucket(@CurrentUser() user: AuthenticatedPrincipal, @Body() dto: AddBucketDto) {
    return this.storageService.addBucket(user.userId, dto);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @RequirePermissions('storage:buckets:manage')
  @Get('admin/buckets')
  listBuckets() {
    return this.storageService.listBuckets();
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @RequirePermissions('storage:buckets:manage')
  @Get('admin/buckets/:id')
  getBucketDetails(@Param('id') id: string) {
    return this.storageService.getBucketDetails(id);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @RequirePermissions('storage:buckets:manage')
  @Patch('admin/buckets/:id')
  updateBucket(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('id') id: string,
    @Body() dto: UpdateBucketDto,
  ) {
    return this.storageService.updateBucket(user.userId, id, dto);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @RequirePermissions('storage:buckets:manage')
  @Delete('admin/buckets/:id')
  removeBucket(@CurrentUser() user: AuthenticatedPrincipal, @Param('id') id: string) {
    return this.storageService.removeBucket(user.userId, id);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @RequirePermissions('storage:buckets:manage')
  @Post('admin/buckets/:id/test')
  testBucket(@CurrentUser() user: AuthenticatedPrincipal, @Param('id') id: string) {
    return this.storageService.runBucketTestSuite(user.userId, id);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @RequirePermissions('storage:buckets:manage')
  @Post('admin/buckets/:id/reconcile')
  reconcileBucket(@CurrentUser() user: AuthenticatedPrincipal, @Param('id') id: string) {
    return this.storageService.reconcileBucket(user.userId, id);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @RequirePermissions('storage:buckets:manage')
  @Post('admin/migrate')
  migrateSeller(@CurrentUser() user: AuthenticatedPrincipal, @Body() dto: MigrateSellerDto) {
    return this.storageService.migrateSellerBucket(user.userId, dto.shopId, dto.targetBucketId);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Get('admin/signed-download')
  adminSignedDownload(@Query('objectKey') objectKey: string) {
    return this.storageService.getSignedDownloadUrl(null, objectKey, true);
  }

  // ---- SELLER ISOLATED STORAGE ----

  @UseGuards(SellerTenantGuard)
  @Roles(UserRole.SELLER)
  @Get('seller/status')
  getSellerStatus(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.storageService.getSellerStorageStatus(user.shopId!);
  }

  @UseGuards(SellerTenantGuard)
  @Roles(UserRole.SELLER)
  @Post('seller/uploads/initiate')
  initiateUpload(@CurrentUser() user: AuthenticatedPrincipal, @Body() dto: InitiateUploadDto) {
    return this.storageService.initiateUpload(user.shopId!, dto);
  }

  @UseGuards(SellerTenantGuard)
  @Roles(UserRole.SELLER)
  @Post('seller/uploads/:uploadId/complete')
  completeUpload(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('uploadId') uploadId: string,
    @Body() dto: CompleteUploadDto,
  ) {
    return this.storageService.completeUpload(user.shopId!, uploadId, dto);
  }

  @UseGuards(SellerTenantGuard)
  @Roles(UserRole.SELLER)
  @Post('seller/uploads/:uploadId/abort')
  abortUpload(@CurrentUser() user: AuthenticatedPrincipal, @Param('uploadId') uploadId: string) {
    return this.storageService.abortUpload(user.shopId!, uploadId);
  }

  @UseGuards(SellerTenantGuard)
  @Roles(UserRole.SELLER)
  @Post('seller/uploads/direct')
  @UseInterceptors(FileInterceptor('file'))
  directUpload(
    @CurrentUser() user: AuthenticatedPrincipal,
    @UploadedFile() file: { buffer: Buffer; mimetype: string },
    @Body('category') category: MediaCategory,
    @Body('visibility') visibility: MediaVisibility,
    @Body('idempotencyKey') idempotencyKey: string,
  ) {
    return this.storageService.uploadBufferVerified(user.shopId!, {
      category: category || MediaCategory.PRODUCTS,
      visibility: visibility || MediaVisibility.PUBLIC,
      mimeType: file.mimetype,
      buffer: file.buffer,
      idempotencyKey: idempotencyKey || `${user.shopId}-${Date.now()}`,
    });
  }

  @UseGuards(SellerTenantGuard)
  @Roles(UserRole.SELLER)
  @Get('seller/signed-download')
  sellerSignedDownload(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Query('objectKey') objectKey: string,
  ) {
    return this.storageService.getSignedDownloadUrl(user.shopId!, objectKey, false);
  }

  @UseGuards(SellerTenantGuard)
  @Roles(UserRole.SELLER)
  @Delete('seller/objects')
  deleteSellerObject(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Query('objectKey') objectKey: string,
  ) {
    return this.storageService.deleteSellerObject(user.shopId!, objectKey);
  }
}

@Module({
  controllers: [StorageController, LocalMediaController],
  providers: [
    StorageService,
    {
      provide: R2_ADAPTER,
      useFactory: () =>
        process.env.R2_STORAGE_DRIVER === 'local'
          ? new LocalDiskR2Adapter()
          : new AwsSdkR2Adapter(),
    },
  ],
  exports: [StorageService, R2_ADAPTER],
})
export class StorageModule {}
