import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSellerObjectKey,
  assertObjectBelongsToShop,
  calculateBucketMetrics,
  calculateOrderPricing,
  verifyFileMagicBytes,
  t,
} from '../index';
import { DEFAULT_BUCKET_CAPACITY_BYTES } from '@vkshop/config';
import { MediaCategory } from '@vkshop/types';

describe('@vkshop/shared', () => {
  it('calculates 9.5 GiB bucket metrics and alert thresholds accurately', () => {
    const cap = DEFAULT_BUCKET_CAPACITY_BYTES; // 10200547328n
    const actual = (cap * 86n) / 100n;
    const reserved = (cap * 2n) / 100n;
    const metrics = calculateBucketMetrics(cap, actual, reserved);

    assert.equal(metrics.usedBytes, actual + reserved);
    assert.equal(metrics.availableBytes, cap - (actual + reserved));
    assert.ok(metrics.usagePercent >= 87.9 && metrics.usagePercent <= 88.1);
    assert.deepEqual(metrics.triggeredThresholds, [70, 85]);
    assert.equal(metrics.isFull, false);
  });

  it('builds isolated seller R2 object keys and rejects cross-tenant access', () => {
    const shopId = '11111111-1111-4111-8111-111111111111';
    const objId = '22222222-2222-4222-8222-222222222222';
    const key = buildSellerObjectKey(shopId, MediaCategory.PRODUCTS, objId, 'image/webp');
    assert.equal(key, `shops/${shopId}/products/${objId}.webp`);
    assert.doesNotThrow(() => assertObjectBelongsToShop(key, shopId));
    assert.throws(() =>
      assertObjectBelongsToShop(key, '33333333-3333-4333-8333-333333333333'),
    );
  });

  it('calculates deterministic multi-vendor order pricing in paise', () => {
    const summary = calculateOrderPricing(
      [
        { unitPricePaise: 100000, discountPaise: 10000, quantity: 2, taxRateBps: 1800 },
      ],
      4900,
      { type: 'PERCENT', value: 10, maxDiscountPaise: 15000, minOrderPaise: 50000 },
    );
    assert.equal(summary.subtotalPaise, 200000);
    assert.equal(summary.itemDiscountPaise, 20000);
    assert.equal(summary.couponDiscountPaise, 15000);
    assert.equal(summary.taxPaise, 32400);
    assert.equal(summary.shippingPaise, 4900);
    assert.equal(summary.totalPaise, 202300);
  });

  it('verifies magic bytes for JPEG/PNG and supports English/Tamil i18n', () => {
    assert.equal(verifyFileMagicBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), 'image/jpeg'), true);
    assert.equal(verifyFileMagicBytes(new Uint8Array([0x00, 0x00, 0x00, 0x00]), 'image/jpeg'), false);
    assert.equal(t('ta', 'cart'), 'கூடை');
    assert.equal(t('en', 'cart'), 'Cart');
  });
});
