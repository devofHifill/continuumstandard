import { authedRoute, json } from "@/server/http/route";
import { listMyTraining } from "@/server/services/training";

/**
 * `GET /api/v1/me/training` — `listMyTraining` (B4.7).
 *
 * One request for the whole training list: each row already carries its status, progress,
 * attempt history and next step, so the dashboard draws itself without a request per card.
 * The alternative — a list of ids the client then fetches one by one — turns one page into
 * a dozen round trips and lets the cards disagree with each other while they load.
 */
export const GET = authedRoute(async (_request, { context }) => {
  return json({ items: await listMyTraining(context) });
});
