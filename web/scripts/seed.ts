/**
 * `npm run db:seed` — load the synthetic seed into Postgres (B1.5).
 *
 * The data is **imported from the mock backend's own seed** rather than written out a second
 * time. One definition, two destinations: the browser's localStorage in mock mode, and
 * Postgres here. They cannot drift apart, the client preview and a staging database show the
 * same two facilities and the same people, and because the ids come across unchanged, the 74
 * tests written against the mock can become the contract suite for the real API (BD12).
 *
 * ⚠ All training content is SYNTHETIC PLACEHOLDER content (D14). Never replace it with
 * invented clinical advice.
 *
 * Connects as the schema **owner** (MIGRATION_DATABASE_URL), which is exempt from row-level
 * security — a seed has to write rows for every facility at once. The application's role
 * cannot do this, which is the point.
 *
 * Safe to re-run: it clears the tables it owns first. It refuses to run against production.
 */
import { fileURLToPath } from "node:url";
import { loadEnvConfig } from "@next/env";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { createSeed } from "../src/lib/data/mock/seed";
import { appEnvSchema, migrationEnvSchema } from "../src/server/env.schema";
import * as schema from "../src/server/db/schema";

loadEnvConfig(fileURLToPath(new URL("..", import.meta.url)), true, {
  info: () => {},
  error: console.error,
});

const appEnv = appEnvSchema.parse(process.env);
const { MIGRATION_DATABASE_URL } = migrationEnvSchema.parse(process.env);

if (appEnv.APP_ENV === "production") {
  console.error(
    "Refusing to seed: APP_ENV is production. Production holds real facilities and real\n" +
      "learners, and this script deletes every row it is about to replace. Staging is seeded\n" +
      "from this same synthetic data; production never is (docs/ENVIRONMENTS.md).",
  );
  process.exit(1);
}

const pool = new Pool({ connectionString: MIGRATION_DATABASE_URL });
const db = drizzle(pool, { schema, casing: "snake_case" });

const seed = createSeed();
const at = (iso: string) => new Date(iso);

/** Which facility a person belongs to — the facility_id denormalised onto their records. */
const facilityOf = new Map(seed.users.map((u) => [u.id, u.facilityId]));
function requireFacility(userId: string, what: string): string {
  const facilityId = facilityOf.get(userId);
  if (!facilityId) {
    throw new Error(`${what} belongs to ${userId}, who has no facility — seed data is wrong.`);
  }
  return facilityId;
}

/** checkpointId → which video, so a response can be traced back for its facility. */
const assessmentOf = new Map(seed.assessments.map((a) => [a.id, a]));

async function main() {
  console.log(`Seeding ${new URL(MIGRATION_DATABASE_URL).pathname.slice(1)} (APP_ENV=${appEnv.APP_ENV})`);

  await db.transaction(async (tx) => {
    // One statement, so order and foreign keys take care of themselves. RESTART IDENTITY is
    // not needed (ids are text), but CASCADE is: these tables reference each other.
    await tx.execute(sql`
      TRUNCATE TABLE
        ${schema.attemptAnswers}, ${schema.assessmentAttempts}, ${schema.checkpointResponses},
        ${schema.learnerProgress}, ${schema.trainingAssignments}, ${schema.answerOptions},
        ${schema.assessmentQuestions}, ${schema.knowledgeAssessments}, ${schema.checkpointOptions},
        ${schema.decisionCheckpoints}, ${schema.scenarioVideos}, ${schema.trainingModules},
        ${schema.activityEvents}, ${schema.leads}, ${schema.authTokens}, ${schema.sessions},
        ${schema.users}, ${schema.facilities}
      CASCADE
    `);

    await tx.insert(schema.facilities).values(
      seed.facilities.map((f) => ({
        id: f.id,
        name: f.name,
        contactName: f.contactName,
        contactEmail: f.contactEmail,
        phone: f.phone ?? null,
        isActive: f.isActive,
        createdAt: at(f.createdAt),
      })),
    );

    await tx.insert(schema.users).values(
      seed.users.map((u) => ({
        id: u.id,
        role: u.role,
        facilityId: u.facilityId,
        name: u.name,
        email: u.email,
        jobTitle: u.jobTitle ?? null,
        status: u.status,
        // Left null on purpose: argon2id hashing arrives with B2.1. Until then nobody can
        // sign in to the Postgres-backed app, and a fake hash would be worse than none.
        passwordHash: null,
        createdAt: at(u.createdAt),
      })),
    );

    await tx.insert(schema.trainingModules).values(
      seed.modules.map((m) => ({
        id: m.id,
        title: m.title,
        description: m.description,
        category: m.category,
        learningObjectives: m.learningObjectives,
        thumbnailUrl: m.thumbnailUrl,
        estimatedMinutes: m.estimatedMinutes,
        status: m.status,
        isPlaceholder: m.isPlaceholder,
        createdAt: at(m.createdAt),
        updatedAt: at(m.updatedAt),
      })),
    );

    await tx.insert(schema.scenarioVideos).values(
      seed.videos.map((v) => ({
        id: v.id,
        moduleId: v.moduleId,
        sourceUrl: v.sourceUrl,
        posterUrl: v.posterUrl ?? null,
        captionsUrl: v.captionsUrl ?? null,
        durationSec: v.durationSec,
      })),
    );

    await tx.insert(schema.decisionCheckpoints).values(
      seed.checkpoints.map((c) => ({
        id: c.id,
        videoId: c.videoId,
        timestampSec: c.timestampSec,
        prompt: c.prompt,
        generalRationale: c.generalRationale ?? null,
        sortOrder: c.sortOrder,
      })),
    );

    // Nested in the frontend type, a table of its own here — so a learner's answer can point
    // at a specific option with a foreign key (see src/server/db/schema/content.ts).
    await tx.insert(schema.checkpointOptions).values(
      seed.checkpoints.flatMap((c) =>
        c.options.map((o, i) => ({
          id: o.id,
          checkpointId: c.id,
          label: o.label,
          rationale: o.rationale ?? null,
          sortOrder: i,
        })),
      ),
    );

    await tx.insert(schema.knowledgeAssessments).values(
      seed.assessments.map((a) => ({
        id: a.id,
        moduleId: a.moduleId,
        passPercent: a.passPercent,
        maxAttempts: a.maxAttempts,
        createdAt: at(seed.modules.find((m) => m.id === a.moduleId)?.createdAt ?? new Date().toISOString()),
      })),
    );

    await tx.insert(schema.assessmentQuestions).values(
      seed.assessments.flatMap((a) =>
        a.questions.map((q, i) => ({
          id: q.id,
          assessmentId: a.id,
          text: q.text,
          feedback: q.feedback ?? null,
          sortOrder: i,
        })),
      ),
    );

    await tx.insert(schema.answerOptions).values(
      seed.assessments.flatMap((a) =>
        a.questions.flatMap((q) =>
          q.options.map((o, i) => ({
            id: o.id,
            questionId: q.id,
            label: o.label,
            isCorrect: o.isCorrect,
            sortOrder: i,
          })),
        ),
      ),
    );

    await tx.insert(schema.trainingAssignments).values(
      seed.assignments.map((a) => ({
        id: a.id,
        facilityId: a.facilityId,
        userId: a.userId,
        moduleId: a.moduleId,
        assignedById: a.assignedById,
        assignedAt: at(a.assignedAt),
      })),
    );

    await tx.insert(schema.learnerProgress).values(
      seed.progress.map((p) => ({
        userId: p.userId,
        moduleId: p.moduleId,
        facilityId: requireFacility(p.userId, `progress on ${p.moduleId}`),
        status: p.status,
        lastPositionSec: p.lastPositionSec,
        furthestSec: p.furthestSec,
        videoCompleted: p.videoCompleted,
        updatedAt: at(p.updatedAt),
        completedAt: p.completedAt ? at(p.completedAt) : null,
      })),
    );

    await tx.insert(schema.checkpointResponses).values(
      seed.checkpointResponses.map((r) => ({
        id: r.id,
        userId: r.userId,
        checkpointId: r.checkpointId,
        optionId: r.optionId,
        facilityId: requireFacility(r.userId, `checkpoint response ${r.id}`),
        answeredAt: at(r.answeredAt),
      })),
    );

    await tx.insert(schema.assessmentAttempts).values(
      seed.attempts.map((a) => ({
        id: a.id,
        userId: a.userId,
        assessmentId: a.assessmentId,
        facilityId: requireFacility(a.userId, `attempt ${a.id}`),
        scorePercent: a.scorePercent,
        passed: a.passed,
        submittedAt: at(a.submittedAt),
      })),
    );

    // `answers` is a questionId → optionId map in the frontend type; one row per answer here.
    const attemptAnswerRows = seed.attempts.flatMap((a) => {
      const assessment = assessmentOf.get(a.assessmentId);
      if (!assessment) throw new Error(`Attempt ${a.id} points at unknown assessment ${a.assessmentId}`);
      return Object.entries(a.answers).map(([questionId, optionId]) => ({
        attemptId: a.id,
        questionId,
        optionId,
      }));
    });
    if (attemptAnswerRows.length > 0) {
      await tx.insert(schema.attemptAnswers).values(attemptAnswerRows);
    }

    await tx.insert(schema.leads).values(
      seed.leads.map((l) => ({
        id: l.id,
        name: l.name,
        email: l.email,
        organization: l.organization,
        role: l.role ?? null,
        phone: l.phone ?? null,
        facilities: l.facilities ?? null,
        message: l.message ?? null,
        source: l.source ?? null,
        createdAt: at(l.createdAt),
      })),
    );

    await tx.insert(schema.activityEvents).values(
      seed.activity.map((e) => ({
        id: e.id,
        type: e.type,
        actorId: e.actorId,
        facilityId: e.facilityId,
        message: e.message,
        createdAt: at(e.createdAt),
      })),
    );
  });

  // Not seeded, deliberately:
  //   credentials — argon2id hashing belongs to B2.1; a placeholder hash would be a lie.
  //   authTokens and outbox — the mock's demo inbox exists so a browser demo can open an
  //     invite link without a mail server. Real tokens are hashed and emailed (B2.4, B6.2).
  // Real COUNT(*), not pg_stat_user_tables — those counters are updated asynchronously and
  // read as zero immediately after a load, which makes a successful seed look like a failure.
  const counts = await db.execute<{ table_name: string; rows: string }>(sql`
    SELECT c.relname AS table_name,
           (SELECT count(*) FROM pg_class WHERE false)::text AS ignored,
           (xpath('/row/c/text()',
                  query_to_xml(format('SELECT count(*) AS c FROM public.%I', c.relname),
                               false, true, '')))[1]::text AS rows
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r'
    ORDER BY c.relname
  `);
  console.log("\nRows per table:");
  for (const row of counts.rows) {
    console.log(`  ${String(row.table_name).padEnd(24)} ${row.rows}`);
  }
  console.log("\nPasswords are not seeded — B2.1 adds argon2id hashing.");
}

main()
  .then(() => pool.end())
  .catch(async (e) => {
    console.error("\nSeed failed:", e instanceof Error ? e.message : e);
    await pool.end();
    process.exit(1);
  });
