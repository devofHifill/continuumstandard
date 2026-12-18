# Backend handover — Continuum-Standard Phase 1

What the backend team needs to replace the frontend's mock data with a real server.
Written at the end of the frontend build (F7, 2026-11-24).

**The short version:** the UI talks to one TypeScript interface, `DataService`
([web/src/lib/data/service.ts](../web/src/lib/data/service.ts)). Today `MockDataService`
implements it in the browser using localStorage. Build an HTTP API with the same
operations, write an `ApiDataService` that calls it, and switch the export in
[web/src/lib/data/index.ts](../web/src/lib/data/index.ts). The screens don't change.

The mock already enforces every rule below, and 74 unit tests cover them
(`web/src/lib/**/*.test.ts`). **Treat those tests as the specification.** Port them as API tests.

---

## 1. The rule that matters most

> **The browser is not trusted.** The mock runs inside the browser, so anything it "enforces"
> can be bypassed by anyone with dev tools. Every check in §3 must be done again on the
> server, for every request.

The UI hides things a user can't do, but that is for convenience only. The server must enforce every permission.

---

## 2. Operations → suggested endpoints

Each `DataService` method becomes one endpoint. The paths below are a suggestion. Who can call each one is the part that matters.
"Own facility" means the facility comes from the **session**, never from the request.

### Base path and response shape (as built)

Everything lives under **`/api/v1`**, so the suggested `POST /auth/login` below is
`POST /api/v1/auth/login`. Two shapes, and only two:

```jsonc
// success
{ "session": { "userId": "...", "role": "FACILITY_ADMIN", "facilityId": "...", "name": "...", "email": "..." } }

// failure — `code` is exactly one of the five ServiceErrorCode values
{ "error": { "code": "UNAUTHENTICATED", "message": "That email and password don't match an active account." } }
```

`message` is written to be shown to the user as it is. Status codes: 401 UNAUTHENTICATED,
403 FORBIDDEN, 404 NOT_FOUND, 422 VALIDATION, 500/503 NETWORK.

The session arrives in an httpOnly cookie, so the browser sends it automatically — the client
never reads or stores a token. Requests must therefore be made with credentials included, and
every non-GET must come from the app's own origin (CSRF, B2.8).

**The client that does all this now exists** (`web/src/lib/data/api/`, B7.1). It sends
`credentials: "same-origin"`, translates the error envelope into the five `ServiceError` codes,
and implements the whole `DataService` interface — so this section is no longer only a
specification: both sides of it have been exercised together in a browser against real Postgres.
Two consequences worth knowing if you change the contract:

- **A new endpoint needs no client change beyond one method**, but `lib/data/api/routes.test.ts`
  will fail if a path or verb stops matching the route files. That is deliberate — it is the only
  check that catches a renamed route before somebody clicks the button.
- **The success envelope's single key is load-bearing.** Each method unwraps the key its endpoint
  returns (`{ items }`, `{ item }`, `{ summary }`, `{ facility }`, …). Renaming one is a breaking
  change that no type checker will catch, because both sides are `unknown` at the wire.
- **Reads scoped to the caller take no id, deliberately** (B7.5). `GET /me`, `GET /me/facility`
  and `GET /me/training…` answer only about whoever is signed in, so none of them needs a rule
  saying you may not ask about somebody else. If you add a read that a screen only ever requests
  for the current user, prefer the same shape — `GET /me/…` — over an id-taking route plus an
  authorisation check. `GET /me/facility` exists precisely because the id-taking alternative
  would have needed a second rule: the sidebar shows the facility name to **learners**, and the
  server's facility-scoping helper requires an admin.
- **`GET /modules` is not `/admin/modules`.** The admin one is the Super Admin's content list and
  refuses everybody else; `GET /modules` is what a Facility Admin's assignment picker reads, and
  returns ACTIVE modules only — the set `assignTraining` accepts.

**Built and verified: auth (B2), accounts & facilities (B3) and the whole training and learning API (B4) — content and publishing, assignments, the scenario player, progress, the knowledge check, the learner views, and the facility and platform reports** — marked ✅ below, each
exercised over HTTP against real Postgres as every role. The rest of this document is still the
specification.

One correction to the shape above, found while building B3: a failed field validation answers
**422 VALIDATION with the message written for the field**, not 500. It really did answer 500 for
a while, which the UI shows as "Can't reach the server" — so if a form ever shows that for bad
input rather than the message, suspect the error *type* on the server, not the network.

### Auth & profile
| Method | Suggested endpoint | Who | Notes |
|---|---|---|---|
| ✅ `login` | `POST /auth/login` | anyone | Same error for wrong email and wrong password. Blocked if the user is INVITED/DEACTIVATED or their facility is inactive |
| ✅ `logout` | `POST /auth/logout` | signed in | Invalidate the session server-side |
| ✅ `getSession` / `refreshSession` | `GET /auth/session` | signed in | The UI re-checks on load and on focus; return 401 if the account or facility was switched off since sign-in |
| ✅ `requestPasswordReset` | `POST /auth/password-reset` | anyone | **Always 200**, whether or not the email exists (no user enumeration). Rate-limit |
| ✅ `checkAuthToken` | `GET /auth/tokens/:token?purpose=` | anyone | Invite or reset link: unknown, used or expired → the same VALIDATION error |
| ✅ `completeAuthToken` | `POST /auth/tokens/:token` | anyone | Single use. Set the password, activate an INVITED user, then sign in |
| ✅ `changePassword` | `POST /me/password` | signed in | Requires the current password |
| ✅ `updateMyProfile` | `PATCH /me` | signed in | Name and job title only. Email and role can't be changed here — both are ignored if sent |

### Public website
| `submitDemoRequest` | `POST /public/demo-requests` | anyone | Re-validate every field (lengths are in `publicSite.ts`), rate-limit, add a captcha or honeypot. Shows up as a Lead |
|---|---|---|---|

### Learner (signed-in learner only, always "me")
| Method | Suggested endpoint | Notes |
|---|---|---|
| ✅ `listMyTraining` | `GET /me/training` | One request for the whole list: each row carries status, progress, attempts and next step, so the dashboard needs no request per card. DISABLED modules stay (half-finished work should not vanish when a module is withdrawn); DRAFT is filtered, though B4.2 already makes that unreachable for an assigned module. **403, not 404,** for an administrator — a collection names nothing, so there is no existence to hide |
| ✅ `getMyTraining` | `GET /me/training/:moduleId` | The list row plus the learner's decision-point answers. 404 if not assigned, administrators included. **Rationales come back only for decisions already answered** — withheld in SQL, not filtered afterwards. Being finished with a module does not release the rest: a rewatch can still answer an untouched decision for the first time |
| ✅ `getPlayback` | `GET /me/training/:moduleId/playback` | Video, checkpoints, saved position. **B5.3:** when the video is held by Mux, `sourceUrl` is a signed URL that expires — see §5. **Improvement made:** rationales are *not* sent up front — they arrive with the answer. 404 for anyone who is not an assigned learner, administrators included, since a 403 on a named module would confirm it exists. A learner with no progress row gets a synthesised NOT_STARTED; nothing is written until B4.5 |
| ✅ `submitCheckpointResponse` | `POST /me/checkpoints/:id/response` | **Idempotent:** the first answer wins and a repeat returns it, marked `alreadyAnswered`, with the feedback for the option *first* chosen. Decided by the unique constraint rather than a pre-check, so two tabs cannot both be first. An option belonging to another decision point is 422 |
| ✅ `saveProgress` | `PUT /me/training/:moduleId/progress` | `furthestSec` only ever increases, is capped at the video length, and is raised to the current position. **Added as asked:** `videoCompleted` is accepted only within the last 2% or ten seconds of the video, whichever is more generous — otherwise it is ignored, not rejected, and the response shows what was actually stored. Out-of-range positions are corrected rather than refused, since the player calls this every few seconds. Completion keeps its original timestamp when a learner rewatches |
| ✅ `getMyAssessment` | `GET /me/training/:moduleId/assessment` | **The answer key is not in the response.** Not hidden — not selected: `listQuestionsForLearner` names its columns, and a test reads that function's source and fails if `isCorrect` or `feedback` appears. Per-question feedback is withheld too, since it explains the right answer. Gated on the video being finished, the check not already passed, and an attempt remaining; a learner who fails any of those gets 422 with the reason, and a non-learner or unassigned module gets 404 |
| ✅ `submitAssessment` | `POST /me/training/:moduleId/assessment/attempts` | **Scored here.** The body is `{answers: {questionId: optionId}}` and nothing else — there is no score or pass field for a client to assert, and one sent anyway is ignored. Every question must be answered with one of *its own* options: another question's option id is a real row the foreign key would accept, so it is checked explicitly and refused. On a pass the module is marked COMPLETED in the same transaction. `correctLabel` and `feedback` appear only once they cannot help a retry — a pass, or no attempts left. The attempt limit holds under concurrent submissions (`FOR UPDATE` on the progress row), so two tabs cannot buy an extra attempt |
| ✅ `listMyActivity` | `GET /me/activity` | Scoped by actor, not by facility: a learner has no business reading what their colleagues did. `?limit` is capped at 50 |

### Facility Admin (own facility; a Super Admin must name the facility)
| Method | Suggested endpoint | Notes |
|---|---|---|
| ✅ `getFacilitySummary` | `GET /facilities/:id/summary` | Learner counts, assignment statuses, average best score, the attention list and recent activity. **Every assignment number is counted from the same rows `listFacilityAssignments` returns**, so the dashboard and the table underneath it cannot disagree |
| ✅ `listFacilityLearners` | `GET /facilities/:id/learners` | With per-learner assigned / not started / in progress / completed |
| ✅ `createLearner` | `POST /facilities/:id/learners` | Creates an INVITED learner and emails a set-password link (delivery is B6.2). Email unique platform-wide — including addresses held in facilities the caller cannot see |
| ✅ `updateLearner` | `PATCH /learners/:id` | 404 if the learner isn't in the caller's facility. An email change on an unclaimed account re-issues the invite |
| ✅ `setLearnerActive` | `POST /learners/:id/(de)activate` | Deactivating keeps history and kills the learner's sessions. Reactivating someone who never set a password returns them to INVITED |
| ✅ `resendInvite` | `POST /learners/:id/invite` | The old link stops working. Refused for an account that is already set up |
| ✅ `assignTraining` | `POST /facilities/:id/assignments` | `userIds × moduleIds`. ACTIVE modules only; skip existing pairs; every user must be in the facility. Returns `{created, skipped}`; a deactivated learner is refused by name, and a learner outside the caller's facility is 404 — the path's facility decides nothing |
| ✅ `listFacilityAssignments` | `GET /facilities/:id/assignments` | Every assignment with its derived status, decisions answered, attempt count, best score and whether the learner is locked out. Status is recomputed rather than read from `learner_progress`, so this table says what the learner's own card says |
| ✅ `getLearnerReport` | `GET /learners/:id/report` | One learner's full record, built by the same code as their own view — so the report and the learner's screen cannot tell different stories. The reader is an administrator, so rationales are all included. Admins only (403 for a learner, including on their own record) and `managedPerson` scoping, so another facility's learner is 404 |

### Super Admin only
| Method | Suggested endpoint | Notes |
|---|---|---|
| ✅ `getPlatformSummary` | `GET /admin/summary` | Counts across every facility, the per-facility rows and recent activity in one request. "Completed" is the **same SQL rule** each facility's own dashboard uses, so the platform figure is the sum of what the facilities report — see `server/db/completion.ts` |
| ✅ `listFacilityRows` / `createFacility` / `updateFacility` | `GET/POST /admin/facilities`, `PATCH /admin/facilities/:id` | Names are unique case-insensitively |
| ✅ `setFacilityActive` | `POST /admin/facilities/:id/(de)activate` | Switching off blocks sign-in and ends the sessions of everyone in that facility, in the same transaction. Nothing is deleted |
| ✅ `listFacilityAdmins` / `createFacilityAdmin` / `updateFacilityAdmin` | `/admin/facility-admins…` | Several admins per facility are allowed (D11). Created as INVITED. Editing cannot move an admin between facilities |
| ✅ `setAdminActive` / `resendAdminInvite` / `sendAdminPasswordReset` | `/admin/facility-admins/:id/…` | …`/activate`, `/deactivate`, `/invite`, `/password-reset`. Reset access is refused for an INVITED admin — resend the invite instead |
| ✅ `listActivity` | `GET /admin/activity?facilityId&type&limit` | The whole platform's feed, newest first, including the platform-wide events that belong to no facility. `type` is validated against the database's own enum, so an unknown value is 422 rather than a filter that silently matches nothing; `limit` is capped at 200 |
| ✅ `listLeads` | `GET /admin/leads` | Demo requests (D9), newest first. Super Admin only twice over: this endpoint's role check, and a row-level security policy that lets no one else read the table — verified by querying as the application role with a Facility Admin's identity (0 rows), a Super Admin's (1), and none at all (0) |
| ✅ `listModuleRows` / `getModuleForEdit` / `createModule` / `updateModuleDetails` | `/admin/modules…` | New modules start as DRAFT and can be incomplete. `GET /admin/modules/:id` returns the whole editor bundle, `answeredCheckpointIds` / `answeredOptionIds` / `answeredQuestionIds` and `publishProblems` included |
| ✅ `saveModuleVideo` | `PUT /admin/modules/:id/video` | https-only URLs (`isSafeMediaUrl` — B5.3 tightened this to reject `http://`, which it had been accepting while every message promised https). Duration is rounded to whole seconds; shortening a video past existing decision points is refused rather than moving them. **B5.3:** accepts `muxPlaybackId` instead of `sourceUrl`; one of the two is required, both at once is refused, and an asset id without a playback id is refused. Returns a signed, expiring URL — the editor's own preview |
| ✅ `saveCheckpoints` / `saveAssessment` | `PUT /admin/modules/:id/checkpoints`, `…/assessment` | Ids starting with `new-` are created. **Refuse to delete anything a learner has answered** — named by the service, guaranteed by ON DELETE RESTRICT. Each body is the complete set: anything absent is removed. Decision points before a video exists are refused |
| ✅ `setModuleStatus` | `POST /admin/modules/:id/status` | Publishing requires `publishProblems()` to be empty, and the refusal lists what is missing; going back to DRAFT is allowed only if never assigned; DISABLED blocks new assignments and is always allowed. A DRAFT may be complete — unpublished is not the same as unfinished |

**Not needed on the server:**
- `resetDemoData` and `subscribe`, which are mock-only.
- `listFacilities`, `listUsers`, `listAssignments` and `listProgress`, which no screen calls any more. They can be dropped.

### Errors
The UI understands these `ServiceError` codes. Map HTTP to them as follows:

| HTTP | Code | UI behaviour |
|---|---|---|
| 401 | `UNAUTHENTICATED` | Signs the user out and returns them to the sign-in page |
| 403 | `FORBIDDEN` | Shows the message; no "Try again" |
| 404 | `NOT_FOUND` | Shows "… not found"; no "Try again". **Use 404 for other facilities' data too** |
| 400/422 | `VALIDATION` | Shows the message next to the form, so write it for a person to read |
| network / 5xx | `NETWORK` | "Can't reach the server" with **Try again**; the user stays signed in |

---

## 3. Server rules to enforce (checklist)

**Tenant isolation**
- [ ] Every query that touches users, assignments, progress, responses or attempts is filtered by the caller's facility, unless the caller is a Super Admin.
- [ ] A Facility Admin's `facilityId` comes from the session. If a request names a different one, return 404.
- [ ] Learners only ever see their own records.
- [ ] Also enforce this at the database level (row-level security or a required `facility_id` in every repository query), not only in controllers.

**Accounts**
- [ ] Passwords are hashed (argon2id or bcrypt). The rules are in `lib/auth/password.ts`: 8+ characters, with at least one letter and one number.
- [ ] Invite and reset tokens are random, stored hashed, single-use, and expire (the mock uses 7 days for invites and 1 hour for resets).
- [ ] Deactivating a user or switching a facility off ends existing sessions.
- [ ] The `next=` redirect after sign-in only allows same-site paths. The UI checks this already; check again if the server redirects.

**Training integrity**
- [ ] The answer key never leaves the server before a pass.
- [ ] Assessment scoring happens on the server (`scoreAttempt` in `lib/learning.ts`).
- [ ] The attempt limit and pass mark are per module (D6: default 80% with unlimited attempts, **pending client confirmation**).
- [ ] Checkpoint answers are first-write-wins.
- [ ] Progress can't move backwards and can't skip ahead (D4: no seeking past the furthest point; the server should reject a `furthestSec` jump larger than the elapsed time).
- [ ] Content that learners have answered can't be deleted.

**Public endpoint**
- [ ] Validate, rate-limit and add bot protection on `/public/demo-requests`.
- [ ] Store the lead, then route it to an inbox or CRM (destination: **client decision**).

---

## 4. Data model

The source of truth is [web/src/lib/types.ts](../web/src/lib/types.ts), which follows scope §8 plus two additions.

```
Facility 1─* User (role: SUPER_ADMIN | FACILITY_ADMIN | LEARNER; status: INVITED | ACTIVE | DEACTIVATED)
TrainingModule (DRAFT | ACTIVE | DISABLED) 1─1 ScenarioVideo
TrainingModule 1─* DecisionCheckpoint 1─* CheckpointOption
TrainingModule 1─0..1 KnowledgeAssessment 1─* AssessmentQuestion 1─* AnswerOption
User *─* TrainingModule  via TrainingAssignment (facilityId, assignedBy, assignedAt)
User × Module → LearnerProgress (status, lastPositionSec, furthestSec, videoCompleted, completedAt)
User × Checkpoint → CheckpointResponse (unique pair)
User × Assessment → AssessmentAttempt* (answers, scorePercent, passed)
Lead (demo requests)          — addition for D9
ActivityEvent (audit-lite feed) — addition for F5.8
AuthToken (invite/reset)      — mock-only shape; store hashed server-side
```

Suggested constraints:
- unique `(userId, moduleId)` on assignments and progress
- unique `(userId, checkpointId)` on responses
- unique lower-cased email
- `facility_id NOT NULL` for everyone except Super Admins

---

## 5. Video

Playback goes through a provider adapter ([web/src/lib/player/videoSource.ts](../web/src/lib/player/videoSource.ts)):
- Safari uses its native HLS.
- Other browsers use hls.js.
- MP4 plays directly.

**Done in B5.3 — and the adapter did not change, as predicted.** A video is now playable by one of two routes, and `ScenarioVideo.sourceUrl` is still the single field the player loads:

- **A link we were given** — an https HLS or MP4 URL, as before. This is what the seed uses.
- **A Mux playback id** — stored in `mux_playback_id`, never sent to a browser on its own. On every read the server mints an RS256 JWT and hands the player `https://stream.mux.com/{id}.m3u8?token=…`. The poster becomes a separately signed `image.mux.com` URL, because Mux checks the token's audience and a video token will not fetch an image.

What this means for the frontend: **nothing changes.** No component, prop or contract test mentions Mux. Two things are worth knowing anyway:

- **`sourceUrl` now expires.** It is valid for the video's own length plus a configurable margin (two hours by default), because Mux checks the token on every HLS segment request — an expiry inside the running time cuts a learner off mid-scenario. Every page load mints a fresh one, so re-fetching playback is the refresh; nothing needs to be cached or stored.
- **Do not persist or share a `sourceUrl`.** While it lasts it is a bearer token: anyone holding it can watch.

`VideoInput.sourceUrl` became **optional**, with `muxPlaybackId` beside it; one of the two is required, enforced by the schema *and* by the `scenario_videos_playable` check constraint. Giving both is refused rather than silently resolved, so a row is never ambiguous about what plays. The mock has no signing key and says plainly that it cannot stand in for Mux.

Still to come: direct upload from the editor and duration read from Mux (B5.1–B5.2), which need a Mux account. Until then an author can paste a playback id from Mux's dashboard.

## 5c. Personal data (B6.6)

`docs/DATA_RETENTION.md` inventories what the platform stores about people, who can read it and
what is actually deleted. Two things the frontend should know from it:

- **Nothing is deleted automatically today**, so no screen should imply otherwise — there is no
  "this will be removed after N days" copy that would currently be true.
- **Deactivating a person does not remove them.** The row and their training record stay, by
  design; the admin UI's wording should keep saying "deactivate", never "delete".

## 5b. The demo-request form (B6.3)

`POST /api/v1/demo-requests` replaces the mock's `submitDemoRequest`, and the contract is
unchanged: the same three required fields, the same sentences, no body in the response.

What the frontend should know when it wires the real form up in B7:

- **Every refusal answers 202, exactly like success.** The honeypot and the rate limit are
  deliberately indistinguishable from a successful submission — a honeypot that announces
  itself stops working, and a 429 tells a script when to resume. So *do not* try to show the
  visitor anything different: there is nothing different to show.
- **Validation errors are honest**, and arrive as 422 with all the problems in one message.
  Those are the mistakes real people make.
- **Send the honeypot field as `website`.** The site already has one; this is the name the
  server checks. Anything non-empty in it means no row is written.
- **Turnstile's token goes in `cf-turnstile-response`**, the name the widget uses. It is
  verified only when the server has a secret key configured; until then the field may be
  omitted. The widget's *site* key is public and belongs in a `NEXT_PUBLIC_` variable.
- **The same address submitting twice within a minute produces one lead**, one feed line and
  one notification email, whatever the form does about double-clicks.

## 5a. Email (B6.2)

Four templates live in `web/src/server/mail/templates.ts` — learner invite, admin invite,
password reset, and the demo-request notification — each returning a subject, a plain-text body
and an HTML body. Nothing above them knows which provider sends the mail — and that is still
true now that **both** providers exist (`web/src/server/mail/providers.ts`, B6.1). BD9 said
"Postmark **or** Resend" and the choice is the client's, so neither is chosen in code:
`MAIL_TRANSPORT` names one, and switching is that line and nothing else.

**What is still outstanding, and it is not code.** The mail account itself, and SPF and DKIM
records on `thecontinuumstandard.com`. Until those exist, mail is *sent and then binned* by the
recipient's server — which looks exactly like success, so `npm run check:env` prints the
sending domain and says so rather than showing a green tick. B6.1 is not finished until a real
message has arrived somewhere.

What a reviewer of the frontend needs to know:

- **No response has ever carried an invite or reset link, and none ever will.** An API that
  hands the caller a link for somebody else's account is an account-takeover endpoint wearing a
  helpful face. The links are emailed; in local development they are written to the server log,
  and the transport **refuses to run** in any other environment.
- **A failed send does not fail the request.** The account, token and activity line are already
  committed by then, so the error is logged and the request succeeds. The remedy is the
  *Resend invite* button that has existed since B3.5 — if an administrator hears that nothing
  arrived, pressing it issues a fresh link and invalidates the old one.
- **`POST /auth/password-reset` still answers identically** whether or not the address exists,
  and sends nothing when it does not. Verified byte-for-byte.
- **A failed send is never retried automatically.** A timeout does not tell you whether the
  message went out, and Postmark's single-send endpoint has no idempotency key — so a retry
  that guessed wrong would issue a *second live invite link* or a duplicate password reset. The
  remedy is a person pressing *Resend invite*, which is also the only remedy that can be
  explained to the administrator waiting for it.
- **No open or click tracking.** Postmark's `TrackOpens` is off and `TrackLinks` is `None`. A
  tracking pixel would report when a named person read a message about their own account, which
  is not something this product needs to know (and `docs/DATA_RETENTION.md` would have to
  declare it).
- **Setting a provider makes the configuration fail loudly if it is incomplete.** `MAIL_API_KEY`
  and `MAIL_FROM` become required in the environment schema, so a deployment that names a
  provider without a key fails at start-up and in `check:env`, instead of looking healthy right
  up until somebody adds their first learner.

**Captions** are a WebVTT file on `ScenarioVideo.captionsUrl`. The player shows a CC toggle when one exists. The current file is a placeholder, and real captions must come with each client video (accessibility requirement).

---

## 6. Browser support (F7.4)

| Browser | Status |
|---|---|
| Chrome / Chromium (desktop + Android emulation) | ✅ Tested throughout F0–F7 |
| Edge | Same engine as Chrome — expected to work, **not separately tested** |
| Safari (macOS / iOS) | **Not tested** (no Mac available). Uses native HLS, so check playback and the checkpoint pause there first |
| Firefox | **Not tested** |

The minimum versions come from Next.js 16 itself (Chrome/Edge 111+, Safari 16.4+, Firefox 111+).
The newest features the app uses are:
- `<dialog>.showModal()` for modals
- `dvh` units for the sidebar
- `structuredClone` in the mock
- `:has()` in the public-site CSS

All of these are older than that baseline, so the app adds no extra limit. One edge case: `:has()` arrived in Firefox 121, so on Firefox 111–120 the public-site styles that rely on it are skipped. **Before launch:** run the MVP click-through on real Safari (iPhone + Mac) and Firefox.

---

## 7. Known limitations of the frontend build

- **All data lives in localStorage.** Each browser has its own copy, so two people never see each other's changes. **Reset demo data** in the toolbar restores the seed data.
- **Emails aren't sent in the demo build.** Invite and reset links go to a demo "outbox" shown in the toolbar and, for an invited account, as an "Open invite" link on the sign-in page — a live set-password link rendered into a page, which is right for a demo with no mail provider and wrong anywhere else. B6 sends real mail through Postmark or Resend, and B7.4 takes the outbox out of a deployed build.
- ~~**The demo toolbar and its one-click account switcher must be removed or disabled in production.**~~ **Done (B7.4), and it needed more than the flag.** Both were already hidden behind `NEXT_PUBLIC_DEMO_TOOLS`, but a build with the flag off still *contained* them, the seeded account list and the shared demo password — hiding a branch does not remove a module from the bundle. `next.config.ts` now swaps the demo modules for inert ones at build time, and `npm run check:bundle` fails the build if any demo marker is present with the flag off (or absent with it on). **If you add a demo-only affordance, put it in its own module and add a marker to that check** — a guard nobody extends stops being a guard.
- **Placeholder content** (D14): the videos, checkpoints, rationales and quiz questions are synthetic and labelled. The sample video is a public test stream.
- **Public site** (F6): it is a port of the client's static site.
  - Images are hot-linked from Pexels.
  - `[PRICE]` placeholders remain.
  - The legal pages are placeholders.
  - `robots.txt` blocks indexing until `SITE_ALLOW_INDEXING=true`.
  - `SITE_BASE_URL` needs the live domain.
- **Website CMS** (D10) is not built and is a team decision.
- **No dates or reminders, certificates, exports or billing.** These are Phase 2 and out of scope.

---

## 8. Open decisions for the client

1. Pass mark and number of attempts (D6). The default is 80% with unlimited attempts.
2. Keep the Demo Requests page (D9), and decide where leads should also be sent.
3. Approve the page split of the multi-page public site, the pricing and the share image.
4. Supply the real videos, captions, scripts, decision points, rationales and quiz content.
5. Confirm the features the site's illustrative dashboard shows that aren't in Phase 1: report downloads, settings and team groups.
