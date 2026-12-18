import type { AssessmentDraft, CheckpointDraft } from "@/lib/content";
import type {
  ActivityEvent,
  DecisionCheckpoint,
  Facility,
  ID,
  KnowledgeAssessment,
  Lead,
  ModuleStatus,
  ScenarioVideo,
  LearnerProgress,
  Session,
  TrainingModule,
  User,
} from "@/lib/types";
import { request } from "./http";
import {
  ServiceError,
  type AdminInput,
  type AdminRow,
  type AssessmentResult,
  type AssignmentRow,
  type AssignResult,
  type AuthTokenPurpose,
  type CheckpointResult,
  type DataService,
  type DemoRequestInput,
  type FacilityInput,
  type FacilityLearnerRow,
  type FacilityRow,
  type FacilitySummary,
  type LearnerAssessment,
  type LearnerInput,
  type LearnerReport,
  type ModuleDetailsInput,
  type ModuleEditBundle,
  type ModuleRow,
  type MyTrainingDetail,
  type MyTrainingItem,
  type PlatformSummary,
  type PlaybackBundle,
  type ProgressUpdate,
  type VideoInput,
} from "../service";

/**
 * `DataService` over the real API (B7.1, B7.2, B7.3).
 *
 * Every method is one request. The mapping from method to endpoint was taken from the route
 * files themselves rather than from the handover document, because the handover is partly a
 * specification and partly a record of what was built — and the field names in a request body
 * are exactly the kind of thing that type-checks perfectly while being wrong.
 *
 * **No screen changes.** That was the promise `DataService` was written to keep, and it held:
 * the pages call the same methods, get the same shapes, and see the same `ServiceError` codes.
 */
export class ApiDataService implements DataService {
  // ── Session, cached ───────────────────────────────────────────────────────
  /**
   * The session (B7.2), and the design point the plan flagged.
   *
   * `getSession()` is **synchronous** — the UI reads it during render — but over HTTP the
   * session lives in an httpOnly cookie that only the server can resolve, so it has to be
   * fetched. That needs a third state: not `Session`, not `null`, but *not yet known*.
   *
   * `null` cannot stand in for it. `AuthGate` redirects to the sign-in page on exactly
   * `session === null`, so returning `null` while the first request was still in flight would
   * bounce every signed-in user to /login on a hard refresh and then back again — the
   * flash-of-signed-out bug, on every page load.
   *
   * `undefined` is the answer, and it needed no invention: `useSession()` has always been typed
   * `Session | null | undefined` for server rendering, and `AuthGate` already shows a spinner
   * for it. The only change was widening `DataService.getSession` to admit what the hook always
   * allowed. The mock still never returns it.
   */
  private session: Session | null | undefined = undefined;

  private listeners = new Set<() => void>();

  /** Resolves once the first session check has finished, whatever its answer. */
  readonly ready: Promise<void>;

  constructor() {
    this.ready = this.bootstrap();
  }

  /**
   * Ask who we are, once, at startup.
   *
   * A 401 here is the normal answer for a signed-out visitor, not a failure — so it resolves to
   * `null` rather than throwing. A *network* failure is different and deliberately leaves the
   * session `undefined`: the honest state is "we still don't know", and claiming "signed out"
   * because of a flaky connection would discard a perfectly good session.
   */
  private async bootstrap(): Promise<void> {
    // Server-side rendering has no cookie jar and no window; the hook already renders
    // `undefined` there, and a fetch would fail on a relative URL with no origin.
    if (typeof window === "undefined") return;
    try {
      const { session } = await request<{ session: Session }>("GET", "/auth/session");
      this.setSession(session);
    } catch (error) {
      if (error instanceof ServiceError && error.code === "UNAUTHENTICATED") this.setSession(null);
      // Any other error: leave it unknown and let the first real request report the problem.
    }
  }

  /** Store the session and tell the UI, but only when it actually changed. */
  private setSession(next: Session | null): void {
    if (sameSession(this.session, next)) return;
    this.session = next;
    this.notify();
  }

  private notify(): void {
    this.listeners.forEach((listener) => listener());
  }

  /**
   * Fire a change after a successful mutation (B7.3), so open screens refetch.
   *
   * Every method below that writes anything calls this. It is blunt — one notification refetches
   * every live query on the page — and at this size that is the right trade: a learner's
   * dashboard holds a handful of queries, and the alternative is a cache with keys to invalidate,
   * which is a library's job rather than a hand-rolled one (see `hooks.ts`).
   */
  private changed<T>(result: T): T {
    this.notify();
    return result;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  // ── Auth ──────────────────────────────────────────────────────────────────
  async login(email: string, password: string): Promise<Session> {
    const { session } = await request<{ session: Session }>("POST", "/auth/login", { email, password });
    this.setSession(session);
    // `setSession` only notifies on a change, and signing in is always a change — but notify
    // regardless so a re-login as the same user still refreshes the screens behind it.
    this.notify();
    return session;
  }

  /**
   * Sign out.
   *
   * **The local session is cleared only when the server actually ended it**, and the first
   * version of this got it wrong in an instructive way. It cleared the cache in a `finally`,
   * reasoning that somebody who asked to leave should leave even if the request failed. But the
   * session cookie is httpOnly and still valid: the next page load asks `/auth/session`, gets a
   * perfectly good 200, and signs them back in. A sign-out that undoes itself on refresh is
   * worse than one that admits it failed.
   *
   * It also contradicted the rule the handover sets for every other request — a `NETWORK` error
   * leaves the user signed in and offers "Try again" — and sign-out is not special enough to
   * invent a second rule for.
   *
   * A 401 is the exception, and not really one: the session is already gone, so there is
   * nothing left to revoke and nothing to retry.
   */
  async logout(): Promise<void> {
    try {
      await request<void>("POST", "/auth/logout");
    } catch (error) {
      if (!(error instanceof ServiceError) || error.code !== "UNAUTHENTICATED") throw error;
    }
    this.session = null;
    this.notify();
  }

  getSession(): Session | null | undefined {
    return this.session;
  }

  /**
   * Re-check with the server (F2.7).
   *
   * **Only notifies when the session changed**, and that is load-bearing rather than tidy:
   * `AuthGate` calls this from inside a `subscribe` callback, so a notification on every call
   * would call it again, forever. The mock guards the same way, by comparing before storing.
   */
  async refreshSession(): Promise<Session | null> {
    try {
      const { session } = await request<{ session: Session }>("GET", "/auth/session");
      this.setSession(session);
      return session;
    } catch (error) {
      if (error instanceof ServiceError && error.code === "UNAUTHENTICATED") {
        this.setSession(null);
        // Rethrown, not swallowed: `AuthGate` distinguishes "no longer valid" from a network
        // problem and only signs the user out for the first.
        throw error;
      }
      throw error;
    }
  }

  async requestPasswordReset(email: string): Promise<void> {
    await request<void>("POST", "/auth/password-reset", { email });
  }

  async checkAuthToken(token: string, purpose: AuthTokenPurpose): Promise<{ name: string; email: string }> {
    const { user } = await request<{ user: { name: string; email: string } }>(
      "GET",
      `/auth/tokens/${encodeURIComponent(token)}`,
      undefined,
      { query: { purpose } },
    );
    return user;
  }

  async completeAuthToken(token: string, purpose: AuthTokenPurpose, newPassword: string): Promise<Session> {
    const { session } = await request<{ session: Session }>(
      "POST",
      `/auth/tokens/${encodeURIComponent(token)}`,
      { purpose, password: newPassword },
    );
    this.setSession(session);
    this.notify();
    return session;
  }

  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    await request<void>("POST", "/me/password", { currentPassword, newPassword });
  }

  async updateMyProfile(update: { name: string; jobTitle?: string }): Promise<User> {
    const { user } = await request<{ user: User }>("PATCH", "/me", update);
    // A renamed user changes the session's `name`, which the header shows.
    await this.refreshSession().catch(() => undefined);
    return this.changed(user);
  }

  // ── Public website ────────────────────────────────────────────────────────
  async submitDemoRequest(input: DemoRequestInput): Promise<void> {
    await request<void>("POST", "/demo-requests", input);
  }

  // ── Learner ───────────────────────────────────────────────────────────────
  async listMyTraining(): Promise<MyTrainingItem[]> {
    const { items } = await request<{ items: MyTrainingItem[] }>("GET", "/me/training");
    return items;
  }

  async getMyTraining(moduleId: ID): Promise<MyTrainingDetail> {
    const { item } = await request<{ item: MyTrainingDetail }>("GET", `/me/training/${path(moduleId)}`);
    return item;
  }

  async getMyAssessment(moduleId: ID): Promise<LearnerAssessment> {
    const { assessment } = await request<{ assessment: LearnerAssessment }>(
      "GET",
      `/me/training/${path(moduleId)}/assessment`,
    );
    return assessment;
  }

  async submitAssessment(moduleId: ID, answers: Record<ID, ID>): Promise<AssessmentResult> {
    const { result } = await request<{ result: AssessmentResult }>(
      "POST",
      `/me/training/${path(moduleId)}/assessment/attempts`,
      { answers },
    );
    return this.changed(result);
  }

  async listMyActivity(limit?: number): Promise<ActivityEvent[]> {
    const { events } = await request<{ events: ActivityEvent[] }>("GET", "/me/activity", undefined, {
      query: { limit },
    });
    return events;
  }

  // ── Scenario player ───────────────────────────────────────────────────────
  async getPlayback(moduleId: ID): Promise<PlaybackBundle> {
    const { playback } = await request<{ playback: PlaybackBundle }>(
      "GET",
      `/me/training/${path(moduleId)}/playback`,
    );
    return playback;
  }

  async submitCheckpointResponse(checkpointId: ID, optionId: ID): Promise<CheckpointResult> {
    const { result } = await request<{ result: CheckpointResult }>(
      "POST",
      `/me/checkpoints/${path(checkpointId)}/response`,
      { optionId },
    );
    return this.changed(result);
  }

  /**
   * Save the playback position.
   *
   * **Does not notify.** It is called every few seconds while a video plays, and a refetch of
   * every query on the page at that rate would make the player stutter — the one place where
   * B7.3's blunt refresh is the wrong answer. Nothing on screen depends on the saved position
   * except the player itself, which already knows.
   */
  async saveProgress(moduleId: ID, update: ProgressUpdate): Promise<LearnerProgress> {
    const { progress } = await request<{ progress: LearnerProgress }>(
      "PUT",
      `/me/training/${path(moduleId)}/progress`,
      update,
    );
    return progress;
  }

  // ── Facility administration ───────────────────────────────────────────────
  async getFacilitySummary(facilityId?: ID): Promise<FacilitySummary> {
    const { summary } = await request<{ summary: FacilitySummary }>(
      "GET",
      `/facilities/${path(this.facility(facilityId))}/summary`,
    );
    return summary;
  }

  async listFacilityLearners(facilityId?: ID): Promise<FacilityLearnerRow[]> {
    const { learners } = await request<{ learners: FacilityLearnerRow[] }>(
      "GET",
      `/facilities/${path(this.facility(facilityId))}/learners`,
    );
    return learners;
  }

  async createLearner(input: LearnerInput, facilityId?: ID): Promise<User> {
    const { user } = await request<{ user: User }>(
      "POST",
      `/facilities/${path(this.facility(facilityId))}/learners`,
      input,
    );
    return this.changed(user);
  }

  async updateLearner(userId: ID, input: LearnerInput): Promise<User> {
    const { user } = await request<{ user: User }>("PATCH", `/learners/${path(userId)}`, input);
    return this.changed(user);
  }

  async setLearnerActive(userId: ID, active: boolean): Promise<User> {
    const { user } = await request<{ user: User }>(
      "POST",
      `/learners/${path(userId)}/${active ? "activate" : "deactivate"}`,
    );
    return this.changed(user);
  }

  async resendInvite(userId: ID): Promise<void> {
    await request<void>("POST", `/learners/${path(userId)}/invite`);
    this.notify();
  }

  async assignTraining(userIds: ID[], moduleIds: ID[]): Promise<AssignResult> {
    const { result } = await request<{ result: AssignResult }>(
      "POST",
      `/facilities/${path(this.facility())}/assignments`,
      { userIds, moduleIds },
    );
    return this.changed(result);
  }

  async listFacilityAssignments(facilityId?: ID): Promise<AssignmentRow[]> {
    const { assignments } = await request<{ assignments: AssignmentRow[] }>(
      "GET",
      `/facilities/${path(this.facility(facilityId))}/assignments`,
    );
    return assignments;
  }

  async getLearnerReport(userId: ID): Promise<LearnerReport> {
    const { report } = await request<{ report: LearnerReport }>("GET", `/learners/${path(userId)}/report`);
    return report;
  }

  /**
   * Which facility a request is about.
   *
   * The mock takes an optional id and works out the rest from the session. Over HTTP the
   * facility is in the **path**, so there is always an id to supply — and for a Facility Admin
   * it comes from their own session, which is also the only value the server will accept from
   * them. A Super Admin must name one, exactly as `DataService` documents, and asking without
   * one is a programming error rather than something to send and have refused.
   */
  private facility(facilityId?: ID): ID {
    const own = this.session?.facilityId;
    const id = facilityId ?? own;
    if (!id) {
      throw new ServiceError(
        "VALIDATION",
        "Choose a facility: a Super Admin has to say which facility this is about.",
      );
    }
    return id;
  }

  // ── Platform administration ───────────────────────────────────────────────
  async getPlatformSummary(): Promise<PlatformSummary> {
    const { summary } = await request<{ summary: PlatformSummary }>("GET", "/admin/summary");
    return summary;
  }

  async listFacilityRows(): Promise<FacilityRow[]> {
    const { facilities } = await request<{ facilities: FacilityRow[] }>("GET", "/admin/facilities");
    return facilities;
  }

  async createFacility(input: FacilityInput): Promise<Facility> {
    const { facility } = await request<{ facility: Facility }>("POST", "/admin/facilities", input);
    return this.changed(facility);
  }

  async updateFacility(id: ID, input: FacilityInput): Promise<Facility> {
    const { facility } = await request<{ facility: Facility }>("PATCH", `/admin/facilities/${path(id)}`, input);
    return this.changed(facility);
  }

  async setFacilityActive(id: ID, active: boolean): Promise<Facility> {
    const { facility } = await request<{ facility: Facility }>(
      "POST",
      `/admin/facilities/${path(id)}/${active ? "activate" : "deactivate"}`,
    );
    return this.changed(facility);
  }

  async listFacilityAdmins(): Promise<AdminRow[]> {
    const { admins } = await request<{ admins: AdminRow[] }>("GET", "/admin/facility-admins");
    return admins;
  }

  async createFacilityAdmin(input: AdminInput): Promise<User> {
    const { user } = await request<{ user: User }>("POST", "/admin/facility-admins", input);
    return this.changed(user);
  }

  async updateFacilityAdmin(id: ID, input: Omit<AdminInput, "facilityId">): Promise<User> {
    const { user } = await request<{ user: User }>("PATCH", `/admin/facility-admins/${path(id)}`, input);
    return this.changed(user);
  }

  async setAdminActive(id: ID, active: boolean): Promise<User> {
    const { user } = await request<{ user: User }>(
      "POST",
      `/admin/facility-admins/${path(id)}/${active ? "activate" : "deactivate"}`,
    );
    return this.changed(user);
  }

  async resendAdminInvite(id: ID): Promise<void> {
    await request<void>("POST", `/admin/facility-admins/${path(id)}/invite`);
    this.notify();
  }

  async sendAdminPasswordReset(id: ID): Promise<void> {
    await request<void>("POST", `/admin/facility-admins/${path(id)}/password-reset`);
    this.notify();
  }

  async listActivity(
    filter?: { facilityId?: ID; type?: ActivityEvent["type"]; limit?: number },
  ): Promise<ActivityEvent[]> {
    const { events } = await request<{ events: ActivityEvent[] }>("GET", "/admin/activity", undefined, {
      query: { facilityId: filter?.facilityId, type: filter?.type, limit: filter?.limit },
    });
    return events;
  }

  async listLeads(): Promise<Lead[]> {
    const { leads } = await request<{ leads: Lead[] }>("GET", "/admin/leads");
    return leads;
  }

  // ── Training content ──────────────────────────────────────────────────────
  async listModuleRows(): Promise<ModuleRow[]> {
    const { modules } = await request<{ modules: ModuleRow[] }>("GET", "/admin/modules");
    return modules;
  }

  async getModuleForEdit(id: ID): Promise<ModuleEditBundle> {
    const { bundle } = await request<{ bundle: ModuleEditBundle }>("GET", `/admin/modules/${path(id)}`);
    return bundle;
  }

  async createModule(input: ModuleDetailsInput): Promise<TrainingModule> {
    const { module } = await request<{ module: TrainingModule }>("POST", "/admin/modules", input);
    return this.changed(module);
  }

  async updateModuleDetails(id: ID, input: ModuleDetailsInput): Promise<TrainingModule> {
    const { module } = await request<{ module: TrainingModule }>("PATCH", `/admin/modules/${path(id)}`, input);
    return this.changed(module);
  }

  async saveModuleVideo(id: ID, input: VideoInput): Promise<ScenarioVideo> {
    const { video } = await request<{ video: ScenarioVideo }>("PUT", `/admin/modules/${path(id)}/video`, input);
    return this.changed(video);
  }

  async saveCheckpoints(id: ID, checkpoints: CheckpointDraft[]): Promise<DecisionCheckpoint[]> {
    const response = await request<{ checkpoints: DecisionCheckpoint[] }>(
      "PUT",
      `/admin/modules/${path(id)}/checkpoints`,
      { checkpoints },
    );
    return this.changed(response.checkpoints);
  }

  async saveAssessment(id: ID, input: AssessmentDraft): Promise<KnowledgeAssessment> {
    const { assessment } = await request<{ assessment: KnowledgeAssessment }>(
      "PUT",
      `/admin/modules/${path(id)}/assessment`,
      input,
    );
    return this.changed(assessment);
  }

  async setModuleStatus(id: ID, status: ModuleStatus): Promise<TrainingModule> {
    const { module } = await request<{ module: TrainingModule }>(
      "POST",
      `/admin/modules/${path(id)}/status`,
      { status },
    );
    return this.changed(module);
  }

  // ── Not on the real API ───────────────────────────────────────────────────
  /**
   * The demo's "Reset data" button, which has nothing to reset here.
   *
   * It refuses rather than resolving quietly: a no-op would leave somebody pressing a button and
   * believing the platform's data had been restored. B7.4 removes the toolbar from deployed
   * builds and B7.5 takes this off the interface; until then, saying so is the honest behaviour.
   */
  async resetDemoData(): Promise<void> {
    throw new ServiceError("FORBIDDEN", "Demo data can only be reset in the demo build.");
  }

  // ── Interface methods no screen uses (B7.5 removes them) ───────────────────
  async listFacilities(): Promise<Facility[]> {
    throw unused("listFacilities", "listFacilityRows");
  }

  async getFacility(): Promise<Facility> {
    throw unused("getFacility", "getFacilitySummary");
  }

  async listUsers(): Promise<User[]> {
    throw unused("listUsers", "listFacilityLearners or listFacilityAdmins");
  }

  async getUser(): Promise<User> {
    throw unused("getUser", "getLearnerReport");
  }

  async listModules(): Promise<TrainingModule[]> {
    throw unused("listModules", "listModuleRows or listMyTraining");
  }

  async listAssignments(): Promise<never> {
    throw unused("listAssignments", "listFacilityAssignments");
  }

  async listProgress(): Promise<never> {
    throw unused("listProgress", "listFacilityAssignments or getLearnerReport");
  }
}

/**
 * The seven methods no screen calls.
 *
 * They were on the interface before the screens were written and nothing ever needed them —
 * every real view wants a composed row, not a raw list. B7.5 removes them. Until then they
 * **refuse loudly instead of being quietly wrong**: there is no endpoint behind any of them, so
 * a plausible-looking implementation would be an invented one, and a silent empty array is the
 * shape of bug that gets diagnosed as "the facility has no learners".
 */
function unused(name: string, instead: string): ServiceError {
  return new ServiceError(
    "NETWORK",
    `${name}() has no endpoint and no caller — use ${instead}. It is removed in B7.5.`,
  );
}

/** Ids are server-generated and safe, but a path segment is still escaped on principle. */
function path(id: ID): string {
  return encodeURIComponent(id);
}

/**
 * Has the session changed in a way the UI would show?
 *
 * Compared field by field rather than by identity, because `refreshSession` returns a fresh
 * object every time and a new object with identical contents must not count as a change — see
 * the note on `refreshSession` for what happens if it does.
 */
function sameSession(a: Session | null | undefined, b: Session | null | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.userId === b.userId &&
    a.role === b.role &&
    a.facilityId === b.facilityId &&
    a.name === b.name &&
    a.email === b.email
  );
}
