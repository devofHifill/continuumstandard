import "server-only";
import { validatePassword } from "@/lib/auth/password";
import type { AuthTokenPurpose } from "@/lib/data/service";
import type { Session } from "@/lib/types";
import {
  hashPassword,
  verifyPassword,
  wasteTimeLikeAVerification,
} from "../auth/password";
import {
  createToken,
  hashToken,
  SESSION_LIFETIME_MS,
  SESSION_TOUCH_INTERVAL_MS,
  TOKEN_LIFETIME_MS,
} from "../auth/tokens";
import type { RequestContext } from "../db/context";
import { unauthenticated, validation } from "../http/errors";
import * as repo from "../repositories/auth";

/**
 * Authentication rules (B2.2–B2.5).
 *
 * Services throw `ServiceError`; they know nothing about HTTP, cookies or requests. The route
 * handlers translate. That boundary is what lets the same rules be tested without a server.
 */

/** One message for every sign-in failure. See `login` for why. */
const SIGN_IN_FAILED = "That email and password don't match an active account.";

/** One message for every unusable link. See `checkToken` for why. */
const LINK_UNUSABLE = "This link is no longer valid. Please request a new one.";

export interface LoginResult {
  session: Session;
  token: string;
  expiresAt: Date;
}

/**
 * Sign in (B2.2).
 *
 * Every failure — unknown email, wrong password, an account still waiting on its invite, a
 * deactivated person, a switched-off facility — returns the **same message**. Telling the
 * caller which one it was would let anyone test whether an address has an account here, and
 * for a behavioural-health employer that is information worth protecting on its own.
 *
 * The timing is levelled too: an unknown email still pays the cost of an argon2 verification,
 * so the two cases cannot be told apart by how long the answer takes.
 */
export async function login(email: string, password: string): Promise<LoginResult> {
  const account = await repo.findAccountByEmail(email);

  if (!account) {
    await wasteTimeLikeAVerification(password);
    throw unauthenticated(SIGN_IN_FAILED);
  }

  const passwordOk = await verifyPassword(account.passwordHash, password);

  // Checked after the password, so a wrong password and a deactivated account cost the same.
  const accountUsable =
    account.status === "ACTIVE" &&
    (account.role === "SUPER_ADMIN" || account.facilityIsActive === true);

  if (!passwordOk || !accountUsable) throw unauthenticated(SIGN_IN_FAILED);

  return startSession(account);
}

async function startSession(account: repo.AccountRow): Promise<LoginResult> {
  const token = createToken();
  const expiresAt = new Date(Date.now() + SESSION_LIFETIME_MS);
  await repo.createSession({ tokenHash: hashToken(token), userId: account.id, expiresAt });

  return {
    token,
    expiresAt,
    session: {
      userId: account.id,
      role: account.role,
      facilityId: account.facilityId,
      name: account.name,
      email: account.email,
    },
  };
}

/**
 * Who is this request from? (B2.2, B2.3)
 *
 * Returns null rather than throwing: plenty of callers simply want to know whether anyone is
 * signed in. Re-reads the account every time, so deactivating someone, or switching their
 * facility off, takes effect on their very next request (handover §2) — the reason BD4 chose
 * database sessions over JWTs.
 *
 * Also slides the expiry forward, at most once an hour per session, so an active user is not
 * signed out mid-afternoon while an abandoned session still lapses.
 */
export async function resolveSession(token: string | null): Promise<Session | null> {
  if (!token) return null;

  const tokenHash = hashToken(token);
  const session = await repo.findSession(tokenHash);
  if (!session) return null;

  if (session.expiresAt.getTime() <= Date.now()) {
    await repo.deleteSession(tokenHash);
    return null;
  }

  const account = await repo.findAccountById(session.userId);
  const stillUsable =
    account &&
    account.status === "ACTIVE" &&
    (account.role === "SUPER_ADMIN" || account.facilityIsActive === true);

  if (!stillUsable) {
    await repo.deleteSessionsForUser(session.userId);
    return null;
  }

  if (Date.now() - session.lastSeenAt.getTime() > SESSION_TOUCH_INTERVAL_MS) {
    await repo.touchSession(tokenHash, new Date(Date.now() + SESSION_LIFETIME_MS));
  }

  return {
    userId: account.id,
    role: account.role,
    facilityId: account.facilityId,
    name: account.name,
    email: account.email,
  };
}

export async function logout(token: string | null): Promise<void> {
  if (token) await repo.deleteSession(hashToken(token));
}

/**
 * Ask for a password-reset link (B2.5).
 *
 * Resolves the same way whatever happens — unknown address, deactivated account, mail
 * failure. The caller learns nothing about who has an account. The link is only created and
 * sent when there is an active account to send it to.
 *
 * Returns the link for the caller to send. Email delivery arrives in B6.2; until then the
 * route handler logs it in development and discards it elsewhere.
 */
export async function requestPasswordReset(
  email: string,
  baseUrl: string,
): Promise<{ to: string; name: string; link: string } | null> {
  const account = await repo.findAccountByEmail(email);
  if (!account || account.status !== "ACTIVE") return null;
  if (account.role !== "SUPER_ADMIN" && account.facilityIsActive !== true) return null;

  // Asking again invalidates the previous link, so an old email cannot be used later.
  await repo.expireAuthTokens(account.id, "RESET");

  const token = createToken();
  await repo.createAuthToken({
    tokenHash: hashToken(token),
    userId: account.id,
    purpose: "RESET",
    expiresAt: new Date(Date.now() + TOKEN_LIFETIME_MS.RESET),
  });

  return { to: account.email, name: account.name, link: `${baseUrl}/reset-password?token=${token}` };
}

/** Create an invite link for a newly added account (used by B3.4/B3.5). */
export async function createInviteLink(
  userId: string,
  baseUrl: string,
): Promise<string> {
  await repo.expireAuthTokens(userId, "INVITE");
  const token = createToken();
  await repo.createAuthToken({
    tokenHash: hashToken(token),
    userId,
    purpose: "INVITE",
    expiresAt: new Date(Date.now() + TOKEN_LIFETIME_MS.INVITE),
  });
  return `${baseUrl}/set-password?token=${token}`;
}

/**
 * Check a link before showing its form (B2.4).
 *
 * Unknown, already used, expired, or the wrong kind of link all give the **same** message.
 * Distinguishing them would turn the endpoint into an oracle for guessing valid tokens.
 */
export async function checkToken(
  token: string,
  purpose: AuthTokenPurpose,
): Promise<{ name: string; email: string }> {
  const row = await repo.findAuthToken(hashToken(token));
  if (
    !row ||
    row.purpose !== purpose ||
    row.usedAt !== null ||
    row.expiresAt.getTime() <= Date.now()
  ) {
    throw validation(LINK_UNUSABLE);
  }
  return { name: row.userName, email: row.userEmail };
}

/**
 * Spend a link, set the password and sign in (B2.4).
 *
 * An invite also activates the account: INVITED means "has not set a password yet", so
 * setting one is exactly what makes the account usable (D8).
 */
export async function completeToken(
  token: string,
  purpose: AuthTokenPurpose,
  newPassword: string,
): Promise<LoginResult> {
  const problem = validatePassword(newPassword);
  if (problem) throw validation(problem);

  const tokenHash = hashToken(token);
  const row = await repo.findAuthToken(tokenHash);
  if (
    !row ||
    row.purpose !== purpose ||
    row.usedAt !== null ||
    row.expiresAt.getTime() <= Date.now()
  ) {
    throw validation(LINK_UNUSABLE);
  }

  const claimed = await repo.consumeAuthToken({
    tokenHash,
    userId: row.userId,
    passwordHash: await hashPassword(newPassword),
    activate: purpose === "INVITE",
  });
  // Lost the race against a simultaneous submission of the same link.
  if (!claimed) throw validation(LINK_UNUSABLE);

  const account = await repo.findAccountById(row.userId);
  if (!account) throw validation(LINK_UNUSABLE);

  return startSession(account);
}

/**
 * Change your own password (B2.3).
 *
 * Requires the current one, so someone who walks up to an unlocked laptop cannot lock the
 * owner out. Every other session ends, which is the honest reading of "my password may have
 * been compromised".
 */
export async function changePassword(
  ctx: RequestContext,
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  const problem = validatePassword(newPassword);
  if (problem) throw validation(problem);

  const account = await repo.findAccountById(ctx.userId);
  if (!account) throw unauthenticated();

  if (!(await verifyPassword(account.passwordHash, currentPassword))) {
    throw validation("That isn't your current password.");
  }

  await repo.setPassword(ctx.userId, await hashPassword(newPassword));
}
