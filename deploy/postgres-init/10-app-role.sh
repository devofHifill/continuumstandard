#!/bin/sh
# Runs once, the first time this Postgres volume is initialised. Never again — changing it
# later has no effect on an existing stack (see docs/VPS_DEPLOY.md, "Changing the app role").
#
# Creates the non-superuser role the application connects as. Postgres exempts superusers
# and table owners from row-level security, so if the app connected as the owner every
# tenant-isolation policy (BD5, B1.3) would be silently bypassed and the facilities would
# see each other's data.
set -eu

if [ -z "${APP_DB_PASSWORD:-}" ]; then
  echo "APP_DB_PASSWORD is not set — refusing to create the application role." >&2
  exit 1
fi

# --set so the password is passed as a parameter, never pasted into the SQL text, and
# ON_ERROR_STOP so a failure here fails the container rather than leaving a half-built
# database that looks fine until the app cannot log in.
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
     --set app_password="$APP_DB_PASSWORD" <<'SQL'
CREATE ROLE continuum_app WITH LOGIN PASSWORD :'app_password';
GRANT CONNECT ON DATABASE :"POSTGRES_DB" TO continuum_app;
SQL

echo "Created role continuum_app (non-superuser)."
