# VK Shop Backup & Disaster Recovery Guide

## 1. Automated PostgreSQL Backups
- Use `infra/monitoring/pg-backup.sh` via cron/Task Scheduler to create compressed `pg_dump --format=custom` dumps with SHA-256 checksums.
- Always configure `BACKUP_R2_BUCKET` and `BACKUP_R2_ENDPOINT` so backups are replicated **off-machine** to an isolated Cloudflare R2 backup bucket.
- Default retention: 30 days (`BACKUP_RETENTION_DAYS=30`).

## 2. Automated Restore Testing
- Run `infra/monitoring/pg-restore-verify.sh <dump.gz>` against an isolated scratch PostgreSQL database (`RESTORE_TEST_DATABASE_URL`) weekly and before any major migration.

## 3. R2 Object Reconciliation & Orphan Cleanup
- Admin Console -> **Cloudflare R2 Storage** -> **Reconcile** calls `POST /api/v1/storage/admin/buckets/:id/reconcile`.
- Compares live R2 `ListObjectsV2` inventory against `storage_objects`, recalculates exact `actual_bytes`, and flags orphaned R2 objects for review.
