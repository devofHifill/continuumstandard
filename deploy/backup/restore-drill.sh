#!/usr/bin/env bash
# Rehearse a restore (B9.2). An untested backup is a hope, not a backup.
#
#   ./restore-drill.sh staging
#   ./restore-drill.sh production          # safe: never touches the live database
#
# Restores the newest dump into a throwaway database beside the live one, counts the rows,
# and drops it again. Run it monthly and after any change to the backup job.
set -euo pipefail

ENVIRONMENT="${1:-}"
case "$ENVIRONMENT" in
  staging|production) ;;
  *) echo "Usage: $0 {staging|production}" >&2; exit 2 ;;
esac

CONTAINER="continuum-${ENVIRONMENT}-db"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SCRATCH="restore_drill_$(date -u +%Y%m%d%H%M%S)"

# Belt and braces: whatever else happens, this must not be the live database.
if [ "$SCRATCH" = "continuum" ]; then
  echo "Refusing to restore over the live database." >&2
  exit 1
fi

LATEST="$(ls -1t "${ROOT}/backups/${ENVIRONMENT}"/continuum-*.sql.gz 2>/dev/null | head -1 || true)"
if [ -z "$LATEST" ]; then
  echo "No backup found in ${ROOT}/backups/${ENVIRONMENT}." >&2
  exit 1
fi
echo "Restoring ${LATEST} into scratch database ${SCRATCH}…"

cleanup() {
  docker exec "$CONTAINER" psql --username continuum --dbname postgres \
    -c "DROP DATABASE IF EXISTS ${SCRATCH};" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker exec "$CONTAINER" psql --username continuum --dbname postgres \
  -c "CREATE DATABASE ${SCRATCH};" >/dev/null

gzip -dc "$LATEST" | docker exec -i "$CONTAINER" \
  psql --username continuum --dbname "$SCRATCH" --quiet -v ON_ERROR_STOP=1 >/dev/null

echo
echo "Row counts in the restored copy:"
docker exec "$CONTAINER" psql --username continuum --dbname "$SCRATCH" -At -F'  ' -c "
  SELECT relname,
         (xpath('/row/c/text()',
                query_to_xml(format('SELECT count(*) AS c FROM %I.%I', schemaname, relname),
                             false, true, '')))[1]::text::int AS rows
  FROM pg_stat_user_tables
  WHERE schemaname = 'public'
  ORDER BY relname;"

USERS=$(docker exec "$CONTAINER" psql --username continuum --dbname "$SCRATCH" -At \
  -c "SELECT count(*) FROM users;")
echo
if [ "$USERS" -gt 0 ]; then
  echo "PASS — the backup restores and contains ${USERS} users."
else
  echo "FAIL — restored, but there are no users in it. Investigate before trusting this." >&2
  exit 1
fi
echo "Scratch database dropped. Record the date in BACKEND_PLAN B9.2."
