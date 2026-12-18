# Continuum-Standard — Roadmap (after Phase 1)

What comes after the Phase 1 Core MVP, plus the open questions that Phase 1 still needs answered.

Sources:
- `Continuum_Standard_Phase1_Master_Development_Scope.docx`: §2.2 (deferred features), §3 (proposal milestones M1–M10), §4 (roles)
- [FRONTEND_PLAN.md](FRONTEND_PLAN.md) and [BACKEND_PLAN.md](BACKEND_PLAN.md): the "Excluded (Phase 2+)" lists and the decisions marked "confirm"

> **Scope control (scope §2.2):** nothing on this page is built during Phase 1 unless it is approved through a documented scope change. If an item is approved, record it in the change log of the relevant plan and move it here to "Approved".

Legend: 📋 deferred · 💬 needs client answer · ✅ approved for build

---

## 1. Where Phase 1 stands

| Track | Status |
|---|---|
| Frontend (F0–F7) | ✅ Done, see [FRONTEND_PLAN.md](FRONTEND_PLAN.md) |
| Backend (B0–B9) | 🟨 B1–B4 done (Gate 4's API complete), B0 at 6/8, **B5 at 1/6**, **B6 at 3/6 with B6.1 half-built**, **B7 at 5½/6** — the frontend talks to the real API, a deployed build contains no demo tooling, the data interface describes only what the screens use, and the MVP success test has been rehearsed end to end against real Postgres (B7.6 itself waits on a staging environment and on Q11 for its invite step), and signed playback, the email templates and clients for both mail providers are built; B5 waits on a Mux account and the BD8 storage choice, B6's delivery on the client's mail account and DNS only, its Turnstile key on a Cloudflare account, and B7.6 on staging — see [BACKEND_PLAN.md](BACKEND_PLAN.md) |

Phase 2 planning starts once Phase 1 reaches production (B9 / Gate 5).

---

## 2. Phase 2 (deferred by the scope)

| # | Feature | From proposal | Notes and groundwork already in Phase 1 |
|---|---|---|---|
| P2.1 | Stripe billing, subscriptions, recurring invoicing, customer billing portal | M7 | The whole of M7 is deferred |
| P2.2 | Seats: automated top-ups, threshold enforcement, license upgrades | M5 / M7 | Depends on P2.1 |
| P2.3 | Verifiable digital certificates | M8 | Needs completion records, which Phase 1 already stores |
| P2.4 | Compliance audit exports (PDF / CSV packages) | M8 | Builds on Phase 1 basic reporting |
| P2.5 | Due dates, automated reminders, manager overdue alerts | M5 / M8 | Scope §6 says not to build reminder automation in Phase 1 |
| P2.6 | Organization → region → facility hierarchy | M5 | Phase 1 data model is kept extensible for this (scope §4) |
| P2.7 | Org Admin role | M1 | Only if discovery confirms the need; goes with P2.6 |
| P2.8 | Custom facility branding badges | — | |
| P2.9 | Bulk CSV learner import | M5 | Listed as deferred in scope §3 (M5) |

---

## 3. Future enterprise / AI (M10)

| # | Feature | Notes |
|---|---|---|
| F.1 | AI conversational patient roleplay and voice simulation | Scope: "future roadmap only" |
| F.2 | Advanced telemetry, empathy scoring, clinical performance analytics | Also covers remediation beyond basic results (M6) |
| F.3 | SSO / SAML / Okta | |
| F.4 | EHR / HRIS integrations, accreditation feeds | |
| F.5 | Multi-region portal | |

Also listed as excluded in our plans: **self-service signup** (Phase 1 accounts are invite-only, created by the Super Admin).

---

## 4. Open questions for the client (needed for Phase 1)

| # | Question | Where it's tracked | Status |
|---|---|---|---|
| Q1 | Pass mark and retry rules per module (current default: 80%, unlimited retries) | FRONTEND_PLAN D6, scope §6 | 💬 Confirm before launch |
| Q2 | Demo leads: keep the in-app Leads list, send to the client's inbox/CRM, or both? | FRONTEND_PLAN D9, BACKEND_PLAN B6.4 | 💬 |
| Q3 | Website CMS: small in-app content editor, headless CMS, or none? | BACKEND_PLAN BD10, B6.5 | 💬 After site review |
| Q4 | Public site page split (`/`, `/training`, `/platform`, `/who-we-serve`, `/about`, `/contact`) | FRONTEND_PLAN change log 2026-11-24 | 💬 Client review |
| Q5 | Site content: the illustrative dashboard shows non-Phase-1 features (report downloads, settings, team groups), `[PRICE]` placeholders, scenario responses/rationales, Pexels hot-linked images, live domain and share image | FRONTEND_PLAN change log 2026-11-24 | 💬 |
| Q6 | Video behaviour on replay, seeking, repeat checkpoint visits and network loss | Scope §6 ("define during discovery/QA") | 💬 |
| Q8 | **A failed attempt tells the learner which questions were wrong, without revealing the answers.** With the default of unlimited retries (Q1) that reduces passing to elimination: answer anything, see which items were marked wrong, flip those, resubmit. The per-question `correct` flag is part of the frontend's results screen, so withholding it is a product decision, not a fix. Options: keep it (fastest feedback, weakest integrity), withhold it until the attempts run out, or set a retry limit per module | `AssessmentResult.review[].correct`, BACKEND_PLAN B4.6, ties to Q1 | 💬 Found 2026-12-17 |
| Q7 | **May a module have no knowledge check?** Two shared rules disagree: `publishProblems` refuses to publish a module without at least one question, while `deriveStatus` has a branch completing a module "without a knowledge check" on the video alone. Both are honoured as written, so the only way to reach that branch is to publish *with* questions and remove them afterwards — which B4.5 does handle, and which leaves an ACTIVE module that breaks its own publish rules. Either publishing should allow no questions, or `saveAssessment` should refuse to empty a published module's check | `lib/content.ts` §91, `lib/learning.ts` `deriveStatus`, BACKEND_PLAN B4.5 | 💬 Found 2026-12-17 |
| Q9 | **Mux account: whose, and on which plan?** B5.3 is built and proved against a locally generated key, but B5.1, B5.2 and B5.4 cannot start without a Mux account, its API credentials, and a **URL signing key** (an id plus a base64 private key, which Mux shows only once). Signing keys are separate from API tokens. | BACKEND_PLAN B5.1, BD7 | ❓ Needed to continue B5 |
| Q10 | **BD8: hosted S3 or MinIO on the VPS?** Thumbnails (B5.5) and, if not served as a Mux text track, captions (B5.4) need object storage. BD6 moved hosting to the VPS, which makes self-hosted MinIO plausible — one less bill and no egress, against one more thing to back up (and B9.2 already owes a rehearsed restore). | BACKEND_PLAN BD8, B5.4–B5.5 | ❓ Decide to finish B5 |
| Q11 | **Postmark or Resend, and who holds the account?** BD9 agreed the *category* (transactional email) but not the provider. **Both are now built**, so the answer is a one-line environment change rather than development work — what is left is the account itself (whose billing) and SPF/DKIM records on `thecontinuumstandard.com`, the same DNS access Q4/B9.5 needs. Until those exist, no invite, reset or demo notification can be delivered. | BACKEND_PLAN BD9, B6.1 | ❓ Blocks delivery — **code no longer blocked** |

---

## 5. Approved for build

_None yet._ When the client approves a deferred item, add it here with the date and the scope-change reference.

---

## 6. Change log

| Date | Change |
|---|---|
| 2026-12-18 | **B7 started: the frontend is wired to the real API.** `ApiDataService` implements the whole `DataService` interface over HTTP and `NEXT_PUBLIC_DATA_SOURCE` selects it — **no page or component changed**, which is what the interface was written for. Verified in a browser against local Postgres: signing in, the facility dashboard, the learners list, the progress matrix and a resend-invite that produced a real token and a rendered email. **The mock remains the default** until B7.6 runs the success test end to end on staging, so the build the client previews is still the one known to work. Nothing here needs a client decision |
| 2026-12-18 | **Q11's code half answered: both providers are built.** Picking between Postmark and Resend is still the client's — it is their account and their billing — but it is no longer a development dependency. `server/mail/providers.ts` implements both, `MAIL_TRANSPORT` selects one, and switching is that line and nothing else. What remains under Q11 is only what was always outside this repository: whose account it is, and SPF/DKIM records on `thecontinuumstandard.com` — the same DNS access Q4/B9.5 needs. Without those the mail sends and is then binned by the recipient, which looks like success, so `check:env` now names the sending domain and says so |
| 2026-12-18 | **Q11 added: BD9's provider is still unchosen.** B6.2 built the four templates and the seam they hand off to, which was as far as it could go — BD9 reads "Postmark **or** Resend", and picking between them is a cost and deliverability question rather than a code one. B6.1 also needs SPF and DKIM records on the client's domain, which is the same DNS access B9.5 has been waiting for. Until then every deployment runs `MAIL_TRANSPORT=none`, which refuses to send and says why, so no invitation is ever quietly swallowed |
| 2026-12-17 | **Q9 and Q10 added, both blocking the rest of B5.** B5.3 (signed playback) is built and verified against a locally generated key, which is as far as it can go without an account: Q9 asks for a Mux account with API credentials and a **URL signing key** — an id plus a base64 private key that Mux shows only once, and which is not the same thing as an API token. Q10 asks BD8's open half, hosted S3 against MinIO on the VPS, now that BD6 has moved hosting there: one less bill and no egress, against one more thing to back up on a box that already owes a rehearsed restore (B9.2). B5.1, B5.2 and B5.4 wait on Q9; B5.5 waits on Q10 |
| 2026-12-03 | Roadmap created from scope §2.2/§3/§4 and the Phase 1 plans |
