import { MediaCategory } from '@vkshop/types';
import {
  ALLOWED_MIME_TYPES,
  EXTENSION_BY_MIME,
  MAX_UPLOAD_SIZE_BYTES,
  STORAGE_ALERT_THRESHOLDS,
} from '@vkshop/config';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface BucketCapacityMetrics {
  capacityBytes: bigint;
  actualBytes: bigint;
  reservedBytes: bigint;
  usedBytes: bigint;
  availableBytes: bigint;
  usagePercent: number;
  triggeredThresholds: number[];
  isFull: boolean;
}

/**
 * Computes byte-accurate capacity metrics for an R2 bucket.
 * Available = max(0, capacity - (actual + reserved)).
 */
export function calculateBucketMetrics(
  capacityBytes: bigint,
  actualBytes: bigint,
  reservedBytes: bigint,
): BucketCapacityMetrics {
  const safeActual = actualBytes < 0n ? 0n : actualBytes;
  const safeReserved = reservedBytes < 0n ? 0n : reservedBytes;
  const usedBytes = safeActual + safeReserved;
  const availableBytes = capacityBytes > usedBytes ? capacityBytes - usedBytes : 0n;
  const usagePercent =
    capacityBytes > 0n
      ? Math.min(100, Number((usedBytes * 10000n) / capacityBytes) / 100)
      : 100;

  const triggeredThresholds = STORAGE_ALERT_THRESHOLDS.filter(
    (threshold) => usagePercent >= threshold,
  );

  return {
    capacityBytes,
    actualBytes: safeActual,
    reservedBytes: safeReserved,
    usedBytes,
    availableBytes,
    usagePercent,
    triggeredThresholds,
    isFull: availableBytes === 0n || usagePercent >= 100,
  };
}

/**
 * Generates an isolated seller object key. Never uses client-supplied filenames.
 * Format: shops/{shopUuid}/{category}/{objectUuid}.{ext}
 */
export function buildSellerObjectKey(
  shopUuid: string,
  category: MediaCategory,
  objectUuid: string,
  mimeType: string,
): string {
  if (!UUID_REGEX.test(shopUuid)) {
    throw new Error('Invalid shop UUID for object key');
  }
  if (!UUID_REGEX.test(objectUuid)) {
    throw new Error('Invalid object UUID for object key');
  }
  const allowed = ALLOWED_MIME_TYPES[category];
  if (!allowed || !allowed.includes(mimeType)) {
    throw new Error(`Unsupported MIME type "${mimeType}" for category "${category}"`);
  }
  const ext = EXTENSION_BY_MIME[mimeType];
  if (!ext) {
    throw new Error(`No safe extension mapping for MIME type "${mimeType}"`);
  }
  return `shops/${shopUuid.toLowerCase()}/${category}/${objectUuid.toLowerCase()}.${ext}`;
}

export function assertObjectBelongsToShop(objectKey: string, shopUuid: string): void {
  const expectedPrefix = `shops/${shopUuid.toLowerCase()}/`;
  if (!objectKey.startsWith(expectedPrefix) || objectKey.includes('..')) {
    throw new Error('Cross-tenant object access denied');
  }
}

export function validateUploadRequest(
  category: MediaCategory,
  mimeType: string,
  sizeBytes: number,
): void {
  const allowed = ALLOWED_MIME_TYPES[category];
  if (!allowed) {
    throw new Error(`Invalid media category: ${category}`);
  }
  if (!allowed.includes(mimeType)) {
    throw new Error(`MIME type ${mimeType} not allowed for ${category}`);
  }
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    throw new Error('Upload size must be positive');
  }
  const maxBytes = MAX_UPLOAD_SIZE_BYTES[category];
  if (sizeBytes > maxBytes) {
    throw new Error(`File size ${sizeBytes} exceeds limit of ${maxBytes} bytes`);
  }
}

export function formatBytes(bytes: bigint | number): string {
  const value = typeof bytes === 'bigint' ? Number(bytes) : bytes;
  if (value <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(value) / Math.log(1024)));
  const scaled = value / Math.pow(1024, i);
  return `${scaled.toFixed(i === 0 ? 0 : 2)} ${units[i]}`;
}
