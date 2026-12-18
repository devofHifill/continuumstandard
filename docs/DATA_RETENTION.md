# Data retention and personal data

**Scope §13.2 — "input validation, no PHI, limited personal data". Backend task B6.6.**
Written 2026-12-18 against the schema as built (migrations `0000_tables` through `0006_rate_limit_rls`).
One gap it found — the missing RLS on `rate_limit_attempts` — was fixed the same day; §5 says so.

This is an **engineering inventory**, not legal advice. It records what the system actually
stores, who can read it and what is actually deleted — so that whoever decides the retention
periods is deciding from facts rather than from assumptions. **The periods themselves, and the
legal basis for them, are the client's to set**, with their own counsel; the open questions are
collected at the end.

Every claim below was checked against the running database and the source, not recalled. Where
the honest answer is "nothing happens yet", it says so.

---

## 1. The headline

**Today, this application deletes almost nothing.** Two cleanup functions exist and **neither is
ever called**. Expiry is not deletion: an expired session is refused at sign-in, but its row
stays. For a system holding no patient data and little sensitive personal data this is a
tolerable starting position — but it is a starting position, not a policy, and it should not
meet real client data without the decisions in §7 being taken.

---

## 2. No PHI, and where that boundary actually sits

The platform trains **staff**. It stores no patient names, no diagnoses, no treatment records —
nothing that would make it a system holding protected health information. That is a property of
the data model, not a promise in a document: there is no table, and no column, in which patient
data could be recorded as designed.

**The boundary is not automatic, though, and it is worth naming the two places it could be
crossed by accident:**

| Where | How it could happen | What protects it today |
|---|---|---|
| `leads.message` | A prospective client describes their situation in the demo form and names a resident | Nothing. It is free text a stranger typed, capped at 2,000 characters |
| `training_modules.description`, scenario text, checkpoint rationales | An author writes a scenario from a real case and leaves identifying detail in | Nothing technical. Editorial judgement only |

Neither is a flaw to fix in code — a free-text field is a free-text field. Both are worth a line
in the client's own staff guidance, and `leads.message` is the one that is genuinely outside the
client's control, since anyone on the internet can write into it.

---

## 3. What is stored, and who can read it

Personal data only. Tables holding nothing about a person (`training_modules`,
`scenario_videos`, `decision_checkpoints`, `checkpoint_options`, `knowledge_assessments`,
`assessment_questions`, `answer_options`) are left out.

| Table | Personal data | Who can read it | Deleted when |
|---|---|---|---|
| `users` | Name, work email, job title, role, facility, **argon2id password hash** | The person themself; their facility's admins; Super Admins | **Never.** Deactivation sets `status` and ends sessions — the row stays |
| `facilities` | Contact name, contact email, phone | That facility's admins; Super Admins | **Never** |
| `sessions` | SHA-256 of the session token, timestamps | Nobody through the API | `deleteExpiredSessions()` exists — **nothing calls it**. Sign-out deletes one row |
| `auth_tokens` | SHA-256 of an invite or reset token | Nobody through the API | `deleteDeadAuthTokens()` exists — **nothing calls it**. A used token is marked, not removed |
| `learner_progress` | Who watched what, how far, when | The learner; their facility's admins; Super Admins | **Never** |
| `assessment_attempts` | Score, pass/fail, when | The learner; their facility's admins; Super Admins | **Never** |
| `attempt_answers` | Which option a named learner chose on each question | Same | **Never** |
| `checkpoint_responses` | Which option a named learner chose at each decision point | Same | **Never** |
| `training_assignments` | Who assigned what to whom | Same | **Never** |
| `leads` | Name, work email, organization, phone, facility count, **free-text message**, source | **Super Admins only** | **Never.** A `leads_delete` policy exists, but no code path uses it |
| `activity_events` | **Names and scores in free prose** — see §4 | Facility admins see their facility's; Super Admins see all | **Never** |
| `rate_limit_attempts` | SHA-256 of an email address or an IP — see §5 | No endpoint exposes it; RLS enabled, policies permissive — see §5 | Pruned **lazily** — see §5 |

**Two structural protections that are worth more than the table above suggests.** Every row with
a `facility_id` is behind row-level security, so one facility's administrator cannot read
another's learners even if the application has a bug (BD5). And `leads` is readable by Super
Admins alone: the public form can write to it, but **cannot read back what it just wrote** —
verified by inserting as the app role with no identity set and getting `count = 0`.

---

## 4. The activity feed is a personal-data store, and a denormalised one

This is the finding most likely to matter later, and it is not obvious from the schema.

`activity_events.message` is **English prose with names interpolated into it**. What the
templates in `services/` produce, with this project's seeded people:

```
Alex Rivera scored 80% on De-escalation Fundamentals
Dana Whitfield assigned De-escalation Fundamentals to Alex Rivera
Dana Whitfield deactivated Priya Nair
Demo request from Jo Patel (Acme Recovery)
```

So a person's name — and in one case their **assessment score** — is copied into a text column
that no foreign key connects back to them. The consequences:

- Deleting a `users` row would **not** remove that person's name from the feed.
- There is no query that finds "every row mentioning this person" reliably, only a text search.
- An administrator who loses access to a facility still cannot read its feed (RLS covers
  `activity_events` by `facility_id`), but lead rows carry `facility_id IS NULL`, so the demo
  feed is Super-Admin-only by the same policy.

This was a deliberate trade when the feed was built — a readable sentence written once beats
reassembling it from joins on every page load, and the feed is append-only history. **It is the
right design for a feed and the wrong design for erasure**, and that tension should be recorded
now rather than discovered during a deletion request.

---

## 5. The rate-limit table, which looks worse than it is

`rate_limit_attempts.bucket` is counted per email address and per IP, so it reads like a log of
who submitted what from where. It is not, quite:

```ts
createHash("sha256").update(`${action}:${identifier.toLowerCase()}`).digest("hex")
```

The address and the IP are **hashed, never stored in the clear**, and the table holds no other
column that identifies anyone — just the bucket and a timestamp.

**Being honest about how much that is worth: the hash is unsalted.** Anyone with the table and a
guess can confirm that guess by computing one hash. It is a pseudonym, not anonymisation, and it
should be described that way. Salting would break the design — the whole point is that the same
address produces the same bucket on the next request — so the right answer is a short retention
period, not a different hash.

**It was the one table in the database without row-level security** — fixed in migration
`0006_rate_limit_rls`, on the same day this note first recorded it. Not by decision but by
sequence: RLS arrived in `0001`, the table in `0002`, and nothing connected them. **All 19 tables
now have RLS enabled**, and a test asserts it so the next one cannot repeat this.

Being clear about what that fix is worth: the policies are **permissive** (`true`), because the
table has no `facility_id` and no `user_id` — the bucket is a hash — so there is nothing to scope
a policy *by*, and the limiter runs before anyone has an identity at all. It adds no isolation.
What it adds is a checkable invariant, a table that would gain any future scoping column with
policies already visible, and one genuine tightening: **`UPDATE` is now refused**, since the
limiter only inserts, counts and deletes, and an attempt is a fact at a point in time. The
`UPDATE` grant was revoked too, because RLS alone refuses an update by silently matching zero
rows, while the missing grant raises an error — the loud lock and the quiet one, kept together.

**Pruning is lazy, which is a real gap.** `recordAttempt` deletes rows older than the window
*for the bucket it is touching*, and only then. A bucket nobody touches again keeps its rows
indefinitely: the single failed sign-in attempt against an address that never returns is still
there a year later. Nothing sweeps the table as a whole.

---

## 6. Backups, which outlive deletion by design

B9.2 provides a nightly `pg_dump` copied off-box. Whatever retention is chosen for the live
database, **deleting a row does not remove it from yesterday's dump**, and the dumps are the
reason the data survives a failed disk. Any deletion commitment made to a client has to be
written in terms of the backup rotation, not just the live database — "removed within 30 days"
is a claim about both or it is not true.

The rotation period is not yet set. It belongs with the off-box destination decision, still open
in B9.2.

---

## 7. What needs deciding, and what it would take

None of this is built, because **retention periods are a client decision and the scope item is a
note, not a job**. Recorded here so the decision has somewhere to land.

| Question for the client | Engineering cost once answered |
|---|---|
| How long should a **lead** be kept after it is handled? | Small. A `leads_delete` policy already exists for Super Admins; it needs a code path and a button |
| How long after a learner **leaves** should their training record be kept? | Likely the longest period here — a completion record is the thing the facility is buying, and may be evidence of compliance training. Probably years, and probably the client's regulator decides, not us |
| Should a **departed learner's name** be removed from the activity feed? | Not small, because of §4. Either the feed is pruned by age, or messages are rewritten to reference ids and rendered at read time |
| How long should **expired sessions and used tokens** be kept? | None — the functions are written. This is the one item needing no decision at all |
| How long should **rate-limit rows** be kept? | Small: one scheduled sweep of the whole table |
| ~~Should `rate_limit_attempts` get the RLS policy every other table has?~~ | **Done** — migration `0006_rate_limit_rls`, 2026-12-18. See §5 for what it is and is not worth |

**The two items needing no client input** are the sessions/tokens cleanup and the rate-limit
sweep. Both are already-written or one-query jobs, and both want the same thing: somewhere for a
periodic task to run. The VPS has cron and B9.2 is already putting backup lines in it, so that
is where this belongs — **B9.7's runbook is the natural home, and it should not be invented
twice**. Recorded as such rather than built here, because adding a scheduler is a deployment
change and B6.6 asked for a note.

---

## 8. Summary for the client, in one paragraph

The platform stores staff names, work email addresses, job titles, training progress and
assessment results, plus the contact details on each facility and whatever a prospective client
types into the demo form on the public website. It stores **no patient data of any kind**.
Passwords are stored only as argon2id hashes (OWASP's recommended parameters: m=19456 KiB, t=2, p=1) and session tokens only as SHA-256 hashes, so
neither can be read back from the database. A facility's administrators can see only their own
facility's people; demo requests from the website can be read by the platform owner alone.
**Nothing is currently deleted automatically**, which is why the retention periods above need
setting before real data arrives.
