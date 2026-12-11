import type {
  AccessibilityFeatureType,
  CommunityCommentStatus,
  DisputeDecisionType,
  DisputeStatus,
  PublishedFeatureStatus,
  ReportReason,
  ReportStatus,
} from "../model/types";

export const featureLabels = {
  Ramp: "Đường dốc",
  EntranceDoor: "Cửa ra vào",
  Elevator: "Thang máy",
  AccessibleRestroom: "Nhà vệ sinh tiếp cận",
  TactilePaving: "Lối dẫn xúc giác",
} satisfies Record<AccessibilityFeatureType, string>;

export const publishedStatusLabels: Record<PublishedFeatureStatus, string> = {
  Available: "Có thể sử dụng",
  Limited: "Sử dụng hạn chế",
  NotAvailable: "Không có / không sử dụng được",
  Unknown: "Chưa xác định",
};

export const disputeStatusLabels: Record<DisputeStatus, string> = {
  Open: "Mới mở",
  UnderReview: "Đang xem xét",
  AwaitingMoreInfo: "Chờ bổ sung thông tin",
  CorrectionPending: "Chờ hồ sơ đính chính",
  ResolvedBaseline: "Giữ dữ liệu gốc",
  ResolvedUpdated: "Đã cập nhật",
};

export const disputeDecisionLabels: Record<DisputeDecisionType, string> = {
  StartReview: "Tiếp nhận xem xét",
  RequestEvidence: "Yêu cầu minh chứng",
  ResumeReview: "Tiếp tục xem xét",
  RetainBaseline: "Giữ dữ liệu gốc",
  LinkCorrection: "Liên kết hồ sơ đính chính",
  RecordPublication: "Ghi nhận bản đã công bố",
  CreateAdvisory: "Tạo cảnh báo tạm thời",
  RevokeAdvisory: "Thu hồi cảnh báo tạm thời",
};

export const reportStatusLabels: Record<ReportStatus, string> = {
  Submitted: "Đã gửi",
  UnderReview: "Đang xem xét",
  AwaitingMoreInfo: "Chờ bổ sung thông tin",
  LinkedToDispute: "Đã chuyển xử lý mâu thuẫn",
  Resolved: "Đã giải quyết",
  Rejected: "Đã từ chối",
};

export const reportReasonLabels: Record<string, string> = {
  IncorrectFeature: "Thông tin tiện ích sai",
  MissingFeature: "Thiếu tiện ích",
  OutdatedInformation: "Thông tin đã cũ",
  Other: "Vấn đề khác",
  WrongAddressOrPin: "Sai địa chỉ hoặc ghim bản đồ",
  DuplicateLocation: "Địa điểm trùng lặp",
  MisleadingEvidence: "Minh chứng sai lệch",
  CommentViolation: "Bình luận vi phạm",
};

export const commentStatusLabels: Record<CommunityCommentStatus, string> = {
  PendingReview: "Chờ kiểm duyệt",
  Approved: "Đã công khai",
  Hidden: "Đã ẩn",
  Rejected: "Đã từ chối",
};

export const accountStatusLabels = {
  Active: "Đang hoạt động",
  Disabled: "Đã vô hiệu hóa",
  Suspended: "Tạm khóa",
  Pending: "Đang chờ",
};

export const locationStatusLabels = {
  Active: "Đang hoạt động",
  Provisional: "Chờ chuẩn hóa",
  Closed: "Đã đóng cửa",
  Hidden: "Đang ẩn",
  Merged: "Đã hợp nhất",
  Superseded: "Đã thay thế",
};

export const locationOriginLabels = {
  OSM: "OpenStreetMap",
  Osm: "OpenStreetMap",
  UserSubmission: "Hồ sơ đóng góp",
  UserContributed: "Cộng đồng đóng góp",
  Admin: "Quản trị viên",
  Imported: "Đã nhập từ nguồn ngoài",
};

export const scoreTypeLabels = {
  AccountStanding: "Điểm uy tín",
  AccountStandingScore: "Điểm uy tín",
  Reputation: "Điểm danh vọng",
  ReputationPoints: "Điểm danh vọng",
};

export const scoreReasonLabels = {
  "Qualified publication source applied under retained event policy.": "Thưởng đóng góp được công bố đủ điều kiện",
  "Reviewed canonical factual report issue applied.": "Thưởng báo cáo sai lệch đã được xác minh",
  "Authorized bounded reward adjustment applied.": "Đã áp dụng điều chỉnh điểm danh vọng được phê duyệt.",
  "Independent reversal of the actual applied standing deduction.": "Đã đảo hiệu lực khoản trừ điểm uy tín đã áp dụng.",
  "Authorized discretionary moderation case deduction.": "Đã trừ điểm uy tín theo quyết định kiểm duyệt.",
  "Explicit reviewed comment conduct source applied.": "Đã áp dụng xử lý vi phạm bình luận sau khi xem xét.",
  "Explicit reviewed report conduct applied.": "Đã áp dụng xử lý vi phạm báo cáo sau khi xem xét.",
  "Explicit source-backed independent Admin conduct decision applied.": "Đã áp dụng quyết định xử lý vi phạm độc lập của quản trị viên dựa trên minh chứng.",
  "Independent review confirmed coordinated vote manipulation.": "Đã xác nhận hành vi thao túng phiếu bầu có phối hợp qua xem xét độc lập.",
};

export const contributionEventLabels = {
  NewLocationPublished: "Công bố địa điểm mới",
  ExistingLocationEnriched: "Công bố thông tin bổ sung",
  ClaimAssessmentFinalized: "Xác nhận đánh giá nhận định",
  ClaimAssessmentRevised: "Hiệu chỉnh đánh giá nhận định",
  ReportResolved: "Giải quyết báo cáo",
  AccountViolationConfirmed: "Xác nhận vi phạm",
  AccountViolationReversed: "Đảo hiệu lực điều chỉnh điểm uy tín",
  RewardRevoked: "Thu hồi điểm danh vọng",
  RewardRestored: "Khôi phục điểm danh vọng",
  ModerationCaseStandingDeduction: "Trừ điểm uy tín theo vụ việc",
  StandingSourceCorrected: "Hiệu chỉnh điểm uy tín theo nguồn",
};

export const contributionEventStatusLabels = {
  Pending: "Chờ ghi nhận",
  Credited: "Đã ghi nhận",
  HeldForReview: "Tạm giữ để xem xét",
  Cancelled: "Đã hủy",
  Reversed: "Đã đảo hiệu lực",
};

export const evidenceSourceLabels = {
  Submission: "Hồ sơ đóng góp",
  SubmissionClaim: "Nhận định trong hồ sơ",
  ModerationReview: "Quyết định kiểm duyệt",
  Report: "Báo cáo",
  InaccurateInformationReport: "Báo cáo sai lệch",
  ReportStatusHistory: "Lịch sử báo cáo",
  Comment: "Bình luận",
  CommentModerationHistory: "Lịch sử kiểm duyệt bình luận",
  UserModerationCase: "Vụ việc kiểm duyệt người dùng",
  ContributionEvent: "Sự kiện đóng góp",
  UserScoreHistory: "Bản ghi điểm",
  Location: "Địa điểm",
  Feature: "Tiện ích",
  LocationFeature: "Tiện ích",
  DisputeCase: "Xử lý mâu thuẫn",
  DisputeDecision: "Quyết định xử lý mâu thuẫn",
  CommunityVote: "Phiếu bầu cộng đồng",
};

export const moderationCaseStatusLabels = {
  Open: "Đang mở",
  UnderReview: "Đang xem xét",
  ActionTaken: "Đã xử lý",
  Dismissed: "Đã bỏ qua",
  Resolved: "Đã giải quyết",
};

export const voteStatusLabels = {
  Eligible: "Đủ điều kiện",
  Pending: "Đang chờ",
  PendingValidation: "Chờ xác thực",
  Accepted: "Đã xác thực",
  Rejected: "Đã từ chối",
  Superseded: "Đã thay thế",
  Withdrawn: "Đã rút",
};

export const voteTypeLabels = {
  Confirm: "Xác nhận",
  Disagree: "Không đồng ý",
  ConfirmCurrent: "Xác nhận hiện trạng",
  SuggestCorrection: "Đề xuất đính chính",
  Support: "Đồng tình",
  Oppose: "Phản đối",
};

export const holdReasonLabels = {
  HELD_FOR_REVIEW: "Tạm giữ để xem xét",
  PRIOR_ASSESSMENT_EFFECT_UNRESOLVED: "Đánh giá trước đang chờ xử lý",
  STANDING_REQUIRES_VALIDATION: "Cần xác thực theo điểm uy tín",
  ACCOUNT_METRICS_UNAVAILABLE: "Chưa có chỉ số tài khoản",
  SOURCE_NOT_READY: "Nguồn chưa sẵn sàng",
};

export const advisoryStatusLabels = {
  Active: "Đang có hiệu lực",
  Scheduled: "Đã lên lịch",
  Expired: "Đã hết hạn",
  Revoked: "Đã thu hồi",
  Superseded: "Đã thay thế",
};

export const disputeReasonLabels = {
  SeriousEvidenceOverride: "Minh chứng cần đối soát khẩn cấp",
  SERIOUS_EVIDENCE_OVERRIDE: "Minh chứng cần đối soát khẩn cấp",
  CommunityThreshold: "Đạt ngưỡng phản hồi cộng đồng",
  COMMUNITY_THRESHOLD: "Đạt ngưỡng phản hồi cộng đồng",
};

export function displayLabel(labels: Readonly<Record<string, string>>, value: string) {
  return Object.hasOwn(labels, value) ? labels[value] : value;
}

export function formatAdminDate(value?: string) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(date);
}

export function formatEtagFromVersion(version?: number) {
  return version === undefined ? undefined : `\"${version}\"`;
}
