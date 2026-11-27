# Future Scale Architecture (Millions of Shops & High Concurrency)

To scale VK Shop beyond single-region workloads without rewriting core application logic:
1. **Stateless API Horizontal Scaling**: Add NestJS pods/containers behind a L7 load balancer; Socket.IO Redis Adapter (`@socket.io/redis-adapter`) routes real-time events across all instances.
2. **Database Scaling**: Enable PgBouncer transaction pooling, add PostgreSQL read replicas for `GET /catalog/*` queries, and partition `orders`, `audit_logs`, and `outbox_events` monthly by `created_at`.
3. **Search Offloading**: Mirror published `products` from `outbox_events` into Meilisearch/OpenSearch for typo-tolerant faceted search at tens of millions of SKUs.
4. **Media & Edge Caching**: Route public R2 bucket reads through `infra/cloudflare/media-cache-worker.js` with immutable edge caching and Cloudflare Image Resizing.
5. **Queue Workers**: Run dedicated BullMQ worker processes for image/video transcoding, malware scanning (ClamAV/VirusTotal), FCM/email fan-out, and scheduled R2 bucket reconciliation.
