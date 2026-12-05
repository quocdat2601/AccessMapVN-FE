import type { ContributionReason, ContributionStatus, ContributionType, VerificationOutcome } from "../model/types";

export const contributionStatusMeta: Record<ContributionStatus, { label: string; badge: "teal" | "amber" | "red" | "blue"; action: string }> = {
  pending: { label: "Chờ kiểm duyệt", badge: "blue", action: "Kiểm duyệt" },
  needs_supplement: { label: "Chờ bổ sung thông tin", badge: "amber", action: "Xem yêu cầu" },
  published: { label: "Đã công bố", badge: "teal", action: "Xem chi tiết" },
  rejected: { label: "Đã từ chối", badge: "red", action: "Xem chi tiết" },
};

export const submissionStatusLabels = {
  Submitted: "Đã gửi",
  Processing: "Đang xử lý",
  AIProcessing: "Đang phân tích AI",
  PendingModeration: "Chờ kiểm duyệt",
  AwaitingMoreInfo: "Chờ bổ sung thông tin",
  Published: "Đã công bố",
  Rejected: "Đã từ chối",
  Cancelled: "Đã hủy",
};

export const reviewActorLabels = {
  Admin: "Quản trị viên",
  Contributor: "Người đóng góp",
  System: "Hệ thống",
  Worker: "Hệ thống xử lý",
};

export const scopeKindLabels = {
  LocationGeneral: "Toàn địa điểm",
  BuildingGeneral: "Toàn công trình",
  "Building general": "Toàn công trình",
  "Whole location": "Toàn địa điểm",
  "Whole place": "Toàn địa điểm",
  Level: "Tầng",
  Floor: "Tầng",
  Entrance: "Lối vào",
  ParkingArea: "Khu vực đỗ xe",
  OutdoorArea: "Khu vực ngoài trời",
};

export const verificationResultLabels = {
  Supported: "Có minh chứng hỗ trợ",
  Contradicted: "Mâu thuẫn với minh chứng",
  Inconclusive: "Chưa đủ căn cứ",
  Unknown: "Chưa xác định",
  Unverified: "Chưa kiểm chứng",
  NotAssessed: "Chưa được đánh giá",
  Unavailable: "Chưa có kết quả",
};

export const mediaAssessmentLabels = {
  Assessed: "Đã đánh giá",
  NotAssessed: "Chưa được đánh giá",
  Safe: "An toàn",
  Unsafe: "Không an toàn",
  Authentic: "Xác thực",
  Suspected: "Cần kiểm tra",
  Unavailable: "Chưa có kết quả",
};

export const timelineReasonLabels = {
  Submitted: "Người đóng góp đã gửi hồ sơ",
  ContributorResubmitted: "Người dùng đã nộp lại hồ sơ",
  AI_VERIFICATION_STARTED: "Bắt đầu kiểm định bằng AI",
  AI_VERIFICATION_COMPLETED: "Hoàn tất kiểm định bằng AI",
  ADMIN_REQUESTED_MORE_INFO: "Quản trị viên yêu cầu bổ sung thông tin",
  ADMIN_APPROVED: "Quản trị viên đã phê duyệt",
  ADMIN_REJECTED: "Quản trị viên đã từ chối",
  SUBMISSION_CREATED: "Đã tạo hồ sơ",
};

const detectionLabels: Record<string, string> = {
  accessible_restroom_sign: "biển chỉ dẫn nhà vệ sinh tiếp cận",
  accessible_restroom: "nhà vệ sinh tiếp cận",
  ramp_slope: "đường dốc",
  entrance_ramp: "đường dốc lối vào",
  door_width_ok: "cửa đủ rộng",
  elevator_present: "thang máy",
  tactile_paving: "lối dẫn xúc giác",
};

export function formatAnalysisText(text: string) {
  const detection = /^Detected ([a-z_]+) with confidence (\d+(?:\.\d+)?)[.]?$/i.exec(text);
  if (!detection) return text;
  const [, key, confidence] = detection;
  return "Phát hiện " + (detectionLabels[key] ?? key) + " với độ tin cậy " + confidence.replace(".", ",") + ".";
}

export const contributionTypeLabels: Record<ContributionType, string> = {
  new_place: "Địa điểm mới",
  place_update: "Cập nhật địa điểm",
};

export const contributionReasonLabels: Record<ContributionReason, string> = {
  new_accessibility_data: "Dữ liệu tiếp cận mới",
  information_update: "Cập nhật thông tin",
  evidence_correction: "Hiệu chỉnh minh chứng",
};

export const verificationOutcomeLabels: Record<VerificationOutcome, string> = {
  needs_review: "Cần kiểm duyệt",
  matched: "Khớp dữ liệu",
  missing_evidence: "Thiếu minh chứng",
  needs_cross_check: "Cần đối chiếu",
  publishable: "Có thể công bố",
  not_publishable: "Không đủ điều kiện",
};

export const accessibilityCategories = [
  "Đường dốc",
  "Cửa & Lối vào",
  "Lối đi nội bộ",
  "Thang máy",
  "Cầu thang",
  "Khu vệ sinh",
  "Bãi đỗ xe",
  "Quầy phục vụ",
  "Chỉ dẫn & Cảnh báo",
  "Lối thoát hiểm",
] as const;

export function formatWaitingTime(minutes: number) {
  if (minutes <= 0) return "Đã hoàn tất";
  if (minutes < 60) return `Chờ ${minutes} phút`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `Chờ ${hours} giờ${rest ? ` ${rest} phút` : ""}`;
}

export function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(value));
}
