import { publicEnv } from "@/lib/publicEnv";
import { ApiDataService } from "./api/apiService";
import { MockDataService } from "./mock/mockService";
import type { DataService } from "./service";

/**
 * The one place that decides which backend the app talks to.
 *
 * Both implementations now exist, and this line is the whole of switching between them —
 * which is what `DataService` was written for. `NEXT_PUBLIC_DATA_SOURCE=api` selects the real
 * API; everything else keeps the mock, which stays the default until B7.6 has run the success
 * test end to end on staging.
 *
 * Constructed at module load, so `ApiDataService` starts its session lookup as early as it can
 * (B7.2). It guards against running during server rendering itself, rather than making every
 * importer think about it.
 */
export const data: DataService =
  publicEnv.dataSource === "api" ? new ApiDataService() : new MockDataService();

export {
  ServiceError,
  type AdminInput,
  type AdminRow,
  type AssessmentResult,
  type AssignmentRow,
  type AssignResult,
  type AttemptSummary,
  type AttentionItem,
  type AuthTokenPurpose,
  type CheckpointResult,
  type DataService,
  type DemoRequestInput,
  type FacilityInput,
  type FacilityLearnerRow,
  type FacilityRow,
  type FacilitySummary,
  type LearnerInput,
  type LearnerReport,
  type LearnerAssessment,
  type ModuleDetailsInput,
  type ModuleEditBundle,
  type ModuleRow,
  type MyTrainingDetail,
  type MyTrainingItem,
  type PlatformSummary,
  type PlaybackBundle,
  type ProgressUpdate,
  type VideoInput,
} from "./service";
