const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { PGlite } = require('@electric-sql/pglite');

function getLanIp() {
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    for (const iface of ifaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal && !iface.address.startsWith('169.254.')) {
        return iface.address;
      }
    }
  }
  return '127.0.0.1';
}

function pgMsg(typeChar, payloadBuf) {
  const len = 4 + payloadBuf.length;
  const out = Buffer.alloc(1 + len);
  out.write(typeChar, 0, 1, 'ascii');
  out.writeInt32BE(len, 1);
  payloadBuf.copy(out, 5);
  return out;
}

function paramStatus(name, value) {
  return pgMsg('S', Buffer.from(`${name}\0${value}\0`, 'utf8'));
}

function buildStartupResponse() {
  const authOk = pgMsg('R', Buffer.from([0, 0, 0, 0]));
  const params = Buffer.concat([
    paramStatus('server_version', '16.4'),
    paramStatus('server_encoding', 'UTF8'),
    paramStatus('client_encoding', 'UTF8'),
    paramStatus('standard_conforming_strings', 'on'),
    paramStatus('integer_datetimes', 'on'),
    paramStatus('DateStyle', 'ISO, MDY'),
  ]);
  const keyData = Buffer.alloc(8);
  keyData.writeInt32BE(1, 0);
  keyData.writeInt32BE(12345, 4);
  return Buffer.concat([authOk, params, pgMsg('K', keyData), pgMsg('Z', Buffer.from('I', 'ascii'))]);
}

function filterProtocolOutput(rawBytes, allowReadyForQuery) {
  const buf = Buffer.from(rawBytes);
  const kept = [];
  let offset = 0;
  while (offset + 5 <= buf.length) {
    const type = String.fromCharCode(buf[offset]);
    const len = buf.readInt32BE(offset + 1);
    const total = 1 + len;
    if (offset + total > buf.length) break;
    const msg = buf.subarray(offset, offset + total);
    offset += total;
    if (type === 'N') continue;
    if (type === 'Z' && !allowReadyForQuery) continue;
    kept.push(msg);
  }
  return Buffer.concat(kept);
}

async function startPersistentDb(dataDir, migrationSqlPath) {
  fs.mkdirSync(dataDir, { recursive: true });
  const db = new PGlite(dataDir);
  await db.waitReady;

  const check = await db.query(
    "SELECT to_regclass('public.roles') AS tbl;",
  );
  if (!check.rows[0]?.tbl) {
    const sql = fs.readFileSync(migrationSqlPath, 'utf8').replace(/^\uFEFF/, '');
    await db.exec(sql);
    console.log('[DB] Initialized 46 PostgreSQL tables in persistent storage:', dataDir);
  } else {
    console.log('[DB] Loaded existing persistent PostgreSQL database:', dataDir);
  }

  let dbQueue = Promise.resolve();
  const sockets = new Set();

  const server = net.createServer((socket) => {
    sockets.add(socket);
    let startupDone = false;
    let buf = Buffer.alloc(0);

    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => sockets.delete(socket));

    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      dbQueue = dbQueue
        .then(async () => {
          while (buf.length > 0) {
            if (!startupDone) {
              if (buf.length < 8) return;
              const len = buf.readInt32BE(0);
              if (buf.length < len) return;
              const packet = buf.subarray(0, len);
              buf = buf.subarray(len);

              if (len === 8 && packet.readInt32BE(4) === 80877103) {
                socket.write(Buffer.from('N'));
                continue;
              }
              startupDone = true;
              socket.write(buildStartupResponse());
            } else {
              if (buf.length < 5) return;
              const len = 1 + buf.readInt32BE(1);
              if (buf.length < len) return;
              const packet = buf.subarray(0, len);
              buf = buf.subarray(len);

              const pktType = String.fromCharCode(packet[0]);
              if (pktType === 'X') {
                socket.end();
                return;
              }
              const res = await db.execProtocolRaw(new Uint8Array(packet));
              const filtered = filterProtocolOutput(res, pktType === 'Q' || pktType === 'S');
              if (filtered.length > 0) socket.write(filtered);
            }
          }
        })
        .catch(() => {
          socket.destroy();
        });
    });
  });

  const port = await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });

  return { db, server, port };
}

async function seedDemoMarketplace(app, lanIp, port) {
  const { PrismaService } = require('../dist/src/common/prisma/prisma.service');
  const { CryptoService } = require('../dist/src/common/crypto/crypto.service');
  const { StorageService } = require('../dist/src/modules/storage/storage.service');
  const { UserRole, MediaCategory, MediaVisibility } = require('@vkshop/types');

  const prisma = app.get(PrismaService);
  const cryptoSvc = app.get(CryptoService);
  const storageSvc = app.get(StorageService);

  const roleCount = await prisma.role.count();
  if (roleCount === 0) {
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
    const sellerRole = await prisma.role.findUniqueOrThrow({ where: { code: UserRole.SELLER } });
    for (const pcode of permCodes) {
      const perm = await prisma.permission.create({
        data: { code: pcode, module: pcode.split(':')[0] },
      });
      await prisma.rolePermission.create({
        data: { roleId: superRole.id, permissionId: perm.id },
      });
      if (pcode === 'shop:own:manage') {
        await prisma.rolePermission.create({
          data: { roleId: sellerRole.id, permissionId: perm.id },
        });
      }
    }
  }

  const categories = [
    { slug: 'electronics', nameEn: 'Electronics', nameTa: 'மின்னணுவியல்', sortOrder: 1 },
    { slug: 'fashion', nameEn: 'Fashion & Silks', nameTa: 'ஆடை & பட்டு', sortOrder: 2 },
    { slug: 'home-kitchen', nameEn: 'Home & Kitchen', nameTa: 'வீடு & சமையலறை', sortOrder: 3 },
    { slug: 'groceries', nameEn: 'Groceries', nameTa: 'மளிகை', sortOrder: 4 },
    { slug: 'beauty-care', nameEn: 'Beauty & Care', nameTa: 'அழகு & பராமரிப்பு', sortOrder: 5 },
    { slug: 'books-stationery', nameEn: 'Books', nameTa: 'புத்தகங்கள்', sortOrder: 6 },
  ];
  for (const cat of categories) {
    await prisma.category.upsert({
      where: { slug: cat.slug },
      update: {},
      create: cat,
    });
  }

  const existingAdmin = await prisma.user.findUnique({ where: { email: 'admin@vkshop.local' } });
  let adminId = existingAdmin?.id;
  if (!existingAdmin) {
    const superRole = await prisma.role.findUniqueOrThrow({ where: { code: UserRole.SUPER_ADMIN } });
    const admin = await prisma.user.create({
      data: {
        email: 'admin@vkshop.local',
        passwordHash: await cryptoSvc.hashPassword('Admin@1234'),
        fullName: 'VK Shop Admin',
        status: 'ACTIVE',
        emailVerified: true,
        userRoles: { create: { roleId: superRole.id } },
      },
    });
    adminId = admin.id;
  }

  const bucketCount = await prisma.storageBucket.count();
  if (bucketCount === 0) {
    await storageSvc.addBucket(adminId, {
      displayName: 'Laptop Local R2 Bucket 01',
      cloudflareAccountId: 'local-laptop-account',
      bucketName: 'vkshop-local-01',
      endpoint: `http://${lanIp}:${port}`,
      publicBaseUrl: `http://${lanIp}:${port}/api/v1/media`,
      accessKeyId: 'local-ak-1',
      secretAccessKey: 'local-sk-1',
      priority: 1,
    });
    await storageSvc.addBucket(adminId, {
      displayName: 'Laptop Local R2 Bucket 02',
      cloudflareAccountId: 'local-laptop-account',
      bucketName: 'vkshop-local-02',
      endpoint: `http://${lanIp}:${port}`,
      publicBaseUrl: `http://${lanIp}:${port}/api/v1/media`,
      accessKeyId: 'local-ak-2',
      secretAccessKey: 'local-sk-2',
      priority: 2,
    });
  }

  const existingSeller = await prisma.user.findUnique({ where: { email: 'seller@vkshop.local' } });
  if (!existingSeller) {
    const sellerRole = await prisma.role.findUniqueOrThrow({ where: { code: UserRole.SELLER } });
    const custRole = await prisma.role.findUniqueOrThrow({ where: { code: UserRole.CUSTOMER } });
    const sellerUser = await prisma.user.create({
      data: {
        email: 'seller@vkshop.local',
        passwordHash: await cryptoSvc.hashPassword('Seller@1234'),
        fullName: 'Vasanth Kumar',
        phone: '+919876543210',
        status: 'ACTIVE',
        emailVerified: true,
        userRoles: { create: [{ roleId: sellerRole.id }, { roleId: custRole.id }] },
        wishlists: { create: {} },
      },
    });

    const shop = await prisma.shop.create({
      data: {
        ownerId: sellerUser.id,
        slug: 'vk-tech-and-silks',
        name: 'VK Tech & Silks',
        nameTa: 'VK டெக் & சில்க்ஸ்',
        description: 'Official Chennai Multi-Category Flagship Seller',
        city: 'Chennai',
        state: 'Tamil Nadu',
        pincode: '600002',
        status: 'APPROVED',
        ratingAvg: 4.8,
        ratingCount: 42,
        members: { create: { userId: sellerUser.id, role: 'OWNER', isActive: true } },
      },
    });

    await storageSvc.assignBucketForSeller(shop.id, undefined, adminId);

    const logoPath = path.resolve(__dirname, '../../../logo.jpeg');
    const logoBytes = fs.existsSync(logoPath)
      ? fs.readFileSync(logoPath)
      : Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

    const uploaded = await storageSvc.uploadBufferVerified(shop.id, {
      category: MediaCategory.PRODUCTS,
      visibility: MediaVisibility.PUBLIC,
      mimeType: 'image/jpeg',
      buffer: logoBytes,
      idempotencyKey: 'seed-prod-img-1',
    });

    const elecCat = await prisma.category.findUniqueOrThrow({ where: { slug: 'electronics' } });
    const fashCat = await prisma.category.findUniqueOrThrow({ where: { slug: 'fashion' } });
    const homeCat = await prisma.category.findUniqueOrThrow({ where: { slug: 'home-kitchen' } });
    const grocCat = await prisma.category.findUniqueOrThrow({ where: { slug: 'groceries' } });

    const demoProducts = [
      {
        categoryId: elecCat.id,
        slug: 'vk-pro-wireless-earbuds',
        titleEn: 'VK Pro ANC Wireless Earbuds',
        titleTa: 'VK ப்ரோ வயர்லெஸ் இயர்பட்ஸ்',
        descriptionEn: 'Active noise cancellation, 40h battery life, USB-C fast charging, IPX5 water resistant.',
        descriptionTa: 'சிறந்த ஒலி தரம், 40 மணி நேர பேட்டரி, வேகமான சார்ஜிங்.',
        isFeatured: true,
        isTrending: true,
        sku: 'VK-EAR-01',
        vTitle: 'Midnight Blue',
        pricePaise: 199900,
        mrpPaise: 349900,
        stock: 45,
      },
      {
        categoryId: fashCat.id,
        slug: 'kanchipuram-silk-saree',
        titleEn: 'Kanchipuram Pure Zari Silk Saree',
        titleTa: 'காஞ்சிபுரம் தூய சரிகை பட்டு புடவை',
        descriptionEn: 'Authentic handloom Kanchipuram mulberry silk saree with rich temple border.',
        descriptionTa: 'அசல் கைத்தறி காஞ்சிபுரம் பட்டுப் புடவை.',
        isFeatured: true,
        isTrending: false,
        sku: 'VK-SLK-02',
        vTitle: 'Royal Maroon & Gold',
        pricePaise: 649900,
        mrpPaise: 899900,
        stock: 18,
      },
      {
        categoryId: homeCat.id,
        slug: 'stainless-filter-coffee-maker',
        titleEn: 'Madras Brass & Steel Filter Coffee Set',
        titleTa: 'மெட்ராஸ் பில்டர் காபி செட்',
        descriptionEn: 'Traditional South Indian 4-cup drip coffee percolator with 2 davara tumbler sets.',
        descriptionTa: 'பாரம்பரிய தென்னிந்திய பில்டர் காபி மற்றும் டவரா டம்ளர்.',
        isFeatured: false,
        isTrending: true,
        sku: 'VK-COF-03',
        vTitle: '4-Cup Classic',
        pricePaise: 89900,
        mrpPaise: 129900,
        stock: 60,
      },
      {
        categoryId: grocCat.id,
        slug: 'organic-chettinad-spice-box',
        titleEn: 'Organic Chettinad Spice Gift Box',
        titleTa: 'இயற்கை செட்டிநாடு மசாலா தொகுப்பு',
        descriptionEn: 'Farm-fresh turmeric, Tellicherry pepper, cardamom, and cold-pressed spices (1 kg pack).',
        descriptionTa: 'தூய மஞ்சள், மிளகு, ஏலக்காய் மற்றும் மசாலா பொருட்கள்.',
        isFeatured: true,
        isTrending: true,
        sku: 'VK-SPC-04',
        vTitle: '1 Kg Combo',
        pricePaise: 64900,
        mrpPaise: 84900,
        stock: 80,
      },
    ];

    for (const dp of demoProducts) {
      const prod = await prisma.product.create({
        data: {
          shopId: shop.id,
          categoryId: dp.categoryId,
          slug: dp.slug,
          titleEn: dp.titleEn,
          titleTa: dp.titleTa,
          descriptionEn: dp.descriptionEn,
          descriptionTa: dp.descriptionTa,
          status: 'PUBLISHED',
          isFeatured: dp.isFeatured,
          isTrending: dp.isTrending,
          ratingAvg: 4.7,
          ratingCount: 12,
          images: {
            create: {
              objectKey: uploaded.objectKey,
              url: uploaded.publicUrl || `http://${lanIp}:${port}/api/v1/media/${uploaded.objectKey}`,
              isPrimary: true,
              sortOrder: 0,
            },
          },
        },
      });
      const variant = await prisma.productVariant.create({
        data: {
          productId: prod.id,
          sku: dp.sku,
          title: dp.vTitle,
          pricePaise: dp.pricePaise,
          mrpPaise: dp.mrpPaise,
          isDefault: true,
        },
      });
      await prisma.inventory.create({
        data: {
          variantId: variant.id,
          shopId: shop.id,
          stockOnHand: dp.stock,
          stockReserved: 0,
        },
      });
    }
  }

  const existingCust = await prisma.user.findUnique({ where: { email: 'customer@vkshop.local' } });
  if (!existingCust) {
    const custRole = await prisma.role.findUniqueOrThrow({ where: { code: UserRole.CUSTOMER } });
    const cust = await prisma.user.create({
      data: {
        email: 'customer@vkshop.local',
        passwordHash: await cryptoSvc.hashPassword('Customer@1234'),
        fullName: 'Arjun Karthik',
        phone: '+919876501234',
        status: 'ACTIVE',
        emailVerified: true,
        userRoles: { create: { roleId: custRole.id } },
        wishlists: { create: {} },
      },
    });
    await prisma.address.create({
      data: {
        userId: cust.id,
        label: 'Home',
        fullName: 'Arjun Karthik',
        phone: '+919876501234',
        addressLine1: '42 Mount Road, Guindy',
        city: 'Chennai',
        state: 'Tamil Nadu',
        pincode: '600032',
        isDefault: true,
      },
    });
  }

  const couponExists = await prisma.coupon.findUnique({ where: { code: 'VK10' } });
  if (!couponExists) {
    await prisma.coupon.create({
      data: {
        code: 'VK10',
        type: 'PERCENT',
        value: 10,
        maxDiscountPaise: 50000,
        minOrderPaise: 50000,
        usageLimit: 1000,
        startsAt: new Date(Date.now() - 86400000),
        endsAt: new Date(Date.now() + 365 * 86400000),
      },
    });
  }
}

async function main() {
  const rootDir = path.resolve(__dirname, '../../..');
  const dataDir = path.join(rootDir, '.vkshop-data');
  fs.mkdirSync(dataDir, { recursive: true });

  const keysFile = path.join(dataDir, 'local-keys.json');
  let keys;
  if (fs.existsSync(keysFile)) {
    keys = JSON.parse(fs.readFileSync(keysFile, 'utf8'));
  } else {
    keys = {
      jwtAccessSecret: crypto.randomBytes(48).toString('hex'),
      jwtRefreshSecret: crypto.randomBytes(48).toString('hex'),
      masterEncryptionKey: crypto.randomBytes(32).toString('hex'),
    };
    fs.writeFileSync(keysFile, JSON.stringify(keys, null, 2));
  }

  const lanIp = getLanIp();
  const apiPort = Number(process.env.PORT || 4000);
  const pgDir = path.join(dataDir, 'pgdata');
  const migrationPath = path.join(rootDir, 'apps/api/prisma/migrations/202611270001_init/migration.sql');
  const { db, server, port: pgPort } = await startPersistentDb(pgDir, migrationPath);

  process.env.APP_ENV = 'local-laptop';
  process.env.R2_STORAGE_DRIVER = 'local';
  process.env.USE_IN_MEMORY_REDIS = 'true';
  process.env.PORT = String(apiPort);
  process.env.DATABASE_URL = `postgresql://postgres:postgres@127.0.0.1:${pgPort}/postgres?schema=public&connection_limit=1&sslmode=disable`;
  process.env.MEDIA_BASE_URL = `http://${lanIp}:${apiPort}/api/v1/media`;
  process.env.CORS_ORIGINS = '*';
  process.env.JWT_ACCESS_SECRET = keys.jwtAccessSecret;
  process.env.JWT_REFRESH_SECRET = keys.jwtRefreshSecret;
  process.env.MASTER_ENCRYPTION_KEY = keys.masterEncryptionKey;

  const { ValidationPipe, VersioningType } = require('@nestjs/common');
  const { NestFactory } = require('@nestjs/core');
  const { DocumentBuilder, SwaggerModule } = require('@nestjs/swagger');
  const cookieParser = require('cookie-parser');
  const helmet = require('helmet');
  const { AppModule } = require('../dist/src/app.module');

  BigInt.prototype.toJSON = function () {
    return this.toString();
  };

  const app = await NestFactory.create(AppModule);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cookieParser());
  app.enableCors({ origin: true, credentials: true });
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));

  const swaggerConfig = new DocumentBuilder()
    .setTitle('VK Shop Marketplace API (Laptop Local Server)')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const doc = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('docs', app, doc);

  await app.listen(apiPort, '0.0.0.0');
  await seedDemoMarketplace(app, lanIp, apiPort);

  console.log('==========================================================');
  console.log(`VK Shop Laptop Backend RUNNING on 0.0.0.0:${apiPort}`);
  console.log(`  Phone Wi-Fi API URL : http://${lanIp}:${apiPort}/api/v1`);
  console.log(`  Emulator API URL    : http://10.0.2.2:${apiPort}/api/v1`);
  console.log(`  Swagger API Docs    : http://localhost:${apiPort}/docs`);
  console.log('  Demo Customer       : customer@vkshop.local / Customer@1234');
  console.log('  Demo Seller         : seller@vkshop.local   / Seller@1234');
  console.log('  Demo Super Admin    : admin@vkshop.local    / Admin@1234');
  console.log('  Promo Coupon        : VK10 (10% off)');
  console.log('==========================================================');

  const shutdown = async () => {
    await app.close();
    server.close();
    await db.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Failed to start laptop backend:', err);
  process.exit(1);
});
