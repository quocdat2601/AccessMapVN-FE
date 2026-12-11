import { ApiError, apiClient, AuthenticationRequiredError, getStoredBackendTokens } from '@/shared/api/client';

export interface ScoreHistoryEntry {
  id: string;
  eventId: string;
  scoreType: string;
  requestedDelta: number;
  appliedDelta: number;
  balanceBefore: number;
  balanceAfter: number;
  sourceType: string;
  sourceOutcome: string;
  policyVersion: string;
  appliedAt: string;
  applicationSequence: number;
}

export interface OwnerReputation {
  accountStandingScore: number;
  contributionAccuracyRate: number | null;
  correctClaimCount: number;
  incorrectClaimCount: number;
  reputationPoints: number;
  participationStatus: string;
  policyVersion: string;
  updatedAt: string;
  rankLabel: string;
  rankBadge: string | null;
  history: ScoreHistoryEntry[];
  nextCursor: string | null;
}

export interface LeaderboardEntry {
  rank: number;
  rankBadge: string;
  displayName: string;
  reputationPoints: number;
}

export interface Leaderboard {
  displayLimit: number;
  entries: LeaderboardEntry[];
}

export interface ReputationPolicySummary {
  initialStanding: number;
  normalStandingMin: number;
  limitedStandingMin: number;
  publicationStandingDelta: number;
  validNovelFactualReportStandingDelta: number;
  attributableFalseSubmissionPenalty: number;
  fabricationPenalty: number;
  maliciousReportPenalty: number;
  commentSpamPenalty: number;
  commentHarassmentPenalty: number;
  commentPrivacyThreatPenalty: number;
  manipulationPenalty: number;
  newLocationReputationPoints: number;
  enrichmentReputationPoints: number;
  validNovelFactualReportReputationPoints: number;
  normalSubmissionLimit: number;
  limitedSubmissionLimit: number;
  restrictedSubmissionLimit: number;
  normalReportLimit: number;
  limitedReportLimit: number;
  restrictedReportLimit: number;
  holdReviewDeadlineHours: number;
}

export const DEFAULT_REPUTATION_POLICY_SUMMARY: ReputationPolicySummary = {
  initialStanding: 50,
  normalStandingMin: 50,
  limitedStandingMin: 30,
  publicationStandingDelta: 2,
  validNovelFactualReportStandingDelta: 1,
  attributableFalseSubmissionPenalty: 5,
  fabricationPenalty: 15,
  maliciousReportPenalty: 8,
  commentSpamPenalty: 5,
  commentHarassmentPenalty: 8,
  commentPrivacyThreatPenalty: 15,
  manipulationPenalty: 15,
  newLocationReputationPoints: 5,
  enrichmentReputationPoints: 2,
  validNovelFactualReportReputationPoints: 1,
  normalSubmissionLimit: 10,
  limitedSubmissionLimit: 3,
  restrictedSubmissionLimit: 1,
  normalReportLimit: 10,
  limitedReportLimit: 3,
  restrictedReportLimit: 1,
  holdReviewDeadlineHours: 72,
};

export async function getReputationPolicySummary(signal?: AbortSignal): Promise<ReputationPolicySummary> {
  try {
    const data = await apiClient.get<ReputationPolicySummary>('/api/v1/reputation/policy-summary', {
      auth: 'none',
      signal,
    });
    if (data && typeof data.normalStandingMin === 'number' && typeof data.limitedStandingMin === 'number') {
      return data;
    }
  } catch {
    // Fallback cleanly to default policy summary if offline
  }
  return DEFAULT_REPUTATION_POLICY_SUMMARY;
}

async function sessionStamp(): Promise<string | undefined> {
  const tokens = await getStoredBackendTokens();
  return tokens?.sessionId || tokens?.accessToken;
}

export async function withReputationOwner<T>(userId: string, signal: AbortSignal, read: () => Promise<T>): Promise<T> {
  const stamp = await sessionStamp();
  if (!stamp || signal.aborted) throw new AuthenticationRequiredError();
  const owner = await apiClient.get<{ userId: string }>('/api/v1/me', { auth: 'required', signal });
  const assertOwner = async () => {
    if (owner.userId !== userId || await sessionStamp() !== stamp || signal.aborted) {
      throw new AuthenticationRequiredError();
    }
  };
  await assertOwner();
  const result = await read();
  await assertOwner();
  return result;
}

export function getOwnerReputation(userId: string, signal: AbortSignal, cursor?: string): Promise<OwnerReputation> {
  return withReputationOwner(userId, signal, async () => {
    const data = await apiClient.get<OwnerReputation>('/api/v1/me/reputation', {
      auth: 'required', signal, params: { limit: 20, cursor },
    });
    const metrics = [data?.accountStandingScore, data?.correctClaimCount, data?.incorrectClaimCount, data?.reputationPoints];
    if (!metrics.every(Number.isFinite) ||
      !(data.contributionAccuracyRate === null || Number.isFinite(data.contributionAccuracyRate)) ||
      typeof data.participationStatus !== 'string' || typeof data.rankLabel !== 'string' ||
      !(data.rankBadge === null || typeof data.rankBadge === 'string') || !Array.isArray(data.history)) {
      throw new Error('Dữ liệu uy tín không hợp lệ.');
    }
    return data;
  });
}

function validateLeaderboardPayload(data: Leaderboard): Leaderboard {
  if (!Number.isInteger(data?.displayLimit) || !Array.isArray(data.entries) ||
    !data.entries.every((entry) => Number.isInteger(entry.rank) && typeof entry.rankBadge === 'string' &&
      typeof entry.displayName === 'string' && Number.isFinite(entry.reputationPoints))) {
    throw new Error('Dữ liệu bảng xếp hạng không hợp lệ.');
  }
  return data;
}

export function getLeaderboard(userId: string, signal: AbortSignal): Promise<Leaderboard> {
  return withReputationOwner(userId, signal, async () => {
    const data = await apiClient.get<Leaderboard>('/api/v1/leaderboard', { auth: 'required', signal });
    return validateLeaderboardPayload(data);
  });
}

export async function getPublicLeaderboard(signal: AbortSignal): Promise<Leaderboard> {
  const data = await apiClient.get<Leaderboard>('/api/v1/leaderboard/public', { auth: 'none', signal });
  return validateLeaderboardPayload(data);
}

export function appendScoreHistory(existing: ScoreHistoryEntry[], incoming: ScoreHistoryEntry[]) {
  const entries = new Map(existing.map((entry) => [entry.id, entry]));
  for (const entry of incoming) {
    if (!entries.has(entry.id)) entries.set(entry.id, entry);
  }
  return Array.from(entries.values());
}

const sourceLabels: Record<string, string> = {
  NewLocationPublished: 'Công bố địa điểm mới',
  ExistingLocationEnriched: 'Công bố thông tin bổ sung',
  ClaimAssessmentFinalized: 'Xác nhận kết quả đánh giá',
  ClaimAssessmentRevised: 'Điều chỉnh kết quả đánh giá',
  ReportResolved: 'Xử lý báo cáo',
  AccountViolationConfirmed: 'Xác nhận vi phạm',
  AccountViolationReversed: 'Hoàn điểm do hủy xử phạt',
  RewardRevoked: 'Thu hồi danh vọng',
  RewardRestored: 'Khôi phục danh vọng',
  ModerationCaseStandingDeduction: 'Trừ uy tín theo hồ sơ',
  StandingSourceCorrected: 'Hiệu chỉnh điểm uy tín theo nguồn',
};

export function scoreSourceLabel(source: string): string {
  return Object.hasOwn(sourceLabels, source) ? sourceLabels[source] : 'Cập nhật điểm';
}

export function formatAccuracy(rate: number | null): string {
  return rate === null ? '0%' : (rate * 100).toFixed(1) + '%';
}

export function reputationError(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 401 || error.status === 403) return 'unauthorized' as const;
    if (error.status === 503) return 'unavailable' as const;
  }
  return 'error' as const;
}

export const reputationFeedback = {
  guest: 'Đăng nhập để xem thông tin uy tín.',
  loading: 'Đang tải dữ liệu…',
  unauthorized: 'Không thể xác thực phiên. Vui lòng đăng nhập lại.',
  unavailable: 'Dữ liệu tạm thời chưa khả dụng.',
  error: 'Không thể tải dữ liệu. Vui lòng thử lại.',
};
const outcomeListeners = new Set<() => void>();

export function refreshReputationAfterOutcome() {
  for (const listener of outcomeListeners) listener();
}

export function subscribeReputationOutcome(listener: () => void) {
  outcomeListeners.add(listener);
  return () => { outcomeListeners.delete(listener); };
}
