/**
 * Does the built client bundle contain demo tooling? (B7.4)
 *
 * Run after `next build`. The runtime flag was never the problem — every demo affordance was
 * already hidden behind `DEMO_TOOLS_ENABLED`. The problem was that a build with the flag off
 * still *contained* the seeded accounts, the one-click sign-in and the demo password, because
 * hiding a branch does not remove a module from the graph. `next.config.ts` now swaps those
 * modules out, and this is the check that says whether the swap actually worked.
 *
 * Both directions are enforced, which is the part worth keeping:
 *
 * - demo tools **off** — nothing demo-ish may appear. A deployed build must not ship a password.
 * - demo tools **on** — the markers must *all* be present. An alias that silently applied to
 *   every build would gut the demo the client previews, and the only symptom would be a missing
 *   toolbar nobody notices until a demo. Asserting the positive case makes that loud.
 *
 * It greps the real output rather than reasoning about the config, because the first attempt at
 * B7.4 reasoned about dead-code elimination and was wrong.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const CHUNKS = join(process.cwd(), ".next", "static", "chunks");

/** Strings that exist only because demo tooling is in the build. */
const MARKERS = [
  "harborlight.test", // a seeded account address
  "Demo#2026", // the shared demo password, from the mock's seed
  "Pick an account to sign in as", // the one-click account switcher
  "Reset demo data", // the toolbar
  "Make every request fail", // the toolbar's network-failure switch
  "Open invite", // the demo outbox, rendering a live set-password link
];

function files(dir: string): string[] {
  let found: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) found = found.concat(files(path));
    else if (name.endsWith(".js")) found.push(path);
  }
  return found;
}

function main(): void {
  let chunks: string[];
  try {
    chunks = files(CHUNKS);
  } catch {
    console.error("✗ No client bundle found. Run `npm run build` first.");
    process.exit(1);
  }

  const text = chunks.map((f) => readFileSync(f, "utf8")).join("\n");
  const present = MARKERS.filter((m) => text.includes(m));
  const demoTools = process.env.NEXT_PUBLIC_DEMO_TOOLS !== "false";

  console.log(`Scanned ${chunks.length} client chunks (NEXT_PUBLIC_DEMO_TOOLS=${demoTools}).\n`);

  if (demoTools) {
    const missing = MARKERS.filter((m) => !present.includes(m));
    if (missing.length > 0) {
      console.error("✗ This is a demo build, but demo tooling is missing from the bundle:");
      for (const m of missing) console.error(`    ${m}`);
      console.error("\n  The build-time alias in next.config.ts may be applying too broadly.");
      process.exit(1);
    }
    console.log("✓ Demo build: all demo tooling present, as it should be.");
    return;
  }

  if (present.length > 0) {
    console.error("✗ Demo tooling is in a build that has it switched off:");
    for (const m of present) console.error(`    ${m}`);
    console.error("\n  Hiding it behind DEMO_TOOLS_ENABLED is not enough — the module has to go.");
    console.error("  Add it to resolveAlias in next.config.ts and rebuild.");
    process.exit(1);
  }
  console.log("✓ No demo tooling in the bundle. Safe to deploy.");
}

main();
