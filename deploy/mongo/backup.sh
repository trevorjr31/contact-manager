#!/bin/bash
# Nightly backup: dumps the app database to a compressed archive and copies it to Cloud Storage.
# Install on the VM with cron (see README):
#   15 3 * * * /opt/mongo/backup.sh >> /var/log/mongo-backup.log 2>&1
# Restore: see README "Self-hosted MongoDB (VM)" → Restore.
set -euo pipefail
cd "$(dirname "$0")"
set -a; source .env; set +a

stamp=$(date -u +%Y%m%dT%H%M%SZ)
file="${APP_DB}-${stamp}.archive.gz"

# Dump as the root user (it can read everything), inside the container, to the mounted ./backups.
docker compose exec -T mongo mongodump \
  --username "$MONGO_ROOT_USERNAME" --password "$MONGO_ROOT_PASSWORD" --authenticationDatabase admin \
  --db "$APP_DB" --archive="/backups/$file" --gzip --quiet

if [ -n "${BACKUP_BUCKET:-}" ] && [ "${BACKUP_BUCKET}" != "gs://your-bucket-name/mongo" ]; then
  gcloud storage cp "backups/$file" "$BACKUP_BUCKET/$file" --quiet
fi

# Keep only the newest N local copies (Cloud Storage retention is a bucket lifecycle rule).
ls -1t backups/*.archive.gz 2>/dev/null | tail -n +$(( ${BACKUP_KEEP_LOCAL:-3} + 1 )) | xargs -r rm -f
echo "$(date -u +%FT%TZ) backup ok: $file ($(du -h "backups/$file" | cut -f1))"
