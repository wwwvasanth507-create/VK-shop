import { INestApplication, ValidationPipe, VersioningType } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import * as crypto from 'node:crypto';
import cookieParser from 'cookie-parser';
import { AppModule } from '../src/app.module';
import { R2_ADAPTER } from '../src/modules/storage/r2.adapter';
import { PrismaService } from '../src/common/prisma/prisma.service';
import { StorageService } from '../src/modules/storage/storage.service';
import { InMemoryR2Adapter } from './helpers/in-memory-r2.adapter';
import { getInitialMigrationPath, PGliteServerHandle, startPGliteServer } from './helpers/pglite-server';
import { CryptoService } from '../src/common/crypto/crypto.service';
import { UserRole } from '@vkshop/types';

(BigInt.prototype as unknown as { toJSON: () => string }).toJSON = function () {
  return this.toString();
};

describe('VK Shop Full Integration, Security, R2 Rotation & E2E Suite', () => {
  jest.setTimeout(60000);

  let pg: PGliteServerHandle;
  let app: INestApplication;
  let prisma: PrismaService;
  let storageService: StorageService;
  let r2Mock: InMemoryR2Adapter;

  let adminToken: string;
  let customerToken: string;
  let seller1Token: string;
  let seller2Token: string;
  let seller1ShopId: string;
  let seller2ShopId: string;
  let categoryId: string;
  let bucket1Id: string;
  let bucket2Id: string;
  let bucket3Id: string;
  let productId: string;
  let variantId: string;
  let seller1ObjectKey: string;

  beforeAll(async () => {
    pg = await startPGliteServer(getInitialMigrationPath());
    process.env.DATABASE_URL = pg.databaseUrl;
    process.env.USE_IN_MEMORY_REDIS = 'true';
    process.env.DISABLE_OUTBOX_POLLER = 'true';
    process.env.APP_ENV = 'test';
    process.env.JWT_ACCESS_SECRET = 'test-access-secret-64-chars-long-abcdefghijklmnopqrstuvwxyz';
    process.env.MASTER_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    process.env.RAZORPAY_WEBHOOK_SECRET = 'test_webhook_secret_key';

    r2Mock = new InMemoryR2Adapter();

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(R2_ADAPTER)
      .useValue(r2Mock)
      .compile();

    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();

    prisma = app.get(PrismaService);
    storageService = app.get(StorageService);
    const cryptoService = app.get(CryptoService);

    // Seed roles, permissions, categories, and a Super Admin
    for (const code of Object.values(UserRole)) {
      await prisma.role.create({ data: { code, name: code } });
    }
    const permCodes = [
      'storage:buckets:manage',
      'sellers:approve',
      'users:manage',
      'orders:manage',
      'catalog:manage',
      'system:settings:manage',
      'audit:read',
      'shop:own:manage',
    ];
    const superRole = await prisma.role.findUniqueOrThrow({ where: { code: UserRole.SUPER_ADMIN } });
    for (const pcode of permCodes) {
      const p = await prisma.permission.create({ data: { code: pcode, module: pcode.split(':')[0] } });
      await prisma.rolePermission.create({ data: { roleId: superRole.id, permissionId: p.id } });
    }

    const cat = await prisma.category.create({
      data: { slug: 'electronics', nameEn: 'Electronics', nameTa: 'மின்னணுவியல்', sortOrder: 1 },
    });
    categoryId = cat.id;

    const adminHash = await cryptoService.hashPassword('AdminStrong!2026');
    const adminUser = await prisma.user.create({
      data: {
        email: 'superadmin@vkshop.test',
        passwordHash: adminHash,
        fullName: 'Super Admin',
        status: 'ACTIVE',
        emailVerified: true,
        userRoles: { create: { roleId: superRole.id } },
      },
    });
    expect(adminUser.id).toBeDefined();
  });

  afterAll(async () => {
    if (app) await app.close();
    if (pg) await pg.close();
  });

  it('1. Health & Auth: Admin login, Customer & Seller registration, Refresh Rotation & Reuse Detection', async () => {
    const healthRes = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(healthRes.body.status).toBe('ok');
    expect(healthRes.body.dependencies.postgresql).toBe('up');

    const adminLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'superadmin@vkshop.test', password: 'AdminStrong!2026' })
      .expect(201);
    adminToken = adminLogin.body.accessToken;

    const custReg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: 'customer1@vkshop.test',
        password: 'CustomerPass!2026',
        fullName: 'Kavin Kumar',
        preferredLocale: 'ta',
      })
      .expect(201);
    customerToken = custReg.body.accessToken;

    // Refresh rotation + reuse detection
    const refresh1 = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: custReg.body.refreshToken })
      .expect(201);
    expect(refresh1.body.refreshToken).not.toBe(custReg.body.refreshToken);

    // Reusing old refresh token MUST fail & revoke family
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: custReg.body.refreshToken })
      .expect(401);

    // Re-login customer after family revocation
    const custLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'customer1@vkshop.test', password: 'CustomerPass!2026' })
      .expect(201);
    customerToken = custLogin.body.accessToken;

    // Register Seller 1 & Seller 2
    const s1 = await request(app.getHttpServer())
      .post('/api/v1/auth/register-seller')
      .send({
        email: 'seller1@vkshop.test',
        password: 'SellerPass!2026',
        fullName: 'Velu Electronics',
        shopName: 'Velu Electronics',
        city: 'Chennai',
        state: 'Tamil Nadu',
        pincode: '600001',
      })
      .expect(201);
    seller1Token = s1.body.accessToken;
    seller1ShopId = s1.body.shop.id;

    const s2 = await request(app.getHttpServer())
      .post('/api/v1/auth/register-seller')
      .send({
        email: 'seller2@vkshop.test',
        password: 'SellerPass!2026',
        fullName: 'Madurai Silks',
        shopName: 'Madurai Silks',
        city: 'Madurai',
        state: 'Tamil Nadu',
        pincode: '625001',
      })
      .expect(201);
    seller2Token = s2.body.accessToken;
    seller2ShopId = s2.body.shop.id;
  });

  it('2. R2 Multi-Bucket Storage: Connect Buckets, Test Suite, Capacity Rotation (B1->B2->B3->Pending)', async () => {
    // Security: Customer & Seller MUST NEVER be allowed to add R2 buckets
    await request(app.getHttpServer())
      .post('/api/v1/storage/admin/buckets')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        displayName: 'Hack Bucket',
        cloudflareAccountId: 'acct',
        bucketName: 'hack',
        endpoint: 'https://r2.example.com',
        accessKeyId: 'ak',
        secretAccessKey: 'sk',
      })
      .expect(403);

    // Admin adds Bucket 1 with small simulated capacity (15 MB) to test rotation without consuming 9.5 GB
    const b1 = await request(app.getHttpServer())
      .post('/api/v1/storage/admin/buckets')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        displayName: 'R2 Bucket 01',
        cloudflareAccountId: 'cf-acct-0001',
        bucketName: 'vkshop-r2-01',
        endpoint: 'https://cf-acct-0001.r2.cloudflarestorage.com',
        accessKeyId: 'r2-access-key-secret-1',
        secretAccessKey: 'r2-secret-key-super-secret-1',
        capacityBytes: String(15 * 1024 * 1024),
        priority: 1,
      })
      .expect(201);
    bucket1Id = b1.body.id;

    // Credentials must NEVER appear in API response
    expect(JSON.stringify(b1.body)).not.toContain('r2-secret-key-super-secret-1');
    expect(JSON.stringify(b1.body)).not.toContain('r2-access-key-secret-1');

    // Run live R2 connectivity/upload/download/delete test suite
    const testRes = await request(app.getHttpServer())
      .post(`/api/v1/storage/admin/buckets/${bucket1Id}/test`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(201);
    expect(testRes.body).toMatchObject({ connectivity: true, upload: true, download: true, delete: true });

    // Admin approves Seller 1 -> automatically gets Bucket 1 (10 MB initial reservation out of 15 MB)
    const approve1 = await request(app.getHttpServer())
      .patch(`/api/v1/admin/shops/${seller1ShopId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'APPROVED' })
      .expect(200);
    expect(approve1.body.storageAllocation.bucketId).toBe(bucket1Id);

    // Admin adds Bucket 2 (15 MB, priority 2)
    const b2 = await request(app.getHttpServer())
      .post('/api/v1/storage/admin/buckets')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        displayName: 'R2 Bucket 02',
        cloudflareAccountId: 'cf-acct-0001',
        bucketName: 'vkshop-r2-02',
        endpoint: 'https://cf-acct-0001.r2.cloudflarestorage.com',
        accessKeyId: 'ak2',
        secretAccessKey: 'sk2',
        capacityBytes: String(15 * 1024 * 1024),
        priority: 2,
      })
      .expect(201);
    bucket2Id = b2.body.id;

    // Admin approves Seller 2 -> Bucket 1 only has 5 MB left (< 10 MB needed), so Seller 2 auto-routes to Bucket 2!
    const approve2 = await request(app.getHttpServer())
      .patch(`/api/v1/admin/shops/${seller2ShopId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'APPROVED' })
      .expect(200);
    expect(approve2.body.storageAllocation.bucketId).toBe(bucket2Id);

    // Register Seller 3 when BOTH Bucket 1 and Bucket 2 lack 10 MB -> MUST become PENDING_BUCKET without failing!
    const s3 = await request(app.getHttpServer())
      .post('/api/v1/auth/register-seller')
      .send({
        email: 'seller3@vkshop.test',
        password: 'SellerPass!2026',
        fullName: 'Coimbatore Crafts',
        shopName: 'Coimbatore Crafts',
      })
      .expect(201);
    const approve3 = await request(app.getHttpServer())
      .patch(`/api/v1/admin/shops/${s3.body.shop.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'APPROVED' })
      .expect(200);
    expect(approve3.body.storageAllocation.status).toBe('PENDING_BUCKET');

    // Admin adds Bucket 3 -> pending Seller 3 is automatically resumed onto Bucket 3!
    const b3 = await request(app.getHttpServer())
      .post('/api/v1/storage/admin/buckets')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        displayName: 'R2 Bucket 03',
        cloudflareAccountId: 'cf-acct-0001',
        bucketName: 'vkshop-r2-03',
        endpoint: 'https://cf-acct-0001.r2.cloudflarestorage.com',
        accessKeyId: 'ak3',
        secretAccessKey: 'sk3',
        capacityBytes: String(25 * 1024 * 1024),
        priority: 3,
      })
      .expect(201);
    bucket3Id = b3.body.id;

    const s3Status = await storageService.getSellerStorageStatus(s3.body.shop.id);
    expect(s3Status.status).toBe('ASSIGNED');
    expect(s3Status.bucket?.id).toBe(bucket3Id);
  });

  it('3. Security & Upload Engine: Magic-byte rejection, Private docs protection, Tenant IDOR, Controlled Migration', async () => {
    // Reject spoofed executable pretending to be PNG
    await request(app.getHttpServer())
      .post('/api/v1/storage/seller/uploads/direct')
      .set('Authorization', `Bearer ${seller1Token}`)
      .field('category', 'products')
      .field('visibility', 'PUBLIC')
      .field('idempotencyKey', 'bad-file-1')
      .attach('file', Buffer.from('MZ-fake-exe-payload'), { filename: 'evil.png', contentType: 'image/png' })
      .expect(400);

    // Reject PUBLIC visibility for sensitive seller documents
    await request(app.getHttpServer())
      .post('/api/v1/storage/seller/uploads/initiate')
      .set('Authorization', `Bearer ${seller1Token}`)
      .send({
        category: 'documents',
        visibility: 'PUBLIC',
        mimeType: 'application/pdf',
        sizeBytes: 1024,
        idempotencyKey: 'doc-pub-reject',
      })
      .expect(403);

    // Valid PNG upload for Seller 1
    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
    const uploadRes = await request(app.getHttpServer())
      .post('/api/v1/storage/seller/uploads/direct')
      .set('Authorization', `Bearer ${seller1Token}`)
      .field('category', 'products')
      .field('visibility', 'PUBLIC')
      .field('idempotencyKey', 'valid-png-1')
      .attach('file', pngHeader, { filename: 'phone.png', contentType: 'image/png' })
      .expect(201);
    seller1ObjectKey = uploadRes.body.objectKey;
    expect(seller1ObjectKey).toMatch(new RegExp(`^shops/${seller1ShopId}/products/.+\\.png$`));

    // Tenant IDOR check: Seller 2 tries to spoof x-shop-id to Seller 1 or delete Seller 1's object
    await request(app.getHttpServer())
      .delete(`/api/v1/storage/seller/objects?objectKey=${encodeURIComponent(seller1ObjectKey)}`)
      .set('Authorization', `Bearer ${seller2Token}`)
      .set('x-shop-id', seller1ShopId)
      .expect(403);

    await request(app.getHttpServer())
      .delete(`/api/v1/storage/seller/objects?objectKey=${encodeURIComponent(seller1ObjectKey)}`)
      .set('Authorization', `Bearer ${seller2Token}`)
      .expect(403);

    // Controlled Admin Migration of Seller 1 from Bucket 1 -> Bucket 3
    const migrateRes = await request(app.getHttpServer())
      .post('/api/v1/storage/admin/migrate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ shopId: seller1ShopId, targetBucketId: bucket3Id })
      .expect(201);
    expect(migrateRes.body.migrated).toBe(true);
    expect(migrateRes.body.migratedObjects).toBe(1);

    // Old object cleaned up from Bucket 1, present in Bucket 3
    expect(r2Mock.buckets.get('vkshop-r2-01')?.has(seller1ObjectKey)).toBe(false);
    expect(r2Mock.buckets.get('vkshop-r2-03')?.has(seller1ObjectKey)).toBe(true);
  });

  it('4. E2E Marketplace, Cart, Multi-Vendor Order, Overselling Prevention & Webhook Signature', async () => {
    // Seller 1 creates product with 2 units in stock
    const prodRes = await request(app.getHttpServer())
      .post('/api/v1/seller/products')
      .set('Authorization', `Bearer ${seller1Token}`)
      .send({
        categoryId,
        titleEn: 'VK Flagship Phone',
        titleTa: 'VK ஸ்மார்ட்போன்',
        descriptionEn: 'High performance smartphone',
        variants: [
          { sku: 'VK-PHN-01', title: '128GB Blue', pricePaise: 1500000, mrpPaise: 1799900, initialStock: 2 },
        ],
        images: [{ objectKey: seller1ObjectKey, url: `http://localhost:4000/media/${seller1ObjectKey}`, isPrimary: true }],
      })
      .expect(201);
    productId = prodRes.body.id;
    variantId = prodRes.body.variants[0].id;

    // Cross-tenant IDOR: Seller 2 tries to update Seller 1's product price -> MUST fail (404)
    await request(app.getHttpServer())
      .patch(`/api/v1/seller/variants/${variantId}/price`)
      .set('Authorization', `Bearer ${seller2Token}`)
      .send({ pricePaise: 100 })
      .expect(404);

    // Seller 1 updates price live
    await request(app.getHttpServer())
      .patch(`/api/v1/seller/variants/${variantId}/price`)
      .set('Authorization', `Bearer ${seller1Token}`)
      .send({ pricePaise: 1450000 })
      .expect(200);

    // Customer searches & views product
    const searchRes = await request(app.getHttpServer()).get('/api/v1/catalog/products?q=Flagship').expect(200);
    expect(searchRes.body.items.length).toBe(1);
    expect(searchRes.body.items[0].variants[0].pricePaise).toBe(1450000);

    // Overselling prevention: try to add 5 units when stock is 2 -> rejected!
    await request(app.getHttpServer())
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ variantId, quantity: 5 })
      .expect(400);

    // Add 2 units to cart
    await request(app.getHttpServer())
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ variantId, quantity: 2 })
      .expect(201);

    // Save address & create order with idempotency
    const addrRes = await request(app.getHttpServer())
      .post('/api/v1/addresses')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        label: 'Home',
        fullName: 'Kavin Kumar',
        phone: '+919876543210',
        addressLine1: '10 Anna Salai',
        city: 'Chennai',
        state: 'Tamil Nadu',
        pincode: '600002',
        isDefault: true,
      })
      .expect(201);

    const idemKey = crypto.randomUUID();
    const orderRes = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ addressId: addrRes.body.id, idempotencyKey: idemKey, deliveryMethod: 'STANDARD' })
      .expect(201);
    expect(orderRes.body.sellerOrders.length).toBe(1);

    // Idempotent retry returns same order without double-reserving stock
    const retryRes = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ addressId: addrRes.body.id, idempotencyKey: idemKey, deliveryMethod: 'STANDARD' })
      .expect(201);
    expect(retryRes.body.id).toBe(orderRes.body.id);

    // Reject forged payment webhook signature
    const webhookBody = {
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_fake', order_id: 'order_none' } } },
    };
    await request(app.getHttpServer())
      .post('/api/v1/payments/webhook/razorpay')
      .set('x-razorpay-signature', 'deadbeef')
      .send(webhookBody)
      .expect(400);

    // Valid webhook signature passes HMAC verification
    const validSig = crypto
      .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET!)
      .update(JSON.stringify(webhookBody))
      .digest('hex');
    const hookOk = await request(app.getHttpServer())
      .post('/api/v1/payments/webhook/razorpay')
      .set('x-razorpay-signature', validSig)
      .send(webhookBody)
      .expect(201);
    expect(hookOk.body.acknowledged).toBe(true);

    // Seller fulfills suborder -> SHIPPED -> DELIVERED
    const soId = orderRes.body.sellerOrders[0].id;
    await request(app.getHttpServer())
      .patch(`/api/v1/seller/orders/${soId}/status`)
      .set('Authorization', `Bearer ${seller1Token}`)
      .send({ status: 'SHIPPED', carrier: 'VK Express', trackingNumber: 'VKTRK1001' })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/api/v1/seller/orders/${soId}/status`)
      .set('Authorization', `Bearer ${seller1Token}`)
      .send({ status: 'DELIVERED' })
      .expect(200);

    // Verify Admin dashboard & audit trail recorded operations
    const adminDash = await request(app.getHttpServer())
      .get('/api/v1/admin/dashboard')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(adminDash.body.kpis.totalOrders).toBe(1);
    expect(adminDash.body.storage.bucketCount).toBe(3);

    expect(productId).toBeDefined();
    expect(bucket2Id).toBeDefined();
  });
});
