import { PrismaClient } from '@prisma/client';
import * as argon2 from '@node-rs/argon2';
import { UserRole } from '@vkshop/types';

const prisma = new PrismaClient();

const ROLE_DEFINITIONS = [
  { code: UserRole.SUPER_ADMIN, name: 'Super Administrator', description: 'Full platform & R2 bucket governance' },
  { code: UserRole.ADMIN, name: 'Administrator', description: 'Marketplace operations & moderation' },
  { code: UserRole.SELLER, name: 'Seller', description: 'Multi-tenant shop & catalog owner' },
  { code: UserRole.CUSTOMER, name: 'Customer', description: 'Marketplace buyer' },
  { code: UserRole.SUPPORT, name: 'Customer Support', description: 'Tickets and order support' },
  { code: UserRole.DELIVERY_PARTNER, name: 'Delivery Partner', description: 'Shipment fulfillment' },
];

const PERMISSIONS = [
  { code: 'storage:buckets:manage', module: 'storage', description: 'Connect, configure, test, migrate R2 buckets' },
  { code: 'sellers:approve', module: 'sellers', description: 'Approve, reject, or suspend seller shops' },
  { code: 'users:manage', module: 'users', description: 'Manage user accounts and roles' },
  { code: 'orders:manage', module: 'orders', description: 'Manage orders, refunds, and disputes' },
  { code: 'catalog:manage', module: 'catalog', description: 'Manage categories, brands, banners, and products' },
  { code: 'system:settings:manage', module: 'system', description: 'Manage system settings and coupons' },
  { code: 'audit:read', module: 'audit', description: 'View audit logs and security events' },
  { code: 'shop:own:manage', module: 'shop', description: 'Manage own shop, products, inventory, and suborders' },
];

async function main() {
  for (const role of ROLE_DEFINITIONS) {
    await prisma.role.upsert({
      where: { code: role.code },
      update: { name: role.name, description: role.description },
      create: role,
    });
  }

  for (const perm of PERMISSIONS) {
    await prisma.permission.upsert({
      where: { code: perm.code },
      update: { module: perm.module, description: perm.description },
      create: perm,
    });
  }

  const superAdminRole = await prisma.role.findUniqueOrThrow({ where: { code: UserRole.SUPER_ADMIN } });
  const adminRole = await prisma.role.findUniqueOrThrow({ where: { code: UserRole.ADMIN } });
  const sellerRole = await prisma.role.findUniqueOrThrow({ where: { code: UserRole.SELLER } });

  const allPerms = await prisma.permission.findMany();
  for (const perm of allPerms) {
    await prisma.rolePermission.upsert({
      where: { roleId_permissionId: { roleId: superAdminRole.id, permissionId: perm.id } },
      update: {},
      create: { roleId: superAdminRole.id, permissionId: perm.id },
    });
    if (perm.code !== 'system:settings:manage') {
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: adminRole.id, permissionId: perm.id } },
        update: {},
        create: { roleId: adminRole.id, permissionId: perm.id },
      });
    }
  }

  const shopOwnPerm = allPerms.find((p) => p.code === 'shop:own:manage');
  if (shopOwnPerm) {
    await prisma.rolePermission.upsert({
      where: { roleId_permissionId: { roleId: sellerRole.id, permissionId: shopOwnPerm.id } },
      update: {},
      create: { roleId: sellerRole.id, permissionId: shopOwnPerm.id },
    });
  }

  const defaultCategories = [
    { slug: 'electronics', nameEn: 'Electronics', nameTa: 'மின்னணுவியல்', sortOrder: 1 },
    { slug: 'fashion', nameEn: 'Fashion & Apparel', nameTa: 'ஆடை & நாகரிகம்', sortOrder: 2 },
    { slug: 'home-kitchen', nameEn: 'Home & Kitchen', nameTa: 'வீடு & சமையலறை', sortOrder: 3 },
    { slug: 'groceries', nameEn: 'Groceries & Essentials', nameTa: 'மளிகை & அத்தியாவசியம்', sortOrder: 4 },
    { slug: 'beauty-care', nameEn: 'Beauty & Personal Care', nameTa: 'அழகு & பராமரிப்பு', sortOrder: 5 },
    { slug: 'books-stationery', nameEn: 'Books & Stationery', nameTa: 'புத்தகங்கள் & எழுதுபொருள்', sortOrder: 6 },
  ];

  for (const cat of defaultCategories) {
    await prisma.category.upsert({
      where: { slug: cat.slug },
      update: { nameEn: cat.nameEn, nameTa: cat.nameTa, sortOrder: cat.sortOrder },
      create: cat,
    });
  }

  await prisma.systemSetting.upsert({
    where: { key: 'platform.storage.default_bucket_capacity_bytes' },
    update: {},
    create: {
      key: 'platform.storage.default_bucket_capacity_bytes',
      valueJson: { bytes: '10200547328', gib: 9.5 },
      isPublic: false,
    },
  });

  // Optional initial Super Admin bootstrap ONLY when explicitly provided via env
  const bootstrapEmail = process.env.BOOTSTRAP_SUPER_ADMIN_EMAIL;
  const bootstrapPassword = process.env.BOOTSTRAP_SUPER_ADMIN_PASSWORD;
  if (bootstrapEmail && bootstrapPassword) {
    const passwordHash = await argon2.hash(bootstrapPassword, {
      algorithm: argon2.Algorithm.Argon2id,
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });
    const adminUser = await prisma.user.upsert({
      where: { email: bootstrapEmail.toLowerCase() },
      update: {},
      create: {
        email: bootstrapEmail.toLowerCase(),
        fullName: 'VK Shop Super Admin',
        passwordHash,
        emailVerified: true,
        status: 'ACTIVE',
      },
    });
    await prisma.userRole.upsert({
      where: { userId_roleId: { userId: adminUser.id, roleId: superAdminRole.id } },
      update: {},
      create: { userId: adminUser.id, roleId: superAdminRole.id },
    });
  }
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (err) => {
    console.error('Seed failed:', err);
    await prisma.$disconnect();
    process.exit(1);
  });
