import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ApiDataService } from "./apiService";

/**
 * Does every request this client makes correspond to a route that exists? (B7.1)
 *
 * This is the guard for the mistake most likely to be made across forty-odd methods: a path
 * typed with a plural that the route spells singular, or a PUT where the route exports POST.
 * Every one of those type-checks perfectly and fails only when a person clicks the button.
 *
 * It works the way `server/db/rls.test.ts` does — by reading the source rather than the running
 * system — so it runs in CI with no server and no database. The client is driven with `fetch`
 * stubbed out, every call it attempts is recorded, and each recorded path is matched against
 * the App Router's own directory layout.
 */

const API_DIR = join(process.cwd(), "src/app/api/v1");

/**
 * This is browser code, so the tests say so.
 *
 * `ApiDataService` skips its startup session lookup when there is no `window`, which is right —
 * server rendering has no cookie jar and nothing to ask. These tests need the other branch, and
 * a one-line global is a smaller price than adding a DOM implementation to the project for it.
 */
beforeAll(() => {
  vi.stubGlobal("window", { location: { origin: "http://localhost:3000" } });
});

afterAll(() => {
  vi.unstubAllGlobals();
});

/** Every route the App Router actually serves, as `VERB /path/with/[params]`. */
function routeTable(): Map<string, Set<string>> {
  const table = new Map<string, Set<string>>();
  const walk = (dir: string, prefix: string) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        walk(full, `${prefix}/${entry}`);
      } else if (entry === "route.ts") {
        const source = readFileSync(full, "utf8");
        const verbs = new Set(
          [...source.matchAll(/export const (GET|POST|PUT|PATCH|DELETE)\b/g)].map((m) => m[1]),
        );
        table.set(prefix || "/", verbs);
      }
    }
  };
  walk(API_DIR, "");
  return table;
}

const ROUTES = routeTable();

/**
 * Match a concrete path against the route table, treating `[param]` as a wildcard.
 *
 * `/learners/usr-123/report` has to find `/learners/[id]/report`. A static segment always wins
 * over a dynamic one, which is how Next.js resolves it too — `/admin/modules/[id]/status` must
 * not be matched by a request for a literal module called "status".
 */
function findRoute(path: string): { pattern: string; verbs: Set<string> } | undefined {
  const wanted = path.split("?")[0].split("/").filter(Boolean);
  let dynamic: { pattern: string; verbs: Set<string> } | undefined;

  for (const [pattern, verbs] of ROUTES) {
    const segments = pattern.split("/").filter(Boolean);
    if (segments.length !== wanted.length) continue;

    let exact = true;
    let matches = true;
    for (let i = 0; i < segments.length; i += 1) {
      const isParam = segments[i].startsWith("[");
      if (isParam) exact = false;
      else if (segments[i] !== wanted[i]) {
        matches = false;
        break;
      }
    }
    if (!matches) continue;
    if (exact) return { pattern, verbs };
    dynamic ??= { pattern, verbs };
  }
  return dynamic;
}

interface Call {
  method: string;
  path: string;
}

/** Drive one method with `fetch` stubbed, and report what it tried to request. */
async function record(run: (service: ApiDataService) => Promise<unknown>): Promise<Call[]> {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: URL | string, init?: RequestInit) => {
      const url = input instanceof URL ? input : new URL(String(input), "http://localhost");
      calls.push({ method: init?.method ?? "GET", path: url.pathname.replace(/^\/api\/v1/, "") });
      // Every endpoint's success envelope is a single key, and the client reads whichever one
      // it expects; an object carrying all of them satisfies the lot without this test having
      // to know which. The values are never inspected here.
      return new Response(
        JSON.stringify({
          session: { userId: "u", role: "SUPER_ADMIN", facilityId: null, name: "n", email: "e" },
          user: {}, users: [], facility: {}, facilities: [], admins: [], leads: [], events: [],
          items: [], item: {}, summary: {}, learners: [], assignments: [], result: {}, report: {},
          modules: [], module: {}, bundle: {}, video: {}, checkpoints: [], assessment: {},
          playback: {}, progress: {}, ok: true,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }),
  );

  const service = new ApiDataService();
  await service.ready;
  calls.length = 0; // The constructor's own session lookup is asserted separately.
  await run(service);
  return calls;
}

/**
 * One entry per method that talks to the API.
 *
 * A Super Admin session is what the stub returns, so `facilityId` is null and the methods that
 * take an optional facility are called **with** one — which is also the only way a Super Admin
 * may call them.
 */
const CASES: [name: string, run: (s: ApiDataService) => Promise<unknown>][] = [
  ["login", (s) => s.login("a@b.test", "pw")],
  ["logout", (s) => s.logout()],
  ["refreshSession", (s) => s.refreshSession()],
  ["requestPasswordReset", (s) => s.requestPasswordReset("a@b.test")],
  ["checkAuthToken", (s) => s.checkAuthToken("tok", "INVITE")],
  ["completeAuthToken", (s) => s.completeAuthToken("tok", "INVITE", "pw")],
  ["changePassword", (s) => s.changePassword("old", "new")],
  ["updateMyProfile", (s) => s.updateMyProfile({ name: "N" })],
  ["submitDemoRequest", (s) => s.submitDemoRequest({ name: "N", organization: "O", email: "a@b.test" })],
  ["listMyTraining", (s) => s.listMyTraining()],
  ["getMyTraining", (s) => s.getMyTraining("mod-1")],
  ["getMyAssessment", (s) => s.getMyAssessment("mod-1")],
  ["submitAssessment", (s) => s.submitAssessment("mod-1", {})],
  ["listMyActivity", (s) => s.listMyActivity(10)],
  ["getPlayback", (s) => s.getPlayback("mod-1")],
  ["submitCheckpointResponse", (s) => s.submitCheckpointResponse("cp-1", "opt-1")],
  ["saveProgress", (s) => s.saveProgress("mod-1", { positionSec: 1, furthestSec: 1 })],
  ["getFacilitySummary", (s) => s.getFacilitySummary("fac-1")],
  ["listFacilityLearners", (s) => s.listFacilityLearners("fac-1")],
  ["createLearner", (s) => s.createLearner({ name: "N", email: "a@b.test" }, "fac-1")],
  ["updateLearner", (s) => s.updateLearner("usr-1", { name: "N", email: "a@b.test" })],
  ["setLearnerActive(true)", (s) => s.setLearnerActive("usr-1", true)],
  ["setLearnerActive(false)", (s) => s.setLearnerActive("usr-1", false)],
  ["resendInvite", (s) => s.resendInvite("usr-1")],
  ["listFacilityAssignments", (s) => s.listFacilityAssignments("fac-1")],
  ["getLearnerReport", (s) => s.getLearnerReport("usr-1")],
  ["getPlatformSummary", (s) => s.getPlatformSummary()],
  ["listFacilityRows", (s) => s.listFacilityRows()],
  ["createFacility", (s) => s.createFacility({ name: "F", contactName: "C", contactEmail: "a@b.test" })],
  ["updateFacility", (s) => s.updateFacility("fac-1", { name: "F", contactName: "C", contactEmail: "a@b.test" })],
  ["setFacilityActive(true)", (s) => s.setFacilityActive("fac-1", true)],
  ["setFacilityActive(false)", (s) => s.setFacilityActive("fac-1", false)],
  ["listFacilityAdmins", (s) => s.listFacilityAdmins()],
  ["createFacilityAdmin", (s) => s.createFacilityAdmin({ name: "N", email: "a@b.test", facilityId: "fac-1" })],
  ["updateFacilityAdmin", (s) => s.updateFacilityAdmin("usr-1", { name: "N", email: "a@b.test" })],
  ["setAdminActive(true)", (s) => s.setAdminActive("usr-1", true)],
  ["setAdminActive(false)", (s) => s.setAdminActive("usr-1", false)],
  ["resendAdminInvite", (s) => s.resendAdminInvite("usr-1")],
  ["sendAdminPasswordReset", (s) => s.sendAdminPasswordReset("usr-1")],
  ["listActivity", (s) => s.listActivity({ limit: 5 })],
  ["listLeads", (s) => s.listLeads()],
  ["listModuleRows", (s) => s.listModuleRows()],
  ["getModuleForEdit", (s) => s.getModuleForEdit("mod-1")],
  ["createModule", (s) => s.createModule(detailsInput())],
  ["updateModuleDetails", (s) => s.updateModuleDetails("mod-1", detailsInput())],
  ["saveModuleVideo", (s) => s.saveModuleVideo("mod-1", { durationSec: 1, sourceUrl: "x.m3u8" })],
  ["saveCheckpoints", (s) => s.saveCheckpoints("mod-1", [])],
  ["saveAssessment", (s) => s.saveAssessment("mod-1", { passPercent: 80, maxAttempts: null, questions: [] })],
  ["setModuleStatus", (s) => s.setModuleStatus("mod-1", "ACTIVE")],
];

function detailsInput() {
  return {
    title: "T",
    description: "D",
    category: "C",
    learningObjectives: [],
    thumbnailUrl: "",
    estimatedMinutes: 10,
  };
}

describe("the route table this test reads", () => {
  it("found the routes, so an empty table cannot make everything pass", () => {
    // The guard on the guard: if the directory walk or the regex ever stops working, every
    // assertion below would pass vacuously against nothing at all.
    expect(ROUTES.size).toBeGreaterThanOrEqual(40);
    expect(ROUTES.get("/auth/login")?.has("POST")).toBe(true);
    expect(ROUTES.get("/me/training")?.has("GET")).toBe(true);
  });

  it("resolves a static segment ahead of a dynamic one", () => {
    // `/admin/modules/[id]/status` must not swallow a request to a literal module named
    // "status", and `/learners/[id]/report` must still be found for a real id.
    expect(findRoute("/admin/modules/mod-1/status")?.pattern).toBe("/admin/modules/[id]/status");
    expect(findRoute("/learners/usr-1/report")?.pattern).toBe("/learners/[id]/report");
    expect(findRoute("/admin/facilities")?.pattern).toBe("/admin/facilities");
  });
});

describe("every request the client makes", () => {
  it.each(CASES)("%s reaches a route that exists, with a verb it exports", async (_name, run) => {
    const calls = await record(run);
    expect(calls.length).toBeGreaterThan(0);

    for (const call of calls) {
      const route = findRoute(call.path);
      expect(route, `no route serves ${call.method} ${call.path}`).toBeDefined();
      expect(
        route?.verbs.has(call.method),
        `${call.path} exists but exports ${[...(route?.verbs ?? [])].join(", ") || "nothing"}, not ${call.method}`,
      ).toBe(true);
    }
  });

  it("asks who we are on construction, and only once", async () => {
    const calls: Call[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: URL | string) => {
        const url = input instanceof URL ? input : new URL(String(input), "http://localhost");
        calls.push({ method: "GET", path: url.pathname });
        return new Response(JSON.stringify({ session: null }), { status: 200 });
      }),
    );
    const service = new ApiDataService();
    await service.ready;
    expect(calls).toEqual([{ method: "GET", path: "/api/v1/auth/session" }]);
  });
});

describe("the methods with no endpoint behind them", () => {
  it.each([
    "listFacilities",
    "getFacility",
    "listUsers",
    "getUser",
    "listModules",
    "listAssignments",
    "listProgress",
  ])("%s refuses loudly rather than returning something invented", async (name) => {
    // A silent empty array here is the shape of bug that gets diagnosed as "this facility has
    // no learners". B7.5 removes these from the interface.
    const service = new ApiDataService();
    const method = service[name as keyof ApiDataService] as () => Promise<unknown>;
    await expect(method.call(service)).rejects.toThrow(/no endpoint and no caller/);
  });

  it("refuses to reset demo data instead of pretending it worked", async () => {
    const service = new ApiDataService();
    await expect(service.resetDemoData()).rejects.toThrow(/only be reset in the demo build/);
  });
});
