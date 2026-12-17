import { authedRoute, json } from "@/server/http/route";
import { getLearnerReport } from "@/server/services/training";

/**
 * `GET /api/v1/learners/:id/report` — `getLearnerReport` (B4.7).
 *
 * One learner's full record: every assignment with its progress, decisions and attempts. It is
 * built by the same code as the learner's own view, so the report and the learner's screen can
 * never tell different stories. The reader is an administrator, so rationales are included.
 *
 * A learner in another facility is "not found" (`managedPerson`, from B3) — the id in the path
 * grants nothing.
 */
export const GET = authedRoute(async (_request, { context, params }) => {
  const { id } = await params;
  return json({ report: await getLearnerReport(context, id) });
});
