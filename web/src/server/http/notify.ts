import "server-only";
import { serverEnv } from "../env";
import type { Notification } from "../services/users";

/**
 * Where invite and reset links go until email exists (B6.2).
 *
 * Logged in local development only, so the whole flow can be walked without a mail provider.
 * Never anywhere else: an invite link in a log file is a live credential, and a deployed log
 * is read by more people and kept for longer than anyone writing this line expects.
 *
 * The response never carries the link either, however convenient that would be for testing.
 * An API that hands the caller a link for somebody else's account is an account-takeover
 * endpoint wearing a helpful face.
 */
export function deliverInDevelopment(what: string, notification: Notification | null): void {
  if (!notification) return;
  if (serverEnv().APP_ENV !== "local") return;
  console.log(`[dev] ${what} for ${notification.to}: ${notification.link}`);
}
