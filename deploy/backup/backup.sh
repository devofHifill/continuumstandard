#!/usr/bin/env bash
# Nightly database backup for one environment (B9.2, BD6).
#
#   ./backup.sh staging
#   ./backup.sh production
#
# Cron, on the VPS:
#   15 3 * * * /opt/continuum/deploy/backup/backup.sh production >> /var/log/continuum-backup.log 2>&1
#
# A dump sitting on the same disk as the database is NOT a backup — one failed volume takes
# both. This script therefore refuses to finish quietly unless BACKUP_REMOTE is set and the
# off-box copy succeeds. That refusal is the point: a backup job that fails silently is
# worse than no backup job, because it buys false confidence.
set -euo pipefail

ENVIRONMENT="${1:-}"
case "$ENVIRONMENT" in
  staging|production) ;;
  *) echo "Usage: $0 {staging|production}" >&2; exit 2 ;;
esac

CONTAINER="continuum-${ENVIRONMENT}-db"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OUT_DIR="${ROOT}/backups/${ENVIRONMENT}"
KEEP_DAYS="${KEEP_DAYS:-14}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FILE="${OUT_DIR}/continuum-${ENVIRONMENT}-${STAMP}.sql.gz"

# BACKUP_REMOTE is an rclone destination ("b2:continuum-backups/production") or an scp one
# ("user@host:/srv/backups/continuum"). Set it in /etc/continuum-backup.env.
[ -f /etc/continuum-backup.env ] && . /etc/continuum-backup.env

mkdir -p "$OUT_DIR"

if ! docker ps --format '{{.Names}}' | grep -qx "$CONTAINER"; then
  echo "FAILED: container ${CONTAINER} is not running." >&2
  exit 1
fi

echo "[$(date -u +%FT%TZ)] dumping ${ENVIRONMENT}…"
# --clean --if-exists so the dump can be replayed over an existing database during a drill.
docker exec "$CONTAINER" pg_dump \
  --username continuum --dbname continuum \
  --clean --if-exists --no-owner --no-privileges \
  | gzip -9 > "$FILE"

# A dump of an empty or broken database still exits 0 and still gzips. Check the size and
# that the schema is actually in there before calling this a backup.
SIZE=$(wc -c < "$FILE")
if [ "$SIZE" -lt 2000 ]; then
  echo "FAILED: ${FILE} is only ${SIZE} bytes — that is not a real dump." >&2
  exit 1
fi
if ! gzip -dc "$FILE" | grep -q "CREATE TABLE public.users"; then
  echo "FAILED: ${FILE} has no users table — the dump is not what we think it is." >&2
  exit 1
fi
echo "  wrote ${FILE} (${SIZE} bytes)"

# ---- off the machine, or it does not count ----
if [ -z "${BACKUP_REMOTE:-}" ]; then
  echo "FAILED: BACKUP_REMOTE is not set, so this backup never left the VPS." >&2
  echo "        Set it in /etc/continuum-backup.env. See docs/VPS_DEPLOY.md." >&2
  exit 1
fi

if command -v rclone >/dev/null 2>&1 && [[ "$BACKUP_REMOTE" == *:* && "$BACKUP_REMOTE" != *@* ]]; then
  rclone copy "$FILE" "$BACKUP_REMOTE" --no-traverse
else
  scp -q "$FILE" "$BACKUP_REMOTE/"
fi
echo "  copied to ${BACKUP_REMOTE}"

# ---- retention, local only; the remote keeps its own ----
find "$OUT_DIR" -name 'continuum-*.sql.gz' -mtime "+${KEEP_DAYS}" -print -delete
echo "[$(date -u +%FT%TZ)] done."
