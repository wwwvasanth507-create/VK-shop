# VK Shop Deployment & Operations Guide

## 1. Free Mode vs Scale Mode
### Free Mode (`APP_MODE=free`)
- Single NestJS API container/process (`apps/api`)
- Managed free-tier PostgreSQL (e.g. Neon / Supabase / local PostgreSQL 16) + Redis (Upstash / local Redis)
- Next.js Web (`apps/web`) deployed to Vercel/Cloudflare Pages or self-hosted Node
- Next.js Admin (`apps/admin`) deployed on an isolated subdomain (`admin.vkshop.*`)
- Cloudflare R2 free tier (10 GB/month per bucket managed at 9.5 GB cap) + Cloudflare CDN & Turnstile
- Windows self-hosting supported via `infra/deployment/install-windows-service.ps1` + Cloudflare Tunnel (`cloudflared-config.yml.example`).

### Scale Mode (`APP_MODE=scale`)
- Multiple stateless NestJS API replicas (`infra/docker/docker-compose.scale.yml`) behind Cloudflare Load Balancing / NGINX
- Redis Pub/Sub Socket.IO Adapter + BullMQ background workers
- PostgreSQL primary + read replicas + PgBouncer connection pooling
- Cloudflare Worker CDN media cache (`infra/cloudflare/media-cache-worker.js`)
- Prometheus + Grafana monitoring (`infra/monitoring/prometheus.yml`)

## 2. Independent Website & Android Deployment
- Website (`apps/web`) and Admin (`apps/admin`) communicate exclusively with `/api/v1` and `/ws`.
- Updating the website never alters PostgreSQL data or requires Android APK rebuilds, provided `/api/v1` backward compatibility is maintained.

## 3. Windows Server + Cloudflare Tunnel Setup
1. Build production artifacts: `npm run build`
2. Run migrations: `npx --workspace=apps/api prisma migrate deploy`
3. Copy `infra/deployment/cloudflared-config.yml.example` to `C:\ProgramData\cloudflared\config.yml` and set your Tunnel UUID & DNS CNAMEs in Cloudflare Zero Trust.
4. Run `infra/deployment/install-windows-service.ps1` as Administrator for persistent restart-on-boot and crash recovery.
