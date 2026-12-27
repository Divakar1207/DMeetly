#!/usr/bin/env bash
set -euo pipefail

if [ $# -lt 1 ]; then
  echo "Usage: $0 <backup_timestamp_dir>"
  exit 1
fi

SOURCE_DIR="$1"
if [ ! -f "${SOURCE_DIR}/postgres.sql.gz" ]; then
  echo "Missing ${SOURCE_DIR}/postgres.sql.gz"
  exit 1
fi

echo "[1/2] Restoring PostgreSQL database..."
gunzip -c "${SOURCE_DIR}/postgres.sql.gz" \
  | docker exec -i meridian_postgres psql -U "${POSTGRES_USER:-meridian}" "${POSTGRES_DB:-meridian_meet}"

if [ -d "${SOURCE_DIR}/minio-recordings" ]; then
  echo "[2/2] Restoring MinIO recording objects..."
  docker run --rm --network infra_meridian_internal \
    -v "${SOURCE_DIR}:/backup:ro" \
    minio/mc:latest sh -c "
      mc alias set dst http://minio:9000 ${MINIO_ROOT_USER} ${MINIO_ROOT_PASSWORD} &&
      mc mb --ignore-existing dst/${MINIO_BUCKET:-meridian-recordings} &&
      mc mirror --overwrite /backup/minio-recordings dst/${MINIO_BUCKET:-meridian-recordings}
    "
fi

echo "Restore completed from ${SOURCE_DIR}"
