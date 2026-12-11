export type ContributionStatus = "pending" | "needs_supplement" | "published" | "rejected";
export type ContributionType = "new_place" | "place_update";
export type ContributionReason = "new_accessibility_data" | "information_update" | "evidence_correction";
export type ContributionPriority = "normal" | "high";
export type ContributionSort = "newest" | "oldest" | "highest_confidence" | "lowest_confidence" | "highest_reputation";
export type ContributionQueueView = "all" | "fast_track" | "waiting_long" | "warning" | "new_place";
export type ContributionDateFilter = "all" | "today" | "7d" | "30d";
export type ContributionWarningFilter = "all" | "warning" | "over_sla";
export type VerificationOutcome = "needs_review" | "matched" | "missing_evidence" | "needs_cross_check" | "publishable" | "not_publishable";
export type EvidenceType = "image" | "video";
export type ClaimDecision = "pending" | "approved" | "needs_more_info" | "rejected";
export type TimelineEventType = "submitted" | "ai_completed" | "review_started" | "info_requested" | "reminder_sent" | "published" | "rejected";

export type AccessibilityCategory =
  | "Đường dốc"
  | "Cửa & Lối vào"
  | "Lối đi nội bộ"
  | "Thang máy"
  | "Cầu thang"
  | "Khu vệ sinh"
  | "Bãi đỗ xe"
  | "Quầy phục vụ"
  | "Chỉ dẫn & Cảnh báo"
  | "Lối thoát hiểm"
  | "Lối vào chính"
  | "Ram dốc"
  | "Cửa tự động"
  | "WC tiếp cận"
  | "Lối xúc giác"
  | "Bãi đỗ xe ưu tiên"
  | "Lối vào phẳng";

export enum AccessScopeKind {
  BuildingGeneral = 1,
  Entrance = 2,
  Floor = 3,
  Unit = 4,
}

export type AccessScopeCoverageStatus = "Known" | "Unknown";

export interface AccessScopeDto {
  id: string;
  locationId: string;
  parentScopeId?: string;
  kind: AccessScopeKind;
  label: string;
  floorNumber?: number;
  coverageStatus: AccessScopeCoverageStatus;
}

export interface ContributionPlace {
  id: string;
  name: string;
  address: string;
  district: string;
  city: string;
}

export interface ContributorSummary {
  id: string;
  name: string;
  initials: string;
  reputationScore: number;
  avatarTone: "teal" | "cyan" | "slate" | "mint";
}

export interface ContributionVerification {
  confidence: number;
  outcome: VerificationOutcome;
  checkedItems?: number;
  totalItems?: number;
  note: string;
}

export interface ContributionRecord {
  id: string;
  submittedAt: string;
  attemptLabel: string;
  submissionSequence?: number;
  code?: string;
  resubmissionCount?: number;
  previousSubmissionCode?: string;
  type: ContributionType;
  reason: ContributionReason;
  place: ContributionPlace;
  contributor: ContributorSummary;
  categories: AccessibilityCategory[];
  verification: ContributionVerification;
  status: ContributionStatus;
  priority: ContributionPriority;
  waitingMinutes: number;
  evidenceCount: number;
}

export interface EvidenceAiFinding {
  label: string;
  confidence?: number;
  tone: "positive" | "warning" | "critical" | "neutral";
}

export interface VisualSuggestion {
  feature: string;
  value: string;
  detectorScore?: number;
  bboxFormat?: string;
  coordinateSpace?: string;
  bboxNormalized?: [number, number, number, number]; // [xmin, ymin, xmax, ymax]
}

export interface UserClaim {
  feature: string;
  claim: string;
  snippet?: string;
}

export interface ContributionEvidence {
  id: string;
  type: EvidenceType;
  title: string;
  url: string;
  posterUrl?: string;
  capturedAt: string;
  assessmentObservedAt?: string;
  durationSeconds?: number;
  device: string;
  resolution: string;
  fileSize: string;
  exifStatus: "valid" | "missing" | "mismatch";
  geotagStatus: "valid" | "mismatch" | "missing";
  description: string;
  aiFindings: EvidenceAiFinding[];
  visualSuggestions?: VisualSuggestion[];
  revision?: number;
  mediaSource?: string | null;
  captureLatitude?: number | null;
  captureLongitude?: number | null;
  gpsAccuracyMeters?: number | null;
  gpsFixRecordedAt?: string | null;
}

export interface ContributionRevisionSummary {
  revision: number;
  createdAt: string;
  contributorNote?: string | null;
  mediaIds: string[];
  featureTypes: string[];
}

export interface AiClaimAssessment {
  label: string;
  confidence: number;
  details: string;
  advisoryOnly: true;
}

export interface AccessibilityClaim {
  id: string;
  feature: AccessibilityCategory;
  standard: string;
  contributorClaim: string;
  aiAssessment: AiClaimAssessment;
  currentPublishedValue?: string;
  evidenceIds: string[];
  eligibleForApproval: boolean;
  decision: ClaimDecision;
  decisionNote?: string;
}

export interface LocationIntegrity {
  poiCode: string;
  latitude: number;
  longitude: number;
  gpsAccuracyMeters: number | null;
  surveyArea: string;
  scope?: AccessScopeDto;
  mismatchMeters?: number;
  warning?: string;
  mapHref?: string;
}

export interface ContributionTimelineEvent {
  id: string;
  type: TimelineEventType;
  title: string;
  description: string;
  occurredAt: string;
  actor: string;
}

export interface ModerationLogRecord {
  id: string;
  action: string;
  decisionNote?: string;
  moderatorName: string;
  createdAt: string;
  claimIds?: string[];
  outcome?: string;
  evidenceRefs?: string[];
}

export interface InformationRequest {
  requestedClaimIds: string[];
  evidenceItems: string[];
  instructions: string;
  requestedAt: string;
  requestedBy: string;
  dueAt: string;
  reminderSentAt?: string;
  responseStatus: "waiting" | "received";
}

/**
 * Canonical ModerationDecision matching backend domain enum:
 * Approve = 1, Reject = 2, RequestMoreInfo = 3, ReviseClaimAssessment = 4.
 * (NEW Technical _ Design Specification.docx B.2)
 */
export enum ModerationDecision {
  Approve = 1,
  Reject = 2,
  RequestMoreInfo = 3,
  ReviseClaimAssessment = 4,
}

export interface ModerationDecisionRecord {
  type: "published" | "rejected" | "revise_claim_assessment";
  decision?: ModerationDecision;
  selectedClaimIds: string[];
  reason: string;
  decidedAt: string;
  decidedBy: string;
}

export interface ReviseClaimAssessmentInput {
  claimIds: string[];
  outcome: string;
  reason: string;
  evidenceRefs?: string[];
}

export interface ContributorHistorySummary {
  approved: number;
  supplements: number;
  violations: number;
  reputationDelta?: number;
}

export interface ContributionDetail extends ContributionRecord {
  locationIntegrity: LocationIntegrity;
  evidence: ContributionEvidence[];
  claims: AccessibilityClaim[];
  timeline: ContributionTimelineEvent[];
  moderationLogs?: ModerationLogRecord[];
  informationRequest?: InformationRequest;
  moderationDecision?: ModerationDecisionRecord;
  contributorHistory: ContributorHistorySummary;
  technicalNotes: string[];
  applicableStandards: string[];
  userClaims?: UserClaim[];
  revisions?: ContributionRevisionSummary[];
  approvedMediaIds?: string[];
}

export interface RequestMoreInfoInput {
  claimIds: string[];
  evidenceItems: string[];
  instructions: string;
}

export interface ApproveContributionInput {
  claimIds: string[];
  mediaIds?: string[];
  mediaFeatures?: Record<string, string[]>;
  note: string;
  claimAssessments?: SubmissionClaimAssessment[];
}

export type ClaimAssessmentOutcome = "ConfirmedCorrect" | "ConfirmedIncorrect" | "Inconclusive";

export interface SubmissionClaimAssessment {
  claimId: string;
  outcome: ClaimAssessmentOutcome;
  observedAt: string;
  reason: string;
  evidenceRefs: { mediaId: string; frameTimestampSeconds: number | null }[];
}

export interface ContributionNavigation {
  previousId?: string;
  nextId?: string;
  current: number;
  total: number;
}

export interface ContributionQueueSummary {
  total: number;
  awaitingDecision: number;
  needsSupplement: number;
  processed: number;
  published: number;
  rejected: number;
  active: number;
  warnings: number;
  waitingOverSla: number;
  newPlaces: number;
}

export interface ContributionQueueQuery {
  search?: string;
  status?: ContributionStatus | "processed" | "all";
  type?: ContributionType | "all";
  reason?: ContributionReason | "all";
  category?: AccessibilityCategory | "all";
  warning?: ContributionWarningFilter;
  date?: ContributionDateFilter;
  view?: ContributionQueueView;
  sort?: ContributionSort;
  page?: number;
  pageSize?: number;
}

export interface ContributionQueueResponse {
  items: ContributionRecord[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  summary: ContributionQueueSummary;
  updatedAt: string;
  slaTargetMinutes: number;
}
