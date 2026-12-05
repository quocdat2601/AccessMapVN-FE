import type {
  ClaimAssessmentOutcome,
  ContributionEvidence,
  SubmissionClaimAssessment,
} from "@/entities/contribution/model/types";

export const claimAssessmentOutcomes: Record<ClaimAssessmentOutcome, string> = {
  ConfirmedCorrect: "Xác nhận đúng",
  ConfirmedIncorrect: "Xác nhận sai",
  Inconclusive: "Chưa đủ căn cứ",
};

export interface ClaimAssessmentDraft {
  outcome: ClaimAssessmentOutcome | "";
  observedAt: string;
  reason: string;
  framesByMediaId: Record<string, string>;
}

export const emptyClaimAssessment: ClaimAssessmentDraft = {
  outcome: "",
  observedAt: "",
  reason: "",
  framesByMediaId: {},
};

export function assessmentObservationTimes(draft: ClaimAssessmentDraft, evidence: ContributionEvidence[]): string[] {
  return Array.from(new Set(evidence.flatMap((item) =>
    Object.hasOwn(draft.framesByMediaId, item.id) && item.assessmentObservedAt ? [item.assessmentObservedAt] : [],
  )));
}

export function validateClaimAssessment(
  claimId: string,
  draft: ClaimAssessmentDraft,
  evidence: ContributionEvidence[],
  isPublishing: boolean,
): { assessment: SubmissionClaimAssessment } | { error: string } {
  const { outcome } = draft;
  if (!outcome || (isPublishing && outcome !== "ConfirmedCorrect")) {
    return { error: "Nhận định được chọn công bố chỉ có thể được đánh giá là Xác nhận đúng." };
  }

  const times = assessmentObservationTimes(draft, evidence);
  const observedAt = draft.observedAt || (times.length === 1 ? times[0] : "");
  if (!times.includes(observedAt)) {
    return { error: "Chọn mốc quan sát đã lưu của minh chứng đánh giá." };
  }

  const reason = draft.reason.trim();
  if (reason.length < 10 || reason.length > 1500) {
    return { error: "Lý do đánh giá cần từ 10 đến 1.500 ký tự." };
  }
  if (/[\p{Cc}\p{Cs}]/u.test(reason)) {
    return { error: "Lý do đánh giá không được chứa ký tự điều khiển hoặc xuống dòng." };
  }

  const selected = Object.entries(draft.framesByMediaId);
  if (selected.length < 1 || selected.length > 32) {
    return { error: "Chọn từ 1 đến 32 minh chứng thuộc lần nộp hiện tại." };
  }

  const evidenceRefs: SubmissionClaimAssessment["evidenceRefs"] = [];
  for (const [mediaId, frame] of selected) {
    const original = evidence.find((item) => item.id === mediaId);
    if (!original) return { error: "Minh chứng đã chọn không còn khả dụng trong lần nộp hiện tại." };

    const frameTimestampSeconds = original.type === "video" ? Number(frame) : null;
    if (
      frameTimestampSeconds !== null &&
      (!/^\d+(?:\.\d+)?$/.test(frame) || !Number.isFinite(frameTimestampSeconds) ||
        original.durationSeconds === undefined || !Number.isFinite(original.durationSeconds) ||
        frameTimestampSeconds > original.durationSeconds)
    ) {
      return { error: "Mốc khung hình phải nằm trong thời lượng video đã lưu." };
    }
    evidenceRefs.push({ mediaId, frameTimestampSeconds });
  }

  // Keep up to seven fractional digits from the source instead of rounding through Date.
  return { assessment: { claimId, outcome, observedAt, reason, evidenceRefs } };
}
