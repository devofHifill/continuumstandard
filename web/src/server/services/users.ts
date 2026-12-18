import "server-only";
import type { AdminInput, FacilityLearnerRow, LearnerInput } from "@/lib/data/service";
import type { Facility, Role, User, UserStatus } from "@/lib/types";
import { createToken, hashToken, TOKEN_LIFETIME_MS } from "../auth/tokens";
import { withRequestContext, type RequestContext, type Tx } from "../db/context";
import { ID_PREFIXES, newId } from "../db/ids";
import { notFound, validation } from "../http/errors";
import { requireAdmin, requireSuperAdmin, resolveFacility } from "../http/guards";
import * as accounts from "../repositories/accounts";
import { actorName, recordEvent } from "../repositories/activity";
import { deleteSessionsForUser, issueTokenInTx } from "../repositories/auth";

/**
 * People: Facility Admins (B3.4), learners (B3.5) and your own profile (B3.6).
 *
 * The two administrative flows are deliberately the same code with different guards, because
 * they are the same operation seen from two levels: a Super Admin adds administrators to a
 * facility, a Facility Admin adds learners to theirs. Keeping them together is what stops the
 * rules — invite on create, re-invite on an email change, sessions ended on deactivation —
 * from drifting apart between the two screens.
 *
 * Every write is one transaction holding the change, any link it issues, any sessions it ends
 * and the activity line that records it (B3.7).
 */

/**
 * What the caller should send. B6.2 turns this into one of the templates in `server/mail`.
 *
 * `name` is here because every template greets the recipient, and the service holds the user
 * record anyway — asking the route to fetch it again, after the transaction that created the
 * account has closed, would be a second query for something we already had.
 */
export interface Notification {
  to: string;
  name: string;
  link: string;
}

export interface CreatedPerson {
  user: User;
  invite: Notification;
}

/**
 * A person of a given role that this caller may act on.
 *
 * Row-level security has already removed other facilities from view, so a learner in another
 * facility simply is not here and `findUser` returns null — which is why the answer is 404 and
 * not 403 (handover §2). The role check is the application's own: a Facility Admin can see
 * their colleague's row, and an admin is not a learner, so `setLearnerActive` on another
 * admin must be "not found" rather than a quiet success on the wrong kind of account.
 *
 * Exported since B4.3, so assigning training scopes learners by exactly this rule rather
 * than by a second copy of it that could drift.
 */
export async function managedPerson(tx: Tx, id: string, role: Role, what: string): Promise<User> {
  const user = await accounts.findUser(tx, id);
  if (!user || user.role !== role) throw notFound(`${what} not found.`);
  return user;
}

/** Issue an invite link inside the caller's transaction, replacing any unused one. */
async function issueInvite(tx: Tx, user: User, baseUrl: string): Promise<Notification> {
  const token = createToken();
  await issueTokenInTx(tx, {
    tokenHash: hashToken(token),
    userId: user.id,
    purpose: "INVITE",
    expiresAt: new Date(Date.now() + TOKEN_LIFETIME_MS.INVITE),
  });
  return { to: user.email, name: user.name, link: `${baseUrl}/set-password?token=${token}` };
}

/**
 * Turn a duplicate email into the message the form should show.
 *
 * The check in `emailTaken` cannot be trusted on its own: it runs behind row-level security,
 * so a Facility Admin asking about an address held by someone in *another* facility is told,
 * truthfully from where they stand, that it is free. Only the platform-wide unique index sees
 * everything, so the insert is attempted and its failure translated here. The friendly check
 * still runs first, because it gives the same message without burning a transaction.
 */
async function withEmailConflict<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (accounts.isUniqueViolation(e, accounts.EMAIL_UNIQUE_INDEX)) {
      throw validation("That email address is already in use.");
    }
    throw e;
  }
}

/** Create an INVITED account and its first invite link (D8: nobody sets another's password). */
async function addPerson(
  ctx: RequestContext,
  args: { role: Extract<Role, "FACILITY_ADMIN" | "LEARNER">; facilityId: string; input: LearnerInput; baseUrl: string },
): Promise<CreatedPerson> {
  return withEmailConflict(() =>
    withRequestContext(ctx, async (tx) => {
      if (await accounts.emailTaken(tx, args.input.email)) {
        throw validation("That email address is already in use.");
      }

      const user = await accounts.insertUser(tx, {
        id: newId(ID_PREFIXES.user),
        role: args.role,
        facilityId: args.facilityId,
        name: args.input.name,
        email: args.input.email,
        jobTitle: args.input.jobTitle,
        // INVITED means "no password yet", which is exactly why they cannot sign in (B2.2).
        status: "INVITED",
      });

      const invite = await issueInvite(tx, user, args.baseUrl);

      await recordEvent(tx, {
        type: "USER_CREATED",
        actorId: ctx.userId,
        facilityId: args.facilityId,
        message: `${await actorName(tx, ctx.userId)} added ${
          args.role === "LEARNER" ? "learner" : "Facility Admin"
        } ${user.name}`,
      });

      return { user, invite };
    }),
  );
}

/**
 * Edit a person's details.
 *
 * An email change on an account that has not been claimed yet re-issues the invite, because
 * the old email is where the old link went and that link must stop working (handover §3).
 * Changing the address of an account that *is* claimed does not re-invite: that person has a
 * password already. A real system should confirm the new address before sign-in moves to it —
 * recorded as a known gap, not solved here.
 */
async function editPerson(
  ctx: RequestContext,
  args: { id: string; role: Extract<Role, "FACILITY_ADMIN" | "LEARNER">; what: string; input: LearnerInput; baseUrl: string },
): Promise<{ user: User; invite: Notification | null }> {
  return withEmailConflict(() =>
    withRequestContext(ctx, async (tx) => {
      const existing = await managedPerson(tx, args.id, args.role, args.what);

      if (
        args.input.email !== existing.email.toLowerCase() &&
        (await accounts.emailTaken(tx, args.input.email, args.id))
      ) {
        throw validation("That email address is already in use.");
      }

      const user = await accounts.updateUserRow(tx, args.id, {
        name: args.input.name,
        email: args.input.email,
        jobTitle: args.input.jobTitle ?? null,
      });

      const reinvite =
        user.email.toLowerCase() !== existing.email.toLowerCase() && user.status === "INVITED";

      return { user, invite: reinvite ? await issueInvite(tx, user, args.baseUrl) : null };
    }),
  );
}

/**
 * Deactivate or reactivate a person.
 *
 * Deactivating keeps every record and ends every session (handover §3). Reactivating returns
 * them to ACTIVE only if they ever set a password — otherwise to INVITED, because an ACTIVE
 * account with no password hash can never sign in and would look like a fault rather than an
 * invitation nobody accepted.
 */
async function setPersonActive(
  ctx: RequestContext,
  args: { id: string; role: Extract<Role, "FACILITY_ADMIN" | "LEARNER">; what: string; active: boolean },
): Promise<User> {
  return withRequestContext(ctx, async (tx) => {
    const existing = await managedPerson(tx, args.id, args.role, args.what);

    const status: UserStatus = args.active
      ? (await accounts.hasPassword(tx, args.id))
        ? "ACTIVE"
        : "INVITED"
      : "DEACTIVATED";

    const user = await accounts.updateUserRow(tx, args.id, { status });
    if (!args.active) await deleteSessionsForUser(args.id, tx);

    await recordEvent(tx, {
      type: args.active ? "USER_REACTIVATED" : "USER_DEACTIVATED",
      actorId: ctx.userId,
      facilityId: existing.facilityId,
      message: `${await actorName(tx, ctx.userId)} ${args.active ? "reactivated" : "deactivated"} ${user.name}`,
    });

    return user;
  });
}

/** Send a fresh invite to someone who has not set a password yet. */
async function resendPersonInvite(
  ctx: RequestContext,
  args: { id: string; role: Extract<Role, "FACILITY_ADMIN" | "LEARNER">; what: string; baseUrl: string },
): Promise<Notification> {
  return withRequestContext(ctx, async (tx) => {
    const user = await managedPerson(tx, args.id, args.role, args.what);
    if (user.status !== "INVITED") {
      throw validation(
        user.status === "ACTIVE"
          ? `This ${args.what.toLowerCase()} has already set up their account.`
          : `This ${args.what.toLowerCase()} is deactivated. Reactivate them first.`,
      );
    }

    const invite = await issueInvite(tx, user, args.baseUrl);

    await recordEvent(tx, {
      type: "INVITE_SENT",
      actorId: ctx.userId,
      facilityId: user.facilityId,
      message: `${await actorName(tx, ctx.userId)} resent the invite to ${user.name}`,
    });

    return invite;
  });
}

// ── Facility Admins (B3.4, Super Admin only) ──────────────────────────────────

export async function listFacilityAdmins(ctx: RequestContext) {
  requireSuperAdmin(ctx);
  return withRequestContext(ctx, (tx) => accounts.listAdminRows(tx));
}

export async function createFacilityAdmin(
  ctx: RequestContext,
  input: AdminInput,
  baseUrl: string,
): Promise<CreatedPerson> {
  requireSuperAdmin(ctx);

  // The facility has to exist before the account can point at it, and "choose a facility" is
  // the message for both a missing and an unknown one — it is a form mistake either way.
  const facilityId = await withRequestContext(ctx, async (tx) => {
    const facility = await accounts.findFacility(tx, input.facilityId);
    if (!facility) throw validation("Choose a facility.");
    return facility.id;
  });

  return addPerson(ctx, { role: "FACILITY_ADMIN", facilityId, input, baseUrl });
}

export async function updateFacilityAdmin(
  ctx: RequestContext,
  id: string,
  input: Omit<AdminInput, "facilityId">,
  baseUrl: string,
) {
  requireSuperAdmin(ctx);
  return editPerson(ctx, { id, role: "FACILITY_ADMIN", what: "Facility Admin", input, baseUrl });
}

export async function setAdminActive(ctx: RequestContext, id: string, active: boolean) {
  requireSuperAdmin(ctx);
  return setPersonActive(ctx, { id, role: "FACILITY_ADMIN", what: "Facility Admin", active });
}

export async function resendAdminInvite(ctx: RequestContext, id: string, baseUrl: string) {
  requireSuperAdmin(ctx);
  return resendPersonInvite(ctx, { id, role: "FACILITY_ADMIN", what: "Facility Admin", baseUrl });
}

/**
 * "Reset access": email an active Facility Admin a reset link (B3.4).
 *
 * Only for an ACTIVE account. An invited one has no password to reset — resending the invite
 * is the right action, and saying so is more useful than a silent success. This is the one
 * place a RESET link is issued for somebody else, which is why migration 0003 keeps that to a
 * Super Admin: a Facility Admin who could do it for anyone they can see could take over an
 * account instead of merely inviting one.
 */
export async function sendAdminPasswordReset(
  ctx: RequestContext,
  id: string,
  baseUrl: string,
): Promise<Notification> {
  requireSuperAdmin(ctx);

  return withRequestContext(ctx, async (tx) => {
    const admin = await managedPerson(tx, id, "FACILITY_ADMIN", "Facility Admin");
    if (admin.status !== "ACTIVE") {
      throw validation(
        admin.status === "INVITED" ? "Resend the invite instead." : "Reactivate this admin first.",
      );
    }

    const token = createToken();
    await issueTokenInTx(tx, {
      tokenHash: hashToken(token),
      userId: admin.id,
      purpose: "RESET",
      expiresAt: new Date(Date.now() + TOKEN_LIFETIME_MS.RESET),
    });

    return { to: admin.email, name: admin.name, link: `${baseUrl}/reset-password?token=${token}` };
  });
}

// ── Learners (B3.5, Facility Admin in own facility; Super Admin must name it) ──

export async function listFacilityLearners(
  ctx: RequestContext,
  facilityId?: string,
): Promise<FacilityLearnerRow[]> {
  const fid = resolveFacility(ctx, facilityId);
  return withRequestContext(ctx, (tx) => accounts.listLearnerRows(tx, fid));
}

export async function createLearner(
  ctx: RequestContext,
  input: LearnerInput,
  facilityId: string | undefined,
  baseUrl: string,
): Promise<CreatedPerson> {
  const fid = resolveFacility(ctx, facilityId);
  return addPerson(ctx, { role: "LEARNER", facilityId: fid, input, baseUrl });
}

export async function updateLearner(
  ctx: RequestContext,
  id: string,
  input: LearnerInput,
  baseUrl: string,
) {
  requireAdmin(ctx);
  return editPerson(ctx, { id, role: "LEARNER", what: "Learner", input, baseUrl });
}

export async function setLearnerActive(ctx: RequestContext, id: string, active: boolean) {
  requireAdmin(ctx);
  return setPersonActive(ctx, { id, role: "LEARNER", what: "Learner", active });
}

export async function resendInvite(ctx: RequestContext, id: string, baseUrl: string) {
  requireAdmin(ctx);
  return resendPersonInvite(ctx, { id, role: "LEARNER", what: "Learner", baseUrl });
}

// ── Your own profile (B3.6, anybody signed in) ────────────────────────────────

/**
 * Edit your own name and job title (B3.6).
 *
 * Not your email: it is the sign-in identity, and letting someone change it without confirming
 * the new address would let them lock themselves out, or take over an address they do not own.
 * Not your role or facility either — those are what the whole permission model rests on.
 * The `users_update` policy allows `id = app.current_user_id()`, so this needs no widening.
 */
/**
 * The signed-in person's own record (B7.5).
 *
 * No id and no guard beyond being signed in: the only row it can return is the caller's own.
 * The profile page used to ask for a user *by id* and pass its own session's id, which is the
 * same answer reached by a route that could, in principle, be asked for somebody else's.
 */
export async function getMyProfile(ctx: RequestContext): Promise<User> {
  return withRequestContext(ctx, async (tx) => {
    const user = await accounts.findUser(tx, ctx.userId);
    // The session was valid a moment ago, so this means the account was deleted mid-session.
    if (!user) throw notFound("Your account could not be found.");
    return user;
  });
}

/**
 * The caller's own facility, or null for a Super Admin who belongs to none (B7.5).
 *
 * The sidebar shows the facility's name on every signed-in page, learners included — which is
 * why this is not `GET /facilities/:id`. `resolveFacility` requires an admin, so an id-taking
 * route would have had to grow a second authorisation rule for the one case that reads a name.
 * Scoping the route to "mine" removes the question instead of answering it twice.
 */
export async function getMyFacility(ctx: RequestContext): Promise<Facility | null> {
  if (!ctx.facilityId) return null;
  const facilityId = ctx.facilityId;
  return withRequestContext(ctx, (tx) => accounts.findFacility(tx, facilityId));
}

export async function updateMyProfile(
  ctx: RequestContext,
  input: { name: string; jobTitle?: string },
): Promise<User> {
  return withRequestContext(ctx, (tx) =>
    accounts.updateUserRow(tx, ctx.userId, {
      name: input.name,
      jobTitle: input.jobTitle ?? null,
    }),
  );
}
