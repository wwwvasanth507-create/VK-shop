import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import {
  BucketHealth,
  BucketStatus,
  MediaCategory,
  MediaVisibility,
  RealtimeEventType,
  StorageAllocationStatus,
  UploadStatus,
} from '@vkshop/types';
import {
  DEFAULT_BUCKET_CAPACITY_BYTES,
  DEFAULT_SELLER_INITIAL_RESERVATION_BYTES,
} from '@vkshop/config';
import {
  assertObjectBelongsToShop,
  buildSellerObjectKey,
  calculateBucketMetrics,
  validateUploadRequest,
  verifyFileMagicBytes,
} from '@vkshop/shared';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CryptoService } from '../../common/crypto/crypto.service';
import { AuditService } from '../audit/audit.module';
import { NotificationsService } from '../notifications/notifications.module';
import { RealtimeService } from '../realtime/realtime.module';
import { IR2Adapter, R2_ADAPTER, R2Credentials } from './r2.adapter';
import { Prisma, StorageBucket } from '@prisma/client';

@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cryptoService: CryptoService,
    private readonly auditService: AuditService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeService,
    @Inject(R2_ADAPTER) private readonly r2: IR2Adapter,
  ) {}

  private decryptCreds(bucket: StorageBucket): R2Credentials {
    return {
      endpoint: bucket.endpoint,
      bucketName: bucket.bucketName,
      accessKeyId: this.cryptoService.decryptSecret(bucket.encryptedAccessKey),
      secretAccessKey: this.cryptoService.decryptSecret(bucket.encryptedSecretKey),
    };
  }

  private maskAccountId(accountId: string): string {
    if (accountId.length <= 8) return '****';
    return `${accountId.slice(0, 4)}...${accountId.slice(-4)}`;
  }

  private formatBucketSummary(bucket: StorageBucket & { _count?: { assignments: number } }) {
    const metrics = calculateBucketMetrics(
      bucket.capacityBytes,
      bucket.actualBytes,
      bucket.reservedBytes,
    );
    return {
      id: bucket.id,
      displayName: bucket.displayName,
      bucketName: bucket.bucketName,
      accountIdMasked: this.maskAccountId(bucket.cloudflareAccountId),
      endpoint: bucket.endpoint,
      publicBaseUrl: bucket.publicBaseUrl,
      capacityBytes: bucket.capacityBytes.toString(),
      actualBytes: bucket.actualBytes.toString(),
      reservedBytes: bucket.reservedBytes.toString(),
      availableBytes: metrics.availableBytes.toString(),
      usagePercent: metrics.usagePercent,
      triggeredThresholds: metrics.triggeredThresholds,
      priority: bucket.priority,
      status: bucket.status,
      health: bucket.health,
      assignedShopCount: bucket._count?.assignments ?? 0,
      lastHealthCheckAt: bucket.lastHealthCheckAt?.toISOString() ?? null,
      lastSuccessfulUploadAt: bucket.lastSuccessfulUploadAt?.toISOString() ?? null,
      lastReconciledAt: bucket.lastReconciledAt?.toISOString() ?? null,
      createdAt: bucket.createdAt.toISOString(),
    };
  }

  // ============================================================================
  // ADMIN: R2 BUCKET GOVERNANCE
  // ============================================================================

  async addBucket(
    actorId: string,
    input: {
      displayName: string;
      cloudflareAccountId: string;
      bucketName: string;
      endpoint: string;
      publicBaseUrl?: string;
      accessKeyId: string;
      secretAccessKey: string;
      capacityBytes?: string | number;
      priority?: number;
      skipConnectivityCheck?: boolean;
    },
  ) {
    const capacity = input.capacityBytes
      ? BigInt(input.capacityBytes)
      : DEFAULT_BUCKET_CAPACITY_BYTES;
    if (capacity <= 0n) {
      throw new BadRequestException('Bucket capacity must be positive');
    }

    const creds: R2Credentials = {
      endpoint: input.endpoint.trim(),
      bucketName: input.bucketName.trim(),
      accessKeyId: input.accessKeyId.trim(),
      secretAccessKey: input.secretAccessKey.trim(),
    };

    let health: BucketHealth = BucketHealth.UNKNOWN;
    if (!input.skipConnectivityCheck) {
      try {
        await this.r2.headBucket(creds);
        health = BucketHealth.HEALTHY;
      } catch (err) {
        this.logger.warn(`R2 connectivity check failed on addBucket: ${String(err)}`);
        health = BucketHealth.UNREACHABLE;
      }
    } else {
      health = BucketHealth.HEALTHY;
    }

    const bucket = await this.prisma.storageBucket.create({
      data: {
        displayName: input.displayName.trim(),
        cloudflareAccountId: input.cloudflareAccountId.trim(),
        bucketName: creds.bucketName,
        endpoint: creds.endpoint,
        publicBaseUrl: input.publicBaseUrl?.trim() || null,
        encryptedAccessKey: this.cryptoService.encryptSecret(creds.accessKeyId),
        encryptedSecretKey: this.cryptoService.encryptSecret(creds.secretAccessKey),
        capacityBytes: capacity,
        priority: input.priority ?? 100,
        status: BucketStatus.ACTIVE,
        health,
        lastHealthCheckAt: new Date(),
      },
      include: { _count: { select: { assignments: { where: { isActive: true } } } } },
    });

    await this.prisma.storageEvent.create({
      data: {
        bucketId: bucket.id,
        eventType: 'BUCKET_CONNECTED',
        severity: health === BucketHealth.HEALTHY ? 'INFO' : 'WARNING',
        message: `Bucket ${bucket.bucketName} connected (${health})`,
      },
    });

    await this.auditService.log({
      actorId,
      action: 'ADMIN_R2_BUCKET_ADDED',
      entityType: 'storage_bucket',
      entityId: bucket.id,
      details: { bucketName: bucket.bucketName, capacityBytes: capacity.toString(), health },
    });

    if (health === BucketHealth.HEALTHY) {
      await this.resumePendingAllocations(actorId);
    }

    return this.formatBucketSummary(bucket);
  }

  async listBuckets() {
    const buckets = await this.prisma.storageBucket.findMany({
      orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
      include: { _count: { select: { assignments: { where: { isActive: true } } } } },
    });
    return buckets.map((b) => this.formatBucketSummary(b));
  }

  async getBucketDetails(bucketId: string) {
    const bucket = await this.prisma.storageBucket.findUnique({
      where: { id: bucketId },
      include: {
        _count: { select: { assignments: { where: { isActive: true } } } },
        assignments: {
          where: { isActive: true },
          include: { shop: { select: { id: true, name: true, slug: true, status: true } } },
        },
        events: { orderBy: { createdAt: 'desc' }, take: 30 },
        uploads: { where: { status: 'FAILED' }, orderBy: { createdAt: 'desc' }, take: 20 },
      },
    });
    if (!bucket) throw new NotFoundException('Storage bucket not found');

    const recentObjects = await this.prisma.storageObject.findMany({
      where: { bucketId, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    return {
      bucket: this.formatBucketSummary(bucket),
      assignedShops: bucket.assignments.map((a) => ({
        assignmentId: a.id,
        shopId: a.shopId,
        prefix: a.prefix,
        status: a.status,
        allocatedAt: a.allocatedAt,
        shop: a.shop,
      })),
      recentFiles: recentObjects.map((o) => ({
        ...o,
        sizeBytes: o.sizeBytes.toString(),
      })),
      failedUploads: bucket.uploads.map((u) => ({
        ...u,
        declaredSizeBytes: u.declaredSizeBytes.toString(),
      })),
      events: bucket.events,
    };
  }

  async updateBucket(
    actorId: string,
    bucketId: string,
    input: {
      displayName?: string;
      status?: BucketStatus;
      priority?: number;
      capacityBytes?: string | number;
      publicBaseUrl?: string;
    },
  ) {
    const existing = await this.prisma.storageBucket.findUniqueOrThrow({ where: { id: bucketId } });
    const nextCap = input.capacityBytes !== undefined ? BigInt(input.capacityBytes) : existing.capacityBytes;
    if (nextCap < existing.actualBytes) {
      throw new BadRequestException('New capacity cannot be lower than current actual usage');
    }

    const updated = await this.prisma.storageBucket.update({
      where: { id: bucketId },
      data: {
        ...(input.displayName ? { displayName: input.displayName.trim() } : {}),
        ...(input.status ? { status: input.status } : {}),
        ...(input.priority !== undefined ? { priority: input.priority } : {}),
        ...(input.capacityBytes !== undefined ? { capacityBytes: nextCap } : {}),
        ...(input.publicBaseUrl !== undefined ? { publicBaseUrl: input.publicBaseUrl || null } : {}),
      },
      include: { _count: { select: { assignments: { where: { isActive: true } } } } },
    });

    await this.auditService.log({
      actorId,
      action: 'ADMIN_R2_BUCKET_UPDATED',
      entityType: 'storage_bucket',
      entityId: bucketId,
      details: { status: updated.status, priority: updated.priority, capacityBytes: updated.capacityBytes.toString() },
    });

    if (updated.status === BucketStatus.ACTIVE && updated.health === BucketHealth.HEALTHY) {
      await this.resumePendingAllocations(actorId);
    }

    return this.formatBucketSummary(updated);
  }

  async removeBucket(actorId: string, bucketId: string) {
    const activeAssignments = await this.prisma.sellerStorageAssignment.count({
      where: { bucketId, isActive: true },
    });
    if (activeAssignments > 0) {
      throw new ConflictException(
        'Cannot remove bucket with active seller assignments; migrate sellers first',
      );
    }
    const activeObjects = await this.prisma.storageObject.count({
      where: { bucketId, deletedAt: null },
    });
    if (activeObjects > 0) {
      throw new ConflictException('Cannot remove bucket that still tracks non-deleted objects');
    }

    await this.prisma.storageBucket.delete({ where: { id: bucketId } });
    await this.auditService.log({
      actorId,
      action: 'ADMIN_R2_BUCKET_REMOVED',
      entityType: 'storage_bucket',
      entityId: bucketId,
    });
    return { removed: true };
  }

  async runBucketTestSuite(actorId: string, bucketId: string) {
    const bucket = await this.prisma.storageBucket.findUniqueOrThrow({ where: { id: bucketId } });
    const creds = this.decryptCreds(bucket);
    const probeKey = `_healthchecks/${crypto.randomUUID()}.txt`;
    const probePayload = Buffer.from(`vkshop-probe-${Date.now()}`, 'utf8');

    const results = {
      connectivity: false,
      upload: false,
      download: false,
      delete: false,
      error: null as string | null,
    };

    try {
      await this.r2.headBucket(creds);
      results.connectivity = true;

      await this.r2.putObject(creds, probeKey, probePayload, 'text/plain');
      results.upload = true;

      const downloaded = await this.r2.getObject(creds, probeKey);
      results.download = downloaded.equals(probePayload);
      if (!results.download) {
        throw new Error('Downloaded probe payload mismatch');
      }

      await this.r2.deleteObject(creds, probeKey);
      results.delete = true;

      await this.prisma.storageBucket.update({
        where: { id: bucketId },
        data: { health: BucketHealth.HEALTHY, lastHealthCheckAt: new Date() },
      });
    } catch (err) {
      results.error = err instanceof Error ? err.message : String(err);
      await this.prisma.storageBucket.update({
        where: { id: bucketId },
        data: { health: BucketHealth.UNREACHABLE, lastHealthCheckAt: new Date() },
      });
    }

    await this.prisma.storageEvent.create({
      data: {
        bucketId,
        eventType: 'BUCKET_TEST_SUITE',
        severity: results.delete ? 'INFO' : 'CRITICAL',
        message: results.delete
          ? `R2 bucket ${bucket.bucketName} passed connectivity, upload, download, delete`
          : `R2 bucket ${bucket.bucketName} probe failed: ${results.error}`,
        metadata: results as unknown as Prisma.InputJsonValue,
      },
    });

    await this.auditService.log({
      actorId,
      action: 'ADMIN_R2_BUCKET_TESTED',
      entityType: 'storage_bucket',
      entityId: bucketId,
      details: results,
    });

    return results;
  }

  // ============================================================================
  // AUTOMATIC CAPACITY-AWARE SELLER BUCKET ALLOCATION (1 BUCKET PER SELLER)
  // ============================================================================

  async assignBucketForSeller(
    shopId: string,
    requiredInitialBytes: bigint = DEFAULT_SELLER_INITIAL_RESERVATION_BYTES,
    actorId?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.sellerStorageAssignment.findFirst({
        where: { shopId, isActive: true, status: StorageAllocationStatus.ASSIGNED, bucketId: { not: null } },
        include: { bucket: true },
      });
      if (existing && existing.bucket) {
        return {
          status: StorageAllocationStatus.ASSIGNED,
          assignmentId: existing.id,
          bucketId: existing.bucketId,
          bucketName: existing.bucket.bucketName,
          prefix: existing.prefix,
        };
      }

      const candidates = await tx.storageBucket.findMany({
        where: {
          status: BucketStatus.ACTIVE,
          health: { in: [BucketHealth.HEALTHY, BucketHealth.UNKNOWN] },
        },
        orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
      });

      let chosenBucket: StorageBucket | null = null;
      for (const candidate of candidates) {
        // Row-level lock inside transaction prevents concurrent race over-allocation
        const lockedRows = await tx.$queryRaw<Array<{ id: string; capacity_bytes: bigint; actual_bytes: bigint; reserved_bytes: bigint }>>`
          SELECT id, capacity_bytes, actual_bytes, reserved_bytes
          FROM storage_buckets
          WHERE id = ${candidate.id}::uuid
          FOR UPDATE
        `;
        const row = lockedRows[0];
        if (!row) continue;

        const metrics = calculateBucketMetrics(
          BigInt(row.capacity_bytes),
          BigInt(row.actual_bytes),
          BigInt(row.reserved_bytes),
        );

        if (metrics.availableBytes >= requiredInitialBytes && !metrics.isFull) {
          chosenBucket = candidate;
          break;
        } else if (metrics.availableBytes === 0n || metrics.isFull) {
          await tx.storageBucket.update({
            where: { id: candidate.id },
            data: { status: BucketStatus.FULL },
          });
          await tx.storageEvent.create({
            data: {
              bucketId: candidate.id,
              shopId,
              eventType: 'BUCKET_FULL',
              severity: 'WARNING',
              message: `Bucket ${candidate.bucketName} reached capacity; routing new sellers to next bucket`,
            },
          });
        }
      }

      const prefix = `shops/${shopId.toLowerCase()}/`;

      if (!chosenBucket) {
        // Deactivate any stale pending row, then record PENDING_BUCKET without losing any data
        await tx.sellerStorageAssignment.updateMany({
          where: { shopId, isActive: true },
          data: { isActive: false, deactivatedAt: new Date() },
        });
        const pending = await tx.sellerStorageAssignment.create({
          data: {
            shopId,
            bucketId: null,
            status: StorageAllocationStatus.PENDING_BUCKET,
            prefix,
            isActive: true,
          },
        });
        await tx.storageEvent.create({
          data: {
            shopId,
            eventType: 'NO_BUCKET_AVAILABLE',
            severity: 'CRITICAL',
            message: `No healthy R2 bucket with capacity for shop ${shopId}; marked PENDING_BUCKET`,
          },
        });
        return {
          status: StorageAllocationStatus.PENDING_BUCKET,
          assignmentId: pending.id,
          bucketId: null,
          bucketName: null,
          prefix,
        };
      }

      // Deactivate previous pending allocation if resuming
      await tx.sellerStorageAssignment.updateMany({
        where: { shopId, isActive: true },
        data: { isActive: false, deactivatedAt: new Date() },
      });

      const assignment = await tx.sellerStorageAssignment.create({
        data: {
          shopId,
          bucketId: chosenBucket.id,
          status: StorageAllocationStatus.ASSIGNED,
          prefix,
          isActive: true,
        },
      });

      await tx.storageBucket.update({
        where: { id: chosenBucket.id },
        data: { reservedBytes: { increment: requiredInitialBytes } },
      });

      await tx.storageReservation.create({
        data: {
          bucketId: chosenBucket.id,
          shopId,
          reservedBytes: requiredInitialBytes,
          purpose: 'SELLER_ONBOARDING_QUOTA',
          status: 'ACTIVE',
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        },
      });

      await tx.storageEvent.create({
        data: {
          bucketId: chosenBucket.id,
          shopId,
          eventType: 'SELLER_BUCKET_ASSIGNED',
          severity: 'INFO',
          message: `Assigned shop ${shopId} to bucket ${chosenBucket.bucketName}`,
          metadata: { actorId, prefix },
        },
      });

      return {
        status: StorageAllocationStatus.ASSIGNED,
        assignmentId: assignment.id,
        bucketId: chosenBucket.id,
        bucketName: chosenBucket.bucketName,
        prefix,
      };
    });
  }

  async resumePendingAllocations(actorId?: string) {
    const pendingShops = await this.prisma.sellerStorageAssignment.findMany({
      where: { isActive: true, status: StorageAllocationStatus.PENDING_BUCKET },
      select: { shopId: true },
    });

    const results = [];
    for (const row of pendingShops) {
      const res = await this.assignBucketForSeller(
        row.shopId,
        DEFAULT_SELLER_INITIAL_RESERVATION_BYTES,
        actorId,
      );
      results.push({ shopId: row.shopId, ...res });
    }
    return results;
  }

  // ============================================================================
  // TRANSACTIONAL UPLOAD ENGINE (RESERVATIONS, VALIDATION, MULTIPART, ALERTS)
  // ============================================================================

  async getSellerStorageStatus(shopId: string) {
    const assignment = await this.prisma.sellerStorageAssignment.findFirst({
      where: { shopId, isActive: true },
      include: { bucket: true },
    });
    if (!assignment) {
      return { status: 'UNASSIGNED', bucket: null, usedByShopBytes: '0' };
    }
    const shopObjects = await this.prisma.storageObject.aggregate({
      where: { shopId, deletedAt: null },
      _sum: { sizeBytes: true },
      _count: true,
    });
    return {
      status: assignment.status,
      prefix: assignment.prefix,
      usedByShopBytes: (shopObjects._sum.sizeBytes ?? 0n).toString(),
      objectCount: shopObjects._count,
      bucket: assignment.bucket ? this.formatBucketSummary(assignment.bucket) : null,
    };
  }

  async initiateUpload(
    shopId: string,
    input: {
      category: MediaCategory;
      visibility: MediaVisibility;
      mimeType: string;
      sizeBytes: number;
      idempotencyKey: string;
      multipart?: boolean;
    },
  ) {
    validateUploadRequest(input.category, input.mimeType, input.sizeBytes);

    if (input.category === MediaCategory.DOCUMENTS && input.visibility === MediaVisibility.PUBLIC) {
      throw new ForbiddenException('Seller documents must always use PRIVATE visibility');
    }

    const existingUpload = await this.prisma.storageUpload.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (existingUpload) {
      if (existingUpload.shopId !== shopId) {
        throw new ForbiddenException('Idempotency key belongs to another tenant');
      }
      return {
        uploadId: existingUpload.id,
        objectKey: existingUpload.objectKey,
        status: existingUpload.status,
        multipartUploadId: existingUpload.multipartUploadId,
      };
    }

    const requestedBytes = BigInt(input.sizeBytes);
    const objectUuid = crypto.randomUUID();
    const objectKey = buildSellerObjectKey(shopId, input.category, objectUuid, input.mimeType);

    const reserved = await this.prisma.$transaction(async (tx) => {
      const assignment = await tx.sellerStorageAssignment.findFirst({
        where: { shopId, isActive: true },
      });
      if (!assignment || assignment.status !== StorageAllocationStatus.ASSIGNED || !assignment.bucketId) {
        throw new ConflictException(
          'Seller storage allocation is pending or unassigned. Please await Admin bucket allocation.',
        );
      }

      const lockedRows = await tx.$queryRaw<
        Array<{ id: string; bucket_name: string; capacity_bytes: bigint; actual_bytes: bigint; reserved_bytes: bigint; status: string }>
      >`
        SELECT id, bucket_name, capacity_bytes, actual_bytes, reserved_bytes, status
        FROM storage_buckets
        WHERE id = ${assignment.bucketId}::uuid
        FOR UPDATE
      `;
      const bucketRow = lockedRows[0];
      if (!bucketRow || bucketRow.status === BucketStatus.DISABLED) {
        throw new ConflictException('Assigned storage bucket is currently unavailable');
      }

      const metrics = calculateBucketMetrics(
        BigInt(bucketRow.capacity_bytes),
        BigInt(bucketRow.actual_bytes),
        BigInt(bucketRow.reserved_bytes),
      );

      if (metrics.availableBytes < requestedBytes) {
        await tx.storageEvent.create({
          data: {
            bucketId: bucketRow.id,
            shopId,
            eventType: 'BUCKET_CAPACITY_EXCEEDED_ATTEMPT',
            severity: 'CRITICAL',
            message: `Blocked upload (${requestedBytes} bytes) for shop ${shopId}: only ${metrics.availableBytes} bytes available in ${bucketRow.bucket_name}`,
          },
        });
        throw new ConflictException(
          'Assigned storage bucket is full. Admin has been alerted to migrate your shop.',
        );
      }

      const upload = await tx.storageUpload.create({
        data: {
          bucketId: bucketRow.id,
          shopId,
          objectKey,
          category: input.category,
          visibility: input.visibility,
          declaredMimeType: input.mimeType,
          declaredSizeBytes: requestedBytes,
          idempotencyKey: input.idempotencyKey,
          status: UploadStatus.RESERVED,
        },
      });

      await tx.storageReservation.create({
        data: {
          bucketId: bucketRow.id,
          shopId,
          uploadId: upload.id,
          reservedBytes: requestedBytes,
          purpose: 'UPLOAD',
          status: 'ACTIVE',
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      });

      await tx.storageBucket.update({
        where: { id: bucketRow.id },
        data: { reservedBytes: { increment: requestedBytes } },
      });

      return { upload, bucketId: bucketRow.id };
    });

    const bucket = await this.prisma.storageBucket.findUniqueOrThrow({
      where: { id: reserved.bucketId },
    });
    const creds = this.decryptCreds(bucket);

    if (input.multipart) {
      const multipartUploadId = await this.r2.createMultipartUpload(creds, objectKey, input.mimeType);
      await this.prisma.storageUpload.update({
        where: { id: reserved.upload.id },
        data: { multipartUploadId, status: UploadStatus.UPLOADING },
      });
      return {
        uploadId: reserved.upload.id,
        objectKey,
        multipartUploadId,
        bucketId: bucket.id,
      };
    }

    const signedPutUrl = await this.r2.getSignedPutUrl(creds, objectKey, input.mimeType, 900);
    await this.prisma.storageUpload.update({
      where: { id: reserved.upload.id },
      data: { status: UploadStatus.UPLOADING },
    });

    return {
      uploadId: reserved.upload.id,
      objectKey,
      signedPutUrl,
      bucketId: bucket.id,
      expiresInSeconds: 900,
    };
  }

  async uploadBufferVerified(
    shopId: string,
    input: {
      category: MediaCategory;
      visibility: MediaVisibility;
      mimeType: string;
      buffer: Buffer;
      idempotencyKey: string;
    },
  ) {
    validateUploadRequest(input.category, input.mimeType, input.buffer.length);
    if (!verifyFileMagicBytes(input.buffer, input.mimeType)) {
      throw new BadRequestException('File magic bytes do not match declared MIME type');
    }

    const init = await this.initiateUpload(shopId, {
      category: input.category,
      visibility: input.visibility,
      mimeType: input.mimeType,
      sizeBytes: input.buffer.length,
      idempotencyKey: input.idempotencyKey,
    });

    const upload = await this.prisma.storageUpload.findUniqueOrThrow({ where: { id: init.uploadId } });
    const bucket = await this.prisma.storageBucket.findUniqueOrThrow({ where: { id: upload.bucketId } });
    const creds = this.decryptCreds(bucket);

    await this.r2.putObject(creds, upload.objectKey, input.buffer, input.mimeType);
    const sha256 = crypto.createHash('sha256').update(input.buffer).digest('hex');

    return this.completeUpload(shopId, upload.id, { sha256 });
  }

  async completeUpload(
    shopId: string,
    uploadId: string,
    options?: {
      sha256?: string;
      parts?: Array<{ partNumber: number; etag: string }>;
    },
  ) {
    const upload = await this.prisma.storageUpload.findUnique({ where: { id: uploadId } });
    if (!upload || upload.shopId !== shopId) {
      throw new NotFoundException('Upload session not found for this shop');
    }
    if (upload.status === UploadStatus.COMPLETED) {
      const existingObj = await this.prisma.storageObject.findUnique({
        where: { objectKey: upload.objectKey },
      });
      return { uploadId: upload.id, objectKey: upload.objectKey, object: existingObj };
    }

    assertObjectBelongsToShop(upload.objectKey, shopId);
    const bucket = await this.prisma.storageBucket.findUniqueOrThrow({ where: { id: upload.bucketId } });
    const creds = this.decryptCreds(bucket);

    if (upload.multipartUploadId && options?.parts?.length) {
      await this.r2.completeMultipartUpload(
        creds,
        upload.objectKey,
        upload.multipartUploadId,
        options.parts,
      );
    }

    const head = await this.r2.headObject(creds, upload.objectKey);
    const actualSize = BigInt(head.contentLength);
    if (actualSize <= 0n) {
      throw new BadRequestException('Uploaded object is empty');
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<
        Array<{ id: string; capacity_bytes: bigint; actual_bytes: bigint; reserved_bytes: bigint }>
      >`
        SELECT id, capacity_bytes, actual_bytes, reserved_bytes
        FROM storage_buckets
        WHERE id = ${bucket.id}::uuid
        FOR UPDATE
      `;
      const row = lockedRows[0];
      const reservation = await tx.storageReservation.findFirst({
        where: { uploadId: upload.id, status: 'ACTIVE' },
      });
      const releasedBytes = reservation ? reservation.reservedBytes : 0n;
      const nextReserved =
        BigInt(row.reserved_bytes) > releasedBytes ? BigInt(row.reserved_bytes) - releasedBytes : 0n;
      const nextActual = BigInt(row.actual_bytes) + actualSize;

      if (nextActual > BigInt(row.capacity_bytes)) {
        throw new ConflictException('Actual uploaded bytes exceed bucket capacity limit');
      }

      if (reservation) {
        await tx.storageReservation.update({
          where: { id: reservation.id },
          data: { status: 'COMMITTED', releasedAt: new Date() },
        });
      }

      const metrics = calculateBucketMetrics(BigInt(row.capacity_bytes), nextActual, nextReserved);
      await tx.storageBucket.update({
        where: { id: bucket.id },
        data: {
          actualBytes: nextActual,
          reservedBytes: nextReserved,
          lastSuccessfulUploadAt: new Date(),
          ...(metrics.isFull ? { status: BucketStatus.FULL } : {}),
        },
      });

      const storageObj = await tx.storageObject.upsert({
        where: { objectKey: upload.objectKey },
        update: {
          sizeBytes: actualSize,
          etag: head.etag,
          sha256: options?.sha256,
          deletedAt: null,
        },
        create: {
          bucketId: bucket.id,
          shopId,
          objectKey: upload.objectKey,
          category: upload.category,
          visibility: upload.visibility,
          mimeType: upload.declaredMimeType,
          sizeBytes: actualSize,
          etag: head.etag,
          sha256: options?.sha256,
        },
      });

      await tx.storageUpload.update({
        where: { id: upload.id },
        data: {
          status: UploadStatus.COMPLETED,
          actualSizeBytes: actualSize,
          completedAt: new Date(),
        },
      });

      return { storageObj, metrics };
    });

    await this.emitThresholdAlerts(bucket.id, bucket.bucketName, result.metrics.triggeredThresholds, result.metrics.usagePercent);

    return {
      uploadId: upload.id,
      objectKey: upload.objectKey,
      sizeBytes: actualSize.toString(),
      visibility: upload.visibility,
      publicUrl:
        upload.visibility === MediaVisibility.PUBLIC
          ? this.buildPublicUrl(bucket, upload.objectKey)
          : null,
    };
  }

  async abortUpload(shopId: string, uploadId: string, reason = 'Cancelled by seller') {
    const upload = await this.prisma.storageUpload.findUnique({ where: { id: uploadId } });
    if (!upload || upload.shopId !== shopId) {
      throw new NotFoundException('Upload not found');
    }
    if (upload.status === UploadStatus.COMPLETED) {
      throw new ConflictException('Completed upload cannot be aborted');
    }

    const bucket = await this.prisma.storageBucket.findUniqueOrThrow({ where: { id: upload.bucketId } });
    if (upload.multipartUploadId) {
      await this.r2
        .abortMultipartUpload(this.decryptCreds(bucket), upload.objectKey, upload.multipartUploadId)
        .catch(() => undefined);
    }

    await this.prisma.$transaction(async (tx) => {
      const res = await tx.storageReservation.findFirst({
        where: { uploadId: upload.id, status: 'ACTIVE' },
      });
      if (res) {
        await tx.storageReservation.update({
          where: { id: res.id },
          data: { status: 'RELEASED', releasedAt: new Date() },
        });
        await tx.$executeRaw`
          UPDATE storage_buckets
          SET reserved_bytes = GREATEST(0, reserved_bytes - ${res.reservedBytes})
          WHERE id = ${bucket.id}::uuid
        `;
      }
      await tx.storageUpload.update({
        where: { id: upload.id },
        data: { status: UploadStatus.CANCELLED, failureReason: reason },
      });
    });

    return { cancelled: true, uploadId };
  }

  async getSignedDownloadUrl(shopId: string | null, objectKey: string, isAdmin = false) {
    const obj = await this.prisma.storageObject.findUnique({
      where: { objectKey },
      include: { bucket: true },
    });
    if (!obj || obj.deletedAt) {
      throw new NotFoundException('Object not found');
    }
    if (obj.visibility === MediaVisibility.PRIVATE && !isAdmin) {
      if (!shopId || obj.shopId !== shopId) {
        throw new ForbiddenException('Private object access denied');
      }
    }
    const creds = this.decryptCreds(obj.bucket);
    const url = await this.r2.getSignedGetUrl(creds, obj.objectKey, 300);
    return { url, expiresInSeconds: 300 };
  }

  async deleteSellerObject(shopId: string, objectKey: string) {
    try {
      assertObjectBelongsToShop(objectKey, shopId);
    } catch {
      throw new ForbiddenException('Cross-tenant object access denied');
    }
    const obj = await this.prisma.storageObject.findUnique({
      where: { objectKey },
      include: { bucket: true },
    });
    if (!obj || obj.shopId !== shopId || obj.deletedAt) {
      throw new NotFoundException('Object not found in seller prefix');
    }

    await this.r2.deleteObject(this.decryptCreds(obj.bucket), obj.objectKey);
    await this.prisma.$transaction(async (tx) => {
      await tx.storageObject.update({
        where: { id: obj.id },
        data: { deletedAt: new Date() },
      });
      await tx.$executeRaw`
        UPDATE storage_buckets
        SET actual_bytes = GREATEST(0, actual_bytes - ${obj.sizeBytes})
        WHERE id = ${obj.bucketId}::uuid
      `;
    });

    return { deleted: true, objectKey };
  }

  // ============================================================================
  // STORAGE RECONCILIATION & CONTROLLED ADMIN SELLER MIGRATION
  // ============================================================================

  async reconcileBucket(actorId: string, bucketId: string) {
    const bucket = await this.prisma.storageBucket.findUniqueOrThrow({ where: { id: bucketId } });
    const creds = this.decryptCreds(bucket);
    const r2Objects = await this.r2.listObjects(creds);

    const dbObjects = await this.prisma.storageObject.findMany({
      where: { bucketId, deletedAt: null },
    });
    const dbByKey = new Map(dbObjects.map((o) => [o.objectKey, o]));

    let totalActualBytes = 0n;
    const orphanedKeys: string[] = [];

    for (const remote of r2Objects) {
      if (remote.key.startsWith('_healthchecks/')) continue;
      totalActualBytes += BigInt(remote.size);
      if (!dbByKey.has(remote.key)) {
        orphanedKeys.push(remote.key);
        await this.prisma.storageObject.upsert({
          where: { objectKey: remote.key },
          update: { sizeBytes: BigInt(remote.size), isOrphaned: true },
          create: {
            bucketId,
            objectKey: remote.key,
            category: 'unknown',
            visibility: MediaVisibility.PRIVATE,
            mimeType: 'application/octet-stream',
            sizeBytes: BigInt(remote.size),
            etag: remote.etag,
            isOrphaned: true,
          },
        });
      }
    }

    await this.prisma.storageBucket.update({
      where: { id: bucketId },
      data: { actualBytes: totalActualBytes, lastReconciledAt: new Date() },
    });

    await this.auditService.log({
      actorId,
      action: 'ADMIN_R2_BUCKET_RECONCILED',
      entityType: 'storage_bucket',
      entityId: bucketId,
      details: {
        remoteCount: r2Objects.length,
        totalActualBytes: totalActualBytes.toString(),
        orphanedCount: orphanedKeys.length,
      },
    });

    return {
      bucketId,
      remoteObjectCount: r2Objects.length,
      totalActualBytes: totalActualBytes.toString(),
      orphanedKeys,
    };
  }

  async migrateSellerBucket(actorId: string, shopId: string, targetBucketId: string) {
    const currentAssignment = await this.prisma.sellerStorageAssignment.findFirst({
      where: { shopId, isActive: true, bucketId: { not: null } },
      include: { bucket: true },
    });
    if (!currentAssignment || !currentAssignment.bucket) {
      throw new NotFoundException('Seller has no active source bucket assignment');
    }
    if (currentAssignment.bucketId === targetBucketId) {
      throw new BadRequestException('Source and destination buckets must be different');
    }

    const sourceBucket = currentAssignment.bucket;
    const targetBucket = await this.prisma.storageBucket.findUniqueOrThrow({
      where: { id: targetBucketId },
    });
    if (targetBucket.status !== BucketStatus.ACTIVE || targetBucket.health === BucketHealth.UNREACHABLE) {
      throw new ConflictException('Destination bucket must be ACTIVE and HEALTHY');
    }

    const sellerObjects = await this.prisma.storageObject.findMany({
      where: { shopId, bucketId: sourceBucket.id, deletedAt: null },
    });
    const totalBytes = sellerObjects.reduce((acc, obj) => acc + obj.sizeBytes, 0n);

    const targetMetrics = calculateBucketMetrics(
      targetBucket.capacityBytes,
      targetBucket.actualBytes,
      targetBucket.reservedBytes,
    );
    if (targetMetrics.availableBytes < totalBytes) {
      throw new ConflictException('Destination bucket does not have sufficient capacity');
    }

    const sourceCreds = this.decryptCreds(sourceBucket);
    const targetCreds = this.decryptCreds(targetBucket);
    const copiedKeys: string[] = [];

    try {
      for (const obj of sellerObjects) {
        await this.r2.copyObject(sourceCreds, targetCreds, obj.objectKey);
        const destHead = await this.r2.headObject(targetCreds, obj.objectKey);
        if (BigInt(destHead.contentLength) !== obj.sizeBytes) {
          throw new Error(`Checksum/size verification failed for ${obj.objectKey}`);
        }
        copiedKeys.push(obj.objectKey);
      }

      // Atomically flip SellerStorageAssignment (1-bucket rule preserved!)
      await this.prisma.$transaction(async (tx) => {
        await tx.sellerStorageAssignment.update({
          where: { id: currentAssignment.id },
          data: { isActive: false, deactivatedAt: new Date() },
        });
        await tx.sellerStorageAssignment.create({
          data: {
            shopId,
            bucketId: targetBucket.id,
            status: StorageAllocationStatus.ASSIGNED,
            prefix: currentAssignment.prefix,
            migratedFrom: sourceBucket.id,
            isActive: true,
          },
        });
        await tx.storageObject.updateMany({
          where: { shopId, bucketId: sourceBucket.id, deletedAt: null },
          data: { bucketId: targetBucket.id },
        });
        await tx.storageBucket.update({
          where: { id: targetBucket.id },
          data: { actualBytes: { increment: totalBytes } },
        });
        await tx.$executeRaw`
          UPDATE storage_buckets
          SET actual_bytes = GREATEST(0, actual_bytes - ${totalBytes})
          WHERE id = ${sourceBucket.id}::uuid
        `;
      });
    } catch (err) {
      // Rollback any copied objects in destination on verification failure; keep source intact!
      for (const key of copiedKeys) {
        await this.r2.deleteObject(targetCreds, key).catch(() => undefined);
      }
      throw err;
    }

    // Only delete old objects from source bucket AFTER atomic verification & DB switch
    for (const key of copiedKeys) {
      await this.r2.deleteObject(sourceCreds, key).catch((err) => {
        this.logger.warn(`Cleanup warning on source key ${key}: ${String(err)}`);
      });
    }

    await this.auditService.log({
      actorId,
      action: 'ADMIN_R2_SELLER_MIGRATED',
      entityType: 'seller_storage_assignment',
      entityId: shopId,
      shopId,
      details: {
        fromBucketId: sourceBucket.id,
        toBucketId: targetBucket.id,
        migratedObjects: copiedKeys.length,
        migratedBytes: totalBytes.toString(),
      },
    });

    return {
      migrated: true,
      shopId,
      fromBucketId: sourceBucket.id,
      toBucketId: targetBucket.id,
      migratedObjects: copiedKeys.length,
      migratedBytes: totalBytes.toString(),
    };
  }

  private buildPublicUrl(bucket: StorageBucket, objectKey: string): string {
    if (bucket.publicBaseUrl) {
      return `${bucket.publicBaseUrl.replace(/\/$/, '')}/${objectKey}`;
    }
    const base = process.env.MEDIA_BASE_URL || 'http://localhost:4000/media';
    return `${base.replace(/\/$/, '')}/${objectKey}`;
  }

  private async emitThresholdAlerts(
    bucketId: string,
    bucketName: string,
    thresholds: number[],
    usagePercent: number,
  ) {
    if (thresholds.length === 0) return;
    const highest = Math.max(...thresholds);
    const severity = highest >= 95 ? 'CRITICAL' : 'WARNING';

    await this.prisma.storageEvent.create({
      data: {
        bucketId,
        eventType: `CAPACITY_THRESHOLD_${highest}`,
        severity,
        message: `Bucket ${bucketName} usage is at ${usagePercent.toFixed(2)}% (threshold ${highest}%)`,
      },
    });

    await this.realtime.publishEvent({
      type: RealtimeEventType.STORAGE_ALERT,
      aggregateType: 'storage_bucket',
      aggregateId: bucketId,
      payload: { bucketId, bucketName, threshold: highest, usagePercent },
    });

    if (highest >= 85) {
      await this.notifications.notifyAdmins({
        eventType: 'STORAGE_ALERT',
        titleEn: `R2 Bucket ${bucketName} at ${usagePercent.toFixed(1)}%`,
        titleTa: `R2 வாளி ${bucketName} ${usagePercent.toFixed(1)}% நிரம்பியுள்ளது`,
        bodyEn: 'Connect or prioritize an additional R2 bucket to prevent upload blocks.',
        bodyTa: 'பதிவேற்றத் தடைகளைத் தவிர்க்க கூடுதல் R2 வாளியை இணைக்கவும்.',
        data: { bucketId, threshold: highest },
      });
    }
  }
}
