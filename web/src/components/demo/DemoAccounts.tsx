"use client";

import Link from "next/link";
import { Badge, Card, CardBody } from "@/components/ui";
import { useHydrated } from "@/lib/data/hooks";
import { latestEmailTo, listDemoAccounts, type DemoAccount } from "@/lib/data/mock/demo";
import { ROLE_LABEL } from "@/lib/auth/roles";

/**
 * The one-click account switcher on the sign-in page (demo only).
 *
 * It lives in its own module so a deployed build can leave it out entirely. `next.config.ts`
 * aliases this file to `DemoAccounts.absent.tsx` when `NEXT_PUBLIC_DEMO_TOOLS=false` — the
 * handover names this component specifically as something that "must be removed or disabled in
 * production", and while the flag already disabled it, measuring the bundle showed its markup
 * still shipped. Extracting it is what makes "removed" true rather than "hidden".
 *
 * It also reads the demo outbox: an `INVITED` account gets an "Open invite" link, which is a
 * live set-password link rendered into a page. Exactly right for a demo with no mail provider,
 * and exactly wrong anywhere else — which is the other reason this module should not exist in a
 * build that could be deployed.
 */
export function DemoAccounts({ onPick, disabled }: { onPick: (a: DemoAccount) => void; disabled: boolean }) {
  // Accounts come from browser storage, so read them only after hydration.
  const hydrated = useHydrated();
  if (!hydrated) return null;
  const accounts = listDemoAccounts();
  const groups = new Map<string, DemoAccount[]>();
  for (const a of accounts) {
    const key = a.facilityName ?? "Platform";
    groups.set(key, [...(groups.get(key) ?? []), a]);
  }

  return (
    <Card className="border-dashed">
      <CardBody className="flex flex-col gap-4">
        <div>
          <h2 className="text-sm font-semibold">Demo accounts</h2>
          <p className="text-sm text-muted">Mock data only. Pick an account to sign in as that user.</p>
        </div>
        {[...groups].map(([group, list]) => (
          <div key={group} className="flex flex-col gap-1">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">{group}</h3>
            <ul className="flex flex-col">
              {list.map((a) => {
                const invite = a.status === "INVITED" ? latestEmailTo(a.email) : undefined;
                return (
                  <li key={a.email} className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => onPick(a)}
                      className="flex min-w-0 flex-1 items-center justify-between gap-3 rounded-lg px-2 py-2 text-left text-sm hover:bg-surface-muted disabled:opacity-50"
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{a.name}</span>
                        <span className="block truncate text-muted">{a.email}</span>
                      </span>
                      <span className="flex shrink-0 gap-1">
                        {a.status !== "ACTIVE" && <Badge tone="warning">{a.status.toLowerCase()}</Badge>}
                        <Badge tone="primary">{ROLE_LABEL[a.role]}</Badge>
                      </span>
                    </button>
                    {invite && (
                      <Link href={invite.link} className="shrink-0 text-xs font-medium text-primary underline">
                        Open invite
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </CardBody>
    </Card>
  );
}
