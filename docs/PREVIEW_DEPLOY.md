# Client Preview Deploy — `continuum.fillforge.cloud`

> **Task:** B0.8 in `BACKEND_PLAN.md` — put today's mock-data build on a password-protected link so the client can get the feel of every role before the real backend is built.
> **Who does it:** you, by hand, following this guide. Ask Claude at any step.
> **Time:** about 45 minutes the first time, 5 minutes for each update.

---

## 0. The big picture

```
 Client's browser
       │  https://continuum.fillforge.cloud
       ▼
 ┌──────────────── Hostinger VPS 187.127.186.115 ────────────────┐
 │                                                               │
 │  n8n-traefik-1  (already running, owns ports 80 + 443)        │
 │    • gets the free HTTPS certificate (mytlschallenge)         │
 │    • asks for the username/password  ← NEW middleware          │
 │    • adds "X-Robots-Tag: noindex"     ← NEW middleware          │
 │            │  Docker network: n8n_default                     │
 │            ▼                                                  │
 │  continuum-preview  ← NEW container (Next.js, port 3000)      │
 │    • no public port — only Traefik can reach it               │
 │    • no database: all demo data lives in each visitor's       │
 │      own browser (localStorage)                               │
 │                                                               │
 │  artweel-*, fdgsms-*, n8n, booking-redis … left untouched     │
 └───────────────────────────────────────────────────────────────┘
```

**Why it's this simple:** Traefik watches Docker. Any container on the `n8n_default` network with `traefik.enable=true` labels gets routed, with HTTPS, automatically. This is the same thing `artweel-client` does. We don't edit Traefik or restart anything else.

**What the client gets:**
- The public site, plus the signed-in app for all three roles.
- The **DEMO bar** (bottom right) to switch between Super Admin, Facility Admin and Learner in one click.
- **Reset** to restore the starting data.

**What the client should know:**
- Their changes are saved **only in their own browser**. You won't see what they add, and a different browser starts fresh.
- Sign-in, emails and video upload are **simulated**.

---

## Phase 1 — DNS (do this first)

Traefik can only get the HTTPS certificate once the name points at the VPS. DNS can take a few minutes to an hour.

1. Open the DNS settings for `fillforge.cloud` (Hostinger hPanel → Domains → `fillforge.cloud` → DNS / Nameservers).
2. If there is already a wildcard `*` A record pointing to `187.127.186.115`, skip to step 4.
3. Otherwise add:

   | Type | Name | Points to | TTL |
   |---|---|---|---|
   | A | `continuum` | `187.127.186.115` | 300 (or default) |

4. Check it from your PC:

   ```powershell
   Resolve-DnsName continuum.fillforge.cloud -Type A
   ```

   ✅ **Done when** the answer shows `187.127.186.115`.

---

## Phase 2 — Add the deploy files to the project (on your PC)

You'll create 4 files and change 1 line. None of them change how the app behaves; they only control how it's packaged.

### 2.1 `web/next.config.ts` — add one line

Add `output: "standalone",` at the top of the config object:

```ts
const nextConfig: NextConfig = {
  output: "standalone", // ← add this line: build a self-contained server for Docker
  cacheComponents: true,
  // …everything else stays the same
```

**Why:** `standalone` makes `next build` produce a small folder (`.next/standalone`) with only the files needed to run, so the Docker image is small and doesn't need the full `node_modules`.

### 2.2 `web/Dockerfile` — new file

```dockerfile
# Continuum-Standard — production image for the client preview (mock data).
# Three stages: install → build → run. Only the last one ships.

# ---- 1. Install dependencies (cached until package-lock.json changes)
FROM node:22-alpine AS deps
WORKDIR /app
RUN apk add --no-cache libc6-compat
COPY package.json package-lock.json ./
RUN npm ci

# ---- 2. Build the app
FROM node:22-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# NEXT_PUBLIC_* values are baked in at BUILD time, not read at run time.
# "true" keeps the DEMO bar so the client can switch roles.
ARG NEXT_PUBLIC_DEMO_TOOLS=true
ENV NEXT_PUBLIC_DEMO_TOOLS=$NEXT_PUBLIC_DEMO_TOOLS \
    NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# ---- 3. Run (small image, non-root user)
FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
RUN addgroup -S -g 1001 nodejs && adduser -S -u 1001 -G nodejs nextjs
COPY --from=build --chown=nextjs:nodejs /app/public ./public
COPY --from=build --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=build --chown=nextjs:nodejs /app/.next/static ./.next/static
USER nextjs
EXPOSE 3000
CMD ["node", "server.js"]
```

### 2.3 `web/.dockerignore` — new file

Keeps your local build output, secrets and `node_modules` out of the image (and makes uploads faster).

```
node_modules
.next
*.tsbuildinfo
.env*
!.env.example
npm-debug.log*
.git
README.md
```

### 2.4 `deploy/preview/docker-compose.yml` — new file

```yaml
# Client preview of the mock-data build at https://continuum.fillforge.cloud
# Routed by the existing Traefik (n8n-traefik-1) — no public ports here.
name: continuum-preview

services:
  web:
    build:
      context: ../../web
      args:
        NEXT_PUBLIC_DEMO_TOOLS: "true"
    image: continuum-preview:latest
    container_name: continuum-preview
    restart: unless-stopped
    environment:
      SITE_ALLOW_INDEXING: "false" # robots.txt says "disallow everything"
    networks:
      - n8n_default
    labels:
      - traefik.enable=true
      - traefik.docker.network=n8n_default
      # Router: which requests come here
      - traefik.http.routers.continuum.rule=Host(`continuum.fillforge.cloud`)
      - traefik.http.routers.continuum.entrypoints=websecure
      - traefik.http.routers.continuum.tls=true
      - traefik.http.routers.continuum.tls.certresolver=mytlschallenge
      - traefik.http.routers.continuum.middlewares=continuum-auth,continuum-noindex
      - traefik.http.routers.continuum.service=continuum
      # Service: where to send them inside the container
      - traefik.http.services.continuum.loadbalancer.server.port=3000
      # Middleware 1: password prompt (hash comes from .env, never from git)
      - traefik.http.middlewares.continuum-auth.basicauth.users=${PREVIEW_BASIC_AUTH:?Set PREVIEW_BASIC_AUTH in deploy/preview/.env}
      # Middleware 2: tell search engines not to index anything
      - traefik.http.middlewares.continuum-noindex.headers.customresponseheaders.X-Robots-Tag=noindex, nofollow

networks:
  n8n_default:
    external: true # created by the n8n/Traefik stack; we only join it
```

### 2.5 `deploy/preview/.env.example` — new file

```bash
# Copy to .env ON THE SERVER ONLY and fill in. Never commit .env.
# Generate the value with the command in PREVIEW_DEPLOY.md Phase 4.
# Keep the SINGLE quotes — the bcrypt hash contains $ signs.
PREVIEW_BASIC_AUTH='client:$2y$05$replace-with-real-hash'
```

Then make sure the real `.env` can never be committed. Add this line to the **root** `.gitignore` (create the file if it doesn't exist):

```
deploy/preview/.env
```

### 2.6 Check the production build works on your PC

```powershell
npm --prefix web run build
```

✅ **Done when** it ends with the route list and no errors, and `web\.next\standalone\server.js` exists:

```powershell
Test-Path web\.next\standalone\server.js
```

> Optional, if Docker Desktop is running: `docker build -t continuum-preview-test web` proves the Dockerfile before you upload.

### 2.7 Commit (recommended)

Work on a branch, not `main`:

```powershell
git switch -c chore/client-preview-deploy
```

```powershell
git add web/next.config.ts web/Dockerfile web/.dockerignore deploy/preview .gitignore docs/PREVIEW_DEPLOY.md
```

```powershell
git commit -m "chore(deploy): client preview on continuum.fillforge.cloud"
```

---

## Phase 3 — Copy the project to the VPS

Two ways to do this. **Option A** is simplest for a preview.

### Option A — upload a zip (no GitHub setup)

On your PC, from `D:\Projects\2026\continuum-standard`. Windows 10 includes `tar`:

```powershell
tar -czf continuum-preview.tgz --exclude=node_modules --exclude=.next --exclude=*.tsbuildinfo web deploy
```

```powershell
scp continuum-preview.tgz root@187.127.186.115:/root/
```

Then on the VPS (in your SSH session):

```bash
mkdir -p /opt/continuum-preview
tar -xzf /root/continuum-preview.tgz -C /opt/continuum-preview
rm /root/continuum-preview.tgz
ls /opt/continuum-preview          # should show: deploy  web
```

### Option B — git clone (better if you'll update often)

The repo is `github.com/devofHifill/continuumstandard`. If it's private, the VPS needs a **read-only deploy key** (GitHub → repo → Settings → Deploy keys) or a fine-grained token. Push your branch first, then:

```bash
git clone -b chore/client-preview-deploy git@github.com:devofHifill/continuumstandard.git /opt/continuum-preview
```

---

## Phase 4 — Create the password (on the VPS)

Pick a username and a strong password for the client. This makes the hash **without installing anything**, using a throwaway Apache container:

```bash
docker run --rm httpd:2.4-alpine htpasswd -nbB client 'Choose-A-Strong-Password-Here'
```

It prints one line like `client:$2y$05$AbC…xyz`. Put it in the `.env` file **inside single quotes**:

```bash
cd /opt/continuum-preview/deploy/preview
nano .env
```

```bash
PREVIEW_BASIC_AUTH='client:$2y$05$AbC…xyz'
```

Save (`Ctrl+O`, `Enter`, `Ctrl+X`), then lock the file down:

```bash
chmod 600 .env
```

> **Why single quotes?** bcrypt hashes are full of `$`. Without quotes, Docker Compose would try to treat `$2y`, `$05` … as variables and silently mangle the hash, and then the password never works.
>
> **Tip:** clear the plain password from your shell history afterwards: `history -d $(history 1 | awk '{print $1}')`, or just run `history -c`.

---

## Phase 5 — Build and start (on the VPS)

First make sure the name `continuum` isn't already used by another Traefik router. This should print **nothing**:

```bash
docker ps -q | xargs docker inspect --format '{{.Name}} {{json .Config.Labels}}' | grep -i 'routers.continuum' | grep -v continuum-preview
```

Then build and start:

```bash
cd /opt/continuum-preview/deploy/preview
docker compose config --quiet && echo "compose file OK"
docker compose up -d --build
```

The first build takes 3–6 minutes (it downloads Node and the npm packages). Watch it start:

```bash
docker compose logs -f web      # Ctrl+C to stop watching
```

✅ **Done when** the log shows `✓ Ready` and `docker ps` lists `continuum-preview` as `Up`.

---

## Phase 6 — Check it works

Run these on the VPS:

```bash
# 1. Without a password → must be 401 (the lock works)
curl -s -o /dev/null -w '%{http_code}\n' https://continuum.fillforge.cloud/

# 2. With the password → must be 200
curl -s -o /dev/null -w '%{http_code}\n' -u 'client:Choose-A-Strong-Password-Here' https://continuum.fillforge.cloud/

# 3. Search engines told to stay away → must show "noindex, nofollow"
curl -sI -u 'client:Choose-A-Strong-Password-Here' https://continuum.fillforge.cloud/ | grep -i x-robots

# 4. Other sites still fine
curl -s -o /dev/null -w '%{http_code}\n' https://app.artweel.fillforge.cloud/
```

Then in a **private/incognito** browser window:

| Check | Expected |
|---|---|
| Open `https://continuum.fillforge.cloud` | Browser asks for username/password |
| Padlock icon | Valid certificate (Let's Encrypt) |
| Home page | Loads with images, fonts and video |
| DEMO bar → *Platform Admin · Super Admin* → `/admin` | Platform overview |
| DEMO bar → *Dana Whitfield · Facility Admin* → `/facility` | Harbor Light dashboard |
| DEMO bar → *Alex Rivera · Learner* → `/learn` | Training list; play a module, answer a checkpoint |
| **Reset** | Data back to the starting state |
| Phone | Open the link on your phone too |

---

## Phase 7 — Send it to the client

Send the **link** and the **username** in one message, and the **password** separately (a text or call, not the same email).

What to tell them, in plain words:

> This is a clickable preview of the platform running on sample data. Use the **DEMO** bar at the bottom right to switch between the three roles: Platform Admin (you), Facility Admin (a facility manager) and Learner (staff). Anything you add is saved only in your own browser, so try things freely. **Reset** puts everything back. Sign-in emails and video uploads are simulated for now. Please note anything that feels wrong, missing or confusing, with the page and role you were on.

Log their feedback in `BACKEND_PLAN.md` as **in scope** or **change request** (scope §15 change control).

---

## Phase 8 — Updating the preview later

After you change the app on your PC:

- **Option A (zip):** repeat the Phase 3 upload, but **don't delete** `deploy/preview/.env`. Extract over the top: `tar -xzf … -C /opt/continuum-preview` keeps files that aren't in the zip.
- **Option B (git):** `cd /opt/continuum-preview && git pull`

Then:

```bash
cd /opt/continuum-preview/deploy/preview
docker compose up -d --build
docker image prune -f        # remove the old image layers
```

The site is down for only a few seconds while the container swaps.

**Change the password:** generate a new hash (Phase 4), edit `.env`, then `docker compose up -d` (Traefik picks up the new label).

---

## Phase 9 — Take it down

When the real staging site replaces it:

```bash
cd /opt/continuum-preview/deploy/preview
docker compose down --rmi local
rm -rf /opt/continuum-preview
```

Then delete the `continuum` DNS record. Nothing else on the VPS was changed, so nothing else needs undoing.

---

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `network n8n_default declared as external, but could not be found` | Network name differs | `docker network ls`, then use the network `artweel-client` is on |
| Browser shows **404 page not found** (plain text) | Traefik isn't routing to the container | `docker logs n8n-traefik-1 --since 5m \| grep -i continuum`; check the `Host(...)` label spelling and that `traefik.enable=true` |
| Certificate warning / `TRAEFIK DEFAULT CERT` | DNS not pointing here yet, or the Let's Encrypt challenge failed | Re-check Phase 1; then `docker logs n8n-traefik-1 --since 10m \| grep -i acme` |
| Password never accepted | Hash mangled by `$` | `.env` value must be in **single quotes**; run `docker compose config \| grep basicauth` and compare with the hash |
| `Set PREVIEW_BASIC_AUTH in deploy/preview/.env` | `.env` missing or in the wrong folder | It must sit next to `docker-compose.yml` |
| **502 Bad Gateway** | Container crashed or not listening | `docker compose logs web`; confirm `HOSTNAME=0.0.0.0` and port 3000 |
| Build fails at `npm ci` | `package-lock.json` out of sync | Run `npm install` in `web` on your PC, commit the lock file, re-upload |
| Build killed / very slow | Out of memory during `next build` | `free -h`; build at a quiet time, or add a 2 GB swap file |
| DEMO bar missing | Built with `NEXT_PUBLIC_DEMO_TOOLS=false` | Value is baked at build time, so fix the arg and `up -d --build` |
| Old version still showing | Browser cache | Hard refresh (`Ctrl+F5`) or a private window |

Useful commands:

```bash
docker ps --filter name=continuum-preview      # is it up?
docker compose logs --tail 100 web             # recent app logs
docker stats continuum-preview --no-stream     # CPU / memory use
```

---

## Checklist

- [ ] Phase 1: DNS `continuum` A record resolves to `187.127.186.115`
- [ ] Phase 2: `output: "standalone"`, Dockerfile, `.dockerignore`, compose, `.env.example`, `.gitignore` entry; local build passes
- [ ] Phase 3: project copied to `/opt/continuum-preview`
- [ ] Phase 4: `.env` with single-quoted hash, `chmod 600`
- [ ] Phase 5: `docker compose up -d --build`, container `Up`, `✓ Ready`
- [ ] Phase 6: 401 without password, 200 with it, `noindex` header, other sites fine, all three roles work
- [ ] Phase 7: link sent, password sent separately
- [ ] Mark **B0.8 ✅** in `BACKEND_PLAN.md`

---

## Separate VPS housekeeping (not part of this task)

Spotted while checking the server. Worth fixing, but on their own:

1. **`booking-redis` is open to the internet** on port 6380 (`0.0.0.0`), and the stock Redis image has no password. If nothing outside the VPS uses it, publish it as `127.0.0.1:6380:6379` instead, or check that the Hostinger firewall blocks 6380.
2. **`fdgsms-client` (5175) and `fdgsms-server` (5000)** are also published straight to the internet, bypassing Traefik and HTTPS. Consider moving them behind Traefik like artweel.
3. **Traefik runs with `--api.insecure=true`.** The dashboard isn't published right now, so the risk is low, but turn it off or protect it if you ever publish port 8080.
4. **"System restart required"**: reboot the VPS at a quiet time (all containers have `restart: unless-stopped`, so they come back).
