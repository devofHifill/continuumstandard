import { authedRoute, json, readJson } from "@/server/http/route";
import { parseOrThrow, profileSchema } from "@/server/http/schemas";
import { updateMyProfile } from "@/server/services/users";

/**
 * `PATCH /api/v1/me` — `updateMyProfile` (B3.6).
 *
 * Your name and job title, nothing else. Email is the sign-in identity and is managed by an
 * administrator; role and facility are what the permission model rests on. Anyone signed in
 * may call this, including a learner — it is the one account operation that is not
 * administration.
 */
export const PATCH = authedRoute(async (request, { context }) => {
  const input = await readJson(request, (v) => parseOrThrow(profileSchema, v));
  return json({ user: await updateMyProfile(context, input) });
});
