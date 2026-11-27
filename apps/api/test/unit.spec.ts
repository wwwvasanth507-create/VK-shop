import { ConfigService } from '@nestjs/config';
import * as crypto from 'node:crypto';
import { CryptoService } from '../src/common/crypto/crypto.service';
import {
  buildSellerObjectKey,
  calculateBucketMetrics,
  calculateOrderPricing,
  validateUploadRequest,
  verifyFileMagicBytes,
} from '@vkshop/shared';
import { DEFAULT_BUCKET_CAPACITY_BYTES } from '@vkshop/config';
import { MediaCategory } from '@vkshop/types';

describe('VK Shop Core Unit Tests', () => {
  const config = new ConfigService({
    MASTER_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  });
  const cryptoService = new CryptoService(config);

  it('hashes and verifies passwords with Argon2id', async () => {
    const hash = await cryptoService.hashPassword('StrongPass!2026');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await cryptoService.verifyPassword(hash, 'StrongPass!2026')).toBe(true);
    expect(await cryptoService.verifyPassword(hash, 'WrongPass')).toBe(false);
  });

  it('encrypts and decrypts R2 credentials with AES-256-GCM without leaking plaintext', () => {
    const secret = 'r2-super-secret-key-value';
    const encrypted = cryptoService.encryptSecret(secret);
    expect(encrypted).not.toContain(secret);
    expect(cryptoService.decryptSecret(encrypted)).toBe(secret);
  });

  it('verifies Razorpay HMAC-SHA256 signatures strictly', () => {
    const payload = 'order_123|pay_456';
    const secret = 'rzp_webhook_secret';
    const validSig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
    expect(cryptoService.verifyHmacSha256(payload, validSig, secret)).toBe(true);
    expect(cryptoService.verifyHmacSha256(payload, '0'.repeat(validSig.length), secret)).toBe(false);
  });

  it('enforces 9.5 GiB default R2 bucket capacity & 70/85/95/100 thresholds', () => {
    expect(DEFAULT_BUCKET_CAPACITY_BYTES).toBe(10200547328n);
    const fullMetrics = calculateBucketMetrics(1000n, 950n, 50n);
    expect(fullMetrics.availableBytes).toBe(0n);
    expect(fullMetrics.isFull).toBe(true);
    expect(fullMetrics.triggeredThresholds).toEqual([70, 85, 95, 100]);
  });

  it('rejects oversized uploads, invalid MIME types, and magic-byte spoofing', () => {
    expect(() => validateUploadRequest(MediaCategory.LOGO, 'application/x-msdownload', 1024)).toThrow();
    expect(() => validateUploadRequest(MediaCategory.LOGO, 'image/png', 10 * 1024 * 1024)).toThrow();
    expect(verifyFileMagicBytes(Buffer.from([0x4d, 0x5a, 0x90, 0x00]), 'image/png')).toBe(false);
    expect(verifyFileMagicBytes(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]), 'image/png')).toBe(true);
    const key = buildSellerObjectKey(
      '11111111-1111-4111-8111-111111111111',
      MediaCategory.PRODUCTS,
      '22222222-2222-4222-8222-222222222222',
      'image/jpeg',
    );
    expect(key).toBe('shops/11111111-1111-4111-8111-111111111111/products/22222222-2222-4222-8222-222222222222.jpg');
  });

  it('computes server-authoritative order totals in paise with coupons and taxes', () => {
    const totals = calculateOrderPricing(
      [
        { unitPricePaise: 50000, discountPaise: 5000, quantity: 2, taxRateBps: 1800 },
        { unitPricePaise: 25000, discountPaise: 0, quantity: 1, taxRateBps: 500 },
      ],
      4900,
      { type: 'FLAT', value: 10000, minOrderPaise: 50000 },
    );
    expect(totals.subtotalPaise).toBe(125000);
    expect(totals.itemDiscountPaise).toBe(10000);
    expect(totals.couponDiscountPaise).toBe(10000);
    expect(totals.taxPaise).toBe(16200 + 1250);
    expect(totals.totalPaise).toBe(125000 - 10000 - 10000 + 17450 + 4900);
  });
});
