#!/usr/bin/env bash
set -euo pipefail

# Disaster Recovery Restore Verification Test against an isolated scratch DB
DUMP_GZ="${1:?Usage: $0 <path-to-dump.gz>}"
TEST_DB_URL="${RESTORE_TEST_DATABASE_URL:?RESTORE_TEST_DATABASE_URL is required}"

sha256sum -c "${DUMP_GZ}.sha256"
TMP_DUMP="$(mktemp)"
trap 'rm -f "${TMP_DUMP}"' EXIT
gunzip -c "${DUMP_GZ}" > "${TMP_DUMP}"

pg_restore --clean --if-exists --no-owner --dbname="${TEST_DB_URL}" "${TMP_DUMP}"
psql "${TEST_DB_URL}" -c "SELECT COUNT(*) AS tables FROM information_schema.tables WHERE table_schema='public';"
echo "Restore test PASSED for ${DUMP_GZ}"
