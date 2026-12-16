# Deploying to the Hostinger VPS

> **Decision:** BD6 (BACKEND_PLAN §2, changed 2026-12-16). App *and* database run on the VPS.
> **Files:** `deploy/staging/`, `deploy/production/`, `deploy/backup/`, `deploy/postgres-init/`.
> **Before production holds real data:** step 6 (backups) must be working. That is the
> condition attached to BD6, not a launch-day checklist item.

---

## 0. The shape of it

```
 ┌──────────────────────── Hostinger VPS ────────────────────────┐
 │  n8n-traefik-1 — owns :80 and :443, issues the certificates   │
 │        │                                                      │
 │        │  network: n8n_default                                │
 │        ├── continuum-preview-web      (mock build, no db)     │
 │        ├── continuum-staging-web ──┐                          │
 │        └── continuum-production-web ─┐                        │
 │                                    │ │  network: internal     │
 │                                    │ └→ continuum-production-db
 │                                    └──→ continuum-staging-db  │
 │                                                               │
 │  n8n, artweel-*, fdgsms-*, booking-redis — untouched          │
 └───────────────────────────────────────────────────────────────┘
```

Each database sits on an `internal: true` network with **no published port**. It is reachable
only by its own app container, by the hostname `db`. It has no route to the internet at all,
in either direction. The other workloads on the box cannot see it: they are on `n8n_default`,
and the database is not.

Two stacks, two containers, two named volumes — not two databases inside one server. A mistake
while working on staging cannot reach production data, and either can be restored without
touching the other.

---

## 1. Before anything: check there is room

Two Postgres instances are new load on a box already running n8n, `artweel-*`, `fdgsms-*` and
`booking-redis`.

```bash
free -h                      # RAM: each Postgres wants ~256MB to be comfortable
df -h /                      # disk: the database, its WAL, and 14 days of dumps
docker stats --no-stream     # what the existing containers actually use
nproc
```

If disk is tight, decide **now** whether backups live on this disk at all (step 6 copies them
off regardless). Postgres stops accepting writes when the volume fills.

---

## 2. DNS

| Type | Name | Points to |
|---|---|---|
| A | `staging` | `187.127.186.115` |
| A | `@` (apex) | `187.127.186.115` |
| A | `www` | `187.127.186.115` |

Traefik can only obtain a certificate once the name resolves. Check before deploying:

```bash
dig +short staging.thecontinuumstandard.com
```

> The apex currently serves the client's live site from Hostinger web hosting. **Do not point
> it here until the client agrees to the cutover** — staging first, apex at launch (B9.1).

---

## 3. Get the code onto the VPS

```bash
git clone https://github.com/devofHifill/continuumstandard.git /opt/continuum
cd /opt/continuum
```

For a private repository, use a read-only deploy key (GitHub → repo → Settings → Deploy keys).
Updating later is `git pull` in the same directory.

---

## 4. Fill in the secrets

Per stack, never in git:

```bash
cd /opt/continuum/deploy/staging
cp .env.example .env
openssl rand -base64 24        # run twice: one for POSTGRES_PASSWORD, one for APP_DB_PASSWORD
docker run --rm httpd:2.4-alpine htpasswd -nbB team 'a-strong-password'
nano .env
chmod 600 .env
```

Put the bcrypt hash in **single quotes** — it is full of `$`, and unquoted, Compose would try
to expand `$2y`, `$05`… and silently mangle it. The password then never works and the error
tells you nothing.

`POSTGRES_PASSWORD` and `APP_DB_PASSWORD` must differ. The first is the owner, which runs
migrations; the second is the non-superuser the app connects as, which is the only reason
row-level security holds (BD5).

---

## 5. Start it

```bash
cd /opt/continuum/deploy/staging
docker compose up -d --build                      # app + database
docker compose --profile tools run --rm migrate   # apply the schema
```

The `migrate` service is a separate image built from the Dockerfile's `migrate` target, and it
connects as the owner. The running app **cannot** alter its own schema — that is the point of
the two-role split (B1.3).

Seed staging with synthetic data (never a production dump — it holds real people's names):

```bash
docker compose run --rm -e MIGRATION_DATABASE_URL="postgresql://continuum:$POSTGRES_PASSWORD@db:5432/continuum" \
  migrate npx tsx --conditions=react-server scripts/seed.ts
```

Then verify, in this order:

```bash
docker compose ps                                    # both healthy
docker compose logs --tail 40 web                    # no stack traces
curl -sI https://staging.thecontinuumstandard.com    # 401 until you give basic auth
docker port continuum-staging-db                     # MUST print nothing
ss -tlnp | grep 5432                                 # MUST print nothing
```

Those last two matter most. If either prints anything, the database is listening somewhere it
should not be — stop and fix it before going further.

Production is the same, in `deploy/production`, with no basic auth and `SITE_ALLOW_INDEXING`
left `false` until launch (B9.5).

---

## 6. Backups — do this before real data (B9.2)

A dump on the same disk as the database is not a backup: one failed volume loses both.
`backup.sh` therefore **fails loudly** rather than finishing quietly if the off-box copy is not
configured.

Pick a destination — Backblaze B2, S3, or another host you control — and:

```bash
sudo tee /etc/continuum-backup.env >/dev/null <<'ENVFILE'
BACKUP_REMOTE=b2:continuum-backups/production
KEEP_DAYS=14
ENVFILE
sudo chmod 600 /etc/continuum-backup.env
```

`rclone` destinations (`remote:path`) and `scp` destinations (`user@host:/path`) both work.

```bash
crontab -e
```

```cron
15 3 * * * /opt/continuum/deploy/backup/backup.sh production >> /var/log/continuum-backup.log 2>&1
45 3 * * * /opt/continuum/deploy/backup/backup.sh staging    >> /var/log/continuum-backup.log 2>&1
```

Run it once by hand and read the output. It checks the dump's size and that a `users` table is
actually in it, because `pg_dump` exits 0 for an empty database too.

### The restore drill

An untested backup is a hope. Monthly, and after any change to the backup job:

```bash
/opt/continuum/deploy/backup/restore-drill.sh production
```

It restores the newest dump into a throwaway database beside the live one, prints the row
counts, and drops it. It never touches the live database. Record the date in BACKEND_PLAN B9.2.

---

## 7. Updating

```bash
cd /opt/continuum && git pull
cd deploy/production
docker compose --profile tools run --rm migrate    # migrations first, if any are new
docker compose up -d --build
docker image prune -f
```

The site is down for a few seconds while the container swaps. Migrations run first because the
new code may expect the new schema; a migration that cannot run against the *old* code too
needs a two-step deploy, which is a design decision to make when writing it, not at 3am.

### Rolling back

```bash
cd /opt/continuum && git checkout <previous-commit> && cd deploy/production
docker compose up -d --build
```

Code rolls back; **a migration does not**. That is why migrations are additive wherever
possible, and why the restore drill exists.

---

## 8. What self-hosting makes your job

A managed database did these. Now they have an owner:

| Task | How often | Where |
|---|---|---|
| Off-box backups | nightly, automated | step 6 |
| A rehearsed restore | monthly | step 6 |
| Disk-space alerting | continuous | B9.3 — Postgres stops writing when the volume fills |
| Container restart alerting | continuous | B9.3 |
| Postgres major upgrades | yearly-ish | planned window; dump, upgrade the image, restore |
| OS and Docker patching | monthly | the whole box, including the other client sites |

### Changing the app role's password

`deploy/postgres-init/` runs **only** when a volume is first created. Editing it later changes
nothing on a running stack. To rotate the password, do it in SQL and in `.env` together:

```bash
docker exec -it continuum-production-db psql -U continuum -d continuum \
  -c "ALTER ROLE continuum_app WITH PASSWORD 'the-new-one';"
nano .env            # APP_DB_PASSWORD, to match
docker compose up -d # recreate the app container with the new URL
```
