#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${1:-/var/backups/meridian-meet}"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
TARGET_DIR="${BACKUP_DIR}/${TIMESTAMP}"
mkdir -p "${TARGET_DIR}"

echo "[1/3] Dumping PostgreSQL database..."
docker exec meridian_postgres pg_dump -U "${POSTGRES_USER:-meridian}" "${POSTGRES_DB:-meridian_meet}" \
  | gzip > "${TARGET_DIR}/postgres.sql.gz"

echo "[2/3] Archiving MinIO recording bucket..."
docker run --rm --network infra_meridian_internal \
  -v "${TARGET_DIR}:/backup" \
  minio/mc:latest sh -c "
    mc alias set src http://minio:9000 ${MINIO_ROOT_USER} ${MINIO_ROOT_PASSWORD} &&
    mc mirror --overwrite src/${MINIO_BUCKET:-meridian-recordings} /backup/minio-recordings
  "

echo "[3/3] Creating checksums..."
sha256sum "${TARGET_DIR}/postgres.sql.gz" > "${TARGET_DIR}/SHA256SUMS"
echo "Backup completed at ${TARGET_DIR}"
