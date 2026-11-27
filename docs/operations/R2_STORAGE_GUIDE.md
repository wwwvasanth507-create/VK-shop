# Cloudflare R2 Multi-Bucket Storage & Allocation Guide

## 1. Architecture Summary
VK Shop separates media governance into two tiers:
- **Super Admin / Admin**: Connects, configures, prioritizes, tests, reconciles, enables/disables, and migrates Cloudflare R2 buckets via `/admin` -> **Cloudflare R2 Storage**.
- **Sellers & Customers**: Never see or handle Cloudflare credentials. Each approved seller receives **exactly one active assigned R2 bucket** (`seller_storage_assignments`) and an isolated key prefix:
  `shops/{shop_uuid}/{products|images|videos|documents|logo|banner}/{object_uuid}.{ext}`

## 2. Capacity Limit & Byte-Accurate Reservations
- Default capacity per bucket: **9.5 GiB (`10,200,547,328` bytes)** (`R2_DEFAULT_CAPACITY_BYTES`).
- Every upload acquires a transactional PostgreSQL row lock (`SELECT ... FOR UPDATE` on `storage_buckets`) and records a `storage_reservations` row before returning a signed PUT URL or executing a multipart upload.
- Alert thresholds: **70%**, **85%**, **95%**, **100%** trigger `storage_events`, real-time WebSocket `storage.alert` events, and Admin notifications.

## 3. Automatic Bucket Rotation & Pending Allocation
1. When Admin approves a seller, `StorageService.assignBucketForSeller` selects the highest-priority (`priority ASC`) `ACTIVE` + `HEALTHY` bucket with sufficient available bytes (`capacity - actual - reserved`).
2. When Bucket 1 reaches capacity, it is marked `FULL`, Admin is alerted, and new sellers are automatically assigned to Bucket 2, Bucket 3, etc. Existing seller assignments are never silently altered.
3. If no bucket has available capacity, the seller assignment is stored as `PENDING_BUCKET` (all account data preserved) and automatically resumes when an Admin connects or enables a new bucket.

## 4. Controlled Seller Migration
Admins can migrate a seller from Source Bucket -> Destination Bucket:
1. Verify destination bucket is `ACTIVE`, `HEALTHY`, and has `availableBytes >= totalSellerBytes`.
2. Copy all objects under `shops/{shop_uuid}/` and verify destination `Content-Length` / `ETag`.
3. Atomically update `seller_storage_assignments` and `storage_objects.bucket_id` in PostgreSQL.
4. Delete source objects **only after** verification succeeds (rollback destination copies on error).

## 5. Connecting a Real Cloudflare R2 Bucket
1. In Cloudflare Dashboard -> R2 -> Create Bucket (e.g. `vkshop-r2-01`) and apply `infra/cloudflare/r2-bucket-cors.json`.
2. Create an R2 API Token with **Object Read & Write** permissions for your buckets.
3. Log in to **VK Shop Admin Console** (`http://localhost:3001` or production Admin URL) -> **Cloudflare R2 Storage** -> **Connect Cloudflare R2 Bucket**.
4. Enter Account ID, Bucket Name, Endpoint (`https://<ACCOUNT_ID>.r2.cloudflarestorage.com`), Access Key ID, Secret Access Key, and click **Connect & Verify Bucket**, then **Test R2** to verify live Connectivity, Upload, Download, and Delete.
