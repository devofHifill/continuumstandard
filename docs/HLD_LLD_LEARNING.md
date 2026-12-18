# Learning HLD & LLD — Through the Continuum-Standard Project

> A beginner-friendly study guide and interview-prep notebook.
> It teaches High-Level Design (HLD) and Low-Level Design (LLD) using a real project, and it is a **living document**: every real design decision made while building gets recorded in the [Design Decision Journal](#9-design-decision-journal-living-record).

**Project status:** F0–F6 built — public website, all three roles and the content editor on mock data; the MVP success test passes end to end. F7 (QA & polish) next (2026-11-24).
Sections marked **📐 Planned** describe the intended design; they become **🛠 Built** once implemented.

---

## Table of contents
1. [The project in one minute](#1-the-project-in-one-minute)
2. [What is system design? (the basics)](#2-what-is-system-design-the-basics)
3. [HLD vs LLD](#3-hld-vs-lld)
4. [HLD of Continuum-Standard](#4-hld-of-continuum-standard)
5. [LLD of Continuum-Standard](#5-lld-of-continuum-standard)
6. [Trade-offs we made (and the alternatives)](#6-trade-offs-we-made-and-the-alternatives)
7. [Interview kit](#7-interview-kit)
8. [Glossary](#8-glossary)
9. [Design Decision Journal (living record)](#9-design-decision-journal-living-record)
10. [Lessons learned (living record)](#10-lessons-learned-living-record)

---

## 1. The project in one minute

**Continuum-Standard** is a training platform for staff at behavioral-health facilities (detox clinics, residential treatment, mental-health programs).

**What makes it special:** staff watch realistic scenario videos. At set moments the video **pauses automatically**, asks *"What would you do?"*, the learner picks an answer, sees an expert-approved explanation, and the video continues. Then they take a short quiz, and their manager can see the results.

**Who uses it (3 roles):**

| Role | What they do |
|---|---|
| **Super Admin** | Runs the whole platform: creates facilities, their admins, and the training content |
| **Facility Admin** | Manages one facility: adds staff (learners), assigns training, checks progress |
| **Learner** | Watches assigned training, answers questions, takes quizzes |

**The one-sentence success test:**
> A Facility Admin assigns a module → a Learner watches the video, answers a timed question, gets feedback, completes the quiz → the Facility Admin sees the result.

---

## 2. What is system design? (the basics)

Before writing code for anything bigger than a script, you decide **how the system is shaped**. That's system design. It answers questions like:

- What are the main parts?
- Where is data stored?
- How do the parts talk to each other?
- How do we keep it secure, fast, and reliable?
- What happens when something goes wrong?

**Why it matters:** fixing a design mistake on paper costs minutes. Fixing it after 10,000 lines of code costs weeks.

### Two kinds of requirements

| Type | Meaning | Examples in this project |
|---|---|---|
| **Functional** | *What* the system does | Pause video at 00:30; assign modules; score quizzes |
| **Non-functional (NFR)** | *How well* it does it | Secure, fast pause, works on mobile, survives a refresh, no patient data |

> 💡 **Beginner tip:** Interviewers love NFRs. Anyone can list features; good engineers ask "how many users? how secure? what if it fails?"

---

## 3. HLD vs LLD

### Analogy: building a house 🏠

- **HLD = the architect's sketch.** How many floors, where the kitchen and bedrooms go, where water and electricity enter the house.
- **LLD = the detailed construction drawings.** Exact wall measurements, which pipe goes where, which wire connects to which switch.

You can't do LLD without HLD — you need to know there's a kitchen before deciding where the sink pipe runs.

### Side by side

| | **HLD — High-Level Design** | **LLD — Low-Level Design** |
|---|---|---|
| Main question | *What are the big pieces and how do they connect?* | *How is each piece built inside?* |
| Zoom level | Whole system (the "city map") | One component (the "floor plan") |
| Typical contents | Components, tech stack, data flow, scaling, security approach, external services | Database tables, API endpoints, classes/modules, state machines, algorithms, edge cases |
| Diagrams | Architecture/component diagram, context diagram | ER diagram, sequence diagram, state diagram, class diagram |
| Audience | Client, tech lead, architects | Developers writing the code |
| Changes how often | Rarely | Often, during development |

### How they flow

```
Requirements ──▶ HLD ──▶ LLD ──▶ Code ──▶ Tests
 (what & why)   (shape)  (details) (build)  (prove)
```

---

## 4. HLD of Continuum-Standard

**🛠 Partly built.** The shape below is the one that got built — no box has been redesigned since it was drawn. Real today: the **frontend** in full (F0–F7), the **PostgreSQL** box with its schema and policies (B1), and three modules of the **Backend API** box — authentication (B2, §5.17), accounts & facilities (B3, §5.18) the content editor with assignments (B4.1–B4.3, §5.19) the scenario player with progress (B4.4–B4.5, §§5.20–5.21), the knowledge check (B4.6, §5.22), the learner views and facility reports (B4.7, §5.23) the platform view (B4.8, §5.24), signed video playback (B5.3, §5.25), the transactional emails (B6.2, §5.26) the public demo form (B6.3, §5.27) and the retention note (B6.6, §5.28). **B4 is complete; B5 and B6 are part-built**: the **video provider** box is real for playback and still needs a Mux account for upload, and the **email service** box has its words but no postman — the templates are written and the provider is not chosen. Not real at all: **file storage** (B5.5). Per-box detail is in §5; the tracker is [BACKEND_PLAN.md](../BACKEND_PLAN.md).

### 4.1 Context diagram — the system as one box

A context diagram shows **who** and **what** the system talks to, without showing anything inside it.

```
   Visitor        Learner      Facility Admin     Super Admin
      │              │               │                 │
      └──────────────┴───────┬───────┴─────────────────┘
                             ▼
                ┌─────────────────────────┐
                │   Continuum-Standard    │
                └─────────────────────────┘
                   │          │         │
                   ▼          ▼         ▼
             Video host    Email     File storage
             (Mux/AWS)    service    (thumbnails)
```

### 4.2 Component diagram — the big boxes inside

```
┌──────────────────── Frontend (Next.js) ──────────────────┐
│  Public website  │  App: Learner / Facility Admin / Super │
└───────────────────────────┬──────────────────────────────┘
                            │  HTTPS, REST/JSON
┌───────────────────────────▼──────────────────────────────┐
│                      Backend API                         │
│  Auth │ Facilities │ Users │ Content │ Assignments │     │
│  Player/Progress │ Assessments │ Reports │ Leads         │
│    ── role check + facility check on EVERY request ──    │
└───────┬──────────────────┬──────────────────┬────────────┘
        ▼                  ▼                  ▼
   PostgreSQL        Video provider        Email service
   (all data)        (streams video)       (invites, resets)
```

**What each box does:**

| Component | Responsibility |
|---|---|
| **Frontend** | Everything the user sees. Public marketing pages + the logged-in app. Runs the video player. |
| **Backend API** | The "brain". Checks who you are and what you're allowed to do, applies business rules, reads/writes data. |
| **PostgreSQL** | The single source of truth: users, facilities, modules, answers, scores. |
| **Video provider** | Stores and streams videos efficiently to any device and network speed. |
| **Email service** | Sends invite links and password-reset emails. |

### 4.3 Key HLD decisions

| Decision | What we chose | Why (in plain words) |
|---|---|---|
| Architecture style | **Modular monolith** | One backend app, but organized into clear modules. A small team building in ~10 weeks doesn't need the complexity of microservices. |
| Multi-tenancy | **Shared database, every facility-owned row tagged with `facility_id`** | Simple and cheap. Isolation is enforced **twice**: every repository call carries the caller's scope, and Postgres row-level security refuses whatever slips through — and refuses everything when no scope is set at all (BD5, §5.16). |
| Access control | **RBAC** (Role-Based Access Control), enforced on the server | Hiding a button isn't security — someone can call the API directly. |
| Video | **External streaming provider + signed URLs** | Adaptive streaming is hard to build; signed URLs stop people sharing private video links. |
| Checkpoint timing | **Runs in the browser**, answers saved to the API | The pause must be instant and exact; saving each answer protects progress. |
| Content | **Data-driven** (stored in DB, not code) | The client can change questions and timestamps without a developer. |
| Build approach | **Frontend-first with a mock data layer** | Get a clickable product in front of the client early; backend plugs in later behind the same interface. |

### 4.4 Data flow — the success test, end to end

```
1. Facility Admin assigns module   ──▶ API ──▶ DB: assignment created
2. Learner opens module            ──▶ API ──▶ returns module, checkpoints, signed video URL
3. Browser streams video           ──▶ Video provider
4. At 00:30 browser pauses; learner answers ──▶ API ──▶ DB: response saved
5. Learner submits quiz            ──▶ API scores it ──▶ DB: attempt + progress saved
6. Facility Admin views progress   ──▶ API (only own facility's rows) ──▶ DB
```

### 4.5 Non-functional requirements

| NFR | Target / approach |
|---|---|
| **Scale** *(assumption)* | ~50 facilities × ~100 learners ≈ 5,000 users. One API server + one Postgres instance is enough. Heavy video traffic goes to the provider, not us. |
| **Security** | Hashed passwords, HTTPS everywhere, server-side role + facility checks, input validation. |
| **Privacy** | Synthetic training scenarios only — **no patient data (PHI)** stored. |
| **Reliability** | Separate staging and production — since **BD6**, two Docker stacks on the VPS, each with its own Postgres and volume. Nightly dumps copied **off** the box, basic monitoring. Owned rather than bought: a rehearsed restore (B9.2) now blocks real client data. |
| **Performance** | Checkpoint pause is client-side so it happens on the exact second. |
| **Usability** | Responsive (phone/tablet/desktop), accessible (WCAG AA). |

---

## 5. LLD of Continuum-Standard

**🛠 Built (B1)** — the sketch below is what we planned; the real schema is in
`web/src/server/db/schema/` (18 tables, 6 enum types) with
[`src/server/db/README.md`](../web/src/server/db/README.md) explaining the two connections and
how row-level security is wired. Three things changed in the building of it: primary keys are
`text` rather than `uuid` (journal #105), the nested option and question lists became real
tables (#106), and facility-owned tables carry a denormalised `facility_id` held in place by a
composite foreign key (#107).

### 5.1 Database schema (the data model)

```
facilities          (id, name, contact_email, is_active, created_at)
users               (id, facility_id NULL, role, name, email, password_hash, is_active)
training_modules    (id, title, description, category, thumbnail_url, status: draft|active)
scenario_videos     (id, module_id, provider_asset_id, duration_sec)
checkpoints         (id, video_id, timestamp_sec, prompt, general_rationale, sort_order)
checkpoint_options  (id, checkpoint_id, label, rationale NULL)
checkpoint_responses(id, user_id, checkpoint_id, option_id, answered_at)
assessments         (id, module_id, pass_percent, max_attempts NULL)
questions           (id, assessment_id, text)
answer_options      (id, question_id, label, is_correct)
assessment_attempts (id, user_id, assessment_id, score, passed, submitted_at)
assignments         (id, facility_id, user_id, module_id, assigned_at, status)
learner_progress    (id, user_id, module_id, status, last_position_sec, furthest_sec)
```

**Relationships (simplified ER diagram):**

```
facilities 1──* users 1──* assignments *──1 training_modules
                  │                              │
                  │                              ├──1 scenario_videos 1──* checkpoints 1──* checkpoint_options
                  │                              └──1 assessments 1──* questions 1──* answer_options
                  ├──* checkpoint_responses
                  ├──* assessment_attempts
                  └──* learner_progress
```

**Things to notice (great interview talking points):**
- `users.facility_id` is NULL only for the Super Admin (who belongs to no facility).
- `checkpoint_responses` has no `facility_id` — it's linked to a facility **through** `user_id`. This is called a *validated parent relationship*.
- `furthest_sec` lets us stop learners from skipping ahead (decision D4).
- `checkpoint_options.rationale` is optional, so feedback can be per-question, per-option, or both (D5).
- `training_modules.status` (draft/active) stops half-finished content being assigned.

### 5.2 API endpoints (sample)

> Full list with permissions: [BACKEND_HANDOVER.md §2](BACKEND_HANDOVER.md#2-operations--suggested-endpoints).

```
POST /auth/login                       → returns session/token
POST /auth/set-password                invite-link flow (D8)
POST /auth/forgot-password

GET  /facilities                       [Super Admin]
POST /facilities                       [Super Admin]
GET  /learners                         [Facility Admin → own facility only]
POST /learners                         [Facility Admin]
POST /assignments                      { userIds[], moduleIds[] }  (D3)

GET  /me/assignments                   [Learner]
GET  /modules/:id/play                 → module, checkpoints, signed video URL, saved progress
POST /checkpoints/:id/response         { optionId }
PUT  /progress/:moduleId               { positionSec }
POST /assessments/:id/attempts         { answers[] } → { score, passed }
```

> 💡 **Beginner tip:** REST uses nouns for URLs (`/learners`) and HTTP verbs for actions (GET = read, POST = create, PUT = update, DELETE = remove).

### 5.3 Tenant scoping — the most important rule in the codebase

**🛠 Built (F0–F4)** in the mock backend, with unit tests — see §5.10 for the real code. The real API must do the same on the server.

**Problem:** Facility A's admin must never see Facility B's learners — even by typing a different ID into the URL.

**Solution:** every query for facility data passes through one helper that adds the facility filter, using the facility from the **logged-in user**, never from the request.

```ts
function scopeToFacility(user, query) {
  if (user.role === 'SUPER_ADMIN') return query;          // sees everything
  return query.where('facility_id', user.facilityId);     // sees only own facility
}

// GET /learners/:id
const learner = await scopeToFacility(req.user, db('users')).where('id', id).first();
if (!learner) return res.status(404);   // 404, not 403 → don't reveal the record exists
```

**Why 404 and not 403?** A 403 ("forbidden") tells an attacker *"this ID exists, you just can't see it"*. A 404 reveals nothing.

### 5.4 Video player state machine

A **state machine** is a way to describe something that can be in exactly one "state" at a time, with clear rules for moving between states. It prevents bugs like "the video plays while the question is still showing".

```
          play                 timestamp reached
 IDLE ──────────▶ PLAYING ─────────────────────▶ CHECKPOINT
                    ▲                                 │ submit answer
                    │ continue                        ▼
                    └──────────────────────────── FEEDBACK
                    │
                    │ video ended
                    ▼
               ASSESSMENT ──submit──▶ COMPLETE
```

| State | Rules |
|---|---|
| **PLAYING** | On every time update: if current time ≥ next unanswered checkpoint → pause → CHECKPOINT. If user seeks past `furthest_sec` → snap back (D4). |
| **CHECKPOINT** | Controls locked; learner must answer. |
| **(submit)** | Save to API **first**; only then show FEEDBACK. If save fails → show retry, don't advance. |
| **FEEDBACK** | Show approved rationale; "Continue" → PLAYING. |
| **On page reload** | Load saved progress, resume from `last_position_sec`, skip answered checkpoints. |

**🛠 Built (F1)** — the video part of this machine (everything up to "video ended") is in `web/src/lib/player/engine.ts`. ASSESSMENT/COMPLETE arrive in F3.

**The real states in code:**

```
            PLAY                     time ≥ next unanswered checkpoint
  ready ─────────▶ playing ─────────────────────────────────▶ checkpoint
    ▲   PAUSE ◀──▶ paused                                       │ SELECT + SUBMIT
    │                │                                          ▼
    │                │ (video ends)                        submitting
    │                ▼                          SUBMIT_FAIL ↙        ↘ SUBMIT_OK
  (reload)         ended ──PLAY──▶ playing   back to checkpoint     feedback
                                                                       │ CONTINUE
                                                                       ▼
                                                                    playing
```

**How the code is split (a key LLD idea — *separation of concerns*):**

| Piece | File | Job |
|---|---|---|
| **Rules** (pure functions) | `lib/player/engine.ts` | `reducer` (legal transitions), `dueCheckpoint`, `maxSeekable`, `clampSeek`, `advanceFurthest`. No React, no `<video>` — so they're unit-tested (`engine.test.ts`, 17 tests). |
| **Video loading** (adapter) | `lib/player/videoSource.ts` | Native HLS, hls.js or plain MP4 — the only file that knows about the video provider. Retries on network drops. |
| **Wiring** (React) | `components/player/ScenarioPlayer.tsx` | Connects the rules to a real `<video>`: frame loop, seek guard, saving, keyboard. |
| **UI pieces** | `CheckpointPanel.tsx`, `Timeline.tsx` | Question/feedback panel; progress bar with decision-point markers. |

> 💡 **Beginner tip — why a reducer?** A reducer is a function `(state, event) → newState`. Every change goes through it, and illegal events are simply ignored (e.g. `PLAY` while a question is open returns the same state). That makes "the learner can't skip the question" a rule you can test in one line instead of a bug you hope you don't have.

**Precision — how it pauses *exactly* at 00:30:**
- The `<video>` element's `timeupdate` event only fires ~4 times a second, so on its own the pause could land up to 0.25 s late.
- While playing, a `requestAnimationFrame` loop checks the time **every frame** (~60×/s). When a decision point is due it pauses and sets `currentTime` to the exact timestamp. Measured in testing: **30.000 s**.
- **Safety net:** browsers stop animation frames in background tabs but keep playing video, so `timeupdate` also runs the same check. Without it, a learner in another tab could play straight past a question.

**Seeking (decision D4):**
- `maxSeekable = min(furthest watched, next unanswered checkpoint)`.
- Our progress bar clamps to it, *and* a `seeking` listener snaps back seeks from anywhere else (keyboard, media keys, dev tools). Defence in depth.
- The server side (mock today) only lets `furthestSec` go **up**, never down.

**Saving:** every 5 s while playing, on pause, at each decision point, on video end, and when the page is hidden. Answers are saved **before** feedback shows; if the save fails, the learner stays on the question with their answer still selected and a "Try again" button.

**Edge cases handled:** refresh while a question is open (it reappears immediately), answered questions aren't asked again on replay, the first answer wins if a checkpoint is answered twice (e.g. two tabs), free seeking once the video has been watched to the end, and the question panel moves below the video on phones.

### 5.5 Sequence diagram — submitting a checkpoint answer

A **sequence diagram** shows *who calls whom, in what order*.

```
Learner     Browser(Player)          API                         DB
  │ click B ──▶│                       │                           │
  │            │ POST /checkpoints/7/response {optionId: B}        │
  │            │──────────────────────▶│ is user assigned to this  │
  │            │                       │ module? ─────────────────▶│
  │            │                       │ insert response ─────────▶│
  │            │◀──── 201 + rationale ─│                           │
  │◀ feedback ─│                       │                           │
  │ continue ─▶│ video.play()          │                           │
```

### 5.6 Frontend structure (mock-first)

**🛠 Built (F0)** — the data layer below exists in `web/src/lib/data/`. The video provider adapter is still 📐 Planned (F1).

```
UI pages/components
      │  call
      ▼
Data service interface   ←── same function names for mock and real
      │
      ├── MockService  (seed data + localStorage)   ← used now
      └── ApiService   (HTTP calls to backend)      ← swapped in later
```

This is the **Adapter / Repository pattern**: the UI depends on an *interface*, not on where data really comes from. Swapping mock → real needs no UI changes. The video player uses the same idea (a provider adapter for HTML5/hls.js now, Mux later).

**How it's really built (F0):**

| File | Role in the design |
|---|---|
| `lib/types.ts` | The data model from §5.1 as TypeScript types — the "contract" both sides agree on |
| `lib/data/service.ts` | The `DataService` **interface** — the list of things the UI may ask the backend for |
| `lib/data/mock/mockService.ts` | The mock **implementation**. It applies the same role + facility rules the real API must (`inScope()` = the §5.3 scoping helper; out-of-scope records throw NOT_FOUND, i.e. 404) |
| `lib/data/mock/store.ts` | Fake "database": one JSON blob in `localStorage`, so data survives a refresh |
| `lib/data/index.ts` | The **one line** that picks the implementation: `export const data = new MockDataService()` |
| `lib/data/hooks.ts` | React glue: `useSession()` and `useQuery()` re-render the UI when data changes |

> 💡 **Beginner tip — why the mock enforces security rules at all:** if the mock let everyone see everything, the UI would be built against the wrong behaviour and break when the real API starts saying "no". Making the mock strict means the screens are already correct for the real backend.

> 💡 **Beginner tip — hydration:** Next.js renders the page on the server first, then React "hydrates" it in the browser. The server can't read `localStorage`, so anything stored there (the session, demo accounts) is only read *after* hydration — otherwise the server HTML and browser HTML differ and React throws a *hydration mismatch* error. That's what `useHydrated()` and the server snapshot in `useSession()` handle.

### 5.8 Authentication, roles and routing

**🛠 Built (F2)** — in the frontend with a mock backend. The *rules* are real; the *security* must be re-done on the server.

**Routes by role (decision D1):**

```
/login  /forgot-password  /reset-password?token=…  /set-password?token=…   ← public
/admin/…      Super Admin    (Dashboard, Facilities, Facility Admins, Training Content, Activity, Demo Requests)
/facility/…   Facility Admin (Dashboard, Learners, Assignments, Learner Progress)
/learn/…      Learner        (Dashboard, Assigned Training, My Progress)
/profile      any signed-in role
```

One function decides access: `canAccess(role, path)` in `lib/auth/roles.ts`. The navigation menu, the route guard and the post-login redirect all use it, so they can't disagree. (*Single source of truth* — a classic LLD principle.)

**The route guard (`AuthGate`) — what happens on every signed-in page:**

| Situation | Result |
|---|---|
| Not signed in | → `/login?next=/the/page` and back there after signing in |
| Wrong role for the URL (learner opens `/admin`) | → their own home |
| Account deactivated / facility switched off *while signed in* | Signed out at once (even if it happened in another tab), with an explanation |

**Password flows (sequence for "forgot password"):**

```
User            Forgot page          API (mock)                   Email
 │ enters email ─▶│ requestPasswordReset(email)                      │
 │                │───────────────────▶│ if active: new single-use   │
 │                │                    │ token, 60-min expiry ──────▶│ link sent
 │◀ "If that email has an account, we sent a link" (always the same) │
 │ opens link ────────────────────────▶│ checkAuthToken: unknown / used / expired?
 │ new password ─────────────────────▶│ completeAuthToken: set password, mark token used, sign in
```

**Security rules built in (great interview material):**

| Rule | Why |
|---|---|
| Same reply for known and unknown emails (login *and* forgot password) | Stops **user enumeration** — attackers can't discover who has an account |
| Reset/invite links are random, single-use and expire | A leaked or old email can't be reused |
| `next=` redirects only to in-app paths (`safeNextPath`) | Stops **open redirects** (`/login?next=https://evil.site` phishing trick) |
| Every request re-checks the account is still active | Deactivation takes effect immediately, not at next login |
| Password rules shared by form and backend (`validatePassword`) | Instant feedback in the UI, real enforcement on the server |
| Mock stores passwords in plain text — **mock only** | A real backend stores a slow, salted hash (Argon2/bcrypt), never the password |

> 💡 **Beginner tip — authentication vs authorization, in code:** `login()` / `completeAuthToken()` are *authentication* (who are you?). `canAccess()` and the mock's `requireSession()` + `inScope()` are *authorization* (what may you do?). Keep them separate.

> 💡 **Beginner tip — a framework surprise:** Next.js 16 keeps recently visited pages mounted but hidden (React `<Activity>`), so their state survives navigation. That broke two things in testing — the login page remembered "loading" from an earlier sign-in, and a used reset link stuck on "Checking…". The fix (`useResetOnHide`) resets one-off flags, and clears password fields, when a page is hidden.

### 5.9 The learner journey

**🛠 Built (F3)**

```
/learn                         dashboard: counts, "continue where you left off", cards, activity
/learn/training                all assigned modules, filter by status
/learn/training/[id]           intro → status → read-only review of your decisions (D7)
/learn/training/[id]/play      scenario player (F1 engine)
/learn/training/[id]/check     knowledge check → result
/learn/progress                table of modules, best scores, attempts, history
```

**Module lifecycle (a state machine at the business level):**

```
NOT_STARTED ──play──▶ IN_PROGRESS ──video watched──▶ (check unlocked) ──pass──▶ COMPLETED
                                                         │  fail (attempts left) ↺
                                                         └─ fail (no attempts left) → LOCKED_OUT (contact admin)
```

Two small pure functions drive every screen: `deriveStatus()` (which state is it in?) and `nextStep()` (what should the main button do?). Cards, the dashboard, the intro page and My Progress all call them, so they always agree (`lib/learning.ts`, unit-tested).

**Key LLD decisions in F3:**

| Topic | What we did | Why |
|---|---|---|
| **View-model endpoint** | `listMyTraining()` returns one ready-made row per module (status, progress, attempts, next step) | One request instead of 5–6 per card (avoids the *N+1 request* problem). This is the *Backend-for-Frontend* idea. |
| **Answer key never leaves the server** | `getMyAssessment()` strips `isCorrect` and explanations; a unit test checks the JSON | Anything sent to the browser can be read in dev tools. |
| **Server-side scoring** | The browser sends only "which option did I pick"; the server scores | A client can't send "I scored 100%". |
| **Reveal policy** | Correct answers + explanations shown only after a pass (or when no attempts are left) | Showing them after a fail would let learners pass by retrying without learning. |
| **Gatekeeping** | Check unlocks only after the video is watched; no retakes after a pass; attempt limit enforced | Same rules in the UI *and* the server — the UI just explains them. |
| **Completion rule** | COMPLETED = video watched **and** check passed | Matches the success test: the admin sees a meaningful "completed". |

> 💡 **Beginner tip — "never trust the client":** every rule above is enforced in the (mock) backend, and `mock/learner.test.ts` tests them without a browser. The UI hides buttons too, but only for convenience.

> 💡 **Beginner tip — a race condition we found:** the player used to *skip* a progress save if another was still running. If that happened exactly when the video ended, the "finished" flag was lost and the knowledge check stayed locked. Fix: a **promise queue** — saves run one after another, none dropped — and the "Take knowledge check" button appears only after the finish is saved.

### 5.10 Facility administration

**🛠 Built (F4)** — and with it, the **MVP success test passes end to end** in the browser:
*Facility Admin adds a learner → assigns a module → learner accepts the invite, watches, answers, passes → Facility Admin sees "Completed, 80%".*

```
/facility                    summary cards, "needs attention", quick actions, activity
/facility/learners           roster: search, status filter, add / edit / deactivate / resend invite
/facility/learners/[id]      one learner's full record: every module, attempts, decision responses
/facility/assignments        assign modules × learners; list of all assignments
/facility/progress           per-module completion + filterable learner × module results
```

**How the tenant rule is implemented (§5.3, now real code in the mock):**

```ts
function resolveFacility(session, facilityId?) {
  if (session.role === "LEARNER") throw FORBIDDEN;
  if (session.role === "FACILITY_ADMIN") {
    if (facilityId && facilityId !== session.facilityId) throw NOT_FOUND; // can't ask for another facility
    return session.facilityId;                                            // always their own
  }
  // SUPER_ADMIN: must name the facility (F5 reuses these endpoints)
}
```

Every admin endpoint starts with `resolveFacility()` or `managedLearner()`. `mock/facility.test.ts` proves that Pinecrest's admin gets **404** for Harbor Light's learners — the scope document's acceptance check "Facility Admin cannot access another facility's records".

**Design points worth explaining in an interview:**

| Topic | What we did | Why |
|---|---|---|
| One base query for every report | `assignmentRows()` builds one row per assignment; the summary, assignments list and progress report all derive from it | Numbers on different pages can't disagree |
| Idempotent bulk assign | Assigning modules × learners skips pairs that already exist and reports "created / skipped" | Safe to click twice; no duplicate assignments |
| Guard-rails in the backend | Only ACTIVE modules, only own-facility learners, never deactivated learners | The UI hides these too, but the server is the authority |
| Soft delete | "Deactivate" sets a status; history is kept and can be reactivated | Training records are evidence — never destroy them by accident |
| Invites | New learner = INVITED + 7-day single-use link; resending replaces the old link; changing an invited learner's email re-sends | A typo'd or leaked invite can't be used |
| "Needs attention" | Pending invites, learners locked out, learners who failed a check | Turns data into actions for a busy manager |

> 💡 **Beginner tip — 404 vs 403 again:** when Pinecrest's admin opens `/facility/learners/<Harbor learner id>`, the page says "Learner not found" — exactly what it says for an id that doesn't exist. They can't even learn that the id is real.

### 5.11 Platform administration & the content editor

**🛠 Built (F5)**

```
/admin                        platform totals, facilities overview, quick actions, activity
/admin/facilities(/[id])      create / edit / deactivate facilities; read-only facility view
/admin/facility-admins        create, edit, deactivate, resend invite, "reset access"
/admin/content(/[id])         module list → editor: Details | Video | Decision points | Knowledge check
/admin/activity               who did what, filter by facility and type
/admin/leads                  demo requests from the website (D9)
```

**The content lifecycle (another state machine):**

```
          create                publish (checklist must be empty)
 (new) ─────────▶ DRAFT ─────────────────────────────▶ ACTIVE ──disable──▶ DISABLED
                    ▲                                     ▲                    │
                    └──── move to draft (never assigned) ─┴──── publish ───────┘
```

- **DRAFT** — can be saved incomplete; hidden from Facility Admins.
- **ACTIVE** — assignable. Publishing runs `publishProblems()`: video with a known length, ≥1 valid decision point, ≥1 valid question.
- **DISABLED** — can't be *newly* assigned, but learners who already have it keep access (no one loses work).

**Referential integrity — the key design idea in the editor:**
A learner's answer is a row that *points at* a decision point and an option (`checkpoint_responses.option_id`). If the admin deleted that option, the learner's record would point at nothing. So the server refuses to delete any decision point, question or option that learners have already used — they can be **reworded, not removed**. The editor shows these as locked ("Answered by learners — can't delete"). In SQL this is what a **foreign key** constraint does; a real system might also add **content versioning** (publish v2 while v1's history stays intact).

**Other design points:**

| Topic | What we did | Why |
|---|---|---|
| Rules shared by UI and server | `lib/content.ts` — `checkpointProblems`, `assessmentProblems`, `publishProblems` | Instant feedback while typing; the server still enforces |
| Video length read from the video | The editor loads the stream and reads `duration` | No typos; decision points are validated against it |
| Placing decision points | Scrub the preview, then "Add decision point here" / "Use current time" | Matching the exact moment by eye is how a content editor thinks |
| Temporary ids | New items get `new-…` ids; the server swaps in real ids on save | The editor can add items before they exist on the server |
| Safe URLs | Video, poster, captions and thumbnails must be `https://` or a site path | Blocks `javascript:` / `data:` links being stored and rendered |
| One editor page, four tabs, all mounted | Inactive tabs are hidden, not unmounted | Switching tabs never loses unsaved work |
| Super Admin reuses Facility Admin endpoints | The facility view calls `getFacilitySummary(facilityId)` | `resolveFacility()` lets a Super Admin name any facility (§5.10) |

### 5.12 The public website (porting a finished design)

**🛠 Built (F6)** — the client's designer delivered a finished static site (one `index.html` with inline CSS and JS). Instead of rewriting it in React, it's **ported mechanically** into the app by `scripts/port-public-site.py`, which can be re-run whenever the designer sends a new version.

```
client's index.html ──port script──▶  site.generated.css   CSS, every rule scoped under .cs-site
                                      markup.generated.ts  the <body> markup as a string (+ JSON-LD)
                                      site.generated.js    the script, wrapped as initSite(root) → cleanup()
                                            │
                       SiteHome.tsx ◀───────┘  server-renders the markup, starts the script after mount,
                       (route "/")              sends demo requests to data.submitDemoRequest()
```

**The three hard problems and how they were solved:**

| Problem | Solution | Concept to name in an interview |
|---|---|---|
| The site's CSS (`:root`, `body`, `.btn`, `@keyframes ring`…) would leak into the app — and the app's into the site | Every selector prefixed with `.cs-site`; `:root`/`body` → `.cs-site`; `html` → `html:has(.cs-site)`; keyframes renamed `cs-*` | **CSS scoping / style isolation** (what CSS Modules and Shadow DOM do automatically) |
| The site's script adds global listeners and timers, but Next.js hides and re-shows pages (it never "unloads") | While starting up, `EventTarget.prototype.addEventListener` is temporarily wrapped to *record* every listener; timers go through a tracker; `cleanup()` removes them all. Returning to the page resets the markup and starts fresh | **Lifecycle management / resource cleanup** — the "mount → unmount" contract every component must honour |
| The form had no backend | `submitDemoRequest` in the script now calls the app's data layer → the Super Admin's Demo Requests | **Adapter** again (§5.6): the old code calls one function; we swapped what's behind it |

**How "it looks the same" was proved, not assumed:** a script computed 17 style properties for all 803 elements on the original page and on the ported page and compared fingerprints. 792 matched exactly; the 11 differences were explained — one was a bug in the original ("See the takeaway" showed too early), which the port fixes.

**Then made multi-page (for client review).** The one-page original was split into pages that follow the sitemap (§11) — `/`, `/training`, `/platform`, `/who-we-serve`, `/about`, `/contact` — reusing its sections unchanged:

```
port script ──▶ SITE_TOP · SITE_SECTIONS{hero, training, how, platform, …} · SITE_FOOTER · SITE_MODAL · SITE_CONTACT
                                              │
pages.ts  ──▶ SITE_PAGES = { training: ["training", "how", "cta"], platform: ["platform", "pricing", "cta"], … }
              buildPageMarkup(key) = header + chosen sections + footer (+ demo popup)
```

The one-page assumptions in the designer's script were patched in the port script, each marked `// multi-page port`: the header is solid on pages without a hero; the home page's "Practice" button now opens `/training#scenario-N`; in-page anchors (`#training`) became routes (`/training`). Inner pages get a screen-reader-only `<h1>` naming the page, so headings run h1 → h2 → h3 without skipping (promoting the visible `<h2>` would have left its `<h3>`s skipping a level, and renaming tags would break the designer's tag-based CSS). This is **composition** — pages are lists of reusable parts, so regrouping them is a one-line change in `pages.ts`.

**Other F6 decisions:** the public demo endpoint re-validates every field, caps lengths and ignores a duplicate within a minute (public endpoints can't trust the form); "Sign in" links added to the site; placeholder privacy/terms pages that say plainly they're placeholders (no invented legal text); the app adopted the site's brand (evergreen, cream, copper; Hanken Grotesk + Newsreader, self-hosted with `next/font`).

### 5.13 Errors, resilience and accessibility (QA & polish)

**🛠 Built (F7)**

**Every screen has four states, not one.** Beginners build the "it worked" screen. Real users also see:

| State | What we show | Why |
|---|---|---|
| Loading | Skeleton or "Loading…" | The user knows something is happening |
| Empty | A friendly "nothing here yet" with what to do next | An empty table looks broken |
| Error | The message + **Try again** (if a retry could help) | The user isn't stuck |
| Success | The real content | — |

**Classify errors by what the user can do about them.** The data layer throws a `ServiceError` with a *code*, and the UI reacts to the code — not to the wording:

```
NETWORK          → "Can't reach the server" + Try again   (temporary — retry may work)
NOT_FOUND        → "… not found", no retry button          (permanent — retrying is pointless)
FORBIDDEN        → message, no retry
UNAUTHENTICATED  → sign out, back to login                 (only this one ends the session)
VALIDATION       → message next to the form field
```

A bug we fixed: at first, *any* error during "is my session still valid?" signed the user out — so a wifi blip logged people out. Now only `UNAUTHENTICATED` does. **Lesson for interviews: "fail safe" doesn't mean "fail by logging out".**

**Three layers of error pages** (Next.js "error boundaries" — a boundary catches a crash in the part of the page below it):

```
app/global-error.tsx   ← the whole app crashed (even the layout) — must draw its own <html>
app/error.tsx          ← a public page crashed
app/(app)/error.tsx    ← a page inside the app crashed — the sidebar stays usable
app/not-found.tsx      ← unknown URL → real HTTP 404
```

**Testing failure on purpose.** The demo toolbar has an **Online/Offline** switch that makes every mock call fail like a dropped connection. That's a tiny version of *chaos engineering*: break things deliberately to prove the app recovers.

**Accessibility (a11y)** — WCAG AA is the usual legal/industry bar:
- *Contrast*: text must be readable (4.5:1 ratio). We measured every page for every role.
- *Keyboard*: everything works without a mouse. When a menu opens, focus moves into it; Escape closes it and puts focus back on the button that opened it — otherwise keyboard users get "lost".
- *Honest roles*: the account menu is a **disclosure** (a button that shows a list), not an ARIA `menu`. `role="menu"` promises arrow-key navigation; claiming a role you don't implement is worse than no role.
- *Captions*: training videos need them. The player shows a **CC** button when a WebVTT captions file exists.

**Handover.** The frontend's last job is to make the backend's first job easy: [docs/BACKEND_HANDOVER.md](BACKEND_HANDOVER.md) maps every `DataService` method to an endpoint, lists the server rules as a checklist, and records known limitations. In an interview: *"the interface was the contract; the unit tests were the spec; the handover doc was the checklist."*

### 5.14 The backend plan (big ideas)

**Partly built** — full tracker in [BACKEND_PLAN.md](../BACKEND_PLAN.md). Decisions **agreed 2026-11-24** (approval record in its §2a). The foundation (B0) is **🛠 Built** — see §5.15 — and so are the database (B1): see §5.1 and §5.16, authentication (B2): see §5.17, accounts & facilities (B3): see §5.18, the content editor with assignments (B4.1–B4.3): see §5.19, the scenario player (B4.4): see §5.20, progress (B4.5): see §5.21, the knowledge check (B4.6): see §5.22, the learner views and facility reports (B4.7): see §5.23, the platform view (B4.8): see §5.24, signed video playback (B5.3): see §5.25, the email templates (B6.2): see §5.26, the public demo form (B6.3): see §5.27, and the retention note (B6.6): see §5.28. B4 is complete; B5 is 1/6 and B6 is 3/6, both waiting on accounts and DNS rather than on code.

**1. Modular monolith.** One deployable app (the Next.js app also serves the API), but inside it the code is split into clear layers:

```
HTTP route (/api/v1/...)   → reads the request, checks the session, returns JSON
   ↓
Service (business rules)   → "is this learner assigned?", "score the attempt"
   ↓
Repository (data access)   → SQL queries, always filtered by facility
   ↓
PostgreSQL
```

Why not microservices? A small team, one product, one database: microservices would add network calls, deployments and failure points without a real benefit. Because the service layer doesn't depend on Next.js, it could move into its own API later. *Interview phrase: "start as a modular monolith; split when a real need appears."*

**2. Sessions vs JWT.** A *JWT* is a signed token the server can't easily take back until it expires. A *session* is a random ID in a cookie that points to a row in the database; delete the row and the user is signed out instantly. We need "deactivate a learner → they're out *now*", so sessions fit better.

**3. Defence in depth for tenant isolation.** Two independent locks:
- the code always filters by the caller's facility (repository layer), and
- the database itself refuses rows from other facilities (*row-level security*, RLS).

If one has a bug, the other still protects the data.

**4. Contract tests.** The same test suite runs against the mock *and* the real API. If both pass, they behave the same, so the frontend can switch from one to the other safely. This is the payoff of building the `DataService` interface first.

**5. Environments.** *Dev* (your machine) → *staging* (a copy of production with test data, where the client reviews) → *production* (real users). Each has its own database and keys, so a test can never touch real data.

### 5.15 The backend foundation (B0)

**🛠 Built (B0)** — the walls and the scaffolding, before any backend feature exists. Nothing here
is a feature; all of it is the thing features get built *inside*.

**1. A wall between server and browser.** Backend code will hold database credentials and
business rules. If one line of it is ever imported by a React component, it is bundled and
shipped to every visitor's browser. So `web/src/server/` is guarded twice:

| Guard | When it catches you | Can you get around it? |
|---|---|---|
| `import "server-only"` at the top of each module | at build time | No — the build fails |
| An ESLint rule banning `@/server/*` in `src/components/**` and `src/lib/**` | as you type | Yes, by deleting the rule |

Two guards, because the fast one is weak and the strong one is slow. The lint rule tells you
immediately; the build is what actually guarantees it. *Interview phrase: "fail fast in the
editor, fail safe in the build."*

Inside that folder, dependencies only point one way — `http → services → repositories → db`.
A repository never calls a service. This is what makes the service layer testable without a
web server, and movable to its own API later.

**2. Configuration is validated, not hoped for.** Environment variables arrive as untyped
strings that may simply be absent. Reading `process.env.X` all over the code means a typo
fails at 3 a.m. in production. Instead there is one schema (Zod) and two accessors:

```ts
serverEnv()  // APP_ENV, SITE_BASE_URL, SITE_ALLOW_INDEXING — never needs a database
dbEnv()      // DATABASE_URL — throws immediately, naming the variable, if it is absent
```

Two design points worth knowing:

- **Split by concern.** If one schema demanded everything, `next build` would fail while
  rendering a purely public marketing page just because no database URL was set. Splitting
  means "the part you need must be valid" rather than "everything must be valid".
- **Lazy and cached.** Parsing happens on first use, not at import. A module that imports the
  env but never calls it costs nothing, and the environment can't break an unrelated build.

**3. `APP_ENV`, because `NODE_ENV` cannot answer the question.** `NODE_ENV` has only three
values, and preview, staging and production are *all* `production`. Code that must behave
differently per deployment needs its own variable. A common beginner bug is
`if (NODE_ENV === "production") enableIndexing()` — which quietly lets search engines index
the staging site.

**4. The local database matches the real one on purpose.** Local development runs Postgres
**17** in Docker because that is the major version the deployed stacks run. Version drift between a
developer's machine and production is a classic source of "works on my machine".

The subtle part is **who connects**. Postgres lets a superuser — and a table's owner — bypass
row-level security policies entirely. Develop as the owner and every isolation policy appears
to work locally while protecting nothing in production. So the local container creates a
second, non-superuser role (`continuum_app`), and from B1.3 migrations run as the owner while
the application connects as that role. The policies are exercised the same way everywhere.

**5. CI runs exactly what you run.** Four checks — typecheck, lint, test, build — in that
order, on every pull request, plus a fifth that validates the environment schema. The order is
cheapest-and-most-specific first: a type error should not wait for a three-minute build. CI
uses `npm ci`, not `npm install`, because `ci` installs precisely what the lockfile pins and
fails if the lockfile and `package.json` disagree.

**6. Launch switches became configuration, not code.** The site's own address used to be a
constant in the source. It now comes from `SITE_BASE_URL`, and the root layout passes it to
Next.js as `metadataBase`, so every page's canonical URL, `og:url` and sitemap entry derive
from one value. Turning on search indexing at launch (B9.5) is likewise one variable. A
deployment step that needs a code change is a deployment step that can be forgotten, reviewed
badly, or done differently in two places.

### 5.16 Tenant isolation in the database (B1.3)

**🛠 Built (B1)** — §5.3 described the rule; this is how the database itself now enforces it,
independently of any application code. Two locks, as decided in BD5.

**The problem with pooled connections.** The obvious way to tell Postgres who is asking is to
connect as that person. But a web app shares a handful of connections between thousands of
requests, so the database user says nothing about the caller. Instead each request opens a
transaction and declares who it is:

```sql
SET LOCAL app.user_id     = 'usr-h-l1';
SET LOCAL app.role        = 'LEARNER';
SET LOCAL app.facility_id = 'fac-harbor';
```

`SET LOCAL` is scoped to the transaction, so the setting disappears when it ends and cannot
leak into the next request that borrows the same connection. Policies read these through small
helper functions (`app.current_facility_id()`, `app.is_super_admin()`).

**Fail closed.** `current_setting('app.facility_id', true)` returns NULL when nothing was set,
and every policy compares against it, so a query made without context returns **no rows**.
Forgetting the context shows up as an empty screen — annoying, findable, and safe. The opposite
default would return everything.

**Why the owner must not be the app.** Postgres exempts a table's owner from its own policies
unless the table is set to FORCE. That exemption is useful: migrations and the seed connect as
the owner and legitimately write across every facility. It is also a trap, because an app that
connects as the owner is silently exempt too. So there are two connection strings, and the
application's role owns nothing.

**The one escape hatch.** Signing in has to read `users` before any session exists, so there is
no facility to scope by. The authentication code — and only it — sets `app.auth_context = 'on'`,
which widens the SELECT policies on `users`, `sessions` and `auth_tokens`. Naming it, rather
than leaving login unprotected, makes it one grep to audit.

**What this does not cover.** RLS narrows to the *facility*; "a learner sees only their own
progress" is authorisation and stays in the repository layer. And the quiz answer key cannot be
protected this way at all: whether a learner may see it depends on whether they have passed,
and the server's own scoring query needs it regardless. That stays an API rule.

*Interview phrase: "defence in depth — the application filters by tenant, and the database
refuses to return another tenant's rows even if the application forgets."*

### 5.7 Edge cases

| Situation | Handling |
|---|---|
| Learner answers in two tabs | (user, checkpoint) is unique → first answer kept |
| Network drops mid-video | Provider buffers; failed saves retry |
| Module deactivated after assignment | Existing assignments still work; can't be newly assigned |
| Learner deactivated | Can't log in; history kept for reports |
| Refresh mid-video | Resumes from saved position, answered checkpoints skipped |
| Connection drops while browsing | Error message + **Try again**; user stays signed in (F7) |
| Opening another facility's learner by URL | "Learner not found" — 404, no hint it exists, no retry button (F7) |
| A page crashes | Error boundary shows "Something went wrong" with Try again; the app shell keeps working (F7) |

---

### 5.17 Authentication, end to end (B2) 🛠 Built

Everything below runs and has been exercised over HTTP against the real database.

#### The two kinds of secret, and why they are hashed differently

| | Password | Session / link token |
|---|---|---|
| Comes from | a person | `randomBytes(32)` |
| Guessable? | yes — short, reused, predictable | no — 256 bits |
| Checked | once per sign-in | on every request |
| Hashed with | **argon2id**, m=19456, t=2, p=1 | **SHA-256** |
| Why | deliberately slow (~40 ms), so guessing is hopeless | must be fast; there is nothing to guess |

Both are hashed in the database, for the same reason: a stolen backup should contain nothing
that can be presented as a credential.

#### Why sessions are rows, not JWTs

The product requires that deactivating someone ends their access **now**. A JWT stays valid
until it expires, because nothing looks at it again; making it revocable means keeping a
blocklist — a session table in disguise. So: an opaque token in a cookie, a row in `sessions`,
and the account re-read on every request. Verified by deactivating a signed-in learner, whose
very next request came back 401 with their session rows deleted.

The cost is one database read per request, which was needed anyway to know who is asking.

#### Not leaking who has an account

This matters more here than in most products: "does this person work at a
behavioural-health facility" is sensitive on its own. Four paths could have leaked it, and all
four are closed:

| Path | How it could leak | What it does now |
|---|---|---|
| Sign-in | a different message per failure | one message for all five failures |
| Sign-in timing | unknown email returns in 1 ms, a real one in ~20 ms | unknown emails verify against a well-formed dummy hash — measured 167 ms vs 179 ms over HTTP |
| Forgot password | "no account with that email" | always 200 `{ok:true}`, even when rate-limited |
| Invite / reset links | "expired" vs "already used" vs "unknown" | one message for all four states |

The timing one is the instructive case, and not in the way I first assumed. The dummy hash
must be **well-formed** argon2 with the same parameters — but it need not be a hash of any real
password. Measured, median of 9 with a warm-up:

| Dummy hash | Cost of verifying against it |
|---|---|
| a real hash | 19.7 ms |
| made-up, correctly shaped | 19.7 ms |
| a junk string (`"not-a-hash"`) | 0.0 ms |

argon2 parses the parameters and salt, does the work, and only then compares, so provenance is
irrelevant and shape is everything. A junk placeholder is the thing that would recreate the
leak. `password.test.ts` asserts the ratio against a real verification and was mutation-tested
both ways.

#### The cookie, attribute by attribute

| Attribute | What it prevents |
|---|---|
| `httpOnly` | JavaScript cannot read the session, so an XSS flaw cannot steal it |
| `secure` | never sent over plain HTTP (off on localhost, which has no certificate) |
| `sameSite=lax` | not sent on cross-site POSTs — this is most of CSRF defence |
| `path=/` | covers the whole app |
| `__Host-` prefix | the browser refuses the cookie unless it is Secure, `path=/` and has no Domain, so a subdomain cannot write a session cookie for the parent domain |

Why `lax` and not `strict`: a learner following an invite link from their email should arrive
signed in. `strict` would drop the cookie on that first navigation.

#### CSRF without tokens

`SameSite=lax` already means a forged cross-site POST arrives without the cookie, so it fails
as unauthenticated. An `Origin` check is added as cheap defence in depth. No hidden token
field — which is only safe because of one rule: **no GET endpoint may change anything**.
Verified: `origin: https://evil.example` → 403, the app's own origin → 200.

#### Where the authorization decision actually lives

```
browser → proxy.ts ─── optimistic: is there a cookie at all?  → redirect if not
        → route handler ─── authoritative: resolveSession()
             → is the session row there and unexpired?
             → is the account still ACTIVE, its facility still on?
                  → repository, inside withRequestContext(...)
                       → Postgres row-level security has the final say
```

Three layers, deliberately unequal. Next's docs say Proxy "should not be used as a full
session management or authorization solution" — it runs before every request and cannot query
the database, so it only rules out the certain case. A forged cookie sails past it and dies in
the route handler. And even a route handler with a bug cannot read another facility's rows,
because the database refuses.

**This is what defence in depth looks like in practice:** not three copies of the same check,
but three checks with different costs, different certainty, and the strictest one closest to
the data.

#### Rate limiting

Counted honestly over a sliding window — one row per attempt — rather than with a per-key
counter, because a counter lets a burst either side of a window boundary through at twice the
limit. Login allows 10 per 15 minutes per email *and* 50 per 15 minutes per IP: the first stops
one account being ground through a password list, the second stops one host working through a
list of accounts. A success clears the counter, so a typo never costs anyone.

Buckets are stored **hashed**, so the table never becomes a record of who tried to sign in from
where.

#### The bug worth remembering

The password reset passed every obvious check — the link was accepted, spent, a session came
back — and changed nothing. Under row-level security, an UPDATE the policy disallows affects
**zero rows without raising anything**, and the auth context widens only the SELECT policies.

Two things came out of it. The fix: pass the user's own id into the context, so the ordinary
"you may update your own row" policy applies, with no write policy widened for anyone else.
And the habit: the repository now asserts the affected row count, because under RLS "the
statement ran" is not "the row changed".

It was caught by a test that asked whether the new password could sign in, not whether the
endpoint returned 200.

---

### 5.18 Administering accounts (B3) 🛠 Built

Eleven endpoints: facilities, Facility Admins, learners, and your own profile. The interesting
part is not the CRUD — it is the three rules underneath it.

**1. One transaction per operation.** Adding a learner writes three things: the account, its
invite link, and the line in the activity feed. They go in one transaction, opened by the
service, and the repositories are handed that transaction instead of opening their own:

```
service      withRequestContext(ctx, async (tx) => {   ← one transaction, caller's identity set
repository       insertUser(tx, …)
repository       issueTokenInTx(tx, …)
repository       recordEvent(tx, …)
                 })                                     ← all three, or none
```

Why it matters for the audit line especially: an event written *afterwards*, in its own
transaction, is an event that can claim something the data never recorded. Writing it inside
means the feed and the data cannot disagree. We checked by reconciliation — one facility
created, one `FACILITY_CREATED`; two people created, two `USER_CREATED`; and the creates that
were *refused* left no line at all.

**2. 403 and 404 mean different things, deliberately.**

| Situation | Answer | Why |
|---|---|---|
| Not signed in | **401** | Sign in and try again |
| A learner calls an admin endpoint | **403** | A statement about the caller. They already know their own role, so it leaks nothing |
| A Harbor admin asks for Pinecrest's roster | **404** | A 403 would *confirm Pinecrest exists*. 404 says nothing at all |
| A Super Admin names no facility | **422** | Nothing was refused and nothing is hidden — the request is simply incomplete |

This is the rule most often got wrong in interviews: "403 for not allowed" sounds right, and it
quietly turns an API into a directory of what exists. The giveaway question is *"would a 403
tell the caller something they could not otherwise find out?"*

**3. The facility comes from the session, never from the request.** `/facilities/:id/learners`
has a facility in the path, and for a Facility Admin that path segment is a *request*, not an
authority — `resolveFacility` reconciles the two and the session always wins. A Super Admin has
no facility of their own, so for them the path is the only source, which is why the same
function demands one.

**What the database had to be taught.** B1.3 closed `auth_tokens` and `sessions` to everyone but
the sign-in code, which was right until an administrator needed to do two ordinary things:
invite a learner, and deactivate one. Both were refused. The fix was to widen the policies
narrowly — a Facility Admin, over a LEARNER, in their own facility, INVITE links only — rather
than to borrow the authentication context, which is reserved for code that runs *before* a
session exists. The general shape: **when the database refuses something legitimate, say who may
do it in the policy; do not route around the policy.**

**And one thing only the database can know.** "Is this email already taken?" cannot be answered
by looking, because row-level security hides the account in another facility — the honest answer
from where the admin stands is "no". Only the platform-wide unique index sees everything, so the
insert is attempted and the violation translated into the message. The friendly check still runs
first, but it is an optimisation, not the guarantee. Worth remembering as a pattern: **a
uniqueness rule wider than the caller's visibility can only be enforced by the constraint.**

---


### 5.19 Authoring content, and giving it out (B4.1–B4.3) 🛠 Built

Seven endpoints. Two ideas in them are worth more than the CRUD.

**1. One rule, one place, one wording.** The authoring rules — decision points at least two
seconds apart, between two and six options, exactly one correct answer, a pass mark from 1 to
100 — live in `src/lib/content.ts`, which the *editor* imports for instant feedback and the
*server* imports to enforce. Not two implementations that agree today.

This nearly came apart in a way worth remembering. The request schema was written first, and
it carried `passPercent: min(1).max(100)`. That reads like input validation. It is actually
**the rule, written a second time**, and because validation runs first it won:

```
author types 0  →  editor says  "Pass mark must be a whole number from 1 to 100."
author sends 0  →  server says  "Too small: expected number to be >=1"
```

Both true; only one is a sentence. The fix was to make the schema's numeric bounds deliberately
loose — generous enough to stop a megabyte of text, too loose to ever answer first — so the
content rules keep their voice. **Validation is for shape; rules belong with the rule.** Ask of
any limit in a schema: if the product changed its mind about this number, how many files
would I edit? More than one is a bug waiting.

**2. Deleting content a learner has answered.** The editor can remove a question. A learner's
attempt points at that question. Something has to refuse, and there are two honest layers:

| Layer | What it does | What it is for |
|---|---|---|
| The service | Looks up what has been answered, refuses, and **names the item** | The author needs a sentence |
| `ON DELETE RESTRICT` | Refuses the DELETE | The guarantee — including against the race |

The pre-check cannot close the gap on its own: a learner can answer between the check and the
delete. The constraint cannot explain itself: it arrives as error 23503. So both, each doing
what it is good at. The shape recurs — B3's duplicate email was the same arrangement — so the
error-reading helper now lives in `db/errors.ts` and is tested for *both* codes, because
"that already exists" and "that is still in use" lead to different sentences and must never be
confused for one another.

**What the database learned.** B1 left the seven content tables with no row-level security,
and the reasoning was sound as far as it went: content belongs to no facility, so there is no
tenancy question to answer. B4 added policies anyway, for a different reason. Content is the
only data every facility *shares*. One forgotten role check, in one route handler, and a
single tenant could rewrite the training material every other facility sees. Tenancy was never
the risk here; blast radius was, and that is the same thing BD5 was really about. Reads stay
open — learners play modules, admins read titles — and writes require a Super Admin.

**A testing lesson, cheaply bought.** The first check of those new policies set the caller's
identity with `SET LOCAL` *outside a transaction*, where it does nothing. Postgres warned; the
script printed "UPDATE 0" for the Facility Admin, which is exactly what a correct policy looks
like. It was a pass for the wrong reason — nobody had an identity at all, so everything was
refused. **A test that cannot fail is not evidence.** The second run asserted the identity
first (`app.current_role_name()` came back `FACILITY_ADMIN`), and only then the refusal.

**And one on reading your own test output.** The first full run was 57/62, and four of the five
failures were wrong expectations in the script rather than faults in the code: a module that is
a DRAFT can be perfectly complete — unpublished is not unfinished — and both of the sample
module's decision points had been answered, not one. Checking the code against SQL written by
hand settled it in a minute. **When a test fails, the test is a suspect too.**

---


### 5.20 The scenario player (B4.4) 🛠 Built

Two endpoints: fetch everything needed to play a module, and record a decision. Small surface,
three ideas worth keeping.

**1. What you send is what you have published.** The mock hands the player every rationale
along with the video, and the screen simply does not draw them until the learner answers. In a
demo that is invisible. In a product it means the feedback for every decision is sitting in the
browser's network tab before the learner has made one.

```
mock:    GET playback  →  video + checkpoints + options + rationales
                          (screen hides the rationales until answered)

server:  GET playback  →  video + checkpoints + options
         POST response →  the answer, its rationale, the general rationale
```

The rule generalises well beyond this feature: **the browser is not a place to keep a secret,
and "the UI does not show it" is not a protection.** A field in a response has been given away.

Holding it back is done by naming the columns in the SELECT rather than taking the whole row.
That is deliberate and it is fragile — the next person who needs one more field may reach for
`select()` because it is shorter, and the feedback starts shipping again with nothing to show
for it. So the tests read *the source of that query* and fail if either feedback column
reappears in it. Testing source text is odd; it is also the only way to assert "this column is
not in this query", because no amount of running the function with sample data would notice.

**2. "First answer wins" is a concurrency rule.** It sounds like a product rule about honesty,
and it is one, but the interesting part is what happens with two tabs:

| | Pre-check only | The unique constraint |
|---|---|---|
| One tab | Correct | Correct |
| Two tabs at once | **Both pass the check**; the second insert raises, and the learner sees an error for something that is not a problem | One wins, the other reads the winner's answer and reports it |

So the insert is written to be *allowed to lose* — `ON CONFLICT DO NOTHING`, and if nothing came
back, read the answer that got there first and return that one, feedback included. Verified
with four simultaneous requests: one `alreadyAnswered: false`, four identical options named,
one row in the table. Same shape as assigning training (§5.19), and the same lesson: **when the
database can decide a race, let it, and write the code to accept losing.**

**3. The one place 404 beats 403 for a role.** B3 settled that a role which cannot perform an
operation at all should get 403, because it leaks nothing the caller did not already know.
Playback is the exception: an administrator asking to play `mod-intake` gets **404**, the same
answer a learner gets for a module they were never given.

The test is always *what does the refusal reveal?* Refusing an admin the content list reveals
nothing — they know their own role. Refusing playback of a **named** module would confirm that
name exists, and the URL contains a guessable id. So the honest and the safe answer coincide:
there is no playback of that module *for this caller*, which is what "not found" says.

---


### 5.21 Trusting the client, and not (B4.5) 🛠 Built

One endpoint, `PUT /me/training/:moduleId/progress`, called every few seconds while a learner
watches. Everything about it follows from a single sentence worth memorising:

> **A request body is a claim, not a record.**

It came from a browser the learner controls. They can edit it, replay it, or write it by hand.
So the endpoint takes the claim, decides what is actually true, and returns *what it stored* —
which may be less than what was asked for.

| The client says | The server stores | Why |
|---|---|---|
| `furthestSec: 5` when 90 is on record | 90 | It is what stops seeking past unwatched content (D4). A guard that a request can lower guards nothing |
| `positionSec: 99999` | the video's length | Past the end is a bug or a probe; the end is the honest value |
| `positionSec: 120, furthestSec: 0` | furthest becomes 120 | You cannot be at 2:00 without having reached 2:00 |
| `videoCompleted: true` at 0:10 | `false` | Checked against how far they actually got |

**The third row is the interesting one.** The database insists that the resume point is never
ahead of the furthest point reached. Two ways to satisfy that: pull the position *down* to the
furthest point, or push the furthest point *up* to the position. They are both "valid", and one
of them silently rewinds the learner's resume point by minutes. The constraint told me the two
numbers were related; it could not tell me which way to resolve it. **A constraint says what
must be true, never what to do about it** — that part is a product decision every time.

**The fourth row needed a number.** "Near the end" cannot be the exact last second: a media
element may fire `ended` a fraction early, HLS segments round, and the duration is stored as a
whole number while the browser reports a float. It also cannot be generous enough to be
meaningless. The answer is the last 2% *or* the last ten seconds, whichever is more generous —
so a ten-minute scenario forgives twelve seconds and a one-minute clip forgives ten. It lives in
`lib/learning.ts`, next to the other shared rules, so the player can grey out its own "finish"
affordance by the same number instead of inventing a second definition of "the end".

And a premature claim is **ignored, not rejected**. A 422 here would turn an honest early
`ended` event into an error on an endpoint the player calls every few seconds. The response
simply says `videoCompleted: false`, and the client can see its claim did not take.

**A contradiction worth not papering over.** Two shared rules disagree about whether a module
may exist without a knowledge check: `publishProblems` refuses to publish one, while
`deriveStatus` has a branch completing exactly that. Both are honoured as written, so the only
route to that branch is publishing *with* questions and deleting them afterwards — which leaves
an ACTIVE module in breach of its own publish rules. Both are client-facing rules shared with
the frontend, so picking one would be a scope change wearing a bug fix's clothes. It is written
down as an open question (ROADMAP Q7) and the code handles both. **When two specifications
conflict, the job is to surface it, not to quietly choose.**

---


### 5.22 Keeping an answer key (B4.6) 🛠 Built

The knowledge check is the first thing in this API with something an ordinary, honest user has
a reason to want: the answers. Worth being precise about what protecting it means.

**"The screen does not show it" is not protection.** A field in a response has been published.
Anyone can open the network tab; a script never opens the page at all. So the question is never
"does the UI render it" but **"is it in the bytes that left the server".**

#### Two queries over the same table

The editor needs the key. The scorer needs the key. The learner must not have it — yet.

| Query | Returns `isCorrect` | Who it serves |
|---|---|---|
| `content.findAssessment` | yes | the editor, and the scorer, both on the server |
| `learning.listQuestionsForLearner` | **no** | the quiz screen |

The guarantee is *not* "the key is unreachable". It is "**this** query does not fetch it". That
is a much weaker-sounding promise, and it is the honest one — so it is written down as a test
that reads the function's own source and fails if `isCorrect` appears in it. The comment above
the query says why, because the next person to add "just one more column" will read that
comment and not the test.

#### Scoring, and why the body has no score field

The client sends which option was chosen for each question. It does **not** send a score, and
not because the frontend is distrusted: the frontend runs on the learner's machine, so anything
it computes is a claim. The schema simply has no field to put one in. A submission with
`scorePercent: 100` attached to five wrong answers is accepted — and scored 0.

One subtler check: every answer must be one of **its own question's** options. Another
question's option id is a real row, so the foreign key would accept it happily and the attempt
would be graded against nonsense. **A foreign key proves a row exists, never that it belongs
where you are putting it.**

#### The attempt limit needed a lock

Everything else here is enforced by a constraint or a projection. The attempt limit cannot be:
attempts are *meant* to accumulate, so there is nothing for a unique index to forbid. Two
browser tabs submitting together both count the attempts so far, both find one remaining, and
both insert — and the limit has quietly become two.

The fix is to make the two submissions take turns. The learner's progress row is read
`FOR UPDATE` at the start of the transaction, so the second one waits until the first has
committed and then counts a true number. It works as a mutex because **everyone who can reach
the knowledge check necessarily has that row** — getting there requires finishing the video,
which writes it. Four simultaneous submissions against a one-attempt check: one accepted,
three told their attempts are used up.

> `SELECT … FOR UPDATE` is the tool for a rule you can only enforce by *counting*, where a
> unique constraint is the tool for a rule you can enforce by *forbidding*. Reach for the
> constraint first; it needs no lock and cannot be forgotten.

#### What the learner learns, and when

The key appears only when it can no longer help: the learner passed, or has no attempt left to
use it on. But a failed attempt still says *which questions* were wrong — and with the default
of unlimited retries, that turns passing into elimination: answer anything, see what was marked
wrong, flip it, resubmit. The flag is part of the frontend's results screen, so removing it is
a product decision rather than a fix, and it is written up as an open question (Q8) next to the
retry-limit question it depends on. **Worth noticing that a feature can be perfectly
implemented and still defeat the thing it was built to measure.**

---


### 5.23 One builder, three readers (B4.7) 🛠 Built

Six endpoints went in at once, and the interesting thing about them is how little code they are.

#### The shape that made it small

Look at the view types the frontend agreed to months earlier:

```
MyTrainingItem            the learner's training card
MyTrainingDetail  = Item  + their decision-point answers
LearnerReport     = { learner, items: MyTrainingDetail[] }
```

The admin's report **is** the learner's view, read by somebody else. So there is one builder and
three callers, not three implementations. That is worth insisting on, because the alternative
fails in a particular, horrible way: an admin report and a learner's own screen that disagree.
Nobody can debug "the dashboard says I finished it and my screen says I haven't" — there is no
single wrong number to find, only two code paths that drifted.

The same reasoning one level up. The facility summary counts its assignment statuses **from the
rows the assignments table returns**, not from its own `GROUP BY`:

> A dashboard reading "14 completed" above a table in which thirteen rows read COMPLETED is a
> bug report nobody can act on. Two numbers that must agree should come from one list.

It costs one query the table needed anyway.

#### Derived, not stored

`learner_progress.status` exists, and every one of these endpoints ignores it, recomputing with
`deriveStatus`. The stored value is *the player's* account of things; the derived one also knows
that a knowledge check was passed, or that a module's questions were removed since. Running the
shared function everywhere is why the learner's card and the admin's table cannot disagree.

#### Withholding, when you cannot do it by not fetching

B4.6 kept the answer key out of a response by not selecting the column. That trick does not work
here. One query must return a rationale for an answered decision and withhold it for an
unanswered one, **in the same result set**, so the choice cannot be made by naming columns.

The weak version is to fetch everything and strip it in a `map` afterwards. The stronger one is
to push the condition into SQL:

```sql
CASE WHEN r.id IS NOT NULL THEN c.general_rationale END
```

… over a `LEFT JOIN` on the learner's own response. A rationale the learner has not earned is
then never read out of the table at all — rather than fetched and dropped by a line someone
could delete without a single test turning red.

**Why "answered" and not "finished".** It would seem natural to release everything once a module
is COMPLETED. It is wrong: a module can be rewatched, and an unanswered decision can still be
answered for the first time (B4.4 — the first answer wins). Finishing the module does not make
the untouched rationales safe; being answered is the only thing that does.

#### 403 or 404, and why it is not one rule

B4.4 answers **404** to an administrator asking for a learner's playback, because the path names
a module and a 403 would confirm that module exists. It is tempting to make that the rule
everywhere. It should not be:

| Request | Answer | Because |
|---|---|---|
| `GET /me/training/:moduleId` | 404 | the path **names** something; 403 would confirm it |
| `GET /me/training` | 403 | names nothing — there is no existence to hide |

Answering 404 for the collection would tell a Facility Admin that their own training list does
not exist, which is simply untrue. **The 404-not-403 rule is about hiding *which records exist*,
so it applies exactly where a record is named** — and nowhere else.

#### Two mistakes worth recording

The suite caught `getLearnerReport` with no `requireAdmin` at all: a learner could read their own
record through an administrator's endpoint. Harmless today, since the data was their own — and
precisely why it had to be fixed before the report grows. **A role check belongs at the endpoint
whether or not today's data would leak.**

And `assigned_by` instead of `assigned_by_id`: a column name written from memory into a hand-made
sub-select, where the type checker cannot see it. Every hand-written SQL string is a place where
the compiler stops helping.

---


### 5.24 Two definitions of one word (B4.8) 🛠 Built

Three endpoints — an overview, a feed, a list of demo requests. The code was short. Reading
the code already there was the work.

#### The bug that review cannot see

A platform total should be the sum of its facilities, so building `/admin/summary` meant reading
how a facility counts its completed assignments. Two answers were already in the codebase:

| Written in | Counts a completion as |
|---|---|
| `listFacilityRows` (B3) | `learner_progress.status = 'COMPLETED'` |
| `deriveStatus` / B4.7 | video watched **and** (check passed **or** no check) |

Both are reasonable. Both pass their tests. They give the same answer almost always — which is
exactly why the first one survived review, and why the disagreement would have been found by a
client rather than by us. They part company precisely when something interesting happens:

- a module's questions are removed, so someone who finished the video is now complete while the
  stored row still says IN_PROGRESS (reachable — see ROADMAP Q7);
- questions are added to a module somebody already completed.

Then a Super Admin's facility list disagrees with the Facility Admin's own dashboard, and
**neither screen is wrong by its own definition**. There is no bug to find in either query.

> **A rule expressed twice is a rule that is true at most once.** The second copy does not
> announce itself as a copy; it looks like an ordinary `WHERE` clause.

The fix is one piece of SQL in `server/db/completion.ts`, used by both. Note what it is *not*:
it is not "always derive in TypeScript". A dashboard that needs one number should not fetch
every assignment to count them in JavaScript. The rule has to exist in SQL as well — the goal
is one SQL copy, not none.

**The mock had it right.** Its `facilityRow` derives, like everything else it does. So B3's
version was a deviation, not a decision — which is the argument for the contract suite in B8.1:
the mock's tests run against the real API and this would have failed on day one.

#### Proving a fix that only shows under stress

"Both dashboards now agree" is unfalsifiable on a fresh seed, where stored and derived agree by
construction. So the suite *creates* the disagreement: it marks a learner's video complete,
empties that module's knowledge check, and then reads everything. The stored column says 2; every
derived count says 3; the platform total, the facility row and the learner's own card all still
say the same thing as each other. **A test for a consistency fix has to manufacture the
inconsistency, or it is testing nothing.**

#### A list written from memory, again

`activityFilterSchema` first listed the fourteen event types by hand — and invented three.
`FACILITY_UPDATED`, `USER_UPDATED` and `USER_STATUS_CHANGED` do not exist; the real names are
`FACILITY_DEACTIVATED`, `USER_DEACTIVATED` and friends. It typechecked perfectly, because a
plausible list of string literals is indistinguishable from a correct one.

It now reads `activityTypeEnum.enumValues` — the database's own enum. Two things follow for free:
a filter value is guaranteed to be a legal column value, and adding an event type cannot leave
the filter behind. The same shape of mistake as `assigned_by` in B4.7, one section earlier:
**wherever the type checker stops watching, write down where the truth lives instead.**

#### Checking a policy as the right role

The leads table holds personal data with no facility to scope it to, so it is Super Admin only
in two places: this endpoint's role check, and the policy from migration 0001.

The first attempt to verify the policy connected as `continuum`, which **owns** the table and is
therefore exempt from row-level security (the schema uses ENABLE, not FORCE). It saw every row,
which reads like a broken policy. The honest check connects as `continuum_app`:

| Identity set | Leads visible |
|---|---|
| Facility Admin | 0 |
| Super Admin | 1 |
| none at all | 0 |

This is the mirror of B4.1's mistake, where a check that set no identity at all looked like a
policy that worked. **Both directions of that error produce a confident, wrong answer** — so a
policy check is only worth running when it first proves it is being run as somebody.

### 5.25 A URL that expires (B5.3) 🛠 Built

The client's scenario videos are the product. Until now a video was simply a URL stored in a
column, and anybody who copied that URL could watch — which is fine for a public test stream and
wrong for training material a facility paid for.

**The mechanism.** Mux can store a video with a *signed* playback policy. Then there is no usable
URL at all: there is a **playback id**, and a URL only plays while it carries a short-lived JWT
signed with a private key. So "only assigned learners may watch" stops being a rule our
application enforces and becomes something Mux's edge enforces on our behalf, anywhere in the
world, for people who never touch our server.

```
learner opens a module
  → our API checks the assignment (as it already did)
  → signs a token:  sub = playback id, aud = "v", exp = now + duration + slack, kid = key id
  → returns  https://stream.mux.com/{playbackId}.m3u8?token={JWT}
  → the player loads it like any other HLS URL
  → Mux verifies the signature on EVERY segment request
```

#### The thing worth remembering: read the implementation, not the prose

Mux puts the signing key id (`kid`) **in the claims**. RFC 7515 defines `kid` as a *header*
parameter, and the `jsonwebtoken` library's `keyid` option puts it in the header. So the obvious
implementation — the one a competent engineer writes from memory — produces a token that
typechecks, passes every local test, and is rejected by Mux.

Documentation snippets disagreed, so the answer came from Mux's own SDK:

```js
// muxinc/mux-node-sdk — src/lib/jwt.ts
const header = { alg: options.algorithm || 'RS256', typ: 'JWT' };
const claims = { ...payload, ...(options.keyid ? { kid: options.keyid } : {}) };
```

**The lesson generalises past Mux.** When you integrate with a service you cannot test against,
the risky details are the ones where a wrong answer still *runs*. Those are worth reading the
source for, and worth pinning with a test — there is one here asserting the header contains no
`kid`, so a future tidy-up cannot helpfully "fix" it back to the standard.

#### Why the JWT is hand-rolled, and when that stops being acceptable

There is no JWT library in this project; the token is 40 lines of `node:crypto`. Normally that is
a bad idea. It is defensible here for one specific reason: **we only ever sign.**

Every notorious JWT vulnerability lives in *verification* — `alg: none`, algorithm confusion
(handing an RSA public key to an HMAC verifier), key confusion. A signer performs none of those
steps. What is left is two base64url strings and an RSA signature.

The file says this, and says the converse: if a `verify` ever appears here, the reasoning
collapses and a library should replace it. **That note is the real deliverable** — a decision
whose justification is not written down becomes a precedent for the thing it never justified.

#### How long should a token last?

The tempting answer is "as short as possible", and Mux's examples use fifteen minutes. That is
wrong here, and the reason is worth internalising:

> Mux checks the token on **every HLS segment request**, for as long as someone is watching.

A ten-minute scenario, paused while a nurse takes a call, is still requesting segments twenty
minutes later. An expiry inside the running time does not look like an expired token — it looks
like a video that breaks halfway through. So the floor is the video's own duration, and the
answer is duration + slack (two hours by default, configurable).

It stays in *hours* rather than days because a signed URL **is a bearer token**: while it lasts,
whoever holds it can watch. Every page load mints a fresh one, so a longer life buys nothing.

| | Short expiry (15 min) | Duration + slack (ours) | Days |
|---|---|---|---|
| Learner pauses for lunch | breaks mid-video | works | works |
| A shared link | dies quickly | dies the same day | useful to strangers |
| Refresh needed? | yes, mid-playback | no | no |

#### What the database refuses

`source_url` had to become nullable — a Mux asset has no URL. But *nullable alone* allows a row
with neither a URL nor a playback id: the editor would save it happily and a learner would meet a
blank player, with nothing in the logs.

```sql
CHECK (source_url IS NOT NULL OR mux_playback_id IS NOT NULL)
```

This is the same move as the unique index in B4.4 and the composite foreign key in B1: **a rule
nobody has to remember**. The schema also checks it, for the friendly message; the constraint is
the guarantee.

#### The honest consequence: the repository stopped finishing the job

`ScenarioVideo.sourceUrl` is one string, and a stored video now has two possible addresses.
Resolving them needs a private key, an expiry and a decision about the viewer — none of which
belong in a repository. So the repository hands back `StoredVideo`, with both addresses and
neither chosen, and `media/playable.ts` finishes it.

This felt like a step backwards — a layer that used to return the domain type now returns
something unfinished. It is the opposite: **the type now tells the truth about what that layer
knows.** The type checker then named all three places that had to resolve it, which is exactly
the list a careful reader would have had to assemble by hand.

And the frontend learned nothing. `ScenarioVideo` is unchanged, so no component and no contract
test mentions Mux — the vendor stops at one file.

#### A missing key is loud

A Mux-backed video on a server with no signing key raises an error naming the configuration. The
tempting alternative — fall back to "no Mux", return what we have — would have produced a
spinner, and sent somebody through the player, the network tab and Mux's dashboard looking for a
problem that is one absent environment variable. A half-configured pair (an id with no key) is
refused outright for the same reason.

**The general rule: a configuration mistake should fail where it is made, not where it is felt.**

#### What is proved, and what is not

Honest accounting, since this talks to a service no account exists for yet:

| Claim | How it is known |
|---|---|
| The signature is a valid RS256 signature | Verified against the public key, in a unit test and again over HTTP |
| Every claim is where Mux's SDK puts it | Read from that SDK's source; pinned by a test |
| The expiry outlives the video | Asserted from the issued token's own claims |
| The *configured* margin is the one used | Asserted against a value deliberately unequal to the default — which is how the setting was caught being ignored |
| Only assigned learners get one | 35 HTTP checks as six callers, twice over a reseed |
| A row with nothing to play cannot exist | Tried it; the constraint refused |
| **Mux accepts the token** | **Not known.** Needs an account. |

That last row is the point of writing the table. The work is complete and the risk is real, and a
test that mocked Mux's edge would only ever have agreed with me.

### 5.26 Mail nobody can send yet (B6.2) 🛠 Built

Four emails: a learner invite, an administrator invite, a password reset, and a notification
when somebody asks for a demo. None of them can actually be delivered — BD9 has not chosen
between Postmark and Resend, and the sending domain needs DNS records only the client can add.

That sounds like a reason to wait. It is actually the useful case to study, because it forces
the question **what part of "send an email" is provider-specific?** The answer is: almost none
of it.

```
service decides something happened        →  Notification { to, name, link }
notify.ts picks the words                 →  templates.ts  → { subject, text, html }
transport.ts decides how it leaves        →  log | none | (provider, B6.1)
```

The provider occupies one of three slots in one `switch`. Everything above it — the wording,
the escaping, the link lifetimes, the decision not to fail the request — is work that had to
happen regardless, and it is all testable today.

#### Escaping is not politeness here, it is the feature

Two of these emails carry text a stranger typed into a public form. The lead notification
interpolates a name, an organization and a free-text message straight from the website.

```
Subject: Demo request from Acme
Bcc: attacker@example.test
```

That is one value, with a newline in it. **Mail headers are newline-delimited**, so a line break
inside a subject is not a formatting bug — it is a second header, chosen by whoever filled in the
form, and `Bcc` is the interesting one to choose. So subjects go through `headerSafe`, which
strips CR, LF and tab, and every interpolated value in an HTML body goes through `escapeHtml`.

Both live in the module that *builds* messages, not in each template, because "remember to
escape" is not a safety property — it is a hope. The tests feed deliberately hostile values
through every template and assert that no `<script>` or `<img` survives.

| Where the value goes | The risk if raw | The guard |
|---|---|---|
| HTML body | script/markup injection into an inbox | `escapeHtml` |
| Subject line | **header injection** — extra recipients | `headerSafe` |
| Text body | none — it is already plain text | none needed |

#### "This link works for 7 days" should not be a sentence somebody typed

The invite token lasts `TOKEN_LIFETIME_MS.INVITE`; the reset token lasts
`TOKEN_LIFETIME_MS.RESET`. The emails say so by *reading those constants*:

```ts
const inviteLife = describeLifetime(TOKEN_LIFETIME_MS.INVITE);  // "7 days"
```

Hard-coding "7 days" would work perfectly until the day somebody shortens the window, after
which the product lies to its users in writing and no test fails. This is the same instinct as
B4.8's single definition of "completed" and B5.3's reading the expiry from configuration:
**one fact, one place, everything else derives.**

#### Refusing is a feature; dropping is a bug

The two transports that exist both decline to send, and they decline differently on purpose:

| Transport | Behaviour | Why it exists |
|---|---|---|
| `log` | writes the message to the server log, **and raises if `APP_ENV` is not `local`** | walk the whole flow with no provider |
| `none` | raises, naming what is missing | the default — an unconfigured deployment is unconfigured |

The guard inside `log` is the interesting one. An invite link in a log file **is a live
credential**, sitting somewhere read by more people and kept for longer than whoever wrote the
line expected. That rule existed before B6.2 as an `if` at each call site; moving it inside the
transport means a new call site cannot forget it.

What neither transport does is succeed quietly. A dropped message is the worst outcome available:
the administrator sees a learner created, the learner waits for an email that was never
attempted, and nothing anywhere says so.

#### But a failed send must not fail the request

This looks like it contradicts the last point, and the distinction is worth being precise about.

By the time anything is sent, the caller's transaction has **already committed**: the account
exists, the token exists, the activity line is written. If delivery then fails, rolling all of
that back would leave an administrator looking at "something went wrong" next to an account that
may or may not exist — strictly worse than an account that exists but was not announced.

So the failure is logged as an error (naming the kind and the recipient, **never the link**) and
swallowed, because the product already has the remedy: *Resend invite* has existed since B3.5.
**The question to ask is not "did this step fail?" but "what can the person in front of the
screen do about it?"** Here, pressing a button that already exists.

#### What the verification actually looked at

Not "did the endpoint return 200" — it would have, with no mail layer at all. The check read
**what the server sent**: four rendered messages for five send-triggering requests.

The fifth was a password reset for an address that does not exist, and it produced no mail,
which is the B2 enumeration defence still holding: both responses stayed byte-for-byte
identical, and `deliverNotification(kind, null)` returns quietly rather than branching on
whether the account was found.

One template was changed by a failing test: the administrator invite said nothing about what to
do if it was unexpected, while the learner invite did. An administrator invitation is exactly as
unsolicited as a learner's, so the template gained the sentence rather than the test losing the
assertion.

### 5.27 The one endpoint anyone may call (B6.3) 🛠 Built

Every other endpoint starts from a `RequestContext` — somebody signed in, with a role and a
facility. The demo-request form starts from a stranger. That single difference drives most of
what follows, and it is the best place in this project to study defending a public surface.

#### Three defences, ordered by what they cost

```
honeypot    free              a hidden field no person fills in
rate limit  one Postgres row  5 an hour per address and per IP
Turnstile   a network call    so it goes last
```

The ordering is the design. A bot should be turned away before it reaches the database, and
certainly before the server spends a round trip asking Cloudflare about it.

#### Why a rejected request answers 202, like a successful one

This is the part worth arguing with.

A honeypot that announces itself has stopped working: whoever wrote the bot reads the error,
removes the field, and tries again tomorrow. A `429` is worse — it tells a script exactly when
to resume. So all three refusals are indistinguishable from success, and the only difference is
that no row is written.

**That costs something real**, and pretending otherwise would be dishonest: a person who is
genuinely rate-limited believes their enquiry was sent when it was not. It is acceptable here
because the limit is five an hour — nobody fills in a contact form six times by accident — and
because the alternative hands spammers a progress bar.

**Validation errors are reported honestly.** Those are the mistakes real people make, and
silence would leave somebody staring at a form that swallowed their enquiry. The line between
the two: *tell people about their own mistakes, tell bots nothing about yours.*

#### The one that surprised me: `ON CONFLICT DO NOTHING` is a read

The first design was, I thought, rather neat. The mock keeps one enquiry when the same person
submits twice inside a minute, and the server has to agree. But "look for a recent one, then
insert" needs a `SELECT` on `leads`, and an anonymous caller has none — `leads_select` requires a
Super Admin, and widening it would hand every visitor a way to ask *"has this address enquired
recently?"*

So: derive the id from the address and the minute, and let the primary key absorb the clash.
No read, no race, nothing to widen — the same move as B4.4's unique index.

It failed immediately:

```
ERROR:  new row violates row-level security policy for table "leads"
```

Naming a policy that is `WITH CHECK (true)` and **cannot refuse anything**. The message is
actively misleading. Two statements, run as `continuum_app` with no identity, settle it:

```sql
INSERT INTO leads (...) VALUES (...);                              -- INSERT 0 1
INSERT INTO leads (...) VALUES (...) ON CONFLICT (id) DO NOTHING;  -- ERROR
```

`ON CONFLICT` has to **find** the conflicting row. That is a read, so it needs a SELECT policy,
and Postgres reports the missing one as a `WITH CHECK` failure. Exactly the family of B3's
`INSERT … RETURNING` discovery — and no amount of re-reading the policy would have found either.

**The general lesson: under row-level security, ask of every statement "what does this need to
read?" — not "what does it write?"** `RETURNING` reads. `ON CONFLICT` reads. An `UPDATE`'s
`WHERE` reads. Each one has cost this project a bug.

#### And then: a caught error still poisons its transaction

The fix is to catch the unique violation instead. That alone is not enough, and the reason is a
Postgres fundamental worth knowing cold:

> A failed statement aborts its entire transaction. Every statement after it fails with
> *"current transaction is aborted"* until rollback.

The activity row is written in the **same** transaction as the lead, deliberately (B3.7). So
catching the error would have left a poisoned transaction and turned every double-click into a
500 — a bug strictly worse than the one being fixed.

```ts
await tx.transaction(async (inner) => {   // SAVEPOINT
  await inner.insert(leads).values({ ... });
});                                        // RELEASE, or ROLLBACK TO on failure
```

A nested transaction is a savepoint. The clash is contained, the outer transaction survives, and
the repository reports `created: false` so the service knows to skip the feed line *and* the
notification email. Verified under real concurrency: four simultaneous submissions produce one
row, one feed line and one email.

#### An asymmetry worth defending out loud

Mail refuses when unconfigured (§5.26). Turnstile, unconfigured, **waves the request through**.
Two similar-looking gaps, opposite decisions — so the reasoning has to be written down or it
reads as inconsistency:

| | Unconfigured mail | Unconfigured Turnstile |
|---|---|---|
| What breaks | an invitation nobody receives | a prospective client told the form is broken |
| Who notices | an administrator, who can resend | nobody — the enquiry is simply lost |
| Other defences | none | rate limit, honeypot, and a human reads every lead |
| Decision | **refuse** | **allow, and log loudly** |

Turnstile also fails **open** when Cloudflare is unreachable: a third party's outage should not
take the client's contact form down with it. Both cases are logged, so neither is invisible —
the rule from §5.26 holds, it is *silence* that is forbidden, not permissiveness.

#### What the test suite got wrong first

Sections E and F both reported zero rows while every request returned 202. The endpoint was
right; my suite had spent the per-IP budget before reaching them — **because a validation failure
consumes the quota too**, deliberately, or sending nonsense would be free.

The suite now clears the bucket between sections and asserts the cap rather than tripping over
it: seven attempts, five stored, five feed lines. A test that stumbles into a limit tells you
less than one that measures it.

### 5.28 Knowing what you keep (B6.6) 🛠 Built

The scope asked for a note: *what personal data is stored, for how long*. It sounds like
paperwork. It was the most useful hour of reading this project has had, because writing down
what a system does forces you to check, and checking found three things nobody had noticed.

**The method is the lesson: verify every claim, including the ones you just wrote.** Every line
in `docs/DATA_RETENTION.md` was checked against the running database or the source. Three of my
own sentences were wrong when I checked them — see below — and I had written all three with
complete confidence.

#### Expiry is not deletion

```ts
export async function deleteExpiredSessions(): Promise<number> { ... }
export async function deleteDeadAuthTokens(): Promise<number> { ... }
```

Both written, carefully, with doc comments about housekeeping and liability. Then:

```bash
grep -rn deleteExpiredSessions src/ scripts/ | grep -v repositories/auth.ts
# (nothing)
```

**Nothing calls either one.** An expired session is refused at sign-in — that works — but its row
stays forever. The same is true of deactivation: it sets `status` and ends sessions, and no
`users` row is ever removed. And `leads` has a `leads_delete` policy for Super Admins that no
code path uses.

It is worth sitting with how this happens, because it is not carelessness. Each function was
written at the moment its table was built, when deletion was obviously the right thing to
provide. The *caller* belongs to deployment, which had not been built yet. Nothing failed, no
test went red, and the functions read as finished work. **Dead code that looks like a feature is
the hardest kind to notice**, and the only thing that found it was asking "what is actually
deleted?" and refusing to answer from the function names.

#### The activity feed is a personal-data store, and nothing says so

This is the finding most likely to cost somebody real work later.

```ts
message: `${actor} scored ${score.scorePercent}% on ${title}`
message: `${await activity.actorName(tx, ctx.userId)} assigned ${what} to ${whom}`
```

`activity_events.message` is **English prose with names interpolated into it** — and in one case
an assessment score. No foreign key connects those names back to the people. So:

- deleting a `users` row would not remove that person's name from the feed;
- no query finds "every row about this person", only a text search;
- the score in that first message is a *copy*, and it will still be there if the attempt is ever
  removed.

**This was the right design and it is now a problem, both at once.** A feed is append-only
history; writing the sentence once beats reassembling it from five joins on every page load. But
history that embeds names is exactly what an erasure request has to reach into. The two options
later are pruning the feed by age, or storing ids and rendering the sentence at read time — the
second being the normalised design that was deliberately not chosen.

The general shape: **denormalisation trades a future capability for present simplicity, and the
capability it trades is usually deletion.** Worth recognising at the time, which nobody did.

#### Three sentences of mine that were wrong

Checking my own draft is where the real corrections came from:

| What I wrote | What was true |
|---|---|
| `rate_limit_attempts` is protected like everything else | It is **the one table with no RLS** — RLS arrived in migration `0001`, the table in `0002`, no policy followed |
| Example feed messages naming "Marcus Vale" and "Priya Raman" | **Neither person exists.** The seeded names are Dana Whitfield, Leo Marsh, Priya Nair … I invented two names for a document whose entire purpose is accuracy |
| Password hashing, cited loosely | argon2id at OWASP's parameters, `m=19456, t=2, p=1` — worth stating exactly, since "hashed" covers both bcrypt and MD5 |

The invented names are the one I would flag to anyone writing documentation. Illustrative
examples feel exempt from fact-checking because they are "just examples" — and a reader cannot
tell which parts of a document were checked and which were decorative. In a note whose value is
entirely that it is accurate, a plausible invented detail is worse than a missing one.

#### Saying what you did not do

The note names a fix for the RLS gap (`USING (false)`) and **does not apply it**: that needs a
migration and a decision about how the limiter bypasses it, since the limiter runs before any
identity exists. It names the cleanup job and does not build it: retention periods are the
client's to set, and B9.2 is already putting cron lines on the VPS, so inventing a second
scheduler here would be the wrong place.

**A note that quietly turns into a code change is a worse note**, because the next person cannot
tell which problems were found and which were fixed. Recording "found, not fixed, here is what it
would take" is a finished deliverable, not an unfinished one.

#### Closing it: what the fix was actually worth

The gap was fixed the same day, in `0006_rate_limit_rls`, and the fix is a good example of
**naming the size of what you did** rather than letting a commit imply more.

It adds **no isolation whatsoever**. The table has no `facility_id` and no `user_id` — the bucket
is a hash — so there is nothing to scope a policy *by*, and the limiter runs before anyone has an
identity, which is its whole job on the sign-in path. A fail-closed policy would fail closed on
every sign-in. So the policies are `true`:

```sql
CREATE POLICY "rate_limit_attempts_select" ON "rate_limit_attempts" FOR SELECT USING (true);
```

A permissive policy protects no row from anyone who can already reach the table. What it does
buy is smaller and real: the invariant *"every table has RLS"* becomes true and therefore
checkable, a future scoping column would land on a table whose policies are already visible, and
`UPDATE` becomes impossible — the limiter only inserts, counts and deletes, because an attempt is
a fact at a point in time.

#### The root cause is more useful than the fix

Why did a table escape in the first place? `0001` contains this convenience:

```sql
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ... ON TABLES TO continuum_app;
```

Every table created afterwards is granted to the app role automatically. **Postgres has no
equivalent for row-level security** — there is no "default enable RLS". So new tables inherit
*access* by default and *protection* never.

The convenience that made new tables work without thinking is precisely what let one arrive
unprotected. That shape recurs: **a default that grants is safe to forget; a default that
protects does not exist, so it must be remembered.** The remedy is not to remove the
convenience, it is to make the thing you must remember *fail loudly when forgotten* — which is
what the test does.

#### Two locks that are not equivalent

The migration revokes the `UPDATE` grant as well as omitting the policy, which looks redundant.
It is not, and granting `UPDATE` back to check is what showed why:

```
grant revoked   ->  ERROR:  permission denied for table rate_limit_attempts
grant restored  ->  UPDATE 0
```

RLS with no permissive `UPDATE` policy **does not raise**. The rows are invisible to the
statement, so it affects none and reports success. **A silent no-op is a weaker refusal than an
error**, because code that expected to change something carries on believing it did. The grant is
the loud lock, the policy the quiet one, and keeping both is what makes a mistake here noisy.

This is the same lesson as §5.26's "never fail silently", arriving from the database side.

#### A guard that can't fail is not a guard

```bash
mv drizzle/0006_rate_limit_rls.sql /tmp/ && npm test -- --run src/server/db/rls.test.ts
# × enable row-level security on rate_limit_attempts
# × write at least one policy for rate_limit_attempts
# × has the app role's UPDATE grant revoked
# Tests  3 failed | 38 passed
```

Exactly three, and only those. Worth doing on any test written to catch a specific mistake:
**delete the fix and watch it go red**, or you have only proven it passes. The test also asserts
`created.length >= 19` — a guard on the guard, since if the `CREATE TABLE` regex ever stopped
matching, every other assertion would pass vacuously over an empty list.

#### And a migration tool that lied

`npm run db:migrate` printed *"migrations applied successfully"* and applied **nothing**. The
table still had no RLS.

Drizzle orders migrations by the `when` field in `drizzle/meta/_journal.json`, **not by
filename** — and this project's journal is already out of sequence, because `0005` carries an
earlier `when` than `0003` and `0004`. A new entry at `previous + 1` therefore landed *in the
past*, behind migrations already applied, and was skipped without a word.

> Any future migration here needs a `when` greater than **every** existing entry, not the last
> one in the file.

The general version: **"success" from a tool means the tool did what it decided to do, not what
you wanted.** The only check that counted was reading `relrowsecurity` back out of the database.

---

#### Honest about hashing, too

`rate_limit_attempts.bucket` is `sha256(action + ":" + email_or_ip)`. That is genuinely better
than storing the address — the table would otherwise be a log of who tried to sign in from
where. But it is **unsalted**, so anyone with the table can confirm a guess by hashing it. It is
a *pseudonym*, not anonymisation, and the note says so in those words.

Salting would break it: the whole mechanism depends on the same address producing the same
bucket next time. **When a protection cannot be strengthened without destroying the thing it
protects, the answer is usually to keep the data for less time**, not to reach for a stronger
primitive.

---

### 5.29 Building both when the decision is not yours (B6.1) 🛠 Built

B6.1 was "pick an email provider and set up the sending domain". It had been blocked for weeks,
and it is worth being precise about *what* was blocking it, because the answer changed what to
build.

**The decision was never ours to make.** BD9 agreed the category — transactional email — and
named a pair, "Postmark **or** Resend". Choosing between them is about pricing at this volume and
whose billing the account sits on. No amount of engineering produces that answer.

So the item sat, and underneath it sat four finished templates (B6.2) and a transport seam with
nothing real behind it. "Blocked on the provider decision" had quietly come to mean two different
things at once: *we do not know which provider*, and *we have not written any provider code*. Only
the first was actually true of the client.

#### Separating the two

**Both are implemented.** Neither is chosen. `MAIL_TRANSPORT=postmark|resend` names one, and the
client's eventual answer is an environment variable rather than a development task.

```ts
export function transport(): MailTransport {
  switch (mailEnv().MAIL_TRANSPORT) {
    case "log":      return logTransport;      // local only, refuses elsewhere
    case "none":     return noTransport;       // the default: refuses, says why
    case "postmark": return postmarkTransport; // B6.1
    case "resend":   return resendTransport;   // B6.1
  }
}
```

The cost is honest: roughly forty lines will eventually be deleted, because only one provider can
win. That is the whole price. What it buys is that the remaining blocker is exactly what it says
on the tin — an account and two DNS records — with no development hiding behind it.

**This is only worth doing when the options are cheap and the seam already exists.** Two
forty-line HTTP clients behind an interface that was designed for them, yes. Two database engines,
two video providers, two auth systems — no: there the "both" option costs more than the wait, and
the right move is to escalate the decision instead. The test is whether building both is cheaper
than the *delay*, not whether it is cheap.

#### Why no SDK

Both providers publish one. Neither is used, and that is a choice rather than laziness: a
dependency and its transitive tree, for a single POST, in a codebase that sends four kinds of
message. More to the point, an SDK hides the part actually worth seeing — what happens when the
send fails. That is the whole reason this is a transport and not a `fetch` at each call site.

#### Checking it against the service, not the documentation

The field names came from the docs. That is a starting point, not verification — so:

> Postmark publishes a server token, `POSTMARK_API_TEST`, that validates a request and delivers
> nothing.

The exact body the transport builds was captured out of a test, posted to `api.postmarkapp.com`
with that token, and came back:

```json
{"ErrorCode":0,"Message":"Test job accepted","MessageID":"24bf58a4-...","To":"test@blackhole.postmarkapp.com"}
```

Every field name accepted by the service itself. **Resend has no equivalent**, so its field names
rest on their reference page alone — and that asymmetry is recorded rather than averaged away.
If the client picks Resend, its first real send is also its first proof.

#### Two error envelopes, read off the real services

Both providers' error shapes were obtained for free — Postmark's with the test token, Resend's by
presenting an invalid key, since a rejected key needs no account:

```json
Postmark  {"ErrorCode":300,"Message":"Invalid 'From' address: 'not-an-address'."}
Resend    {"message":"API key is invalid","name":"validation_error","statusCode":401}
```

Capitalised in one, lowercase in the other. Worth the two requests: **Resend's own error reference
lists statuses and `type` names and never shows the envelope at all**, so those field names would
otherwise have been invented. Both real responses are now pinned into the tests as fixtures, which
is a different thing from a plausible-looking fixture written from memory.

`reason()` reads either shape and falls back to the raw text, because a provider having a bad day
answers 502 with an HTML error page — and `response.json()` on that throws a parse error that
says nothing whatsoever about what went wrong.

#### The field that is still a guess, written down as one

Resend's reference page describes a reply-to field and renders without its name. The only place
their own documentation spells it is a note about template precedence: `reply_to`. That is what is
sent — the rest of their API is snake_case, so it is likely rather than a coin flip — and it
cannot be confirmed without a valid key.

The consequence of being wrong is small and known: a lead notification loses its Reply-To, so
replying reaches the From address instead of the enquirer. It is written into the code, the tests
and the tracker **because that is exactly the kind of detail somebody rediscovers in six months**,
wondering why a reply went to the wrong place. A known unknown costs a comment. An unknown unknown
costs an afternoon.

#### Deliberately no retry

A timeout does not tell you whether the message was sent. Postmark's single-send endpoint has no
idempotency key, so retrying a request that actually succeeded sends a second copy — and for
these four templates, a second copy means **a second live invite link** or a duplicate password
reset. Worse than a missing one.

The remedy is a person: *Resend invite* has existed since B3.5, and a failed lead notification
leaves the lead itself stored and visible in the admin area. Not every failure needs an automatic
recovery; some need a button and somebody to press it.

#### Any 2xx counts as sent

Postmark documents 200. Resend's reference states no success code at all. Requiring an exact
number would mean guessing at one provider's behaviour — and a client that rejected a 201 as a
failure would have the caller log an error about a message that was delivered perfectly well.

#### Failing at start-up instead of at the first invite

Naming a provider now makes `MAIL_API_KEY` and `MAIL_FROM` **required**, enforced in the schema
rather than at the point of sending:

```ts
}).superRefine((value, ctx) => {
  const needsProvider = value.MAIL_TRANSPORT === "postmark" || value.MAIL_TRANSPORT === "resend";
  if (needsProvider && !value.MAIL_API_KEY) { /* ... names the variable and the provider */ }
  if (needsProvider && !value.MAIL_FROM)    { /* ... and mentions SPF and DKIM */ }
});
```

The alternative is a deployment that looks healthy right up until somebody adds their first
learner. `npm run check:env` now reports:

```
✗ Invalid email environment (APP_ENV=local):
  MAIL_API_KEY: is required when MAIL_TRANSPORT=postmark
```

#### The check a green tick cannot give you

SPF and DKIM live in the client's DNS. Nothing in this repository can see them, and mail from an
unverified domain is **sent, accepted, and then binned** by the recipient's server — which looks
precisely like success. So `check:env` refuses to let a valid configuration imply delivery:

```
→ Check SPF and DKIM for thecontinuumstandard.com name resend.
  Unverified, the mail sends and is then binned by the recipient.
```

That is why B6.1 is 🟨 and not ✅. The code is done; the item is not, and it will not be until a
real message arrives somewhere.

#### Proving the tests bite

Field names are the one thing a type checker cannot help with — `TextBody` and `Text_Body` are
both perfectly good strings. So the assertions were checked by breaking the code: renaming
`reply_to` to `replyTo` and `TextBody` to `Text_Body` failed **exactly two assertions, and only
those**. Before that mutation, those tests were a hope.

---

### 5.30 Swapping the backend out from under the screens (B7.1–7.3) 🛠 Built

The whole frontend was built against `MockDataService`. B7 replaces it with one that talks to
the real API, and the question the design has been waiting to answer since F0 is simply: **does
anything above the interface have to change?**

It did not. `ApiDataService` satisfies the same `DataService`, `tsc` passes, and not one page or
component was touched. That is the Adapter pattern earning its keep rather than merely being
named — and it is worth noticing *why* it worked, because it was not free. The interface was
written in terms of what screens need (`listMyTraining` returns a composed row with status,
attempts and next step) rather than what a database holds. A `DataService` shaped like tables
would have pushed the joining into the components, and then every component would have had to
change.

#### The one thing that did change, and why it had to

`getSession()` is **synchronous**, because the UI reads it during render:

```ts
getSession(): Session | null;   // before
```

The mock can answer that — the session is in `localStorage`. Over HTTP it is in an httpOnly
cookie that only the server can resolve, so it has to be *fetched*, and between page load and
the answer there is a state the signature cannot express: **not yet known**.

`null` cannot stand in for it, and the reason is specific rather than aesthetic:

```ts
// AuthGate
if (session === null) router.replace(`/login?next=${...}`);
```

Returning `null` while the first lookup is in flight would redirect every signed-in user to the
sign-in page on a hard refresh, then back again when the answer arrived — the
flash-of-signed-out bug, on every single page load.

**The answer was already in the codebase.** `useSession()` has always been typed
`Session | null | undefined`, because server rendering cannot read the browser's session either,
and `AuthGate` already shows a spinner for the undefined case. The hook had been written for a
three-state world from the start; only the interface underneath it was narrower than reality.

```ts
getSession(): Session | null | undefined;   // after — and no screen changed
```

The lesson generalises: **when a new implementation needs a state the interface cannot express,
check whether the consumers already model it.** Here they did, and the fix was one line. Had
they not, the honest options would have been to widen them too, or to hold the first render
behind a bootstrap — both much larger changes.

A related decision in the same place: when the startup lookup fails *with a network error*, the
session stays `undefined` rather than becoming `null`. "We still don't know" is the truth, and
throwing away a good session because of a flaky connection is the worse of the two errors.

#### Guarding fifty endpoints against a typo

Fifty methods, each with a path and a verb. A plural the route spells singular, or a `PUT` where
the route exports `POST`, type-checks perfectly and fails when somebody clicks the button.

So the paths were taken from the route files rather than from the handover document — and then
guarded by a test that reads the App Router's own directory layout:

```ts
// drive every method with fetch stubbed, record what it asks for, match it against the routes
const route = findRoute(call.path);                  // [param] is a wildcard
expect(route?.verbs.has(call.method)).toBe(true);
```

Same shape as `server/db/rls.test.ts`: it reads the source, so it needs no server and no
database and runs in CI. And like that one it **guards itself** — an empty route table would
make every assertion pass vacuously, so it asserts the table was populated first.

Proven by breaking it. Renaming `attempts` to `attempt` and flipping one `PUT` to `POST` failed
exactly those two cases, and the message said what the route actually exports. Before that, the
test was a hope.

What it **cannot** check is the response *keys* — whether an endpoint answers `{ item }` or
`{ items }`. That needed the real thing, which is the next section but one.

#### A sign-out that undid itself

The first version of `logout()`:

```ts
try { await request("POST", "/auth/logout"); }
finally { this.session = null; this.notify(); }   // wrong
```

The reasoning sounded right: somebody who asked to leave should leave, even if the request
failed. It is wrong because **the cookie is httpOnly and still valid**. Clearing only the local
cache and redirecting means the next page load asks `/auth/session`, gets a perfectly good 200,
and signs the user straight back in. A sign-out that undoes itself on refresh is worse than one
that admits it failed.

It also quietly invented a second rule. The handover says a `NETWORK` error leaves the user
signed in and offers "Try again" — every other request in the app obeys that, and sign-out is not
special enough to be the exception. It now clears on success, and on a 401, where the session is
already gone and there is nothing to retry.

The general form: **optimistic local state is only safe when the local copy is the source of
truth.** Here the server held it, so being optimistic produced a lie the next page load exposed.

#### A notification that would have been an infinite loop

`AuthGate` re-validates the session on every navigation, and subscribes so it re-validates
whenever data changes:

```ts
const check = () => void data.refreshSession().catch(...);
check();
return data.subscribe(check);          // refreshSession -> notify -> check -> refreshSession...
```

So `refreshSession` must notify **only when the session actually changed** — and compare *by
value*, because every HTTP answer is a fresh object and an identical one must not count. The
mock guards exactly the same way, which was the clue that this was a contract of the interface
rather than an implementation detail. Confirmed in the browser: the request log stayed at two
per query (React StrictMode in development) instead of running away.

The converse exception is `saveProgress`, which does **not** notify. It fires every few seconds
while a video plays; refetching every query on the page at that rate would make the player
stutter, and nothing on screen depends on the saved position except the player, which already
knows. B7.3's blunt "refetch everything" is right almost everywhere and wrong exactly there.

#### Refusing loudly instead of being quietly wrong

Seven interface methods — `listFacilities`, `getFacility`, `listUsers`, `getUser`,
`listModules`, `listAssignments`, `listProgress` — have no endpoint and no caller. They were on
the interface before the screens were written, and every real view turned out to want a composed
row instead of a raw list.

They throw, naming what to use instead. **A plausible-looking implementation would have been an
invented one**, and a silent empty array is the shape of bug that gets diagnosed as "this
facility has no learners" by somebody three weeks later. B7.5 removes them from the interface,
which is the real fix; until then, refusing is the honest placeholder.

> **Correction, written in B7.5.** Three of those seven — `getFacility`, `getUser` and
> `listModules` — *did* have callers, including one in `AppShell`, which every signed-in page
> renders. I wrote this list from memory instead of grepping for it, so for a whole phase those
> three threw on live paths. The reasoning above is still right; it was applied to the wrong
> list. [§5.32](#532-the-dead-code-list-that-wasnt-b75) is what happened and why nothing
> looked broken.

#### Verifying it against the real thing

A contract test proves the paths exist. Only a running system proves the response keys, the
cookie flow and the composed shapes. So: the dev build was pointed at the API with a temporary
gitignored `.env.development.local`, and driven in a browser against local Postgres.

Signed in as a Facility Admin, the dashboard, learners list and progress matrix all rendered
real data — which is the response keys confirmed, one endpoint at a time, by the only check that
can confirm them. A resend-invite click produced `POST /learners/usr-h-l4/invite → 200`, a real
token, **B6.2's rendered email in the server log**, and exactly one refetch afterwards: the
client, the API, the database and the mail templates working as one system for the first time.

And both halves of B7.2, which is what it was all for — signed in, a hard refresh stays on the
page; signed out, the same URL redirects to `/login?next=/facility/learners`.

#### The default stays on the mock

`NEXT_PUBLIC_DATA_SOURCE` selects the backend and the mock is still the default. The API client
works, but B7.6 — the success test end to end **on staging** — has not run, and until it has, the
build the client previews should be the one known to work. Flipping a default is a decision that
belongs with the test that justifies it, not with the code that makes it possible.

---

### 5.31 Hiding a thing is not removing it (B7.4) 🛠 Built

The task read like an afternoon's tidying: keep the demo toolbar out of production builds. There
was already a flag, `NEXT_PUBLIC_DEMO_TOOLS`, and all five demo surfaces already checked it:

```tsx
if (!DEMO_TOOLS_ENABLED || !hydrated || marketing) return null;
```

Everything *looked* finished. So the first move was not to write code but to **look at the
output** — build with the flag off and grep the JavaScript that would reach a browser:

```
harborlight.test                   1 chunk(s)
Demo#2026                          1 chunk(s)
Pick an account to sign in as      1 chunk(s)
Reset demo data                    1 chunk(s)
```

Every demo affordance was correctly hidden and every one of them was still **in the bundle** —
including `Demo#2026`, the password shared by every seeded account, which the real database is
seeded with too. A production build would have served it to anybody who opened the dev tools.

This is the lesson of the section, and it generalises past this codebase: **a runtime guard
controls behaviour, not contents.** `if (!enabled) return null` is a statement about what the
page does. Nothing about it is a statement about what the file contains.

#### Being wrong, and finding out quickly

My first explanation was confident and incorrect. The flags are read through an object:

```ts
export const DEMO_TOOLS_ENABLED = publicEnv.demoTools;   // publicEnv.dataSource, likewise
```

Next substitutes `process.env.NEXT_PUBLIC_*` textually at build time, so I reasoned that reading
it through an object property hid the literal from the minifier and defeated the dead-code
elimination that would otherwise have dropped the branch. Plausible, mechanical, and testable in
one rebuild: change the branch to read `process.env.NEXT_PUBLIC_DATA_SOURCE` directly, build,
grep.

Identical output. The hypothesis was simply wrong, and the five minutes that disproved it were
the cheapest part of the task — much cheaper than the refactor I would otherwise have talked
myself into.

The actual reason is duller and was visible all along in the import graph. Five always-shipping
components do this at the top of the file:

```tsx
import { DEMO_TOOLS_ENABLED, demoSignIn, listDemoAccounts } from "@/lib/data/mock/demo";
```

`mock/demo` imports the store, the store imports the seed, and the seed holds the accounts and
the password. A top-level import pulls a module in whether or not anything ever calls it. No
amount of cleverness in the condition changes that, because the condition is not what pulls the
module in.

#### Swapping the module instead of trusting the optimiser

So the fix works at the level where the problem lives — the module graph:

```ts
const resolveAlias: Record<string, string> = {};
if (!DEMO_TOOLS) {
  resolveAlias["@/lib/data/mock/demo"] = "./src/lib/data/mock/demo.disabled.ts";
  resolveAlias["@/components/DemoToolbar"] = "./src/components/DemoToolbar.absent.tsx";
  resolveAlias["@/components/demo/DemoAccounts"] = "./src/components/demo/DemoAccounts.absent.tsx";
}
```

A build-time alias is **deterministic**. It does not ask a minifier to prove anything, which
matters directly here because the first attempt did ask exactly that and was wrong. And
`vitest.config.ts` already aliases `server-only` to a stub, so the technique was already in the
codebase rather than imported for the occasion.

One component had to be **extracted** first. The sign-in page's account switcher lived inside
`LoginForm.tsx` as a local function, and a component's JSX ships with the file that holds it —
so no alias could remove it while it had no module of its own. It moved to
`components/demo/DemoAccounts.tsx`, which is also the component the handover names explicitly as
one that "must be removed or disabled in production".

The stubs **throw** rather than returning plausible values, for the same reason B7.1's seven
unused methods do. A demo helper that quietly returns an empty list in a deployed build looks
like a working feature with no data.

#### The mock service, which no flag was touching

The demo alias removed the toolbar and the switcher. It did not remove `Demo#2026`, because
`lib/data/index.ts` imports the mock service directly and unconditionally:

```ts
export const data: DataService =
  publicEnv.dataSource === "api" ? new ApiDataService() : new MockDataService();
```

So that module is aliased too — but **only when the API is in use *and* the demo tools are off**,
which is the one configuration that ships. Not timidity: with the demo tools on, `mock/demo` is
the real module and imports `findByEmail` and `startSession` from the mock service, so a broader
rule would break the API-plus-demo-tools combination that B7's own browser verification ran in.
**Narrow the condition to the case you mean**, and every other case keeps behaving as it did.

#### Guarding it, in both directions

A fix verified once is a fix that regresses the next time somebody adds a demo affordance. So
`npm run check:bundle` greps the built chunks — and the interesting part is that it enforces the
*positive* case too:

- demo tools **off** → no marker may appear. A deployed build must not ship a password.
- demo tools **on** → every marker *must* appear.

The second is not symmetry for its own sake. An alias that accidentally applied to every build
would gut the demo the client previews, and the only symptom would be a missing toolbar that
nobody notices until they are in front of the client. Asserting the positive case turns a silent
failure into a loud one.

It greps the real output rather than reasoning about the config, precisely because reasoning
about the config is what failed earlier in this very section.

Proven by pointing it at a demo build while telling it the flag was off: it failed and listed all
six markers — which is the bug exactly as it stood at the start of B7.4.

#### What a browser added that the grep could not

The grep proves absence. It cannot prove the app still works once the real modules are gone, and
the stubs are on the sign-in path, which is the worst place for a surprise. So both builds were
driven in a browser:

- **tools on** — the extracted switcher renders all eleven seeded accounts in their facility
  groups, with the invited account's "Open invite" link, and one-click sign-in still reaches the
  dashboard through the moved component.
- **tools off** — the sign-in page shows only the real form, no toolbar on any page, and ordinary
  password sign-in and sign-out both work with the stubs live.

Which is the same division of labour as B7.1's two checks: one proves a property of the build,
the other proves the thing still runs. Neither substitutes for the other.

---

### 5.32 The dead-code list that wasn't (B7.5) 🛠 Built

B7.5 was supposed to be a deletion. B7.1 had left seven methods on `DataService` that no screen
called, each throwing a helpful error, with a comment saying B7.5 would remove them. All that
remained was to remove them.

The first step was to confirm the list. Not because I doubted it — I had written it — but
because deleting a method with a caller is the kind of mistake that is cheap to prevent and
expensive to discover:

```
getFacility    → AppShell.tsx:116, ProfileClient.tsx:42
getUser        → ProfileClient.tsx:40
listModules    → AssignmentsPage.tsx:32
```

**Three of the seven had callers.** `getFacility` is called by the application shell's sidebar,
which is on *every signed-in page*. Since B7.1 those calls had been hitting a method that threw.

#### Why nothing looked broken

In API mode the sidebar's facility name was blank on every page, the profile page's Details card
showed an error, and the assignment picker offered no modules. And yet my B7.1 verification pass
— which was thorough about the dashboard, the learners list and the progress matrix — reported
everything working.

Two reasons, and both are worth keeping.

The first is `useQuery`:

```ts
(error: Error) => !cancelled && setState({ status: "error", error, key }),
```

A rejected promise becomes an error *state*, not a crash. The sidebar renders
`facility.data?.name ?? " "` — so a thrown error produced a blank space. No console error, no
red screen, nothing to notice. **A graceful fallback is also a way of hiding a failure**, and
the gentler the degradation the longer the bug survives.

The second is that I opened three screens and the bug was on the other three. The sidebar is on
every page, but a missing facility name in a sidebar is exactly the sort of absence the eye
does not report.

The irony is pointed: B7.1's own notes argued that the seven methods should throw rather than
return an empty array, because "a silent empty array is the shape of bug that gets diagnosed as
'this facility has no learners'". That reasoning was right. It just did not occur to me that
three of those methods were on live paths, so the loud refusal I was so pleased with was being
swallowed and turned back into silence one layer up.

**The actual mistake was asserting the list from memory instead of grepping for it.** The grep
took one command. I had written the same claim into a commit message, a tracker row and a
learning-doc section before anything checked it.

#### Fixing it by narrowing, not by restoring

The easy repair is to implement the three methods. The better question is why a by-id read was
there at all, because every call site looked like this:

```tsx
data.getUser(session.userId)                                      // always my own id
data.getFacility(session.facilityId)                              // always my own facility
```

So they became three endpoints that cannot be asked about anybody else:

```
GET /me            → getMyProfile()
GET /me/facility   → getMyFacility()
GET /modules       → listAssignableModules()
```

This is not shorthand. **A by-id read needs a rule saying you may not ask for somebody else's
row; a "mine" read cannot be asked the question.** One fewer rule to write, test and remember.

The facility one makes the point concretely. The server's helper for id-scoped facility access
starts with `requireAdmin(ctx)` — and the sidebar names the facility for **learners** too. A
`GET /facilities/:id` route would have needed a second authorisation path, written specially for
the one case that reads a name. Scoping the route to "mine" deleted the problem instead of
solving it twice.

`GET /modules` exists for a different reason: `/admin/modules` calls `requireSuperAdmin`, so the
Facility Admin's assignment picker had no endpoint it was permitted to call. The new one returns
**ACTIVE modules only**, matching what `assignTraining` will accept — a picker that offers a
choice the next request rejects is a worse failure than a shorter list.

#### What was genuinely dead

Four methods really did have no callers — `listFacilities`, `listUsers`, `listAssignments`,
`listProgress` — and went from the interface, the API client and the mock. The pattern behind
all four is the one §5.30 described from the other side: they are **raw lists**, and every real
screen wanted a composed row. They were designed before the screens existed.

Two more things went with them. `resetDemoData` moved to `mock/demo`, where the rest of the demo
tooling now lives after B7.4: a method that only one implementation can honestly answer does not
belong on an interface that is supposed to describe the product. And `inScope`, the mock's
tenant-scoping helper, became dead the moment the by-id reads did — its callers were exactly the
methods that had an id to check.

#### Verification, with the filter proved rather than assumed

Against real Postgres, as a Facility Admin: the sidebar names Harbor Light on every page, the
profile page renders in full, and the picker lists two modules.

Two is only meaningful if it is not simply *all* of them, so:

```
 DRAFT  | 1
 ACTIVE | 2
```

The seed has three modules and the picker showed two. The filter is doing something.

And the other branch, which a single-role pass would have missed: a Super Admin belongs to no
facility, `getMyFacility()` answers `null`, and the sidebar reads "Platform administration" —
null as a normal answer rather than an error, handled where it is displayed.

---

### 5.33 The dress rehearsal (B7.6, locally) 🛠 Built

B7.6 asks for the success test on staging, and staging does not exist yet. But "on staging" is
one clause of the requirement; the rest of it — the whole journey, against the real API and a
real database — needed nothing that was not already running.

Worth doing rather than waiting, for a specific reason: **the learner's half of the product had
never been run against the API.** B7.1 and B7.5 verified admin screens, because those were the
screens that broke. The player, the decision checkpoints and the knowledge check had unit tests
and a route-contract test, and no end-to-end exercise at all. After B7.5 turned up three live
methods that had been throwing for a whole phase, "the tests pass" had stopped feeling like
enough.

#### What the deploy config would have done

Before running anything, the staging compose was worth reading, because the test is supposed to
run *there*:

```yaml
args:
  NEXT_PUBLIC_DEMO_TOOLS: "false"
```

That is the whole list. **`NEXT_PUBLIC_DATA_SOURCE` was absent**, and it is a *build* argument —
baked into the browser bundle, not read at run time. A staging deploy would have produced the
mock build: every screen running on browser storage, with a Postgres container sitting idle
beside it and nothing in the logs to suggest anything was wrong. Setting it in `environment:`
later would do nothing whatsoever, which is the sort of thing that costs an afternoon.

Two more in the same file. `AUTH_MODE` still defaulted to `mock` behind the comment
`# becomes "api" at B7.1` — B7.1 was three commits ago, and the stale comment was the only
record that the switch was owed. And the header pointed at a `.env.example` that did not exist
in either directory.

**A deployment file is code that runs once, in the worst conditions, under time pressure.**
Reading it before the deploy rather than during one is the cheapest review there is.

#### Running the test

*A Facility Admin adds a learner → assigns a module → the learner accepts the invite, watches,
answers a timed decision point, passes the check → the Facility Admin sees the result.*

Every step against Postgres, in a browser:

| Step | What proved it |
|---|---|
| Add a learner | `POST /learners` → 200, and B6.2's invite email rendered in the log with a real token |
| Assign a module | `POST /facilities/fac-harbor/assignments` → 200, the table refetched once (B7.3) |
| Accept the invite | The token resolved to "Welcome, Robin Vance" — `checkAuthToken` against the real row |
| Watch | `GET /me/training/mod-intake/playback` → 200, the player showing `00:00 / 10:34` |
| Decision point | The video **paused at exactly 00:30**, the prompt appeared, the answer posted, the rationale came back |
| Second point | Paused at **01:35** — 95 seconds, which is what the row says |
| Knowledge check | `POST …/assessment/attempts` → 201, **"Passed — 80%, 4 of 5"** |
| The admin sees it | `Robin Vance │ De-escalation at Intake │ Completed │ 2/2 │ 80% · 1 attempt` |

The two pauses are the detail worth keeping. `timestamp_sec` is 30 and 95 in the database, and
the player stopped at 00:30 and 01:35. Nothing in a unit test can tell you that the number in a
row became a pause in a video at the right second.

Two things were worth deliberately arranging rather than just letting happen.

**The score was aimed at the boundary.** Four right out of five is exactly 80%, against a pass
mark of exactly 80% — so the run proves the comparison is `>=` and not `>`. A learner who scores
precisely the pass mark passes. Answering all five correctly would have told us nothing about
the one case anybody would argue about.

**The answer key was checked, not assumed.** Before answering, the assessment response was read
straight off the wire:

```json
{"id":"asm-intake-q1-opt-a","label":"Option A (correct in sample)"}
```

`id` and `label`, and no `isCorrect` anywhere in the payload — D6's rule holds against the real
API, not only against the mock. (The placeholder questions name their own answer in the option
*text*; that is seeded content, not a leak, and it is why this needed looking at rather than
assuming either way.)

#### The ten minutes that could not be skipped

Completion requires the video actually watched — `hasWatchedToEnd` compares the furthest point
reached against the duration, the server only ever increases that furthest point, and the player
refuses to seek past it. Three independent mechanisms, all pointing the same way.

Which means the rehearsal had to sit through the video in real time. That is not a flaw in the
test; **it is the rule working**, and it is the same rule that stops a learner from clicking to
the end and taking the quiz. A design that could be hurried through here could be hurried
through by anybody.

#### What is still blocked, and what no longer is

Mail is the one that matters. `logTransport` **refuses to run outside local**, on purpose:

> An invite link in a deployed log is a live credential, sitting somewhere that is read by more
> people and kept for longer than whoever wrote the line expected.

So on staging the invite step cannot run until a provider account and its DNS exist (Q11). The
rehearsal worked only because `APP_ENV=local` let the link reach a log. That refusal is correct
and should not be loosened to unblock a test — the compose now passes the mail variables
through, so when the account arrives only `.env` changes.

Video turned out *not* to be blocked, which was the opposite of what I expected. `toPlayableVideo`
only demands a signing key when a video has a Mux playback id; the seeded module carries a plain
HLS source, so playback works today and Q9 blocks the client's real content rather than the test.

What is left for B7.6 proper is the VPS: the staging stack has never been stood up. That is now
a deployment exercise rather than a debugging one, which is the point of having rehearsed.

---

## 6. Trade-offs we made (and the alternatives)

Every design choice has a cost. Interviewers want to hear that you **know the alternatives**.

| Choice | Alternative | Why we didn't pick the alternative (yet) |
|---|---|---|
| Modular monolith | Microservices | More services = more deploys, networking, monitoring. Overkill for ~5k users and a small team. *Revisit if* modules need to scale or deploy independently. |
| Shared DB + `facility_id` | Separate database per facility | Strongest isolation, but costly and painful to migrate/maintain. *Revisit if* a big enterprise client demands physical isolation. |
| Client-side checkpoint timing | Server-driven timing | Network delay would make the pause late/inaccurate. |
| External video provider | Self-hosted video | Building adaptive streaming + CDN ourselves is expensive and risky. |
| Store `learner_progress` | Compute it from responses/attempts each time | Storing is fast to read but can drift out of sync; computing is always correct but slower. We store it and update it in the same transaction. |
| Frontend-first | Backend-first | Client sees progress early; risk is the backend must match the mock interface — mitigated by defining types from the data model first. |

---

## 7. Interview kit

### 7.1 The 30-second pitch
> "I worked on Continuum-Standard, a multi-tenant training platform for behavioral-health facilities. Its core feature is interactive scenario video — the video pauses at configured timestamps, asks the learner a decision question, shows expert feedback, and continues. It has three roles — Super Admin, Facility Admin and Learner — with strict facility-level data isolation. The stack is Next.js, a modular REST API and PostgreSQL, with an external video streaming provider."

### 7.2 The 2-minute walkthrough (structure)
1. **Problem** — frontline staff need safe practice for high-risk conversations.
2. **Users & roles** — three roles, each facility is a tenant.
3. **HLD** — frontend, modular monolith API, Postgres, video provider, email.
4. **Hardest part** — the video checkpoint engine (state machine, persistence, no skipping).
5. **Key decision** — shared-DB multi-tenancy with server-side scoping, and why.
6. **Trade-off** — monolith vs microservices for this scale.
7. **What I'd do at 10× scale** — see 7.4.

### 7.3 Likely questions & model answers

**Q: How do you make sure one facility can't see another's data?**
A: Every facility-owned row has a `facility_id`, directly or through its parent. All queries go through a scoping helper that filters by the *logged-in user's* facility — never a value from the request. It's enforced on the server, and we return 404 for out-of-scope records so we don't leak their existence. We also test it by trying direct API calls across facilities.

**Q: Why a monolith and not microservices?**
A: Small team, tight timeline, ~5k users. Microservices add network calls, distributed failures, and deployment overhead with no benefit at this scale. We kept clear module boundaries so we could split later if needed.

**Q: How does the video pause exactly at the right moment?**
A: It's done in the browser, not the server, to avoid network delay. While playing, a `requestAnimationFrame` loop compares the current time with the next unanswered checkpoint every frame; when it's due, the player pauses and snaps to the exact timestamp. Because animation frames stop in background tabs, the video's `timeupdate` event runs the same check as a safety net. The rules themselves are a pure, unit-tested state machine, separate from the React component. Answers are saved before feedback is shown, so progress survives a refresh.

**Q: How did you test the video engine?**
A: The rules are pure functions, so they have unit tests (Vitest) for every transition and the seeking maths. Then I ran the scope document's §7.1 acceptance test in a real browser: pause landed at 30.000 s, play and seek were blocked during the question, a simulated network failure kept the answer and offered a retry, refresh resumed at the saved position, and both the native-HLS and hls.js code paths played.

**Q: What if the learner refreshes the page mid-video?**
A: We store `last_position_sec`, `furthest_sec`, and each checkpoint response. On reload we resume from the last position and skip answered checkpoints.

**Q: How would you stop learners skipping the questions?**
A: Track `furthest_sec`. If they seek beyond it, snap back. While a checkpoint is open, controls are locked.

**Q: How is the content managed without developers?**
A: It's data-driven — modules, timestamps, questions and rationales live in the database and are edited through a Super Admin content editor, with draft/active status so incomplete content can't be assigned.

**Q: How does login and password reset work?**
A: Email + password sign-in, plus emailed single-use links for invites and resets that expire after 60 minutes. The forgot-password page always gives the same answer so it can't be used to discover accounts, `next=` redirects are limited to in-app paths, and every request re-checks the account — so deactivating someone signs them out immediately. Routing uses one `canAccess(role, path)` function shared by the menu, the guard and the redirects. All of it is currently enforced in a mock; the real API must enforce it again server-side, with hashed passwords.

**Q: How do you stop learners cheating on the knowledge check?**
A: The browser never receives the answer key — the server strips `isCorrect` before sending questions, and a test checks the JSON. The browser sends only the chosen options and the server scores them. Correct answers are revealed only after a pass, the check unlocks only after the video is watched, and attempt limits and "no retakes after passing" are enforced on the server, not just hidden in the UI.

**Q: How did you design the data for the learner dashboard?**
A: One "view model" call, `listMyTraining()`, returns each assigned module with its status, progress, attempts and next step already worked out. That avoids the N+1 problem of fetching module, progress, attempts and answers separately for every card, and keeps the status rules in one place on the server (Backend-for-Frontend pattern).

**Q: How did you build the facility reports?**
A: Everything starts from one base query that turns each assignment into a row with status, progress, best score and attempts — computed with the same rules the learner sees. The dashboard summary, the assignments list and the progress report all derive from those rows, so their numbers always agree. Every admin endpoint first resolves the facility from the session, so a Facility Admin can only ever see their own facility, and a Super Admin must name one explicitly.

**Q: How do non-developers manage the training content?**
A: Content is data, not code. A Super Admin builds a module in an editor: details, the video link (its length is read automatically), decision points placed by scrubbing the preview, and a knowledge check. Modules start as drafts and can only be published once a checklist passes. After learners have answered, the server won't let anyone delete a decision point, question or option they used — it can be reworded but not removed — so learner records never point at missing content. That's referential integrity; in a database it's a foreign key, and a fuller system would add content versioning.

**Q: The designer gave you a finished static HTML site. How did you integrate it?**
A: I ported it with a script rather than rewriting it, so a new design version can be dropped in by re-running the script. The CSS is scoped under one wrapper class so it can't leak into the app, the markup is server-rendered for search engines, and the site's script is wrapped so it records every listener and timer it creates and removes them when the page is hidden — important because Next.js keeps visited pages alive. The demo form was connected to our data layer. I verified the result by comparing the computed styles of all 803 elements against the original.

**Q: What are the security considerations?**
A: Hashed passwords, HTTPS, server-side RBAC and tenant scoping, input validation, signed video URLs, and a strict no-patient-data policy.

### 7.4 "How would you scale this 10×?" (500 facilities, 50k users)
- Add a **read replica** for reports so heavy queries don't slow the app.
- Add **caching** (e.g. Redis) for module/catalogue data that rarely changes.
- Run **multiple API instances** behind a load balancer (the API should be stateless).
- Move emails and report generation to a **background job queue**.
- Add **indexes** on `facility_id`, `user_id`, `module_id`.
- Video already scales via the provider's CDN.
- Consider **Postgres row-level security** as a second layer of tenant isolation.

### 7.5 Self-test questions
1. Why is `facility_id` on `assignments` but not on `checkpoint_responses`? Is that safe?
2. Why return 404 instead of 403 for another facility's learner?
3. Which HLD decision would you revisit first at 500 facilities?
4. Store `learner_progress`, or compute it? What does each choice cost?
5. Draw the player state machine from memory.
6. What's the difference between authentication and authorization?

<details><summary>Answers (try first!)</summary>

1. `checkpoint_responses` belongs to a user, and the user belongs to a facility, so it's traceable through the parent. It's safe **only if** every query joins through the user and applies the facility scope.
2. 403 confirms the record exists; 404 reveals nothing.
3. Likely reporting performance (read replica/caching) and possibly stronger tenant isolation (row-level security).
4. Stored = fast reads, risk of drift. Computed = always correct, slower. Stored + updated in the same transaction is a common middle ground.
5. IDLE → PLAYING → CHECKPOINT → FEEDBACK → PLAYING … → ASSESSMENT → COMPLETE.
6. Authentication = *who are you?* (login). Authorization = *what are you allowed to do?* (roles, facility scope).
</details>

---

## 8. Glossary

| Term | Plain meaning |
|---|---|
| **HLD** | Big-picture design: components and how they connect |
| **LLD** | Detailed design: tables, APIs, classes, logic |
| **Monolith** | One deployable backend application |
| **Modular monolith** | One app, internally split into clear modules |
| **Microservices** | Many small apps, each deployed separately |
| **Multi-tenancy** | One system serving many separate customers (tenants) |
| **Tenant** | One customer's isolated space — here, a facility |
| **RBAC** | Role-Based Access Control — permissions come from your role |
| **Authentication** | Proving who you are (login) |
| **Authorization** | Deciding what you're allowed to do |
| **REST API** | A way for frontend and backend to talk over HTTP using URLs + verbs |
| **ER diagram** | Picture of database tables and their relationships |
| **Sequence diagram** | Picture of who calls whom, in order |
| **State machine** | A model where something is in one state at a time with defined transitions |
| **Signed URL** | A temporary link that expires, used to protect private files/videos |
| **CDN** | Network of servers that deliver files from near the user |
| **Adapter pattern** | Wrapping different implementations behind one interface |
| **NFR** | Non-functional requirement — how well, not what |
| **PHI** | Protected Health Information (patient data) — we never store it |
| **Read replica** | A copy of the database used only for reading |

---

## 9. Design Decision Journal (living record)

Each entry follows the **ADR** (Architecture Decision Record) format — a real industry practice worth mentioning in interviews.

| # | Date | Level | Decision | Why | Alternatives considered |
|---|---|---|---|---|---|
| 1 | 2026-11-19 | HLD | Build frontend first with a mock data layer | Client sees a working product early; video engine (biggest risk) proven first | Backend-first |
| 2 | 2026-11-19 | HLD | Next.js + TypeScript + Tailwind | Matches scope document; strong typing reduces bugs | Plain React + Vite |
| 3 | 2026-11-19 | HLD | Video via HTML5 + hls.js behind a provider adapter | Stays provider-agnostic until Mux/AWS is chosen | Commit to Mux Player now |
| 4 | 2026-11-19 | LLD | Per-role navigation from sitemap, not the shared wireframe nav | Wireframes showed admin menus to learners — conflicts with role rules | Follow wireframes literally |
| 5 | 2026-11-19 | LLD | Assign to multiple learners at once; no "Group" table | Scope mentions groups but data model has no Group entity | Add a Group entity |
| 6 | 2026-11-19 | LLD | No skipping ahead past `furthest_sec` | Learners must not bypass decision points | Free seeking |
| 7 | 2026-11-19 | LLD | Feedback: general and/or per-option rationale; grading only in quiz | Flexible for client content | Single rationale only |
| 8 | 2026-11-19 | LLD | New users get an invite link to set password | Avoids sending passwords by email | Temporary passwords |
| 9 | 2026-11-19 | LLD | Seed two facilities in mock data | Lets us demonstrate tenant isolation in the UI | One facility |
| 10 | 2026-11-19 | HLD | Frontend lives in `web/`; backend will get its own folder (e.g. `api/`) | Keeps the two deployable parts separate in one repo (a simple *monorepo*) | Frontend at repo root |
| 11 | 2026-11-19 | LLD | Mock enforces the same role + facility scoping as the real API, returning NOT_FOUND for out-of-scope records | UI is built against correct "no" behaviour from day one | Permissive mock |
| 12 | 2026-11-19 | LLD | Mock database = one versioned JSON blob in `localStorage`, with a Reset button | Survives refresh (needed for the §7.1 test); version number discards stale data when the seed shape changes | In-memory only (lost on refresh); IndexedDB (more complex) |
| 13 | 2026-11-19 | LLD | Login returns the same error for "unknown email" and "wrong password" | Prevents *user enumeration* — attackers can't discover which emails have accounts | Separate messages |
| 14 | 2026-11-19 | LLD | Added `Lead` and `ActivityEvent` types beyond the §8 model | Needed for demo-request capture (D9) and Super Admin activity (F5.8) | Leave out until backend |
| 15 | 2026-11-19 | LLD | Demo tools (quick sign-in, account switcher, reset) behind `NEXT_PUBLIC_DEMO_TOOLS` flag | Fast client demos, but can be switched off for any real deployment | Separate demo build |
| 16 | 2026-11-19 | LLD | Player rules as a pure reducer + helper functions, separate from the React component | Rules can be unit-tested and explained without a browser | Logic inside the component |
| 17 | 2026-11-19 | LLD | `requestAnimationFrame` for frame-accurate pausing, with `timeupdate` as a background-tab fallback | `timeupdate` alone is ~250 ms late; rAF alone stops in hidden tabs | `timeupdate` only |
| 18 | 2026-11-19 | LLD | Video adapter keeps "one source per element"; stale detaches are no-ops | React runs effects twice in development, and an old cleanup was wiping the new source | Ignore (works in production only) |
| 19 | 2026-11-19 | LLD | Checkpoint answers are idempotent — first answer per (learner, checkpoint) wins | Two tabs or a retried request can't create conflicting answers | Last answer wins |
| 20 | 2026-11-19 | LLD | Server only lets `furthestSec` increase | A buggy or tampered client can't "un-watch" or fake progress backwards | Trust the client value |
| 21 | 2026-11-19 | LLD | Answered decision points aren't asked again; seeking is free once the video is finished | Repeat visits shouldn't block review (D7 territory) | Re-ask every visit |
| 22 | 2026-11-19 | LLD | Watching the video doesn't complete the module — status stays In Progress until the knowledge check (F3) | Completion should mean video **and** assessment | Complete on video end |
| 23 | 2026-11-19 | LLD | On phones the question panel sits below the video instead of over it | A 16:9 video on a 375 px screen is ~200 px tall — too small for four options | Overlay everywhere |
| 24 | 2026-11-19 | LLD | Vitest for unit tests | Fast, TypeScript-native, no extra build config | Jest |
| 25 | 2026-11-19 | LLD | Role areas `/admin`, `/facility`, `/learn` + shared `/profile`; one `canAccess()` used by nav, guard and redirects | One rule in one place can't drift out of sync | Per-page role checks |
| 26 | 2026-11-19 | LLD | Client-side route guard (`AuthGate`) for now | Auth is mocked in the browser; real sessions will be checked on the server (cookies / proxy) | Server guard now (no server yet) |
| 27 | 2026-11-19 | LLD | Forgot password always shows the same message | Prevents user enumeration | "No account with that email" |
| 28 | 2026-11-19 | LLD | Single-use, expiring (60 min), random tokens for reset and invite links | Leaked/old links can't be reused | Long-lived links |
| 29 | 2026-11-19 | LLD | Setting a password from a link signs the user in | The emailed link already proves they own the address — one less step | Make them log in again |
| 30 | 2026-11-19 | LLD | `next=` accepts in-app paths only, and only if the role may open them | Blocks open-redirect phishing; avoids bouncing to a forbidden page | Trust `next` |
| 31 | 2026-11-19 | LLD | Account/facility status re-checked on every request and on data changes (incl. other tabs) | Deactivation takes effect immediately (F2.7) | Check only at login |
| 32 | 2026-11-19 | LLD | Profile: users edit name and job title; email changes go through admins | Email is the login identity and the facility's record | Self-service email change |
| 33 | 2026-11-19 | LLD | Per-user passwords in the mock + demo one-click sign-in that skips the password | Lets password changes be tested while keeping demos fast | One shared demo password |
| 34 | 2026-11-19 | LLD | `useResetOnHide` for one-off form state | Next.js 16 keeps hidden pages' state; "loading"/"sent" flags and typed passwords must not survive | Remount pages on every visit |
| 35 | 2026-11-19 | LLD | Next.js automatic "instant navigation" validation set to opt-in | Client-side guard means signed-in pages can't be prerendered; revisit with server auth | Leave warnings on every page |
| 36 | 2026-11-19 | LLD | `listMyTraining()` view-model endpoint (Backend-for-Frontend) | One request per page instead of N+1; status rules stay server-side | Many small calls from each card |
| 37 | 2026-11-19 | LLD | Knowledge check sent without `isCorrect`/feedback; scored server-side | The client can't read or fake answers | Score in the browser |
| 38 | 2026-11-19 | LLD | Correct answers revealed only after a pass (or when out of attempts) | Prevents passing by trial and error | Always show answers |
| 39 | 2026-11-19 | LLD | Check unlocks after the video; no retakes after passing | Order of learning matters; a pass is final (D7 read-only review) | Allow anytime / unlimited retakes |
| 40 | 2026-11-19 | LLD | `deriveStatus()` + `nextStep()` pure functions used by every learner screen | One rule, many screens — they can't disagree | Each page works it out itself |
| 41 | 2026-11-19 | LLD | Player saves go through a promise queue; "video finished" fires only after it's saved | Fixes a race that could lose the finish and lock the check | Skip a save if one is running |
| 42 | 2026-11-19 | LLD | "Start" goes to the intro page first; other steps jump straight to the player/check | Learners see objectives before starting; returning learners skip a click | Always go to intro |
| 43 | 2026-11-19 | LLD | Signed-in layout wrapped in `<Suspense>` | The guard reads the URL, which isn't known when prerendering dynamic routes | Make every route fully dynamic |
| 44 | 2026-11-19 | LLD | `resolveFacility()`: Facility Admin → own facility only; Super Admin → must name one | One tenant rule for every admin endpoint, reusable by F5 | Separate endpoints per role |
| 45 | 2026-11-19 | LLD | One `assignmentRows()` base query feeds summary, list and progress report | Consistent numbers everywhere | Separate queries per page |
| 46 | 2026-11-19 | LLD | Bulk assign is idempotent and returns created/skipped counts | Safe retries and double-clicks; clear feedback | Error on duplicates |
| 47 | 2026-11-19 | LLD | Only ACTIVE modules and non-deactivated, own-facility learners can be assigned | Scope doc §6.4 (no accidental draft assignment) + tenant rule | Trust the form |
| 48 | 2026-11-19 | LLD | Deactivate = soft delete (status), history kept, reactivation possible | Training records must not be lost | Hard delete |
| 49 | 2026-11-19 | LLD | Learner emails unique platform-wide; admins can change them; an invited learner's email change re-sends the invite | Email is the sign-in identity | Per-facility uniqueness |
| 50 | 2026-11-19 | LLD | Invite links last 7 days (resets: 60 min) and resending replaces the old link | Invites may sit in an inbox for days; resets are more sensitive | Same expiry for both |
| 51 | 2026-11-19 | LLD | "Needs attention" list: invite pending, locked out, failed check | Makes the dashboard actionable | Numbers only |
| 52 | 2026-11-19 | LLD | No "unassign" in Phase 1 | Not in the scope document; removing records needs rules about progress already made | Allow unassign |
| 53 | 2026-11-19 | LLD | Module lifecycle DRAFT → ACTIVE → DISABLED; back to DRAFT only if never assigned | Drafts can't be assigned by accident; disabling never takes training away from learners | Delete modules |
| 54 | 2026-11-19 | LLD | Publishing gated by `publishProblems()` | A learner can never open a half-built module | Trust the editor |
| 55 | 2026-11-19 | LLD | Items learners have answered can be reworded but not deleted | Referential integrity — learner records must not point at missing content | Allow deletes (orphaned answers) / full versioning (bigger build) |
| 56 | 2026-11-19 | LLD | Validation rules in `lib/content.ts`, shared by editor and server | Instant feedback, single source of truth | Duplicate rules in UI and API |
| 57 | 2026-11-19 | LLD | Video length read from the stream, not typed | Avoids wrong durations; decision points validated against the real length | Manual duration field |
| 58 | 2026-11-19 | LLD | Media links must be `https://` or a site path | Prevents storing `javascript:`/`data:` URLs | Accept any string |
| 59 | 2026-11-19 | LLD | Editor tabs stay mounted (hidden) | Switching tabs never loses unsaved edits | Unmount on tab change |
| 60 | 2026-11-19 | LLD | Thumbnails: pick a bundled image or paste a link (no uploads) | No file storage in Phase 1; uploads belong with the real backend | Build an upload flow now |
| 61 | 2026-11-19 | LLD | "Reset access" for a Facility Admin emails a reset link; the current password keeps working until used | Admin never sees or sets someone else's password | Admin sets a temporary password |
| 62 | 2026-11-19 | LLD | Facility deactivation is a switch, not a delete; it signs out everyone at that facility | Contracts pause and resume; records must survive | Delete facility |
| 63 | 2026-11-23 | HLD | The client's static site becomes the app's public pages (one domain, one deploy) | Demo requests reach the app; one thing to host and secure | Separate static site + later API hookup |
| 64 | 2026-11-23 | LLD | Port with a re-runnable script instead of rewriting in React | Keeps the designer's work exact; new versions are a re-run, not a rewrite | Hand-convert ~2,400 lines to JSX |
| 65 | 2026-11-23 | LLD | Site CSS scoped under `.cs-site`; keyframes prefixed | Neither the site nor the app can restyle the other | Load the CSS globally |
| 66 | 2026-11-23 | LLD | Site script wrapped to record listeners/timers and clean them up; markup reset on return | Next.js keeps pages alive; without cleanup, listeners and timers pile up | Run the script once and hope |
| 67 | 2026-11-23 | LLD | Public `submitDemoRequest` re-validates, caps lengths, de-duplicates within a minute | Anyone can call a public endpoint directly | Trust the form's checks |
| 68 | 2026-11-23 | LLD | Placeholder privacy/terms pages that say they're placeholders | Legal text is client-supplied (scope doc §1.2); invented policy text is a risk | Generic template text |
| 69 | 2026-11-23 | HLD | App adopts the site's brand; fonts self-hosted via `next/font` | One consistent product; no runtime requests to Google | Keep the placeholder palette |
| 70 | 2026-11-23 | LLD | Demo toolbar hidden on marketing pages | The public site should look like the real thing | Show it everywhere |
| 71 | 2026-11-24 | LLD | Copyright year read in the browser after hydration | Next.js 16 refuses `new Date()` during prerender (the value would be frozen at build time) | Hard-code the year |
| 72 | 2026-11-24 | HLD | Public site split into pages following the sitemap, for client review | A real multi-page site is easier to review and matches §11 | Keep the one-page site |
| 73 | 2026-11-24 | LLD | Pages composed from the original sections (`pages.ts`), not rewritten | Regrouping is a one-line change; the designer's copy stays exact | Hand-build each page |
| 74 | 2026-11-24 | LLD | `/contact` shows the form inline; other pages keep the popup | A contact page should work without JavaScript popups; the popup stays handy elsewhere | Popup everywhere |
| 75 | 2026-11-24 | LLD | Port script syntax-checks its generated script (`node --check`) and refuses to finish if it's broken | A broken generated file once reached the dev server | Rely on noticing errors in the browser |
| 76 | 2026-11-24 | LLD | Inner pages: screen-reader-only `<h1>` + the designer's visible `<h2>` | Correct heading order without touching tag-based CSS | Promote h2→h1 (left h3s skipping a level) |
| 77 | 2026-11-24 | LLD | `robots.txt` blocks everything until `SITE_ALLOW_INDEXING=true`; the app and auth pages are always disallowed; `sitemap.xml` lists only public pages | A demo on mock data shouldn't be indexed; launch is one setting | No robots file (search engines index the demo) |
| 78 | 2026-11-24 | LLD | Favicon generated from the site's own mark (`app/icon.svg`) | One brand everywhere, kept in sync by the port script | Keep Next's default icon |
| 79 | 2026-11-24 | LLD | Legal pages rendered inside the site's header/footer | Consistent site; the old separate layout looked like a different product | Separate simple layout |
| 80 | 2026-11-24 | LLD | Errors carry a code (`NETWORK`, `NOT_FOUND`, …) and the UI reacts to the code | Retry only where it can help; only `UNAUTHENTICATED` signs out | Match on message text; one generic error |
| 81 | 2026-11-24 | LLD | Session re-check signs out only on `UNAUTHENTICATED`, not on any error | A wifi blip shouldn't log people out | Sign out on every failure ("fail safe") |
| 82 | 2026-11-24 | LLD | `useQuery` exposes `refetch`; `LoadError` shows **Try again** | Users recover without reloading the page | Ask users to refresh |
| 83 | 2026-11-24 | HLD | Layered error boundaries: global, public, in-app; real 404 page | A crash in one page keeps the app shell usable | One global error page |
| 84 | 2026-11-24 | LLD | Account menu is a disclosure, not an ARIA `menu`; Escape returns focus | Don't promise keyboard behaviour we don't implement | `role="menu"` without arrow-key support |
| 85 | 2026-11-24 | LLD | Captions via a WebVTT file on `ScenarioVideo.captionsUrl`; CC toggle in the player | Standard format every browser and video host supports | Burned-in captions (can't turn off, not searchable) |
| 86 | 2026-11-24 | HLD | Backend handover doc: method → endpoint table, server-rule checklist, limitations | The interface is the contract; make the backend's first step obvious | Let the backend team read the mock code |
| 87 | 2026-11-24 | HLD | API inside the Next.js app as a modular monolith, with a framework-free service layer | One deploy for a small team; can be split out later | Separate API service; microservices |
| 88 | 2026-11-24 | LLD | Database sessions in an `httpOnly` cookie, not JWTs | Deactivation must sign a user out instantly | JWT access + refresh tokens |
| 89 | 2026-11-24 | LLD | Tenant isolation in two layers: scoped repositories + Postgres row-level security | Defence in depth for the worst failure (data leak between facilities) | App-layer checks only |
| 90 | 2026-11-24 | LLD | One contract test suite run against both the mock and the real API | Proves the switch is safe; reuses 74 existing tests | New API tests from scratch |
| 91 | 2026-11-24 | HLD | PostgreSQL + Drizzle ORM with migrations in git | Relational data with strict integrity; typed queries close to SQL; no manual production changes | MongoDB; Prisma |
| 92 ⟶ superseded by #123 | 2026-11-24 | HLD | Managed hosting: Vercel (app) + Neon/Supabase (Postgres); separate dev / staging / production | Fast setup, SSL included, preview links for client review | AWS ECS + RDS (more control, more work) |
| 93 | 2026-11-24 | HLD | Mux for video (HLS, signed playback, captions); S3-compatible storage for files | The player already speaks HLS; signed URLs limit viewing to assigned learners | AWS MediaConvert + CloudFront |
| 94 | 2026-11-24 | LLD | Zod schemas validate every API input, shared with the forms | One source of truth for input rules | Hand-written checks per endpoint |
| 95 | 2026-11-24 | LLD | Rate limits + Turnstile on public and login endpoints; Sentry, uptime checks and a tested backup restore | Public endpoints are the attack surface; a backup you've never restored isn't a backup | Rely on hosting defaults |
| 96 | 2026-11-24 | HLD | Website CMS left open until the client reviews the site | Don't build a CMS before knowing what the client edits | Pick a headless CMS now |
| 97 | 2026-11-30 | HLD | Client preview of the mock build runs as **one Docker container on the existing Hostinger VPS**, routed by the Traefik reverse proxy already there (labels for the domain, HTTPS and a password prompt). Production hosting stays BD6 | No new hosting account; the mock app needs no database, so a single container is enough; Traefik labels mean no shared config is edited and removal is one command | Vercel preview with password protection; Nginx + PM2 directly on the host |
| 98 | 2026-12-16 | LLD | Server-only code sealed off by **two** guards: `import "server-only"` in every module of `web/src/server/`, plus an ESLint rule banning `@/server/*` imports from `src/components/**` and `src/lib/**` | The build-time guard is the real guarantee but reports late; the lint rule reports as you type. One is safe, the other is fast | Rely on convention and code review; lint rule only |
| 99 | 2026-12-16 | LLD | Environment variables validated by Zod schemas, **split by concern** (app settings vs database) and parsed **lazily** | One all-or-nothing schema would fail a build of purely public pages for want of a database URL; lazy parsing keeps an unused import free | One schema validated eagerly at import; read `process.env` directly at each use |
| 100 | 2026-12-16 | LLD | Added our own `APP_ENV` (`local` / `preview` / `staging` / `production`) alongside `NODE_ENV` | `NODE_ENV` is `production` for preview, staging *and* production, so it cannot say which deployment this is — the classic cause of a staging site getting indexed | Infer the environment from the hostname; use `VERCEL_ENV` (ties us to one host) |
| 101 | 2026-12-16 | LLD | Local Postgres pinned to **17**, the same major version the deployed stacks run, in Docker with a named volume | Version drift between a developer's machine and production is a standing source of "works on my machine" | Whatever `postgres:latest` gives; install Postgres natively on Windows |
| 102 | 2026-12-16 | LLD | The local database creates a **second, non-superuser role** (`continuum_app`) for the app to connect as; migrations run as the owner | Postgres lets superusers and a table's owner bypass row-level security. Developing as the owner would make every isolation policy *appear* to work locally while protecting nothing | One role everywhere (simpler, and silently wrong) |
| 103 ⟶ carried into #123 | 2026-12-16 | HLD | Two **separate Neon projects** for staging and production, not two branches of one project | Branches share an access and billing boundary; a mistaken branch reset would be one click from production data | One project, two branches (cheaper, less isolated) |
| 104 | 2026-12-16 | LLD | The site's own origin comes from `SITE_BASE_URL` and is given to Next.js once as `metadataBase`; page metadata holds only relative paths | Canonical URLs, `og:url` and sitemap entries then derive from one value, and launch (B9.5) becomes a configuration change rather than a code change | Keep the origin as a constant in the source and edit it at launch |
| 105 | 2026-12-16 | LLD | Primary keys are **`text`**, not `uuid`; the Postgres seed reuses the mock's ids (`fac-harbor`, `mod-intake`) | The 74 tests written against the mock hardcode those ids in 46 places; reusing them lets those tests become the contract suite for the real API (BD12) without a rewrite, and makes `psql` output readable. Runtime ids are a prefix + 128 random bits | `uuid` with `gen_random_uuid()` — conventional and smaller, but costs rewriting the tests to look records up by email or title |
| 106 | 2026-12-16 | LLD | Checkpoint options, assessment questions, answer options and attempt answers are **tables**, not JSON columns, even though the frontend types nest them | A learner's answer must point at a specific option with a foreign key. That is what turns "content a learner has answered cannot be deleted" into a rule the database enforces, instead of a check the application hopes to remember | `jsonb` columns mirroring the TypeScript shape (fewer joins, no integrity) |
| 107 | 2026-12-16 | LLD | Facility-owned tables carry a **denormalised `facility_id`**, kept honest by a composite foreign key `(user_id, facility_id) → users(id, facility_id)` | A row-level-security policy has to judge every row; joining to `users` each time is slow and awkward inside a policy. The composite FK means Postgres itself refuses a row whose facility disagrees with its user's — the speed of denormalisation with the guarantee of normalisation | Derive the facility through a join in every policy; trust the application to write the right value |
| 108 | 2026-12-16 | LLD | The request's identity reaches the database through `SET LOCAL app.user_id / app.role / app.facility_id`, read by `app.*` helper functions in the policies | One pooled connection serves many requests, so the caller cannot be the database user. `SET LOCAL` is scoped to the transaction, so nothing leaks into the next request that borrows the connection | A connection per user (exhausts the pool); pass the facility as a parameter to every query and trust it |
| 109 | 2026-12-16 | LLD | RLS **fails closed**: with no context set, `current_setting(..., true)` is NULL and every policy denies, so a query returns no rows | Forgetting to set the request context then shows up as an empty screen — a visible bug — instead of a silent cross-tenant data leak, which is the worst failure this product has | Default to permissive when no context is set (convenient, catastrophic) |
| 110 | 2026-12-16 | LLD | Two database connections: the app uses a **non-superuser** role, migrations and the seed use the **owner** | Postgres exempts a table's owner from its own policies. One connection for both would mean either the app bypasses RLS, or the seed cannot write across facilities. Splitting them makes the policies real in development, not just in production | A single `DATABASE_URL` as owner (every isolation policy would appear to pass locally and protect nothing) |
| 123 | 2026-12-16 | HLD | **Hosting moved from Vercel + Neon to the Hostinger VPS**, database included: app and Postgres as Docker containers behind the Traefik already running there | The team operates that box daily and the pattern is proven on this app by the client preview. A long-running Node process also suits a database-backed app better than serverless — the `pg` pool just works, with none of the connection-pooling workarounds Neon exists to solve. One bill, no egress, no vendor lock-in, and the data stays under the team's control. Decision #103's reasoning carries over: **two separate stacks with their own Postgres containers and volumes**, not two databases in one server | Vercel + Neon (managed backups and per-PR preview deploys, at the cost of a second vendor); AWS ECS / RDS |
| 124 | 2026-12-16 | HLD | Self-hosting the database makes **backups a blocking task**, not a launch-day one: B9.2 must be done before any real client data lands | This is the honest price of #123. A managed database makes point-in-time restore a settings page; self-hosted, it is a dump job, an **off-box** copy, a retention policy and a restore somebody has actually rehearsed. The decision was taken knowingly, so the condition is recorded with it rather than discovered later | Treat backups as a launch checklist item (how data gets lost) |
| 125 | 2026-12-16 | LLD | The database container publishes **no port**; the app reaches it over the Docker network by service name | On a shared box the difference between "bound to localhost" and "bound to 0.0.0.0" is the difference between private and public. This VPS has had an exposed Redis port before, so it is verified rather than assumed. It also means no TLS is needed on that hop, because it never leaves the host | Publish 5432 and firewall it (one misconfigured rule from exposure) |
| 112 | 2026-12-16 | LLD | Passwords are hashed with **argon2id** (m=19456, t=2, p=1), sessions and links with **SHA-256** | Different jobs. A password is short, human-chosen and guessable, so hashing must be deliberately slow — about 40 ms, which makes a guessing attack hopeless. A token is 256 bits of randomness with nothing to guess, and it is looked up on every single request, so it must be fast | One algorithm for both (either logins crawl, or passwords are cheap to crack) |
| 113 | 2026-12-16 | HLD | Sessions are **opaque tokens in a database table**, not JWTs | "Deactivate this learner and they lose access immediately" is a product requirement, and a JWT is valid until it expires because nothing checks it again. A row can be deleted. The cost is a database read per request, which is the same read already needed to know who is asking | Stateless JWTs (faster, but revocation needs a blocklist — a session table wearing a disguise) |
| 114 | 2026-12-16 | LLD | The browser holds the token; the database stores only its **SHA-256 hash** | A stolen database backup then contains nothing that can be presented as a credential. The same reasoning as passwords, applied to the thing that stands in for a password | Store tokens as they are (a leaked backup is a leaked set of live sessions) |
| 115 | 2026-12-16 | LLD | **Every** sign-in failure returns one message, and unknown emails pay the cost of a real hash verification | Five distinguishable failures would let anyone test which addresses have accounts here. For a behavioural-health employer, "does this person work there" is itself sensitive. The message closes the obvious leak; the levelled timing closes the subtle one | Specific messages like "no account with that email" (kinder to the honest user, an enumeration oracle for everyone else) |
| 116 | 2026-12-16 | LLD | The timing defence verifies against a **well-formed** argon2id hash with the same parameters | argon2 parses the parameters and salt, does the work, then compares — so a correctly shaped hash costs full price whether or not it came from a real password (19.7 ms either way, measured). A **malformed** string is rejected before any work and returns in 0.0 ms, which would reopen the gap. The shape is what matters; using a hash of a throwaway password is just the easiest way to guarantee it | A junk placeholder such as `"dummy"` (returns instantly, leaks exactly what this hides) |
| 117 | 2026-12-16 | LLD | A link is spent with `UPDATE … WHERE used_at IS NULL` **in the same transaction** as the password change | That one clause is what makes it single-use when two requests arrive together: both try to claim the row, exactly one succeeds. Reading first and updating after would let both through | Check-then-update (a race that lets one link be used twice) |
| 118 | 2026-12-16 | LLD | During an invite or reset the request context is set to **that user's own id**, so the ordinary "you may update your own row" policy applies | The auth context widens only the SELECT policies, so the password UPDATE silently affected zero rows. Rather than widen a write policy for everyone, the person who just proved they hold the link is treated as the caller — and the claim and the password change stay in one transaction | Add `auth_context` to the users UPDATE policy (widens writes for a context meant only for reading) |
| 119 | 2026-12-16 | LLD | Rate limiting counts **one row per attempt over a sliding window**, in Postgres, with hashed buckets | A per-key counter is cheaper but lets a burst either side of a window boundary through at twice the limit. Login volume is tiny, so honest counting costs nothing. Postgres because it is already here, survives restarts, and is shared across serverless instances, which an in-process `Map` is not. Hashing the bucket keeps the table from becoming a log of who tried to sign in from where | Fixed-window counters (a known hole); an in-memory map (does not survive a restart or a second instance); Redis (another service to run) |
| 120 | 2026-12-16 | HLD | CSRF is handled by **`SameSite=lax` plus an Origin check**, with no token in any form | SameSite is the real defence: a cross-site POST does not carry the cookie, so the request arrives unauthenticated and fails on its own. The Origin check is cheap defence in depth. A token pair would add a round trip and a moving part for no gain — provided no GET endpoint ever changes anything, which is now a rule | Double-submit CSRF tokens (standard, but here it is ceremony around a defence that already works) |
| 121 | 2026-12-16 | HLD | The proxy performs an **optimistic** check only; the authoritative one lives in the route handlers | Next's own docs say Proxy "should not be used as a full session management or authorization solution": it runs before every matched request and cannot query the database. "No cookie at all" is certainly signed out and can be redirected cheaply; everything else must be decided where the data is | Full authorization in the proxy (either slow, or a check that trusts an unverified cookie) |
| 122 | 2026-12-16 | HLD | Route protection is **behind `AUTH_MODE`, defaulting to `mock`** | The screens still read from the browser's localStorage, where the server cannot see a session. Switching enforcement on now would redirect every visitor of the mock build to the login page — including the client, mid-review. The flag makes the cutover a deliberate step in B7.1 instead of a surprise | Enforce immediately (breaks the preview awaiting sign-off); leave the proxy unwritten until B7 (the design decision gets made under time pressure later) |
| 111 | 2026-12-16 | LLD | Row-level security lives in a **hand-written migration**, not in the Drizzle schema | drizzle-kit does not model policies or grants, so keeping them in SQL means it will neither drop nor recreate them. The trade-off is explicit: `ALTER DEFAULT PRIVILEGES` grants a future table row access automatically, but a new facility-owned table gets **no policy** until someone writes one | Declare policies with `pgPolicy` in TypeScript (drift between what Drizzle thinks exists and what does) |
| 126 | 2026-12-17 | LLD | **One transaction per operation**, opened by the service; repositories take a `tx` rather than opening their own | Adding a learner writes the account, its invite link and the audit line. An audit line written in its own transaction can describe something that was rolled back. It also removes a real hazard: a second `db.transaction` takes a *different* pooled connection, which cannot see the first one's uncommitted account and would block on the foreign key until something timed out | Each repository opens its own transaction (what B2's auth repository does, which is right there because sign-in has nothing to join) |
| 127 | 2026-12-17 | HLD | **404, not 403, for another facility's data; 403 only for a role that cannot perform the operation at all** | A 403 confirms the record exists, which turns the API into a directory of facilities and people. A role refusal says nothing the caller did not already know about themselves, so it can be honest | 403 everywhere (leaks existence); 404 everywhere (hides genuine permission errors from a developer, and from the UI, which would show "not found" for "not allowed") |
| 128 | 2026-12-17 | LLD | When the database refuses something legitimate, **widen the policy narrowly**; do not borrow the authentication context | B1.3 reserved `auth_context` for code running before a session exists and promised `grep auth_context` would list every use. Routing an administrator's write through it would make that promise false, and splitting the write into two transactions would let a crash leave a learner with no invite, or signed in after being deactivated | Second transaction in the auth context; a `SECURITY DEFINER` function (hides the rule from the policy, where a reader looks for it) |
| 129 | 2026-12-17 | LLD | A **uniqueness rule wider than the caller's visibility** is enforced by the constraint, not by a lookup | A Facility Admin cannot see an account in another facility, so "is this email free?" is answered — truthfully from where they stand — yes. Only the platform-wide unique index sees everything. So the insert is attempted and its violation translated; the friendly pre-check stays as an optimisation, not as the guarantee | Query first and trust it (wrong across tenants); widen the read policy so the check can see every account (leaks who exists elsewhere) |
| 130 | 2026-12-17 | LLD | Activity messages are **composed at write time and stored as text** | The feed must stay readable after the people and facilities it mentions are renamed or gone — which is also why both foreign keys are ON DELETE SET NULL. Rendering from ids later would quietly rewrite history | Store ids and render on read (yesterday's events change when someone is renamed) |
| 131 | 2026-12-17 | LLD | Reactivating an account with **no password returns it to INVITED**, not ACTIVE | An ACTIVE account with no password hash can never sign in. It would look like a fault to the administrator and to the person, rather than an invitation nobody has accepted | Always ACTIVE (a broken-looking account); refuse reactivation until they accept (an admin cannot undo their own mistake) |
| 132 | 2026-12-17 | LLD | The **content tables get row-level security after all** — reads open, writes Super Admin only | B1.3 left them open because content belongs to no facility, which answered the tenancy question. It did not answer the blast-radius one: content is the only data every facility shares, so one forgotten role check in one handler would let a single tenant rewrite every facility's training material. Reads must stay open — learners play modules, admins read titles — and *which* module a learner may see is an assignment question, which has no row-level answer when the honest one is "it is everybody's" | Leave content to the application layer (one lock where everything else has two); restrict reads by assignment in a policy (breaks every admin screen, and says nothing true about platform-wide data) |
| 133 | 2026-12-17 | LLD | **Request schemas check shape; `lib/content.ts` owns the limits and their wording** | A bound in a schema is the rule written twice, and validation runs first, so the schema's wording wins. `passPercent: min(1).max(100)` answered a pass mark of 0 with "Too small: expected number to be >=1" while the editor had been saying "Pass mark must be a whole number from 1 to 100." The schema's numbers are now loose enough never to answer first | Duplicate the bounds and keep the messages in step by hand (they drift silently); drop the schema bounds entirely (a megabyte of text reaches the database) |
| 134 | 2026-12-17 | LLD | Answered content is protected **twice**: the service names the item, `ON DELETE RESTRICT` guarantees it | Neither layer can do the job alone. The pre-check cannot close the race between checking and deleting; the constraint cannot explain itself, arriving as error 23503. Same arrangement as B3's duplicate email, so the error-reading helper is now shared and tested for both codes | Pre-check only (a race leaves a 500 and an orphaned answer); constraint only (the author is told nothing useful) |
| 135 | 2026-12-17 | LLD | `assignTraining` is **idempotent through the unique constraint**, not through its own lookup | Two admins assigning the same module at the same moment both pass a pre-check; only `onConflictDoNothing` decides. The count returned is therefore what was actually created, and a pair lost to the race reads as "skipped" — which, from the admin's point of view, is exactly what happened | Pre-check and insert (double-assigns under concurrency); let the constraint raise and translate (an error for something that is not a problem) |
| 136 | 2026-12-17 | LLD | An assignment carries the **learner's** facility, never the caller's | A Super Admin may assign across facilities, so the caller's facility is sometimes none and sometimes the wrong one. The composite foreign key `(user_id, facility_id) → users(id, facility_id)` would refuse any other answer anyway, which is the point of having it | Use the caller's facility (wrong for a Super Admin); derive it in a trigger (hides a simple fact in a hard-to-find place) |
| 137 | 2026-12-17 | HLD | One `POST /admin/modules/:id/status` for all three states, not `/publish` and `/disable` | The rules are about the *transition*, and they are not symmetrical — publishing demands a complete module, returning to draft is refused once anyone has been assigned it, disabling is always allowed. Three endpoints would scatter one decision table across three files | A verb endpoint each (duplicated guards); PATCH on the module itself (status would travel with unrelated edits) |
| 138 | 2026-12-17 | HLD | The playback bundle **omits all feedback**; rationales arrive with the answer | The mock sends them up front and lets the screen hide them, which publishes every rationale to the browser before a learner has decided anything. A field in a response has been given away whether or not the UI draws it. Implemented by naming columns in the SELECT, with tests that read that query's source, since no run against sample data would notice the columns coming back | Send everything and hide it in the UI (the mock's approach — feedback is in the network tab); a separate "reveal" endpoint per checkpoint (an extra round trip at the exact moment the learner is waiting) |
| 139 | 2026-12-17 | LLD | "First answer wins" is enforced by `ON CONFLICT DO NOTHING` on `(user_id, checkpoint_id)`, and the insert is written to **accept losing** | Two tabs both pass any pre-check the application could make. With only a pre-check the second insert raises and the learner is shown an error for something that is not a problem; letting the constraint decide means the loser simply reads the winning answer and returns it with `alreadyAnswered: true`. Verified with four simultaneous requests | Pre-check then insert (an error under concurrency); catch the unique violation and re-read (works, but makes the normal path go through an exception) |
| 140 | 2026-12-17 | HLD | Playback answers **404 to an administrator**, not 403 — the deliberate exception to №127 | The question is what the refusal reveals. A 403 on the content list tells an admin nothing they did not know about their own role; a 403 on playback of a *named* module would confirm that module exists, and the id is in the URL. Here the safe answer and the true one agree: there is no playback of it for this caller | 403 for consistency with №127 (turns the player URL into a way to enumerate content); 403 for admins and 404 for learners (two rules for one endpoint, and the difference itself is informative) |
| 141 | 2026-12-17 | LLD | A learner with no progress row gets a **synthesised** NOT_STARTED; opening the player writes nothing | A GET that writes is a GET that cannot be retried, cached or safely prefetched, and "has this learner started?" should mean they pressed play, not that a page loaded. The row appears on the first real progress save (B4.5) | Create the row on first playback (a read with a side effect, and every assigned learner counts as started); return no progress and let the client default (every client then reimplements the same shape) |
| 142 | 2026-12-17 | LLD | When position and furthest-point disagree, **raise the furthest point** rather than lowering the position | The database requires `last_position <= furthest`; it does not say which number to move. Lowering the position silently rewinds the learner's resume point by minutes, while raising the furthest point states something already true — they were at that moment of the video | Clamp the position down (loses their place); reject the request (an ordinary rounding difference becomes an error on an endpoint called every few seconds) |
| 143 | 2026-12-17 | HLD | `videoCompleted` is accepted only within the last 2% or ten seconds of the video, whichever is more generous, and a premature claim is **ignored rather than rejected** | The flag arrives in a request body, so it is a claim: anyone can post it ten seconds in. It cannot demand the exact last second either — `ended` can fire early, HLS rounds, and the duration is a whole number against the browser's float. Two bounds because the right tolerance for a ten-minute scenario is proportional and for a one-minute clip is absolute. Ignoring rather than refusing keeps an honest early `ended` from becoming an error | Trust the flag (the mock — completion becomes self-service); demand the exact end (honest players get stuck one second short); 422 on a premature claim (noisy, and the client cannot do anything about it) |
| 144 | 2026-12-17 | LLD | `completedAt` is kept from the **first** completion; rewatching does not refresh it, and never un-completes a module | A date in a report should say when the learner finished, not when they last opened it. The database makes COMPLETED and `completedAt` the same state, so this is also what keeps the pair honest | Refresh on every save while complete (the report drifts); clear it on rewatch (a finished module becomes unfinished because somebody looked at it again) |
| 145 | 2026-12-17 | LLD | MODULE_STARTED and MODULE_COMPLETED are written **on the transition only**, inside the save's own transaction | The endpoint is called every few seconds; an event per save would bury the feed. Writing them in the same transaction is what stops a feed that claims a completion the data does not record. Also fixes the mock, which logged completion only when a knowledge check was passed, so modules without one finished in silence | Log every save and filter when reading (the feed becomes a log); log afterwards in its own transaction (an event can outlive a rolled-back save) |
| 146 | 2026-12-17 | HLD | The learner's view of a knowledge check is a **separate query** that does not select `isCorrect` or `feedback`, guarded by a test that reads the query's own source | The editor and the scorer legitimately need the key, so it cannot simply be unreadable. Two queries over one table is the smallest arrangement where the learner-facing one can be inspected and pinned. Pinning it by source text is crude but catches the actual failure — somebody adding a column to an existing projection | One query plus a strip-the-fields step (the key is fetched and one forgotten response leaks it); column-level RLS for learners (defeated by the scorer needing the key in the same transaction); trusting review (this is the one query where review is the only barrier) |
| 147 | 2026-12-17 | LLD | The attempt body has no score or pass field, and an answer must be one of **its own question's** options | A score computed on the learner's machine is a claim. Omitting the field is better than validating it, because there is then nothing to argue about. The per-question check matters because a foreign key proves the option row exists, not that it belongs to the question it was submitted for | Accept and verify a client score (invites the argument); trust the foreign key alone (an attempt graded against another question's options) |
| 148 | 2026-12-17 | LLD | The attempt limit is enforced by taking the learner's progress row `FOR UPDATE` for the transaction | Attempts accumulate by design, so no unique constraint can count them; two tabs would each see one attempt left. The progress row works as a per-learner, per-module mutex because reaching the knowledge check requires finishing the video, which writes it | A unique index (nothing to make unique); counting without a lock (the race is the whole problem); serialisable isolation (a retry loop on every submission for one rule); an advisory lock (the same effect, with a key to invent and no row to point at) |
| 149 | 2026-12-17 | HLD | Correct answers and explanations are released only on a pass or when no attempt remains — but which *questions* were wrong is reported either way | Feedback is useless after the fact and dangerous before it. Revealing the key when no retry remains costs nothing and is where the learning happens. The per-question flag is part of the frontend's results screen; with unlimited retries it also makes passing an exercise in elimination, which is a product decision rather than a bug — ROADMAP Q8 | Reveal everything on every attempt (a two-attempt pass for anyone); reveal nothing until a pass (a learner who runs out never finds out what was right); silently drop the per-question flag (breaks the agreed results screen) |
| 150 | 2026-12-17 | HLD | The admin's learner report is built by the **same function** as the learner's own view, and the facility summary counts from the **same rows** as its assignments table | Two numbers that must agree should come from one list. The failure mode of duplicating them is a report that contradicts the learner's screen, with no single wrong value to find — only two paths that drifted | Separate optimised queries per screen (faster, and they diverge the first time a rule changes); a materialised summary table (a cache to invalidate, for a page nobody loads often) |
| 151 | 2026-12-17 | LLD | A rationale is released per decision point, only when that decision has been **answered**, and the condition is a SQL `CASE` over the left-joined response | One result set must both reveal and withhold, so columns cannot decide it. Putting the condition in SQL means an unearned rationale is never read from the table, rather than fetched and dropped by a `map` an edit could remove silently. "Answered" rather than "module finished", because a rewatch can still answer an untouched decision for the first time | Strip after fetching (one deleted line leaks everything, and no test fails); release on completion (a rewatch would walk into spoiled decisions); never release (the review screen loses its point) |
| 152 | 2026-12-17 | HLD | 404 for a request that **names** a record the caller may not see; 403 for a collection | The 404-not-403 rule exists to stop the API confirming which records exist. A collection names nothing, so there is nothing to confirm, and answering 404 would tell a Facility Admin their own training list does not exist | 404 everywhere (simpler to state, and it lies); 403 everywhere (turns every named module into an existence oracle) |
| 153 | 2026-12-17 | LLD | Progress status is **recomputed on every read** rather than trusted from `learner_progress.status` | The stored value is the player's account of things; it does not know that a knowledge check was passed, or that a module's questions were removed since. Deriving it with the shared function is what makes the learner's card and the admin's table agree by construction | Trust the stored column (two screens disagree the moment anything else changes a module); recompute and write back on read (a GET that writes, and a race between two readers) |
| 154 | 2026-12-17 | HLD | "Is this assignment complete?" has **one** SQL definition (`server/db/completion.ts`), shared by the facility rows and the platform summary | It was written twice — B3 read the stored status column, B4.7 derives it — and the two agree until a module's questions change, at which point two dashboards disagree with no query being wrong. Counts must exist in SQL (a number should not cost every row), so the goal is one SQL copy rather than none | Derive everywhere in TypeScript (fetches every assignment to produce one number); keep the stored column authoritative and backfill it on every content change (a migration-shaped job triggered by an edit, and still wrong between the two writes) |
| 155 | 2026-12-17 | LLD | The activity filter's types come from `activityTypeEnum.enumValues`, not a hand-written list | The hand-written version invented three types that do not exist and typechecked perfectly, because a plausible list of literals looks exactly like a correct one. Deriving from the database's enum also guarantees a filter value is a legal column value, and means a new event type cannot leave the filter behind | Retype the union in Zod (what was tried — silently wrong); accept any string and filter loosely (an unknown type returns an empty feed that looks like a quiet platform) |
| 156 | 2026-12-17 | LLD | Leads are restricted by **both** an endpoint role check and the RLS policy, and the policy is verified as `continuum_app` rather than the owning role | Personal data with no facility to scope it to deserves the second lock. Checking the policy as the table's owner is worthless, since the owner is exempt (ENABLE, not FORCE) — it sees every row and looks like a failure, the mirror of a check that sets no identity and looks like a success | Role check only (one deleted line exposes the table); policy only (an empty list instead of a clear 403) |
| 157 | 2026-12-17 | LLD | The Mux JWT is built on `node:crypto` rather than adding a JWT library | We only ever **sign**; every classic JWT trap (`alg: none`, algorithm confusion, key confusion) is a *verification* flaw, and Mux verifies. The file records that a `verify` arriving here invalidates the reasoning | `jose` or `jsonwebtoken` (a dependency for ~40 lines); Mux's own SDK (a client for one function) |
| 158 | 2026-12-17 | LLD | `kid` goes in the **claims**, confirmed by reading Mux's SDK source — and pinned by a test asserting the header has none | RFC 7515 and `jsonwebtoken` both put `kid` in the *header*, so the obvious implementation typechecks, passes every local test, and fails only against Mux's edge — unreachable from here. Docs snippets disagreed; the source did not | Trusting the documentation; putting it in both places "to be safe" (changes the signed bytes) |
| 159 | 2026-12-17 | HLD | A playback token lasts the **video's duration plus slack** (2h default), not a flat 15 minutes | Mux checks the token on every HLS segment request, so an expiry inside the running time cuts a learner off mid-scenario and looks like a broken video. Hours, not days, because a signed URL is a bearer token; every page load mints a fresh one | Flat short expiry with a refresh endpoint (more moving parts, breaks on a pause); long-lived URLs (shareable) |
| 160 | 2026-12-17 | LLD | `source_url` became nullable **with** a check constraint requiring a URL or a playback id | Dropping NOT NULL alone permits a row that nothing can play: saved happily by the editor, met as a blank player by a learner. Same move as B4.4's unique index — a rule nobody has to remember | Application-only validation; a `video_kind` discriminator column (more schema for the same guarantee) |
| 161 | 2026-12-17 | LLD | Repositories return `StoredVideo` (both addresses, neither chosen); a service resolves it into `ScenarioVideo` | Composing a playable URL needs a private key, an expiry and a decision about the viewer — none of which belong in a repository. The type checker then named all three call sites, and the frontend learned nothing: the vendor stops at one file | `toVideo` signing directly (a key in the data layer); a `muxPlaybackId` field on the client type (Mux's name in every component and contract test) |
| 162 | 2026-12-17 | LLD | The playback margin is read from `MUX_PLAYBACK_SLACK_SEC`; the constant in `mux.ts` is a fallback, and the local value is deliberately unequal to it | The setting was validated, documented and printed by `check:env` while nothing read it — and the HTTP check asserting the lifetime passed anyway, because the configured value happened to equal the default. Equal numbers on both sides of an assertion prove nothing and look identical to a passing test | Leaving the constant as the only source (a setting that lies); asserting the lifetime loosely (`> duration`), which the bug would also have satisfied |
| 163 | 2026-12-18 | LLD | Escaping and header-stripping live in the message builder, not in each template | "Remember to escape" is a hope, not a safety property. Two of these emails interpolate text a stranger typed into a public form, and a newline in a *subject* is header injection — mail headers are newline-delimited, so `Subject: …\\nBcc: …` adds a recipient | Escaping per template (one omission is a vulnerability); trusting the provider's SDK to sanitise (none promise to) |
| 164 | 2026-12-18 | LLD | Link lifetimes in the email are read from `TOKEN_LIFETIME_MS`, not written as prose | "This link works for 7 days" is correct until somebody shortens the window, after which the product lies in writing and no test fails. Same instinct as one definition of "completed" (#154) | Hard-coded wording; omitting the lifetime (leaves people guessing why a link stopped working) |
| 165 | 2026-12-18 | HLD | Delivery is a transport seam with `log` and `none`; the provider is one function added in B6.1 | BD9 picked the category but not the provider, and the sending domain needs the client's DNS. Almost nothing about "send an email" is provider-specific, so waiting would have idled the wording, the escaping and the failure policy — all testable now | Picking a provider unilaterally; waiting for B6.1 and writing templates against its SDK |
| 166 | 2026-12-18 | LLD | The `log` transport **raises** outside local development instead of staying quiet | An invite link in a deployed log is a live credential. The rule existed as an `if` at each call site; inside the transport, a new call site cannot forget it | A per-call-site check (forgettable); logging a redacted line (still implies delivery happened) |
| 167 | 2026-12-18 | LLD | A failed send is logged and swallowed; the request still succeeds | The transaction has already committed — the account, token and activity line exist. Rolling back would show "something went wrong" beside an account that may or may not exist. The remedy already ships: "Resend invite" (B3.5) | Failing the request (destroys a valid account); retry queue (B6.1 territory, and the button is simpler) |
| 168 | 2026-12-18 | HLD | Every refusal on the public form answers 202, exactly like success; only validation errors are reported | A honeypot that announces itself stops working, and a 429 tells a script when to resume. Accepted cost: a genuinely rate-limited person believes their enquiry was sent — tolerable at five an hour, and the rule stays "tell people about their own mistakes, tell bots nothing about yours" | 429 with `Retry-After` (a progress bar for spammers); 400 on the honeypot (teaches the next bot) |
| 169 | 2026-12-18 | LLD | Duplicate submissions are absorbed by a derived primary key and a **caught** unique violation inside a SAVEPOINT — not `ON CONFLICT DO NOTHING` | `ON CONFLICT` must find the conflicting row, so it is a read, and an anonymous caller has no SELECT policy; Postgres reports the missing one as a misleading WITH CHECK failure. And a caught error still aborts its transaction, which would have broken the activity row written alongside | `ON CONFLICT` (fails under RLS); widening `leads_select` (lets any visitor probe the table); a SECURITY DEFINER helper (more surface for one bit) |
| 170 | 2026-12-18 | HLD | Turnstile is **skipped** when unconfigured and fails **open** on a Cloudflare outage — the opposite of mail's refusal | A refused email is an invitation nobody receives; a refused demo request is a prospective client told the form is broken. Two account-free defences remain, and a person reads every lead. Both cases are logged, so it is silence that is forbidden, not permissiveness | Refusing when unconfigured (loses real enquiries); failing closed on an outage (a third party can take the contact form down) |
| 171 | 2026-12-18 | LLD | `withoutIdentity` is a named third database context, not a bare `db.transaction` in a service | The public form genuinely has no caller, and B1.3's policies already permit exactly this much. Naming it means `grep withoutIdentity` lists every place the app talks to the database as nobody — which should be one, and is worth noticing if it becomes two | Calling `db.transaction` directly (invisible to a grep); reusing `withAuthContext` (reserved for sign-in, and widens SELECTs it has no business widening) |
| 172 | 2026-12-18 | HLD | The retention note records the cleanup job and the RLS gap rather than building either | Retention periods are the client's decision and the scope item asked for a note; B9.2 is already putting cron lines on the VPS, so a second scheduler here would be the wrong home. A note that quietly becomes a code change leaves the next person unable to tell what was found from what was fixed | Building the sweep now (guesses at periods nobody has agreed); staying silent on the gaps (the note's only value is that it is accurate) |
| 173 | 2026-12-18 | LLD | `activity_events.message` keeps names in prose, and the consequence for erasure is written down rather than designed away | Writing the sentence once beats five joins per page load, and the feed is append-only history. But denormalisation trades a future capability for present simplicity, and here the capability is deletion — so the tension is recorded before a deletion request finds it | Storing ids and rendering at read time (normalised, slower, and a rewrite of a built feature); pruning the feed by age (still an option, and now a named one) |
| 174 | 2026-12-18 | LLD | `rate_limit_attempts` keeps an **unsalted** hash, and the answer to that is a short retention period rather than a stronger hash | The limiter depends on the same address producing the same bucket next time, so salting would destroy the mechanism. Calling it a pseudonym rather than anonymisation is the honest description | Salting (breaks the limiter); storing the address in the clear (a log of who signed in from where); an in-process Map (BD13 — not shared across instances) |
| 175 | 2026-12-18 | LLD | `rate_limit_attempts` gets RLS with **permissive** policies and no `UPDATE` policy, plus the `UPDATE` grant revoked | There is nothing to scope by — no facility, no user, just a hash — and the limiter runs before any identity exists, so a fail-closed policy would fail closed on every sign-in. The value is a checkable invariant and a genuine `UPDATE` refusal, not isolation; both locks are kept because RLS refuses an update silently (`UPDATE 0`) while a missing grant raises | `USING (false)` (breaks the limiter); leaving it exempt (BD5's rule then has an exception a reviewer must know); a SECURITY DEFINER wrapper (more surface for no gain) |
| 176 | 2026-12-18 | LLD | The "every table has RLS" invariant is guarded by a test that reads the **migration SQL**, not the database | A test needing Postgres cannot run in CI, and the mistake is made when the migration is written — so this catches it on the pull request rather than after a deployment. Proven by deleting `0006` and watching exactly three assertions fail | A live check against `pg_class` (needs a database in CI); a deploy-time script (finds it too late); trusting review (this gap survived four migrations of review) |
| 177 | 2026-12-18 | HLD | **Implement both mail providers and let `MAIL_TRANSPORT` choose**, rather than waiting for BD9's answer | The decision is the client's — their account, their billing — so no engineering produces it. Meanwhile "blocked on the provider choice" had quietly also come to mean "blocked on writing provider code", and only the first was true of the client. Two ~40-line HTTP clients behind a seam built for them cost less than the delay | Wait for the answer (indefinite, and the templates sit unused); pick one and migrate later (makes the client's commercial decision for them); a generic SMTP client (loses deliverability reporting and both providers' APIs are easier). **Only defensible because the options are cheap** — two database engines or two video providers would not be |
| 178 | 2026-12-18 | LLD | **No SDK for either provider** — one `fetch` each | A dependency and its transitive tree for a single POST, in a codebase that sends four kinds of message; and an SDK hides the failure handling that is the entire reason a transport exists | Official SDKs (less code, more supply chain, and the retry/error semantics become someone else's undocumented choice) |
| 179 | 2026-12-18 | LLD | **Never retry a failed send automatically** | A timeout does not say whether the message went out, and Postmark's single-send endpoint has no idempotency key — so a wrong guess issues a *second live invite link* or a duplicate password reset. Worse than a missing one | Retry with backoff (risks duplicate credentials); a queue with idempotency keys (correct, and far beyond Phase 1). The remedy is the human "Resend invite" button that has existed since B3.5 |
| 180 | 2026-12-18 | LLD | **Treat any 2xx as a successful send** | Postmark documents 200 and Resend's reference states no success code at all, so an exact-match check would mean guessing at one provider's behaviour — and rejecting a 201 would log an error about mail that was delivered perfectly well | Match 200 only (brittle against an undocumented change); parse the body for a message id (Postmark and Resend disagree on its name) |
| 181 | 2026-12-18 | LLD | **`MAIL_API_KEY` and `MAIL_FROM` are required by the schema once a provider is named**, not checked at send time | A deployment that names a provider without a key otherwise looks healthy right up until somebody adds their first learner. `check:env` and start-up both fail instead | Check at the first send (fails late, in front of an administrator); make them always required (breaks local development, tests and the client preview, none of which have a mail account) |
| 182 | 2026-12-18 | LLD | **One `MAIL_API_KEY` for whichever provider is live**, not `POSTMARK_SERVER_TOKEN` and `RESEND_API_KEY` side by side | Only one provider can be in use at a time, and two names invite the deployment where both are set and the wrong one silently wins | A variable per provider (clearer at a glance, and creates a configuration that is ambiguous rather than invalid) |
| 183 | 2026-12-18 | LLD | **Widen `getSession()` to `Session \| null \| undefined`** rather than make it async or hold the first render | Over HTTP the session is behind an httpOnly cookie and must be fetched, so there is a state between load and answer. `null` means signed out and `AuthGate` redirects on exactly that, which would bounce every user to /login on a hard refresh. `useSession()` was already typed for three states and already renders a spinner for the third, so this changed one line and no screen | Make `getSession` async (every screen becomes a loading state); hold the whole app behind a bootstrap promise (a blank page on every load); keep `null` and special-case it in `AuthGate` (the same bug, moved somewhere less visible) |
| 184 | 2026-12-18 | LLD | **A failed session lookup leaves the session unknown, not null** | "We still don't know" is the truth. Treating a dropped connection as "signed out" throws away a valid session and sends the user back to sign in for no reason | Treat any failure as signed out (simpler, and loses sessions on a flaky connection); retry in a loop (hides the problem and delays the first render) |
| 185 | 2026-12-18 | LLD | **`logout()` clears the local session only on success, or on a 401** | The cookie is httpOnly and still valid, so clearing only the local cache means the next page load gets a 200 from `/auth/session` and signs the user back in — a sign-out that undoes itself. It also contradicts the rule that a NETWORK error leaves the user signed in | Clear optimistically in a `finally` (what the first version did, and wrong for the reason above); clear and also delete the cookie client-side (impossible: httpOnly is the point) |
| 186 | 2026-12-18 | LLD | **`refreshSession` notifies only when the session changed, compared by value** | `AuthGate` calls it from inside a `subscribe` callback, so an unconditional notification is an infinite loop. Every HTTP answer is a fresh object, so identity comparison would not help | Notify always (a loop); never notify (a renamed user's name never updates in the header); compare by identity (every answer looks like a change) |
| 187 | 2026-12-18 | LLD | **`saveProgress` is the one mutation that does not notify** | It fires every few seconds during playback; refetching every query on the page at that rate would make the player stutter, and nothing on screen depends on the saved position except the player | Notify like everything else (a stuttering player); a per-key cache invalidation scheme (correct, and a library's job rather than a hand-rolled one) |
| 188 | 2026-12-18 | LLD | **Guard the 50 endpoint paths with a test that reads the App Router's directory layout** | A wrong path or verb type-checks perfectly and fails only when somebody clicks the button. Reading the source rather than the running system means it needs no server or database and runs in CI | Trust the handover document (partly specification, partly record); integration tests per endpoint (slow, needs a database); manual clicking (does not survive a refactor) |
| 189 | 2026-12-18 | LLD | **The seven callerless interface methods throw, naming the replacement** | There is no endpoint behind any of them, so any implementation would be invented — and a silent empty array is the shape of bug diagnosed as "this facility has no learners" | Return empty arrays (quietly wrong); implement them against new endpoints (building for no caller); remove them now (that is B7.5, and it touches the mock too) |
| 190 | 2026-12-18 | HLD | **Keep the mock as the default backend; `NEXT_PUBLIC_DATA_SOURCE=api` opts in** | B7.6's success test on staging has not run, and until it has, the build the client previews should be the one known to work. Flipping the default belongs with the test that justifies it | Switch to the API now (the preview breaks if anything is wrong); delete the mock (loses the offline demo, the seeded accounts and BD12's shared contract suite) |
| 191 | 2026-12-18 | LLD | **Remove demo tooling from deployed builds by aliasing the modules at build time, not by hiding it behind a flag** | Every demo surface was already hidden behind `DEMO_TOOLS_ENABLED`, and the bundle still contained the seeded accounts, the one-click sign-in and the shared demo password. A top-level import pulls a module in whether or not anything calls it, so a runtime guard controls behaviour and never contents | Trust dead-code elimination (measured: it does not happen, and reading the flag as a literal `process.env` expression changed nothing); refactor all five components to dynamic imports (depends on the same elimination, and touches five files instead of one config); accept it as disclosure-only (it included a password) |
| 192 | 2026-12-18 | LLD | **Extract the sign-in page's account switcher into its own module** | A component's JSX ships with the file that holds it, so while `DemoAccounts` was a local function inside `LoginForm.tsx` no alias could remove it. The handover names this component specifically as one that must be removed in production | Leave it as unreachable dead markup (the flag makes it unreachable, but it is still shipped text); delete it outright (the demo needs it); inline a dynamic import in `LoginForm` (same elimination assumption that had already been disproved) |
| 193 | 2026-12-18 | LLD | **Alias the mock service away only when the API is in use *and* the demo tools are off** | That is the one configuration that ships, and it is where the mock's seed — and its password — would otherwise be. With the demo tools on, `mock/demo` imports `findByEmail` and `startSession` from the mock service, so a broader rule would break the API-plus-demo-tools combination B7's own verification ran in | Alias whenever the API is in use (breaks that combination); never alias it (the password keeps shipping); make the mock import dynamic (`data` is a synchronous const read during render) |
| 194 | 2026-12-18 | LLD | **The demo stubs throw rather than returning empty or plausible values** | A demo helper that quietly returns an empty list in a deployed build looks like a working feature with no data — the same reasoning as B7.1's seven callerless methods | Return empty values (quietly wrong); omit the exports and let the import fail at build time (a build error with no explanation of which flag caused it) |
| 195 | 2026-12-18 | LLD | **`check:bundle` asserts demo tooling is *present* in a demo build, as well as absent in a deployed one** | An alias that accidentally applied to every build would gut the demo the client previews, and the only symptom would be a missing toolbar nobody notices until they are in front of the client. The positive assertion turns a silent failure loud | Check only the deployed case (half a guard); check nothing and rely on review (the bug it catches survived review once already, because the flag made everything look right) |
| 196 | 2026-12-18 | LLD | **Replace `getUser(id)` and `getFacility(id)` with `getMyProfile()` and `getMyFacility()`, on `GET /me` and `GET /me/facility`** | Every call site passed the session's own ids. A by-id read needs a rule saying you may not ask for somebody else's row; a "mine" read cannot be asked the question. Decisive here: `resolveFacility` calls `requireAdmin`, and the sidebar names the facility for learners too, so an id-taking route would have needed a second authorisation path for the one case that reads a name | Implement `GET /facilities/:id` with a membership check (a second rule for one caller); put `facilityName` in the session (duplicates data that an admin can rename mid-session); drop the facility name from the sidebar (it is how a user knows which facility they are in) |
| 197 | 2026-12-18 | LLD | **Add `GET /modules` returning ACTIVE modules to any admin** | `/admin/modules` calls `requireSuperAdmin`, so the Facility Admin's assignment picker had no endpoint it was allowed to call. ACTIVE-only because `assignTraining` rejects DRAFT and DISABLED — a picker offering a choice the next request refuses is a worse failure than a shorter list | Widen `/admin/modules` to all admins (a Facility Admin would see drafts they cannot assign); filter client-side (the same drafts, sent over the wire); reuse `listFacilityAssignments` (it holds assigned modules, not assignable ones) |
| 198 | 2026-12-18 | LLD | **Move `resetDemoData` from `DataService` to `mock/demo`** | It is demo tooling, and only one implementation could ever honestly answer it — the API client's version existed solely to refuse. The interface should describe what the product does; B7.4 had already given the demo tooling its own home | Keep it on the interface (every implementation answers for a button that exists in one build); keep it and let the API version resolve silently (somebody presses "Reset" and believes it worked) |
| 199 | 2026-12-18 | Process | **Confirm a "no callers" list with a grep before deleting from it** | Three of the seven methods B7.1 recorded as callerless had callers, one of them in `AppShell`, which is on every signed-in page. The claim had already been written into a commit message, a tracker row and a learning-doc section before anything checked it. The grep was one command | Trust the earlier record (it was mine, and it was wrong); rely on `tsc` after deletion (it would have caught these three, but only after the broken state had shipped in B7.1); rely on browser testing (it had already missed them once) |
| 200 | 2026-12-18 | HLD | **Set `NEXT_PUBLIC_DATA_SOURCE=api` as a build argument in the staging and production compose files** | It was absent from both, and it is baked into the browser bundle at build time. A staging deploy would have shipped the mock build — every screen on browser storage, an idle Postgres beside it, and nothing in the logs to say so. Setting it in `environment:` later would have done nothing at all | Set it at run time (impossible: `NEXT_PUBLIC_*` is substituted during the build); leave it to whoever deploys (the failure is silent, which is the worst kind to leave to a checklist) |
| 201 | 2026-12-18 | HLD | **Default `AUTH_MODE` to `api` in both deployed environments** | It was held at `mock` while the frontend ran on browser storage, where server-side enforcement would have bounced every visitor of the demo build. B7.1 ended that, and the only record of the debt was a stale comment reading "becomes api at B7.1" | Leave the default and set it in `.env` (the safe value should be the one you get by doing nothing); remove the variable (useful for debugging a mock build) |
| 202 | 2026-12-18 | Process | **Rehearse the success test locally before building the environment it is specified to run on** | The learner journey — player, decision points, knowledge check — had never been exercised against the API, only unit-tested. Everything but the words "on staging" could run against the Postgres already on the machine, so a bug there would otherwise have surfaced during a first deploy, mixed in with infrastructure problems | Wait for staging (debugging the app and the deployment at the same time); trust the unit tests (B7.5 had just shown three live methods throwing with every test green) |
| 203 | 2026-12-18 | LLD | **Leave `logTransport`'s refusal to run outside local in place, and let it block the staging invite step** | An invite link in a deployed log is a live credential in a file that is read by more people and kept longer than whoever wrote the line expected. The test being blocked is the guard working, not a problem with the guard | Allow `log` on staging to unblock the test (writes live credentials to a log); add a staging-only exception (the same thing with a name that makes it sound considered) |

---

## 10. Lessons learned (living record)

| Date | Lesson |
|---|---|
| 2026-12-18 | **Read the deployment files before the deployment, not during it.** The staging compose would have built the mock bundle, because the one build argument that selects the data layer was missing — a failure with no error, no log line and an idle database. Deployment config is code that runs once, in the worst conditions, under time pressure; it deserves a review when nobody is waiting for it |
| 2026-12-18 | **A stale comment is a debt nobody is tracking.** `AUTH_MODE: ${AUTH_MODE:-mock} # becomes "api" at B7.1` was the only record that server-side route protection was still switched off, three commits after B7.1 shipped. A comment that describes a future change becomes a lie the moment that change lands, and nothing fails when it does |
| 2026-12-18 | **Rehearse the end-to-end test in the cheapest environment that can run it.** Everything in B7.6 except the words "on staging" ran against the Postgres already on this machine. Had the learner journey been broken — and after B7.5, that was not a safe assumption — the alternative was discovering it during a first deploy, with infrastructure problems mixed in |
| 2026-12-18 | **The parts of a test you cannot hurry are often the rule being enforced.** Completion needs the video genuinely watched, guarded three ways: the server only increases the furthest point reached, the player refuses to seek past it, and the threshold is 98% of the duration. Sitting through ten minutes was the design working — a test that could skip it would be testing a product a learner could skip too |
| 2026-12-18 | **A guard that blocks your test is not automatically in your way.** The log mail transport refuses to run outside local, so the invite step cannot run on staging until a real provider exists. Loosening it would have put live set-password links into a deployed log file to save waiting for an account. The right move was to pass the provider variables through and leave the refusal alone |
| 2026-12-18 | **A graceful fallback is also a way of hiding a failure.** Three methods threw on every signed-in page for an entire phase and nothing looked broken, because `useQuery` turns a rejection into an error state and the sidebar renders `facility.data?.name ?? " "`. The blank space was the bug report, and it is not one anybody reads. When a degradation is gentle, ask what it would look like if the call were failing — and whether you could tell |
| 2026-12-18 | **Verify a "nothing uses this" claim before you act on it, even when the claim is your own.** B7.1's list of seven callerless methods was written from memory; three had callers, including one in the application shell. One grep disproved it. By then the claim was in a commit message, a tracker row and a learning-doc section — a wrong fact propagates into documentation at the speed you write it |
| 2026-12-18 | **Test coverage of screens is not coverage of shared components.** The bug was in `AppShell`, which every signed-in page renders, yet opening three pages did not reveal it. What a page *contains* is not what a page *tests* — and the most widely rendered component was the least checked, because it is background in every screenshot |
| 2026-12-18 | **Scoping a read to "mine" removes an authorisation rule instead of adding one.** `getUser(id)` and `getFacility(id)` were only ever passed the caller's own ids, but as by-id routes they would each have needed a rule saying you may not ask for somebody else's — and the facility one would have needed a second rule again, because learners read it and the admin guard refuses them. `GET /me` and `GET /me/facility` cannot be asked the question at all |
| 2026-12-18 | **A count only means something next to the count it could have been.** The assignment picker showing two modules proves the ACTIVE filter works only once you know the database holds three, one of them a DRAFT. Without that second number, "two modules appeared" is consistent with no filtering at all |
| 2026-12-18 | **A runtime guard controls behaviour, not contents.** Every demo affordance was correctly hidden behind a flag, and the build with the flag off still shipped the seeded accounts and the shared demo password. `if (!enabled) return null` says what the page does; it says nothing about what the file contains. For anything that must not *exist* in a build — credentials, seed data, internal tooling — the check is to grep the output, not to read the condition |
| 2026-12-18 | **Measure the artifact before theorising about it, and after.** The whole task started by grepping the built chunks rather than reading the components, which is what revealed that a "finished" feature was not. It also killed my first explanation in one rebuild: I was sure the flags defeated dead-code elimination by being read through an object, and reading them as literals changed precisely nothing. Five minutes of measurement beat a confident mechanism |
| 2026-12-18 | **Prefer a deterministic build-time swap to an optimiser you are hoping about.** Aliasing the module removes it; trusting a minifier to fold a condition across module boundaries is a bet, and here it was a losing one. When correctness depends on something *not* being in the output, choose the mechanism that makes it true rather than the one that usually makes it true |
| 2026-12-18 | **Narrow a conditional rule to the case you actually mean.** Aliasing the mock service away for every API build would have broken the API-plus-demo-tools combination used for local verification. Restricting it to "API in use *and* demo tools off" — the configuration that ships — fixed the real problem and left every other combination behaving as before |
| 2026-12-18 | **A guard should assert the positive case too.** `check:bundle` fails if demo markers appear with the flag off *and* if they are missing with it on, because an over-broad alias would silently gut the client's demo build. A one-directional check protects against the bug you just fixed; a two-directional one protects against the fix itself |
| 2026-12-18 | **An adapter only pays off if the interface was written in the consumer's language.** Swapping the entire backend changed no page — but that worked because `DataService` was defined in terms of what screens need (a composed training row) rather than what a database holds. An interface shaped like tables would have pushed the joining into the components, and then every component would have had to change |
| 2026-12-18 | **When a new implementation needs a state the interface cannot express, look at whether the consumers already model it.** `getSession()` needed "not yet known"; `useSession()` had been typed `Session \| null \| undefined` since F0 for server rendering, and `AuthGate` already drew a spinner for it. The fix was one line in the interface instead of a change to every screen |
| 2026-12-18 | **Optimistic local state is only safe when the local copy is the source of truth.** Clearing the session cache on a failed sign-out looked considerate and was a lie: the httpOnly cookie was still valid, so the next page load signed the user straight back in. Where the server holds the truth, "assume it worked" produces a state the next request contradicts |
| 2026-12-18 | **A callback that both listens and triggers is a loop waiting for an unconditional notification.** `AuthGate` calls `refreshSession` from inside `subscribe`, so "notify on every refresh" would never stop. The mock guarded it the same way, which was the clue that the comparison was part of the interface's contract rather than one implementation's detail |
| 2026-12-18 | **A contract test over the source can prove the paths and never the payloads.** Matching every request against the route directory caught a wrong path and a wrong verb, but only a browser against real Postgres could show that an endpoint answers `{ item }` rather than `{ items }`. Knowing which class of bug each check can and cannot catch is the point of running both |
| 2026-12-18 | **"Blocked on a decision" can quietly mean two things.** B6.1 was waiting on the client's provider choice *and* on nobody having written any provider code — and only the first was ever the client's. Separating them was most of the work: build both, let an environment variable choose, and the remaining blocker is exactly what it claims to be. Worth doing only when both options are cheap and the seam exists; otherwise escalate the decision instead |
| 2026-12-18 | **Free verification exists more often than you look for it.** Postmark publishes a test token that validates a request and delivers nothing; Resend's error envelope comes back from an invalid key, which needs no account. Two requests turned "the field names match the docs" into "the service accepted these field names" — and caught that Resend's own error reference never shows its envelope at all |
| 2026-12-18 | **A type checker cannot tell `TextBody` from `Text_Body`.** Both are strings. Assertions about an external API's field names are worthless until you break the code and watch them go red — two mutations, exactly two failures |
| 2026-12-18 | **Record the field you are guessing at, in the code, as a guess.** Resend's published reference renders its reply-to field without a name; `reply_to` is a very good inference and still an inference. A known unknown costs a comment next to the line; an unknown unknown costs somebody an afternoon in six months wondering why a reply went to the wrong address |
| 2026-12-18 | **A valid configuration is not a working one.** SPF and DKIM live in someone else's DNS, and unverified mail is sent, accepted and then binned — which looks exactly like success. Where a check genuinely cannot see the thing that matters, the honest output is a sentence saying so, not a green tick |
| 2026-12-18 | **A default that grants is safe to forget; a default that protects does not exist.** `ALTER DEFAULT PRIVILEGES` gives every new table to the app role automatically, and Postgres has no equivalent for enabling RLS — so new tables inherited access by default and protection never. The remedy is not to drop the convenience but to make the thing you must remember fail loudly when forgotten |
| 2026-12-18 | **"Applied successfully" means the tool did what it decided to do, not what you wanted.** `db:migrate` reported success and applied nothing, because Drizzle orders by the journal's `when` and this journal is already out of sequence — a new entry at `previous + 1` landed in the past and was skipped silently. Reading `relrowsecurity` back out of the database was the only check that counted |
| 2026-12-18 | **Delete the fix and watch the test go red, or you have only proven it passes.** A guard written for a specific mistake is worth nothing until it has failed for that mistake — and it wants a guard of its own, since a regex that stops matching makes every assertion pass vacuously over an empty list |
| 2026-12-18 | **A silent no-op is a weaker refusal than an error.** RLS refuses a forbidden `UPDATE` by matching zero rows and reporting success, while a missing grant raises. Code that expected to change something carries on believing it did, so keeping the loud lock alongside the quiet one is what makes the mistake noisy |
| 2026-12-18 | **Dead code that looks like a feature is the hardest kind to notice.** Two cleanup functions were written carefully, with doc comments about housekeeping and liability — and nothing ever called either. Each was written when its table was built; the caller belonged to deployment, which did not exist yet. No test went red and the functions read as finished. Only asking "what is actually deleted?" and refusing to answer from the function names found it |
| 2026-12-18 | **Denormalisation trades a future capability for present simplicity, and the capability is usually deletion.** The activity feed keeps names — and one assessment score — in prose with no foreign key back to the person. Right for an append-only feed, wrong for an erasure request, and worth recognising at the time rather than when somebody asks to be forgotten |
| 2026-12-18 | **Illustrative examples need fact-checking too.** I put two invented people into a document whose entire value is accuracy, because examples feel exempt — they are "just illustrations". A reader cannot tell which parts of a document were checked and which were decorative, so a plausible invented detail is worse than a missing one |
| 2026-12-18 | **Writing down what a system does is a way of testing it.** Three sentences I had written with complete confidence were wrong when checked against the running database. Documentation found a missing RLS policy, dead cleanup code and a denormalisation problem that no test could have caught, because none of them is a failure — they are all absences |
| 2026-12-18 | **When a protection cannot be strengthened without destroying what it protects, keep the data for less time.** The rate limiter's hash cannot be salted, because it depends on the same input producing the same bucket. The answer is a retention period, not a stronger primitive |
| 2026-12-18 | **Under row-level security, ask what a statement needs to READ, not what it writes.** `RETURNING` reads. `ON CONFLICT` reads — it has to find the conflicting row. An `UPDATE`'s `WHERE` reads. Each has now cost this project a bug, and in two of the three Postgres reported the missing SELECT policy as a *WITH CHECK* failure, naming a policy that was `WITH CHECK (true)` and could not refuse anything. The error message pointed away from the cause both times; only running the statement two ways against the real database settled it |
| 2026-12-18 | **Catching a database error does not un-break the transaction.** A failed statement aborts its whole transaction in Postgres — everything after it fails with "current transaction is aborted". Swallowing a duplicate-key error without a SAVEPOINT would have turned every double-click into a 500, a worse bug than the one being fixed. A nested transaction is the savepoint |
| 2026-12-18 | **When two similar gaps get opposite treatment, write down why or it reads as inconsistency.** Unconfigured mail refuses; unconfigured Turnstile waves requests through. The difference is what each failure costs the person on the other end — an invitation nobody receives, against a prospective client told the form is broken. The rule that actually holds across both: never fail *silently*. Permissiveness is sometimes right; silence never is |
| 2026-12-18 | **A test that stumbles into a limit tells you less than one that measures it.** Two sections reported zero rows while every request returned 202 — my suite had spent the per-IP quota before reaching them, because validation failures consume it too. Clearing the bucket and asserting "seven attempts, five stored" turned an accidental failure into a real check of the thing it was supposed to be checking |
| 2026-12-18 | **"We can't finish this yet" is usually a claim about one layer.** Email could not be *delivered* — no provider chosen, no DNS — and the instinct was to wait. But the wording, the escaping, the link lifetimes and the failure policy are none of them provider-specific; the provider turned out to occupy one slot in one `switch`. Asking "which layer is actually blocked?" converted a blocked phase into one task done and one task honestly waiting |
| 2026-12-18 | **Distinguish "this step failed" from "the user is stuck".** A send failure after a committed transaction is not worth destroying a valid account over — the administrator can press *Resend invite*, which already existed. But a *silent* failure is intolerable, because nobody learns anything. The pair of rules that follows: never swallow quietly, and never roll back something the person can recover from with a button |
| 2026-12-18 | **A guard at every call site is a guard you will forget once.** "Never log an invite link outside local" was an `if` repeated in eight route handlers. Moving it inside the transport made it impossible for a ninth to miss — and turned an invariant that lived in reviewers' heads into one a test can assert |
| 2026-12-17 | **A test whose expected value comes from the same place as the code is a tautology — and it reads exactly like a passing test.** `MUX_PLAYBACK_SLACK_SEC` was parsed, range-checked, documented and printed, and nothing read it; the HTTP check on the token's lifetime passed because the configured value happened to equal the hard-coded default. No failure could have found this. What found it was rereading the assertion and asking *what would break if the code were wrong* — and the answer was nothing. Where a test compares against a configured value, configure something that cannot coincide with the default |
| 2026-12-17 | **When you integrate with a service you cannot test against, read its implementation, not its prose.** Mux puts the JWT's `kid` in the claims, where the RFC and every JWT library put it in the header — so the obvious code typechecks, passes every local test, and fails only at Mux's edge. Documentation snippets disagreed; the SDK's source settled it in one read. The details worth that effort are the ones where **a wrong answer still runs**, because nothing local will ever tell you. Pin them with a test that states the surprise, or someone will helpfully correct it back to the standard |
| 2026-12-17 | **"Use a library" is advice with a reason attached — check whether the reason applies.** Hand-rolling a JWT is usually reckless, because JWT's famous vulnerabilities are real. They are all *verification* flaws. A signer never performs those steps, so the rule's justification is absent and 40 lines of `node:crypto` beat a dependency. What makes this a defensible decision rather than a lucky one is writing down the condition it rests on: if a `verify` ever lands in that file, the reasoning collapses |
| 2026-12-17 | **An expiry is a product decision, not a security slider.** "As short as possible" is the instinct, and it would have cut learners off mid-scenario — Mux re-checks the token on every segment request, and a paused video keeps requesting. A broken video is what the user would have reported, not an expired token. The right floor came from asking how people actually watch, and the right ceiling from naming what the URL is: a bearer token |
| 2026-12-17 | **A type that admits it is unfinished is better than one that lies.** When a video's address became conditional, the repository could no longer return the domain type — resolving it needs a key and a policy. Returning `StoredVideo`, with both addresses and neither chosen, felt like a regression; it was the opposite, and the type checker then listed every place that had to decide. The alternative, `sourceUrl ?? ""`, would have compiled and shipped a blank player |
| 2026-12-17 | **A configuration mistake should fail where it is made, not where it is felt.** A Mux video on a server with no signing key could have fallen back to "no Mux" and returned something unplayable. That spinner would have sent somebody through the player, the network tab and Mux's dashboard, hunting for one absent environment variable. Naming it in the error costs one `if` |
| 2026-12-17 | **State what you did not prove.** This feature talks to a service no account exists for yet, so the signature, the claims and the authorisation are all verified — and *Mux accepting the token* is not. Writing that row in the table is more useful than a mock of Mux's edge, which could only ever have agreed with me |
| 2026-12-17 | **A rule expressed twice is a rule that is true at most once.** "Completed" was defined in SQL by B3 and in TypeScript by B4.7. Neither was wrong; they simply agreed on every row anybody had looked at. The copy does not announce itself — it looks like an ordinary `WHERE` clause, and the disagreement surfaces only once real content changes, in front of a client, as two screens that contradict each other with no bug to find in either. **When adding a number to a dashboard, go and read how the number below it is counted.** |
| 2026-12-17 | **A test for a consistency fix must manufacture the inconsistency.** "Both dashboards agree" is true on a fresh seed whatever the code does, so asserting it proves nothing. The check has to build the state where the old code would have been wrong — here, emptying a knowledge check so the stored status falls behind the derived one — and only then compare. The same applies to any fix for something that happens rarely: if the test passes against the broken version, it is not a test of the fix. |
| 2026-12-17 | **A role check belongs at the endpoint whether or not today's data would leak.** `getLearnerReport` shipped its first run with no admin check: a learner could read their own record through an administrator's endpoint. Nothing leaked — the record was theirs — so it would have been easy to argue it did not matter. It matters because the reasoning "this is safe" was about *the data the endpoint happens to return today*, and that changes. The guard encodes who the endpoint is **for**, which is a stabler fact than what it currently contains. |
| 2026-12-17 | **A rule derived from one case is not yet a rule.** 404-instead-of-403 was decided for playback, where the path names a module. Applied blindly to a collection it would have told an administrator that their own training list does not exist. The rule is not "always 404" but "do not confirm which records exist" — and only a request that *names* a record can confirm anything. **When reusing a decision, carry its reason across, not its outcome.** |
| 2026-12-17 | **A unique constraint forbids; a lock counts.** Most rules in this API are enforced by something the database refuses outright — one response per checkpoint, one email per user. The attempt limit looked the same and is not: attempts are *meant* to pile up, so there is nothing to forbid, and "at most three" can only be checked by counting what is already there. A count without a lock is a race by construction, however careful the code around it looks. **Ask of every rule: can the database refuse this, or must something count it? Only the second kind needs `FOR UPDATE`** — and the first kind should never be given one. |
| 2026-12-17 | **"The UI does not show it" is not a security property.** The answer key is kept from learners by a query that does not select it, not by a screen that does not render it — because a field in a response has already left the building, whatever the page does with it. The useful habit is to stop asking what the interface displays and ask what is in the bytes. It also changes what a test can check: rendering is hard to pin down, while "this query does not name that column" is a string you can assert. |
| 2026-12-17 | **A constraint tells you two numbers are related, never which one to move.** `learner_progress` requires the resume point to be at or behind the furthest point reached. A client that reports `position: 120, furthest: 0` violates it, and there are two valid repairs: pull the position back to 0, or push the furthest point up to 120. Both satisfy the database; one of them silently rewinds the learner by two minutes. The constraint is silent on which is right, because that is a question about *what the data means* — and here the meaning settles it, since being at 2:00 is itself proof of having reached 2:00. **Treat a check constraint as a question to answer, not an answer.** |
| 2026-12-17 | **`grep` is not a scope test.** Checking that one learner's playback bundle does not contain another's answers, the obvious assertion was that the body must not contain `cp-intake-1-opt-b`. It failed — and the code was right. That id is in *every* learner's bundle, because it is one of the buttons the player has to draw; an option id and an answer are different things that happen to share a string. A substring search over JSON cannot tell a field's *identity* from its *value*, which is precisely what scoping is about. The replacement parses the response and asks the real question: does every row in `responses` belong to the caller? **When asserting about structure, parse the structure** — and a passing substring check is no better than a failing one, since the id would be present either way. |
| 2026-12-17 | **A test that cannot fail is not evidence.** Checking the new content policies, the first script set the caller's identity with `SET LOCAL` outside a transaction, where it silently does nothing. Postgres warned, the Facility Admin's UPDATE reported `UPDATE 0`, and that is precisely what a working policy looks like — so it read as a pass. Nobody had an identity at all; *everything* was refused, including the Super Admin's write, which should have been the tell. The rewrite asserts the identity first (`app.current_role_name()` → `FACILITY_ADMIN`) and only then the refusal. **Before believing a negative result, prove the positive one in the same breath:** show the thing is allowed for someone, or the refusal means nothing. |
| 2026-12-17 | **When a test fails, the test is a suspect too.** The first end-to-end run came back 57/62, and four of the five failures were my own wrong expectations: the sample draft module is complete and merely unpublished (a DRAFT is not an incomplete module), and both of the sample module's decision points had been answered, not one. Only the fifth was real. Ten minutes of hand-written SQL separated them. The temptation after a red run is to start changing code; the cheaper first move is to ask what the right answer actually is — **fixing code to satisfy a wrong assertion is how a correct system is broken.** |
| 2026-12-17 | **A limit in a validator may be a rule in disguise.** `passPercent: min(1).max(100)` looked like input hygiene and was in fact the product rule, already written in `lib/content.ts` and already shown to the author by the editor. Because validation runs first, the schema's phrasing won and the author got "Too small: expected number to be >=1". The question that catches this: *if the product changed its mind about this number, how many files would I edit?* More than one means the rule has been copied, and copies drift in silence. |
| 2026-12-17 | **Five plausible zeros.** Every correlated sub-select in the new repository returned 0 — no admins, no learners, no assignments — and the SQL was valid, so nothing complained. Inside a Drizzle `sql` template a column renders **unqualified**, so `${users.facilityId} = ${facilities.id}` compiled to `WHERE "facility_id" = "id"` and Postgres resolved both names against the subquery's own table: every row compared a facility id to that table's primary key. The fix is three characters per site (`${users}.id`, plus an alias on the inner table); the finding came from computing the same counts in SQL written by hand and comparing. **A count of zero is a number, and a wrong number is the kind that passes review** — an empty list looks like an empty database. When a query aggregates, check it against a total you worked out another way, on data where the right answer is not zero. |
| 2026-12-17 | **An error's type is part of its contract.** `parseOrThrow` threw a plain `Error` instead of a `ServiceError`, so from B2 onward every malformed field on every endpoint answered 500 NETWORK rather than 422 VALIDATION — the screens showed "Can't reach the server" with a Try again button that could never work, instead of the message beside the field. Three rounds of tests missed it because they all send well-formed bodies and check the *rules*. **Test the bad input too, not only the forbidden one**: the unhappy path through the validator is as much a path as the unhappy path through the policy. |
| 2026-12-17 | **A policy that permits an UPDATE still has to let it find the rows.** Issuing a fresh invite reported `UPDATE 0` while the UPDATE policy plainly allowed it: an UPDATE must locate its rows first, so the SELECT policies decide what its WHERE clause can match. The same closed SELECT made `INSERT … RETURNING` raise — and Drizzle emits RETURNING for every `.returning()`, which this codebase uses everywhere. Two different symptoms, one cause, and only one of them was loud. **When writing a policy per command, ask what each command has to read before it can write.** |
| 2026-12-17 | **Look for the wrapper before reading the error.** The duplicate-email check never matched, because Drizzle wraps the driver's error: `e.code` was undefined and Postgres's `23505` sat on `e.cause`. The first version returned false for every duplicate, so a clear "that address is in use" became a 500. Libraries wrap errors to add context; the code you are switching on moves down a level when they do. **Print the error object once before writing a predicate about it.** |
| 2026-12-17 | **A status recorded in two places is a status that will disagree with itself.** B2 was marked done in its own section heading and still ⬜ 0 / 8 in the overview table at the top of the same file — both written in the same document, both written by me, one of them updated when the work landed. Three more rows had drifted the same way across the roadmap and this document. None of it was found by reading the trackers, which agreed with each other often enough to look fine; it was found by reading them **against the repository**. The fix for the drift is a convention (a phase's status reflects its own tasks; blockers elsewhere are linked, not copied), but the fix for *not noticing* is to check documents against the thing they describe, never against other documents. |
| 2026-12-16 | **Two checks agreeing proves nothing when they fail the same way.** I believed the deployment scripts had been committed with CRLF endings, because two separate checks said so: `grep -c $'\r'` reported 76, and a Python byte count agreed. Both were wrong, and wrong *identically* — each had lost a backslash passing through a shell heredoc, so one counted every line in the file (76 was simply its line count) and the other searched for the literal two-character text `\r\n`. They looked independent; they shared a failure mode. An `od -c` dump of the raw bytes settled it in one command. **Cross-checks are only independent if they do not share a mechanism** — and when a measurement must be right, read the bytes rather than something derived from them. |
| 2026-12-16 | **A plausible number is the dangerous kind of wrong.** "76 CR bytes" was believable enough to act on for several steps; had the broken check returned 0 or a million I would have questioned it immediately. The habit that would have caught it in seconds is the one from the argon2 mutation test: run the check against a case you *know* is bad and a case you *know* is good before trusting what it says about the case in question. A measuring instrument needs calibrating too — see [the mutation-testing lesson](#10-lessons-learned-living-record) above. |
| 2026-12-16 | **The real bug was the quiet one next door.** While chasing line endings that were never wrong, the genuine defect sat in plain sight in the same output: the scripts were staged as mode `100644`, because Windows Git does not record `chmod +x`. Cron on the VPS would have failed with "Permission denied" — a problem that only shows up in production, at 3am. Noise about an imagined fault is also cover for a real one; read the whole output, not just the part you are arguing with. |
| 2026-12-16 | **Row-level security turns a forbidden write into a silent no-op, not an error.** The password reset returned a session, spent the link, and changed nothing: the policy refused the UPDATE and Postgres reported `UPDATE 0` without complaint. An end-to-end test caught it only because it checked the *consequence* — can the new password sign in? — rather than the response. Where a policy governs a write, assert the affected row count; "the statement ran" is not "the row changed". |
| 2026-12-16 | **Test the outcome, not the response.** Every endpoint in this phase answered correctly while one of them did nothing at all. The check that found it was logging in with the new password afterwards. A 200 is the server's opinion of what happened. |
| 2026-12-16 | A catch-all `catch` around framework code will eventually swallow the framework's own control flow. Next signals `redirect()`, `notFound()` and request-time API bail-outs **by throwing**, so my error handler logged a prerender bail-out from `cookies()` as an application error. `unstable_rethrow` exists for this; the general habit is to re-throw what you do not recognise rather than convert everything into a 500. |
| 2026-12-16 | **An architecture decision is only cheap to reverse if nothing depends on the vendor.** Moving hosting from Vercel + Neon to a self-managed VPS — after B0, B1 and B2 were built — changed no application code at all, because the API lives inside the app behind a framework-free service layer (BD1) and nothing uses a provider-specific API. `DATABASE_URL` simply points somewhere else. The discipline that made it free was refusing provider conveniences while they still looked free. |
| 2026-12-16 | **I measured once, drew a conclusion, and wrote it into four documents before checking it.** A single unwarmed sample showed 33 ms for a made-up dummy hash against 42 ms for a real one, so I concluded that argon2 short-circuits on a fabricated hash. It does not: with a warm-up and nine samples, both cost 19.7 ms, and only a *malformed* string returns early (0.0 ms). The claim had already reached the code comments, the plan, this journal and a pull request description. One measurement is an anecdote — warm up, repeat, take the median, and be slower to write a finding down than to find it. |
| 2026-12-16 | **A test that asserts wall-clock time tests the machine.** My timing guard required more than 10 ms; locally argon2 took ~28 ms and it passed, on CI it took 8 ms and it failed. The property worth asserting was relative all along — that an unknown email costs about as much as a real verification — which holds on any hardware. |
| 2026-12-16 | **Mutation-test a test whose job is to catch a specific regression.** I broke the dummy hash deliberately to see the guard fire, and learned that my first version did not catch the case I wrote it for, while it did catch a different and more realistic one. A guard nobody has seen fail is a guess. (And the first attempt at that mutation silently matched nothing — `sed` against a string full of `$`. Check that your mutation landed before trusting what the test says.) |
| 2026-12-16 | A lint rule caught a naming hazard I would not have: a helper called `useSecureCookies` is read as a React Hook by `rules-of-hooks`. In a codebase with a convention, a name is part of the interface — `cookiesAreSecure` says the same thing and cannot be misread by tools or people. |
| 2026-12-16 | `import "server-only"` does its job too well for scripts and tests: it throws anywhere that is not a React server runtime, including `tsx` and Vitest. Both needed an explicit opt-in — `--conditions=react-server` for the seed, an alias to a stub for Vitest — which is better than weakening the guard, since the guard is what keeps server code out of the browser bundle. |
| 2026-12-16 | A security control is only proven by trying to break it as the role that will face it. Connecting as `continuum_app` and attempting the attacks — read another facility, move a learner across facilities, assign training inside someone else's facility, run DDL — turned "we wrote policies" into "the policies refuse these five things". Reading the SQL would have proved nothing. |
| 2026-12-16 | My first attempt to test the composite foreign key hit the *primary key* instead: the user/module pair I picked already had a row, so the insert failed for the wrong reason and looked like a pass. A negative test that fails for an unintended reason is a false negative — check the error, not just that there was one. |
| 2026-12-16 | `pg_stat_user_tables.n_live_tup` is updated asynchronously, so a seed that had just written 130 rows reported zero everywhere and looked broken. For "did my write land?", count the rows; the statistics views are for planning, not for proof. |
| 2026-12-16 | Denormalisation does not have to mean drift. Copying `facility_id` onto child tables for fast policy checks would normally risk disagreeing with `users`, but a composite foreign key to `users(id, facility_id)` makes the disagreement *impossible* rather than merely unlikely. Look for a constraint that makes the invariant true, instead of code that maintains it. |
| 2026-12-16 | Postgres lets a table's **owner** ignore its own row-level security. Any local setup that connects as the owner will show every isolation policy working while the deployed app is unprotected — which is why the app and the migrations now use different roles. |
| 2026-12-16 | A check that passes locally and fails in CI usually means the local machine has a file the repository does not. Here `tsc` needed Next's generated `LayoutProps` types from `.next/types` — git-ignored, present locally from earlier builds, absent on a fresh checkout. Test a build command the way CI sees the world: delete the generated and ignored files first. |
| 2026-12-16 | Scaffolding is a design task, not a chore. Deciding *where server code may be imported from* and *what happens when a variable is missing* before writing any feature means those answers are enforced by tools rather than remembered by people. |
| 2026-12-16 | Postgres superusers and table owners **bypass row-level security**. A local setup that connects as the owner would show every tenant-isolation policy passing while the deployed app was unprotected. The local database now creates a non-superuser role for exactly this reason — test a security control as the role that will actually face it. |
| 2026-12-16 | `NODE_ENV` has three values and cannot distinguish preview, staging and production — all three are `production`. Anything that must differ per deployment needs its own variable. |
| 2026-12-16 | On Windows, `new URL("..", import.meta.url).pathname` yields `/D:/Projects/...`, which Node's filesystem calls reject. The env check silently loaded *no* `.env` file and reported defaults as if they were real. Use `fileURLToPath()`. A tool that silently reports success is worse than one that fails. |
| 2026-12-16 | Two `.gitignore` files were in play, and the one nearer the file won: the root said `!.env.example` but `web/.gitignore` ignored `.env*`, so the template nobody could see was also the template nobody would receive. After writing a file that must be committed, verify with `git check-ignore -v`. |
| 2026-12-16 | Prove configuration works by changing it and inspecting the output. Building twice — once with indexing off, once on — showed the real `robots.txt` and absolute canonical URLs in each case. Reading the code would not have proved it. |
| 2026-11-30 | Look at a server before planning a deploy on it. A few read-only commands (`docker ps`, `ss -tlnp`, the proxy's labels and arguments) showed Traefik already owned ports 80/443. That changed the plan from "install Nginx" to "add one labelled container", and it also turned up an unrelated risk: a Redis port open to the internet. |
| 2026-11-30 | Write user guides from the running app, not from memory. Touring every screen before writing the client guide caught three wrong button names (e.g. a disabled module is switched back on with **Publish**, not "Re-enable"). Users follow the exact words on screen, so the guide has to match them. |
| 2026-11-30 | A **reverse proxy** is the front door: one program listens on 80/443 and forwards each request to the right app by its domain name. With Docker labels, every app describes its own door rules (domain, HTTPS, password), so adding or removing a site never touches the others. |
| 2026-11-19 | Requirements documents can contradict themselves (wireframe nav vs sitemap). Verifying requirements before planning caught it early. |
| 2026-11-19 | Hiding UI isn't security — tenant isolation must be enforced on the server. Frontend checks are for user experience only. |
| 2026-11-19 | Frameworks change fast: Next.js 16 ships its own docs inside `node_modules/next/dist/docs/`. Reading the docs for the installed version beats relying on memory. |
| 2026-11-19 | Server rendering can't see browser storage. Reading `localStorage` during the first render causes hydration mismatches, so browser-only data is read after hydration. |
| 2026-11-19 | React's development mode runs effects twice on purpose. It exposed a real race in the video adapter (an old cleanup removing the new source) — a bug that would also have hit fast navigation in production. |
| 2026-11-19 | Measure, don't assume: the sample video was 634.6 s, not the 596 s in the seed. Server-side clamping used the wrong value until it was measured. Bumping the mock DB version cleared the stale stored copy. |
| 2026-11-19 | Testing in a hidden browser tab revealed that animation frames pause there — which led to the `timeupdate` safety net. Real-world conditions find bugs unit tests don't. |
| 2026-11-19 | Next.js 16 keeps visited pages alive in the background. Code that assumes "navigating away unmounts the page" breaks: stale `loading` flags blocked a redirect and the video player tried to auto-play on return. Design components to be hidden and shown, not just mounted once. |
| 2026-11-19 | Two redirects racing (the guard's "signed out → login?next" vs. sign-out's "login?reason") produced the wrong page. A small "we're leaving on purpose" flag fixed it — watch for competing side effects reacting to the same state change. |
| 2026-11-19 | "Skip if busy" is a dangerous optimisation: dropping a save looked harmless until the dropped one was the important one. Prefer queuing over skipping when every write matters. |
| 2026-11-19 | The dev server passed but the production build failed (URL hooks outside `<Suspense>` on dynamic routes). Always run the production build before calling a phase done. |
| 2026-11-19 | Backend rules are easiest to test without the UI: `mock/learner.test.ts` checks "answer key never sent", attempt limits and completion in milliseconds. The same tests become the contract for the real API. |
| 2026-11-19 | A hidden screen-reader label (`sr-only`, absolutely positioned) escaped a scrolling table and made the whole page scroll sideways on phones. Fix: `position: relative` on the scroll container. Check layouts at phone width on every phase. |
| 2026-11-19 | Test tooling can mislead: a browser script that timed out kept running in the page and produced a confusing "paused at 29.6 s" reading. Before calling something a bug, reproduce it cleanly — here a clean rerun showed the player was correct. |
| 2026-11-19 | CSS grid items default to `min-width: auto`, so a wide table inside a one-column grid stretched the whole page on phones. `grid-cols-1` (= `minmax(0, 1fr)`) lets the column shrink and the table scroll inside its card. |
| 2026-11-19 | Hot reload doesn't always update a page that Next.js is keeping alive in the background — a stale class name looked like a failed fix. When a fix "doesn't work", reload before digging deeper. |
| 2026-11-19 | Deleting is the dangerous operation in a content editor. Designing "what happens to learner records?" first led to the reword-not-remove rule. |
| 2026-11-23 | "Looks the same" should be measured: fingerprinting computed styles of every element found 11 differences out of 803 — and one turned out to be a bug in the original. |
| 2026-11-23 | Adding a URL hook to a component in the root layout broke the production build (needs `<Suspense>`). Small changes to shared layout pieces have wide effects — rebuild after touching them. |
| 2026-11-24 | Next.js 16 rejects `new Date()` during prerender even in Client Components. Time-dependent output must happen at request time or in the browser after hydration. |
| 2026-11-24 | A text-transform script broke the generated code because it edited a string *after* computing positions in it — the offsets were stale. Apply edits in an order where earlier changes can't move later targets, and verify the output automatically. |
| 2026-11-24 | A review checklist (links, one h1, heading order, alt text, labels, favicon, robots/sitemap, phone width, keyboard) found six real issues that eyeballing the pages had missed. Automate the boring checks; look with human eyes for the rest. |
| 2026-11-24 | Test the unhappy path on purpose. An offline switch showed that a network error during the session check logged users out — a bug that only appears when things go wrong. |
| 2026-11-24 | A "Try again" button on "not found" is a small lie — retrying can never work. Decide UI behaviour by error *type*, not by "there was an error". |
| 2026-11-24 | Keyboard focus must go somewhere sensible when the thing it was on disappears (a closed menu). Scripted checks found it; a mouse user would never notice. |
| 2026-11-24 | Writing the handover doc caught claims the code didn't back up (the mock trusts "video completed"). Writing documentation is a review — check every sentence against the code. |
| 2026-11-24 | Record *what* was approved, not just *that* it was: an approval log listing each decision (and what stayed open) prevents "I thought we agreed…" later. |
