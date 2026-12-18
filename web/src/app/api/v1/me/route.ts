import { authedRoute, json, readJson } from "@/server/http/route";
import { parseOrThrow, profileSchema } from "@/server/http/schemas";
import { getMyProfile, updateMyProfile } from "@/server/services/users";

/**
 * `PATCH /api/v1/me` — `updateMyProfile` (B3.6).
 *
 * Your name and job title, nothing else. Email is the sign-in identity and is managed by an
 * administrator; role and facility are what the permission model rests on. Anyone signed in
 * may call this, including a learner — it is the one account operation that is not
 * administration.
 */
/**
 * `GET /api/v1/me` — `getMyProfile` (B7.5).
 *
 * The profile page used to fetch a user *by id* and pass its own session's id. Same answer,
 * except that a by-id route can in principle be asked for somebody else's row and so needs a
 * rule saying it must not be. This one cannot be asked the question.
 */
export const GET = authedRoute(async (_request, { context }) => {
  return json({ user: await getMyProfile(context) });
});

export const PATCH = authedRoute(async (request, { context }) => {
  const input = await readJson(request, (v) => parseOrThrow(profileSchema, v));
  return json({ user: await updateMyProfile(context, input) });
});
