# VK Shop — System Architecture & Implementation Blueprint

## 1. Platform Overview
**VK Shop** is a multi-vendor marketplace platform inspired by enterprise e-commerce architectures, supporting:
- **Customer Marketplace** (`apps/web` & `apps/mobile`)
- **Seller Platform & Dashboard** (`apps/web/seller` & `apps/mobile` Seller Mode)
- **Super Admin Control Panel** (`apps/admin`)
- **Central Shared Backend** (`apps/api`, NestJS + PostgreSQL + Redis + BullMQ + Socket.IO)
- **Admin-Controlled Multi-Bucket Cloudflare R2 Storage Engine** with 9.5 GB default capacity limits, transactional byte reservations, single-bucket-per-seller isolation, and verified migration workflows.
- **Bilingual Support**: English (`en`) and Tamil (`ta` — தமிழ்) across Web, Admin, Mobile, and Notification templates.

## 2. Monorepo Structure
- `apps/api` — NestJS REST (`/api/v1`) + WebSocket (`/ws`) + OpenAPI (`/docs`) backend
- `apps/web` — Next.js App Router Customer Storefront & Seller Portal (PWA + Web Push)
- `apps/admin` — Next.js App Router Super Admin & R2 Storage Management Console
- `apps/mobile` — Flutter Android App (Customer & Seller modes, FCM, Offline Cache, Deep Links, WebSocket sync)
- `packages/types` — Shared TypeScript domain models, DTOs, role/permission matrices, WebSocket event payloads
- `packages/shared` — Shared validation, INR currency math, byte-accurate R2 capacity utilities, EN/TA i18n dictionary
- `packages/config` — Shared environment constants and security policies
- `infra/` — Dockerfiles, Compose (free & scale modes), Cloudflare R2/Tunnel/Workers configs, Prometheus/Grafana, pg_dump backup/restore scripts
- `docs/` — Architecture, R2 Storage, Security, Deployment, Operations, User Guides

## 3. Core Invariants
1. **Server-Side Authority**: Frontend-supplied roles, shop IDs, prices, discounts, and totals are never trusted.
2. **Strict Tenant Isolation**: Every seller operation resolves `shopId` from authenticated membership (`shop_members` / `shops.ownerId`) and scopes queries by `shop_id`.
3. **One-Bucket-Per-Seller Rule**: Each seller has at most one active `seller_storage_assignments` record at a time. Objects live under `shops/{shop_uuid}/{category}/{object_uuid}.{ext}`.
4. **Byte-Accurate Transactional Capacity**: Bucket default limit = `10,200,547,328` bytes (9.5 GiB = 9.5 * 1024^3). Concurrent uploads acquire `storage_reservations` atomically inside serializable/row-locked PostgreSQL transactions.
5. **Outbox + Redis Pub/Sub Realtime**: State changes write to `outbox_events` and fan out via Redis Pub/Sub across multi-instance WebSocket gateways.
6. **Zero Fake Production Behavior**: Payments are verified via cryptographic gateway webhook signatures (Razorpay HMAC-SHA256); secrets are encrypted with AES-256-GCM (`MASTER_ENCRYPTION_KEY`) and never returned in API responses or logs.
