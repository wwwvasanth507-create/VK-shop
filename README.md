# VK Shop — Multi-Vendor E-Commerce Marketplace Platform

**VK Shop** is a production-oriented multi-vendor e-commerce platform inspired by large-scale marketplaces, supporting:
- **Customer Marketplace & Seller Portal** (`apps/web` — Next.js 15, TypeScript, Tailwind CSS, PWA, WebSockets, EN/தமிழ், Dark/Light)
- **Super Admin & R2 Control Console** (`apps/admin` — Next.js 15, Cloudflare R2 Multi-Bucket Storage Manager, Seller Approvals, Audit Trail)
- **Android Mobile Application** (`apps/mobile` — Flutter 3.47, Secure Token Storage, Offline Cache, FCM Push, WebSocket Sync, Customer & Seller Modes)
- **Shared Central Backend** (`apps/api` — NestJS 10, PostgreSQL + Prisma 6, Redis/BullMQ, Socket.IO, Argon2id, Razorpay India Payments, Cloudflare R2 S3 SDK)

## Repository Structure
- `apps/api` — NestJS REST (`/api/v1`), OpenAPI (`/docs`), WebSocket (`/ws`), Prisma PostgreSQL schema & migrations
- `apps/web` — Next.js Customer Storefront + Seller Hub (`/seller`)
- `apps/admin` — Next.js Super Admin Control Panel
- `apps/mobile` — Flutter Android app
- `packages/types`, `packages/shared`, `packages/config` — Shared TypeScript contracts, byte-accurate R2 capacity math, integer-paise pricing, EN/TA i18n
- `infra/` — Dockerfiles, Compose (Free & Scale modes), Cloudflare R2/Tunnel/Workers, GitHub Actions CI/CD, pg_dump backup & restore verification
- `docs/` — Architecture, R2 Storage, Security, Deployment, Backups, User Guides, Future Scale

## Quick Start
1. Copy `.env.example` to `.env` and configure `DATABASE_URL`, `REDIS_URL`, `JWT_*`, `MASTER_ENCRYPTION_KEY`, and gateway keys.
2. Start PostgreSQL & Redis (e.g. `docker compose -f infra/docker/docker-compose.yml up -d postgres redis`).
3. Run migrations & seed:
   ```bash
   npx --workspace=apps/api prisma migrate deploy
   npm run prisma:seed --workspace=apps/api
   ```
4. Start API (`:4000`), Web (`:3000`), and Admin (`:3001`):
   ```bash
   npm run build
   npm run dev:api
   npm run dev:web
   npm run dev:admin
   ```
5. Build Android APK:
   ```bash
   cd apps/mobile
   flutter build apk --release --dart-define=API_BASE_URL=https://api.vkshop.yourdomain.com/api/v1
   ```
