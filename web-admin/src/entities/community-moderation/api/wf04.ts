import { ApiError, apiRequest, getStoredPortalAuth } from "@/shared/api/api-client";

export interface AdminMetrics {
  userId: string;
  profileVersion: number;
  accountStandingScore: number;
  contributionAccuracyRate: number | null;
  reputationPoints: number;
}

export interface EvidenceRef { sourceType: string; sourceId: string }
export interface ContributionEvent {
  eventId: string;
  subjectUserId: string;
  type: string;
  status: string;
  version: number;
  evidenceRefs: EvidenceRef[];
  conductCategories?: string[] | null;
}

export interface VoteEvidenceInput {
  voteId: string;
  role: "Attributed" | "Corroborating";
  disputeCaseId?: string | null;
}

export interface VoteEvidence extends VoteEvidenceInput {
  voterId: string;
  featureId: string;
  featureVersion: number;
  submissionId: string | null;
  submissionRevision: number | null;
  voteCreatedAt: string;
  voteComment: string | null;
  voteType: number;
  proposedStatus: number | null;
}

export interface VoteCase {
  caseId: string;
  subjectUserId: string;
  status: string;
  evidenceVersion: number;
  conductEventId: string | null;
  scoreStatus: string | null;
  evidence: VoteEvidence[];
  relatedCases: { caseId: string; subjectUserId: string; status: string; confirmed: boolean; overlappingEvidence: boolean }[];
}

const casesPath = "/api/v1/admin/user-moderation/cases";

export type CaseResolution = {
  action: "Dismiss" | "WarnOnly" | "PenalizeStanding" | "SuspendAccount";
  reason: string;
  standingPenalty?: number;
  hideComment?: boolean;
  expectedCommentVersion?: number;
  expectedProfileVersion?: number;
  evidenceRefs?: EvidenceRef[];
};

export interface ResolveCaseContext {
  subjectUserId: string;
  commentId?: string | null;
  reportId?: string | null;
}

export function caseResolution(input: { action: CaseResolution["action"]; reason: string; hideComment: boolean; penalty: number },
  retained: ResolveCaseContext, commentVersion: number | undefined, profileVersion: number | undefined): CaseResolution {
  const hideComment = input.hideComment && input.action !== "Dismiss";
  const deducts = input.action === "PenalizeStanding";
  const locks = input.action === "SuspendAccount";
  const reason = input.reason.trim();
  const minimum = hideComment || deducts || locks ? 10 : 5;
  if (reason.length < minimum || reason.length > 500) throw new Error("Lý do phải có " + minimum + "–500 ký tự.");
  if (hideComment && !commentVersion) throw new Error("Không có phiên bản bình luận hiện tại.");
  if (locks && !profileVersion) throw new Error("Không có phiên bản hồ sơ hiện tại.");
  if (deducts && (!Number.isInteger(input.penalty) || input.penalty < 1 || input.penalty > 30)) {
    throw new Error("Mức trừ uy tín phải từ 1 đến 30.");
  }
  const evidenceRefs = retained.commentId && commentVersion
    ? [{ sourceType: "CommunityComment", sourceId: retained.commentId }]
    : retained.reportId ? [{ sourceType: "Report", sourceId: retained.reportId }] : [];
  if (deducts && evidenceRefs.length === 0) throw new Error("Vụ việc chưa có bằng chứng đã lưu phù hợp.");
  return {
    action: input.action, reason,
    ...(deducts ? { standingPenalty: input.penalty, evidenceRefs } : {}),
    ...(hideComment ? { hideComment: true, expectedCommentVersion: commentVersion } : {}),
    ...(locks ? { expectedProfileVersion: profileVersion } : {}),
  };
}

export function confirmVoteCase(input: VoteCase, reason: string, distinctActReason: string, reviewed: readonly string[]) {
  const prior = input.relatedCases.filter((item) => item.confirmed && item.subjectUserId === input.subjectUserId);
  const priorIds = prior.map((item) => item.caseId);
  const normalized = reason.trim();
  if (normalized.length < 10 || normalized.length > 500) throw new Error("Lý do phải có 10–500 ký tự.");
  const distinct = distinctActReason.trim();
  if (priorIds.length && (!priorIds.every((id) => reviewed.includes(id)) || distinct.length < 10 || distinct.length > 500)) {
    throw new Error("Hãy xem các vụ việc đã xác nhận và nêu lý do phân biệt (10–500 ký tự).");
  }
  return { action: "ConfirmVoteManipulation", reason: normalized, expectedEvidenceVersion: input.evidenceVersion,
    ...(priorIds.length ? { reviewedPriorCaseIds: priorIds, distinctActReason: distinct } : {}) };
}

export function appendHeldEvents<T extends { eventId: string }>(current: T[], incoming: T[]): T[] {
  const events = new Map(current.map((item) => [item.eventId, item]));
  for (const item of incoming) if (!events.has(item.eventId)) events.set(item.eventId, item);
  return Array.from(events.values());
}

export function heldEventReview(source: ContributionEvent, decision: "Release" | "Cancel", reason: string) {
  const trimmed = reason.trim();
  if (trimmed.length < 10 || trimmed.length > 1500) throw new Error("Lý do duyệt sự kiện phải có 10–1500 ký tự.");
  if (source.status !== "HeldForReview") throw new Error("Sự kiện không còn ở trạng thái tạm giữ.");
  if (!source.evidenceRefs.length || source.evidenceRefs.length > 32) {
    throw new Error("Chọn từ 1 đến 32 bằng chứng đã lưu để duyệt sự kiện.");
  }
  return { decision, expectedVersion: source.version, reason: trimmed, evidenceRefs: source.evidenceRefs };
}

const reversibleTypes = new Set(["AccountViolationConfirmed", "ModerationCaseStandingDeduction",
  "NewLocationPublished", "ExistingLocationEnriched"]);

export function standingReversal(source: ContributionEvent, userId: string, reason: string) {
  const histories = source.evidenceRefs.filter((ref) => ref.sourceType === "UserScoreHistory");
  if (source.subjectUserId !== userId || source.status !== "Credited" ||
      !reversibleTypes.has(source.type) || histories.length === 0) {
    throw new Error("Sự kiện nguồn chưa có hiệu lực uy tín có thể hoàn tác.");
  }
  const normalized = reason.trim();
  if (normalized.length < 10 || normalized.length > 1500) throw new Error("Lý do phải có 10–1500 ký tự.");
  return { userId, scoreType: "AccountStanding", action: "ReverseStandingEffect",
    expectedVersion: source.version, sourceEventId: source.eventId,
    // Publication may also have a reputation history entry. Backend resolves the standing entry by event.
    ...(histories.length === 1 ? { originalHistoryEntryId: histories[0].sourceId } : {}), reason: normalized };
}

export function validateAdminMetrics<T extends AdminMetrics>(data: T): T {
  if (!data?.userId || !Number.isFinite(data.accountStandingScore) || !Number.isFinite(data.reputationPoints) ||
    !(data.contributionAccuracyRate === null || Number.isFinite(data.contributionAccuracyRate))) {
    throw new ApiError(503, { code: "ACCOUNT_METRICS_UNAVAILABLE" });
  }
  return data;
}

export async function getAdminMetrics<T extends AdminMetrics>(id: string, signal?: AbortSignal): Promise<T> {
  const { data } = await apiRequest<T>("/api/v1/admin/users/" + encodeURIComponent(id), { signal });
  const metrics = validateAdminMetrics(data);
  if (metrics.userId.toLowerCase() !== id.toLowerCase()) throw new ApiError(503, { code: "ACCOUNT_METRICS_UNAVAILABLE" });
  return metrics;
}

export async function getContributionEvent(id: string, signal?: AbortSignal) {
  const response = await apiRequest<ContributionEvent>("/api/v1/admin/contribution-events/" + encodeURIComponent(id), { signal });
  return response.data;
}

export const voteCaseApi = {
  read: async (id: string, signal?: AbortSignal) => (await apiRequest<VoteCase>(casesPath + "/" + encodeURIComponent(id) + "/vote-evidence", { signal })).data,
  open: (body: { subjectUserId: string; reason: string; evidence: VoteEvidenceInput[] }, idempotencyKey: string) =>
    apiRequest<VoteCase>(casesPath + "/vote-manipulation", { method: "POST", body, idempotencyKey }),
  attach: (id: string, body: { evidence: VoteEvidenceInput[] }, idempotencyKey: string) =>
    apiRequest<VoteCase>(casesPath + "/" + encodeURIComponent(id) + "/vote-evidence", { method: "POST", body, idempotencyKey }),
  confirm: (id: string, body: ReturnType<typeof confirmVoteCase>, idempotencyKey: string) =>
    apiRequest<VoteCase>(casesPath + "/" + encodeURIComponent(id) + "/resolve", { method: "POST", body, idempotencyKey }),
};

export class MutationAttempt {
  private pending = false;
  private previous = new Map<string, { sessionId?: string; fingerprint: string; key: string }>();

  async run<T>(operation: string, body: unknown, send: (key: string) => Promise<T>) {
    if (this.pending) return undefined;
    const sessionId = getStoredPortalAuth()?.sessionId;
    const fingerprint = JSON.stringify(body);
    const previous = this.previous.get(operation);
    const key = previous?.fingerprint === fingerprint && previous.sessionId === sessionId ? previous.key : crypto.randomUUID();
    const attempt = { sessionId, fingerprint, key };
    this.previous.set(operation, attempt);
    this.pending = true;
    try {
      const result = await send(key);
      this.previous.delete(operation);
      if (sessionId && getStoredPortalAuth()?.sessionId !== sessionId) {
        throw new ApiError(401, { code: "AUTHENTICATION_REQUIRED" });
      }
      return result;
    } catch (error) {
      // The existing client may have restored the same Portal session from its cookie.
      if (!sessionId) attempt.sessionId = getStoredPortalAuth()?.sessionId;
      throw error;
    } finally {
      this.pending = false;
    }
  }
}

const errors: Record<string, string> = {
  ACCOUNT_METRICS_UNAVAILABLE: "Chưa thể tải chỉ số tài khoản. Vui lòng thử lại.",
  SCORE_LIMIT_EXCEEDED: "Điểm uy tín phải từ 0 đến 100 và điểm danh vọng không được âm.",
  STATS_VERSION_CHANGED: "Điểm đã thay đổi. Hãy tải lại hồ sơ và kiểm tra trước khi điều chỉnh.",
  SELF_ADJUSTMENT_FORBIDDEN: "Không thể tự điều chỉnh điểm của chính mình.",
  STALE_METADATA_VERSION: "Địa điểm đã thay đổi. Hãy tải lại trước khi tiếp tục.",
  MEDIA_SOURCE_CHANGED: "Nguồn ảnh đã thay đổi. Hãy tải lại danh sách.",
  PUBLIC_MEDIA_UNAVAILABLE: "Không thể tải ảnh đã duyệt. Vui lòng thử lại.",
  MEDIA_VISIBILITY_UNCHANGED: "Ảnh đã có trạng thái này. Hãy tải lại danh sách.",
  MEDIA_LOCATION_NOT_ACTIVE: "Chỉ có thể quản lý ảnh khi địa điểm đang hoạt động.",
  PUBLIC_MEDIA_NOT_FOUND: "Ảnh không còn thuộc nội dung công bố hiện tại.",
  SELF_REVIEW_FORBIDDEN: "Không thể kiểm duyệt ảnh do chính mình đăng.",
  VOTE_CASE_EVIDENCE_CHANGED: "Bằng chứng đã thay đổi. Hãy xem lại vụ việc trước khi xác nhận.",
  DISTINCT_VOTE_ACT_REVIEW_REQUIRED: "Danh sách vụ việc liên quan đã thay đổi. Hãy xem lại các quyết định trước.",
  VOTE_INCIDENT_ALREADY_CONFIRMED: "Phiếu thuộc vụ việc đã được xác nhận.",
  INVALID_VOTE_CASE_EVIDENCE: "Phiếu hoặc liên kết hồ sơ mâu thuẫn không hợp lệ.",
  MODERATION_INCIDENT_ALREADY_SANCTIONED: "Vụ việc này đã được xử lý trừ điểm.",
  EVENT_VERSION_CHANGED: "Phiên bản sự kiện đã thay đổi. Hãy kiểm tra lại.",
  INVALID_EVENT_TRANSITION: "Sự kiện không còn ở trạng thái có thể xử lý.",
  SOURCE_NOT_READY: "Nguồn bằng chứng chưa sẵn sàng. Vui lòng thử lại sau.",
  RESTORATION_LIMIT_EXCEEDED: "Hiệu lực điểm này đã được hoàn tác.",
};

export function wf04Error(error: unknown) {
  if (error instanceof ApiError) {
    if (error.code && errors[error.code]) return errors[error.code];
    if (error.status === 401) return "Phiên đăng nhập hết hạn. Vui lòng đăng nhập lại.";
    if (error.status === 403) return "Không có quyền thực hiện hoặc người duyệt có liên quan đến vụ việc.";
    if (error.status === 409 || error.status === 412) return "Dữ liệu đã thay đổi. Hãy tải và kiểm tra lại.";
    if (error.status === 422) return "Bằng chứng hoặc dữ liệu gửi không hợp lệ.";
    if (error.status === 503) return "Dữ liệu tạm thời chưa khả dụng. Vui lòng thử lại.";
  }
  if (error instanceof TypeError) return "Không thể kết nối máy chủ. Hãy thử lại với cùng nội dung.";
  return error instanceof Error ? error.message : "Không thể thực hiện yêu cầu.";
}
