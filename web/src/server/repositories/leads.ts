import "server-only";
import { createHash } from "node:crypto";
import { leads } from "../db/schema";
import type { Tx } from "../db/context";
import { LEAD_DUPLICATE_WINDOW_MS, type CleanLead } from "@/lib/leads";
import { isUniqueViolation } from "../db/errors";
import { ID_PREFIXES } from "../db/ids";

/**
 * Demo requests (B6.3).
 *
 * Written by strangers, read by a Super Admin. The policies from B1.3 already allow exactly
 * that \u2014 `leads_insert` is `WITH CHECK (true)` and `leads_select` requires `app.is_super_admin()`
 * \u2014 so B6.3 needed no migration at all, which was worth verifying rather than assuming.
 *
 * ## Why nothing here calls `.returning()`
 *
 * Because it fails. Proven against the running database:
 *
 * ```
 * INSERT INTO leads (...) VALUES (...) RETURNING id;
 * ERROR:  new row violates row-level security policy for table "leads"
 * ```
 *
 * An anonymous caller may *write* a lead and may not *read* one, and `RETURNING` is a read —
 * which also shapes how duplicates are suppressed below.
 */

export interface LeadWrite {
  id: string;
  /** False when this exact enquiry was already filed moments ago. Never told to the caller. */
  created: boolean;
}

/**
 * File a demo request, at most once per address per minute.
 *
 * The mock keeps one enquiry when the same person submits twice inside a minute — a
 * double-click, or a retry on a slow connection — and the server has to agree, because the
 * mock's tests become the contract suite in B8.1 (BD12).
 *
 * **The obvious implementation cannot work here.** "Look for a recent one, then insert" needs a
 * SELECT on `leads`, and an anonymous caller has none: `leads_select` requires a Super Admin.
 * Widening that policy to allow the check would hand every visitor a way to ask "has this
 * address enquired recently?", which is a worse trade than the problem.
 *
 * So the id *is* the deduplication: a hash of the address and the current minute. The primary
 * key decides, exactly as the unique index decides which checkpoint answer wins in B4.4 — no
 * read, no race, nothing to widen. Two simultaneous submissions produce one row without either
 * request having to look first.
 *
 * **`ON CONFLICT DO NOTHING` cannot be used to absorb the clash**, which was not obvious and
 * cost a round of testing. It is a *read*: Postgres has to find the conflicting row, so it needs
 * a SELECT policy, and an anonymous caller has none. Proven by running the identical statement
 * two ways as `continuum_app` with no identity set:
 *
 * ```
 * INSERT INTO leads (...) VALUES (...);                          -- INSERT 0 1
 * INSERT INTO leads (...) VALUES (...) ON CONFLICT (id) DO NOTHING;
 * -- ERROR:  new row violates row-level security policy for table "leads"
 * ```
 *
 * The message is actively misleading — the policy it names is `WITH CHECK (true)`, which cannot
 * refuse anything — because Postgres reports the missing SELECT as a WITH CHECK failure. So the
 * clash is caught instead, by its error code, using the cause-chain walk from `db/errors.ts`.
 *
 * The honest limitation: two clicks either side of a minute boundary are two rows. The mock's
 * sliding window has the same rough edge from the other direction, and a second genuine enquiry
 * is more valuable than a tidy table.
 */
export async function insertLead(tx: Tx, lead: CleanLead, now: Date): Promise<LeadWrite> {
  const minute = Math.floor(now.getTime() / LEAD_DUPLICATE_WINDOW_MS);
  const id = `${ID_PREFIXES.lead}-${createHash("sha256").update(`${lead.email}:${minute}`).digest("hex").slice(0, 24)}`;

  try {
    // A savepoint, not a bare try. In Postgres a failed statement poisons its whole
    // transaction: catching the error is not enough, because every statement after it fails
    // with "current transaction is aborted" — and the activity row is written in this same
    // transaction, deliberately (B3.7). `tx.transaction` issues SAVEPOINT / ROLLBACK TO, so the
    // clash is contained and the outer transaction survives it intact.
    await tx.transaction(async (inner) => {
      await inner.insert(leads).values({
        id,
        name: lead.name,
        email: lead.email,
        organization: lead.organization,
        phone: lead.phone ?? null,
        facilities: lead.facilities ?? null,
        message: lead.message ?? null,
        source: lead.source,
      });
    });
  } catch (error) {
    // The same address, the same minute: somebody double-clicked, or two requests raced. The
    // row that won holds the same enquiry, so there is nothing to report and nothing to retry.
    // Anything else is a real fault and must surface as one.
    if (!isUniqueViolation(error)) throw error;
    return { id, created: false };
  }

  return { id, created: true };
}
