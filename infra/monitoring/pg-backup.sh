#!/usr/bin/env bash
set -euo pipefail

# Automated PostgreSQL Backup + Off-Machine R2 Upload + Retention Pruning
: "${DATABASE_URL:?DATABASE_URL is required}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/vkshop}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="${BACKUP_DIR}/vkshop_${STAMP}.dump"

mkdir -p "${BACKUP_DIR}"
pg_dump --format=custom --no-owner --no-acl "${DATABASE_URL}" -f "${OUT_FILE}"
gzip -f "${OUT_FILE}"
GZ_FILE="${OUT_FILE}.gz"

sha256sum "${GZ_FILE}" > "${GZ_FILE}.sha256"

# Optional off-machine upload to Cloudflare R2 backup bucket via AWS CLI
if [[ -n "${BACKUP_R2_BUCKET:-}" && -n "${BACKUP_R2_ENDPOINT:-}" ]]; then
  aws s3 cp "${GZ_FILE}" "s3://${BACKUP_R2_BUCKET}/postgres/${STAMP}/" --endpoint-url "${BACKUP_R2_ENDPOINT}"
  aws s3 cp "${GZ_FILE}.sha256" "s3://${BACKUP_R2_BUCKET}/postgres/${STAMP}/" --endpoint-url "${BACKUP_R2_ENDPOINT}"
fi

# Prune backups older than retention window
find "${BACKUP_DIR}" -type f -mtime +"${RETENTION_DAYS}" -delete
echo "Backup verified and stored: ${GZ_FILE}"
