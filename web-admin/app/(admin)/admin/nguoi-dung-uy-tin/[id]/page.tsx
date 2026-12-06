"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  FileText,
  Flag,
  Mail,
  MessageSquare,
  Phone,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
  UserCheck,
  UserX,
} from "lucide-react";
import {
  communityModerationRepository,
  type AdminUserActivity360,
} from "@/entities/community-moderation";
import { apiRequest } from "@/shared/api/api-client";
import {
  getAdminMetrics,
  getContributionEvent,
  MutationAttempt,
  type ContributionEvent,
  wf04Error,
} from "@/entities/community-moderation/api/wf04";
import { accountStatusLabels, commentStatusLabels, displayLabel, reportReasonLabels, reportStatusLabels, scoreReasonLabels, scoreTypeLabels } from "@/entities/community-moderation/lib/presentation";
import { submissionStatusLabels } from "@/entities/contribution/lib/presentation";
import { contributionAccuracyDescription, formatAccuracy, formatAccuracyCounts, formatNumber, formatVietnamDateTime } from "@/shared/lib/format";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";

interface AdminUserDetailResponse {
  userId: string;
  name: string;
  email: string;
  phoneNumber?: string | null;
  emailVerified: boolean;
  phoneVerified: boolean;
  status: string;
  profileVersion: number;
  createdAt: string;
  accountStandingScore: number;
  contributionAccuracyRate: number | null;
  correctClaimCount?: number | null;
  incorrectClaimCount?: number | null;
  reputationPoints: number;
  statsVersion: number;
}

type DetailTab = "submissions" | "comments" | "reports" | "scores";
type ScoreHistoryPage = {
  items: AdminUserActivity360["scoreHistory"];
  nextBeforeSequence: string | null;
};

const violationLabels: Record<string, string> = {
  AttributableFalseSubmission: "Gửi thông tin sai sự thật có chủ đích",
  Fabrication: "Bằng chứng giả mạo / chỉnh sửa",
  MaliciousReport: "Báo cáo sai lệch có chủ đích",
  SpamAdvertising: "Nội dung rác / quảng cáo",
  HarassmentHate: "Quấy rối / thù ghét",
  PrivacyThreat: "Đe dọa quyền riêng tư",
  CoordinatedManipulation: "Thao túng có tổ chức",
  Other: "Khác",
};
const evidenceLabels: Record<string, string> = {
  Submission: "Hồ sơ đóng góp",
  SubmissionMedia: "Ảnh hoặc video",
  SubmissionClaim: "Thông tin đóng góp",
  InaccurateInformationReport: "Báo cáo sai lệch",
  ReportStatusHistory: "Quyết định báo cáo",
  ReportEvidence: "Bằng chứng báo cáo",
  CommunityComment: "Bình luận",
  CommentModerationHistory: "Quyết định bình luận",
  ContributionEvent: "Sự kiện",
  UserScoreHistory: "Lịch sử điểm",
};
const eventStatusLabels: Record<string, string> = {
  Pending: "Chờ xử lý",
  Credited: "Đã xử lý",
  HeldForReview: "Chờ xem xét",
  Cancelled: "Đã hủy",
};

export default function UserProfileDetailPage() {
  const params = useParams<{ id: string }>();
  const userId = params?.id ?? "";
  return <UserProfileDetail key={userId} userId={userId} />;
}

function UserProfileDetail({ userId }: { userId: string }) {
  const [profile, setProfile] = useState<AdminUserDetailResponse | null>(null);
  const [activity, setActivity] = useState<AdminUserActivity360 | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<DetailTab>("submissions");
  const [scoreTab, setScoreTab] = useState<"AccountStanding" | "ReputationPoints">("AccountStanding");
  const [scoreHistory, setScoreHistory] = useState<AdminUserActivity360["scoreHistory"]>([]);
  const [scoreCursor, setScoreCursor] = useState<string | null>(null);
  const [scoreLoading, setScoreLoading] = useState(false);
  const [scoreError, setScoreError] = useState<string | null>(null);
  const [scoreRevision, setScoreRevision] = useState(0);
  const scoreRequest = useRef(0);
  const scoreInFlight = useRef<number | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [statusReason, setStatusReason] = useState("");
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjustAction, setAdjustAction] = useState<
    "ManualAdjust" | "ConfirmViolation" | "RevokeReward" | "RestoreReward" | "ReverseStandingEffect"
  >("ManualAdjust");
  const [manualScoreType, setManualScoreType] = useState<"AccountStanding" | "ReputationPoints">("AccountStanding");
  const [violationCategory, setViolationCategory] = useState("");
  const [adjustAmount, setAdjustAmount] = useState("10");
  const [adjustReason, setAdjustReason] = useState("");
  const [selectedHistoryId, setSelectedHistoryId] = useState("");
  const [selectedConductEventId, setSelectedConductEventId] = useState("");
  const [selectedEvent, setSelectedEvent] = useState<ContributionEvent | null>(null);
  const [selectedEvidence, setSelectedEvidence] = useState("");
  const [eventLoading, setEventLoading] = useState(false);
  const [eventError, setEventError] = useState<string | null>(null);
  const adjustAttempt = useRef(new MutationAttempt());

  useEffect(() => {
    if (adjustAction !== "ConfirmViolation" || !selectedConductEventId) return;
    const controller = new AbortController();
    const eventId = selectedConductEventId;
    async function loadSource() {
      setEventLoading(true);
      setEventError(null);
      try {
        const source = await getContributionEvent(eventId, controller.signal);
        if (controller.signal.aborted) return;
        if (source.eventId !== eventId || source.subjectUserId !== userId) throw new Error("Sự kiện không thuộc người dùng này.");
        setSelectedEvent(source);
        setViolationCategory(source.conductCategories?.[0] ?? "");
      } catch (cause) {
        if (!controller.signal.aborted) { setSelectedEvent(null); setEventError(wf04Error(cause)); }
      } finally {
        if (!controller.signal.aborted) setEventLoading(false);
      }
    }
    void loadSource();
    return () => controller.abort();
  }, [adjustAction, selectedConductEventId, userId]);

  const loadAll = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      const [userRes, actRes] = await Promise.all([
        getAdminMetrics<AdminUserDetailResponse>(userId),
        communityModerationRepository.getUserActivity360(userId),
      ]);
      setProfile(userRes);
      setActivity(actRes.data);
      setScoreRevision((revision) => revision + 1);
    } catch (err) {
      setProfile(null);
      setError(wf04Error(err));
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadAll(), 0);
    return () => window.clearTimeout(timer);
  }, [loadAll]);

  const loadScoreHistory = useCallback(async (before: string | null, request: number) => {
    if (scoreInFlight.current === request) return;
    scoreInFlight.current = request;
    setScoreLoading(true);
    setScoreError(null);
    try {
      const query = new URLSearchParams({ scoreType: scoreTab, limit: "20" });
      if (before) query.set("beforeSequence", before);
      const response = await apiRequest<ScoreHistoryPage>(
        `/api/v1/admin/user-moderation/users/${encodeURIComponent(userId)}/score-history?${query}`,
      );
      if (scoreRequest.current !== request) return;
      setScoreHistory((previous) => before ? [...previous, ...response.data.items] : response.data.items);
      setScoreCursor(response.data.nextBeforeSequence);
    } catch (cause) {
      if (scoreRequest.current === request) setScoreError(wf04Error(cause));
    } finally {
      if (scoreInFlight.current === request) scoreInFlight.current = null;
      if (scoreRequest.current === request) setScoreLoading(false);
    }
  }, [scoreTab, userId]);

  useEffect(() => {
    const requestRef = scoreRequest;
    const request = ++requestRef.current;
    if (tab !== "scores" || !userId) return;
    const timer = window.setTimeout(() => {
      setScoreHistory([]);
      setScoreCursor(null);
      void loadScoreHistory(null, request);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      requestRef.current++;
    };
  }, [tab, userId, scoreRevision, loadScoreHistory]);

  async function toggleStatus() {
    if (!profile) return;
    const reason =
      statusReason.trim() ||
      "Cập nhật trạng thái tài khoản từ trang hồ sơ chi tiết.";
    if (reason.length < 10) {
      setError("Lý do thay đổi trạng thái cần tối thiểu 10 ký tự.");
      return;
    }
    setActionBusy(true);
    setError(null);
    setActionMsg(null);
    try {
      const nextStatus = profile.status === "Active" ? "Disabled" : "Active";
      await apiRequest(
        `/api/v1/admin/users/${encodeURIComponent(profile.userId)}/status`,
        {
          method: "PATCH",
          body: {
            status: nextStatus,
            reason,
            expectedProfileVersion: profile.profileVersion,
          },
        },
      );
      setStatusReason("");
      setActionMsg(`Đã chuyển trạng thái tài khoản sang ${displayLabel(accountStatusLabels, nextStatus)}.`);
      await loadAll();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể cập nhật trạng thái tài khoản.",
      );
    } finally {
      setActionBusy(false);
    }
  }

  async function handleAdjustScore(event: FormEvent) {
    event.preventDefault();
    if (!profile || actionBusy) return;
    setError(null);
    setActionMsg(null);

    if (adjustReason.trim().length < 10) {
      setError("Lý do điều chỉnh cần tối thiểu 10 ký tự.");
      return;
    }

    const manual = adjustAction === "ManualAdjust";
    const isStanding = adjustAction === "ConfirmViolation" || adjustAction === "ReverseStandingEffect";
    const source = activity?.scoreHistory.find((item) => item.historyId === selectedHistoryId);
    if (!manual && adjustAction !== "ConfirmViolation" && !source) {
      setError("Hãy chọn một sự kiện trong lịch sử điểm của người dùng.");
      return;
    }
    const evidence = selectedEvent?.evidenceRefs.find((ref) => `${ref.sourceType}:${ref.sourceId}` === selectedEvidence);
    if (adjustAction === "ConfirmViolation" &&
        (!selectedEvent || selectedEvent.eventId !== selectedConductEventId || !evidence ||
         !selectedEvent.conductCategories?.includes(violationCategory))) {
      setError("Hãy chọn sự kiện, loại vi phạm và bằng chứng hợp lệ.");
      return;
    }
    const amount = Number(adjustAmount);
    if ((manual || adjustAction === "RevokeReward" || adjustAction === "RestoreReward") &&
        (!Number.isInteger(amount) || amount < -2147483648 || amount > 2147483647 ||
         (manual ? amount === 0 : amount <= 0))) {
      setError(manual ? "Nhập số nguyên khác 0 trong giới hạn cho phép." : "Nhập số điểm nguyên dương hợp lệ.");
      return;
    }
    if (manual && (!Number.isSafeInteger(profile.statsVersion) || profile.statsVersion < 1)) {
      setError("Không có phiên bản điểm hiện tại. Hãy tải lại hồ sơ.");
      return;
    }
    const bodyPayload: Record<string, unknown> = {
      userId: profile.userId,
      scoreType: manual ? manualScoreType : isStanding ? "AccountStanding" : "ReputationPoints",
      action: adjustAction,
      expectedVersion: manual ? profile.statsVersion : adjustAction === "ConfirmViolation" ? selectedEvent!.version : source!.eventVersion,
      reason: adjustReason.trim(),
    };
    if (adjustAction === "ConfirmViolation" && selectedEvent) {
      bodyPayload.sourceEventId = selectedEvent.eventId;
    } else if (source && !manual) {
      bodyPayload.sourceEventId = source.eventId;
      bodyPayload.originalHistoryEntryId = source.historyId;
    }
    if (manual || adjustAction === "RevokeReward" || adjustAction === "RestoreReward") {
      bodyPayload.amount = amount;
    } else if (adjustAction === "ConfirmViolation") {
      bodyPayload.confirmedViolationCategory = violationCategory;
      bodyPayload.evidenceRefs = [evidence];
    }

    setActionBusy(true);
    try {
      const res = await adjustAttempt.current.run(
        "profile-reputation-adjustment",
        bodyPayload,
        (idempotencyKey) =>
          apiRequest<{ eventId: string; status: string }>(
            "/api/v1/admin/reputation-adjustments",
            {
              method: "POST",
              body: bodyPayload,
              idempotencyKey,
            },
          ),
      );
      if (!res) return;
      setActionMsg(manual ? "Đã điều chỉnh điểm cho người dùng." : "Đã gửi yêu cầu điều chỉnh điểm để xử lý.");
      setAdjustReason("");
      setSelectedHistoryId("");
      setSelectedConductEventId("");
      setSelectedEvent(null);
      setSelectedEvidence("");
      setAdjustOpen(false);
      await loadAll();
    } catch (err) {
      setError(wf04Error(err));
    } finally {
      setActionBusy(false);
    }
  }

  const sentReports = (activity?.reports ?? []).filter(
    (r) => r.direction === "Sent",
  );
  const receivedReports = (activity?.reports ?? []).filter(
    (r) => r.direction !== "Sent",
  );

  return (
    <div className="mx-auto w-full max-w-[1200px] space-y-5 p-4 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <Link
          href="/admin/nguoi-dung-uy-tin"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-teal-700 hover:underline"
        >
          <ArrowLeft className="size-4" /> Quay lại danh sách Người dùng và uy tín
        </Link>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void loadAll()}
          disabled={loading}
        >
          <RefreshCw className="size-4" /> Làm mới
        </Button>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </div>
      )}
      {actionMsg && (
        <div className="rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs text-teal-800">
          {actionMsg}
        </div>
      )}

      {loading && !profile ? (
        <Card className="p-8 text-center text-sm text-slate-500">
          Đang tải hồ sơ chi tiết người dùng...
        </Card>
      ) : profile ? (
        <>
          <Card className="p-5 border-slate-200">
            <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
              <div className="flex items-start gap-4">
                <div className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-teal-700 text-lg font-extrabold text-white">
                  {profile.name.slice(0, 2).toUpperCase()}
                </div>
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-xl font-extrabold text-slate-950">
                      {profile.name}
                    </h1>
                    <Badge
                      variant={profile.status === "Active" ? "teal" : "red"}
                    >
                      {displayLabel(accountStatusLabels, profile.status)}
                    </Badge>
                    <Badge variant="neutral">Phiên bản {profile.profileVersion}</Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1">
                      <Mail className="size-3.5 text-slate-400" />{" "}
                      {profile.email}
                      {profile.emailVerified && (
                        <CheckCircle2 className="size-3.5 text-teal-600" />
                      )}
                    </span>
                    {profile.phoneNumber && (
                      <span className="inline-flex items-center gap-1">
                        <Phone className="size-3.5 text-slate-400" />{" "}
                        {profile.phoneNumber}
                        {profile.phoneVerified && (
                          <CheckCircle2 className="size-3.5 text-teal-600" />
                        )}
                      </span>
                    )}
                  </div>
                  <p className="font-mono text-[11px] text-slate-400">
                    ID: {profile.userId} · Tham gia:{" "}
                    {formatVietnamDateTime(profile.createdAt)}
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                <input
                  value={statusReason}
                  onChange={(e) => setStatusReason(e.target.value)}
                  placeholder="Lý do khóa / mở tài khoản..."
                  className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs sm:w-52"
                />
                <Button
                  size="sm"
                  variant={profile.status === "Active" ? "danger" : "default"}
                  onClick={() => void toggleStatus()}
                  disabled={actionBusy}
                >
                  {profile.status === "Active" ? (
                    <>
                      <UserX className="size-4" /> Tạm khóa
                    </>
                  ) : (
                    <>
                      <UserCheck className="size-4" /> Mở khóa
                    </>
                  )}
                </Button>
                <Button
                  size="sm"
                  variant={adjustOpen ? "default" : "outline"}
                  onClick={() => setAdjustOpen((prev) => !prev)}
                >
                  <SlidersHorizontal className="size-4" /> Điều chỉnh điểm
                </Button>
              </div>
            </div>

            <div className="mt-5 grid gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <p className="text-xs font-semibold text-slate-500">
                  Điểm uy tín
                </p>
                <p className="mt-1 text-xl font-extrabold text-slate-950">
                  {profile.accountStandingScore}/100
                </p>
              </div>
              <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-3">
                <p className="text-xs font-semibold text-teal-800">
                  Điểm danh vọng
                </p>
                <p className="mt-1 text-xl font-extrabold text-teal-900">
                  {formatNumber(profile.reputationPoints)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <p className="text-xs font-semibold text-slate-500">
                  Độ tin cậy đóng góp
                </p>
                <p className="mt-1 text-base font-extrabold leading-snug text-slate-950 sm:text-lg">
                  <span title={contributionAccuracyDescription}>{formatAccuracy(profile.contributionAccuracyRate)}</span>
                  <span className="block text-xs font-normal text-slate-500">
                    {formatAccuracyCounts(profile.correctClaimCount, profile.incorrectClaimCount)}
                  </span>
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <p className="text-xs font-semibold text-slate-500">
                  Tổng bài đóng góp / Bình luận
                </p>
                <p className="mt-1 text-xl font-extrabold text-slate-950">
                  {activity?.submissions.length ?? 0} /{" "}
                  {activity?.comments.length ?? 0}
                </p>
              </div>
            </div>
          </Card>

          {adjustOpen && (
            <Card variant="action" className="p-5">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-950">
                    <SlidersHorizontal className="size-4 text-[#047857]" />
                    Điều chỉnh điểm cho {profile.name}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Mọi thay đổi đều được ghi vào lịch sử điểm và yêu cầu lý do
                    kiểm duyệt rõ ràng.
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setAdjustOpen(false)}
                >
                  Đóng
                </Button>
              </div>

              <form onSubmit={handleAdjustScore} className="mt-4 space-y-4">
                <div className="grid gap-2 sm:grid-cols-3">
                  {(
                    [
                      {
                        id: "ManualAdjust",
                        title: "Chỉnh điểm trực tiếp",
                        desc: "Cộng hoặc trừ điểm kèm lý do.",
                      },
                      {
                        id: "ConfirmViolation",
                        title: "Xác nhận vi phạm",
                        desc: "Trừ điểm uy tín (tối đa 100).",
                      },
                      {
                        id: "RevokeReward",
                        title: "Thu hồi điểm danh vọng",
                        desc: "Trừ bớt điểm danh vọng đã cộng.",
                      },
                      {
                        id: "RestoreReward",
                        title: "Khôi phục điểm danh vọng",
                        desc: "Hoàn lại điểm danh vọng đã thu hồi.",
                      },
                      {
                        id: "ReverseStandingEffect",
                        title: "Hoàn tác điểm uy tín",
                        desc: "Điều chỉnh theo lịch sử điểm uy tín.",
                      },
                    ] as const
                  ).filter((opt) => opt.id === "ManualAdjust").map((opt) => {
                    const active = adjustAction === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => { setAdjustAction(opt.id); setSelectedHistoryId(""); setSelectedConductEventId(""); setSelectedEvent(null); setSelectedEvidence(""); setEventError(null); }}
                        className={`rounded-xl border p-3 text-left transition ${
                          active
                            ? "border-[#047857] bg-emerald-50/70 ring-1 ring-[#047857]"
                            : "border-slate-200 bg-white hover:bg-slate-50"
                        }`}
                      >
                        <p
                          className={`text-xs font-bold ${active ? "text-emerald-950" : "text-slate-900"}`}
                        >
                          {opt.title}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {opt.desc}
                        </p>
                      </button>
                    );
                  })}
                </div>

                {adjustAction === "ManualAdjust" ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="text-xs font-bold text-slate-700">Loại điểm
                      <select value={manualScoreType} onChange={(e) => setManualScoreType(e.target.value as typeof manualScoreType)} className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm">
                        <option value="AccountStanding">Điểm uy tín (0–100)</option>
                        <option value="ReputationPoints">Điểm danh vọng (không âm)</option>
                      </select>
                    </label>
                    <label className="text-xs font-bold text-slate-700">Số điểm cộng/trừ
                      <input type="number" step={1} required value={adjustAmount} onChange={(e) => setAdjustAmount(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm" />
                      <span className="mt-1 block font-normal text-slate-500">Nhập số âm để trừ điểm.</span>
                    </label>
                  </div>
                ) : adjustAction === "ConfirmViolation" ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700">
                        Loại vi phạm
                      </label>
                      <select
                        value={violationCategory}
                        onChange={(e) => setViolationCategory(e.target.value)}
                        className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs outline-none focus:border-teal-600"
                      >
                        <option value="">Chọn loại vi phạm...</option>
                        {(selectedEvent?.conductCategories ?? []).map((category) => <option key={category} value={category}>{violationLabels[category] ?? category}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700">Bằng chứng thuộc sự kiện</label>
                      <select value={selectedEvidence} onChange={(event) => setSelectedEvidence(event.target.value)} className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs">
                        <option value="">Chọn bằng chứng...</option>
                        {(selectedEvent?.evidenceRefs ?? []).filter((ref) => evidenceLabels[ref.sourceType]).map((ref, index) =>
                          <option key={`${ref.sourceType}:${ref.sourceId}`} value={`${ref.sourceType}:${ref.sourceId}`}>{evidenceLabels[ref.sourceType]} {index + 1}</option>)}
                      </select>
                      {eventLoading && <p className="mt-1 text-slate-500">Đang kiểm tra căn cứ...</p>}
                      {eventError && <p className="mt-1 text-red-700">{eventError}</p>}
                      {selectedEvent && !selectedEvent.conductCategories?.length && <p className="mt-1 text-slate-500">Sự kiện này không có căn cứ vi phạm hợp lệ hoặc bạn đã tham gia xử lý nguồn.</p>}
                    </div>
                  </div>
                ) : adjustAction !== "ReverseStandingEffect" ? (
                  <div className="max-w-xs">
                    <label className="mb-1 block text-xs font-bold text-slate-700">
                      Số điểm danh vọng{" "}
                      {adjustAction === "RevokeReward"
                        ? "thu hồi"
                        : "khôi phục"}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={1000}
                      value={adjustAmount}
                      onChange={(e) => setAdjustAmount(e.target.value)}
                      className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-teal-600"
                    />
                  </div>
                ) : null}

                {adjustAction === "ConfirmViolation" ? (
                  <label className="block text-xs font-bold text-slate-700">Chọn sự kiện làm căn cứ
                    <select value={selectedConductEventId} onChange={(e) => { setSelectedConductEventId(e.target.value); setSelectedEvent(null); setSelectedEvidence(""); setViolationCategory(""); setEventError(null); }} required className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs">
                      <option value="">Chọn sự kiện gần đây...</option>
                      {(activity?.recentConductSources ?? []).map((item) => <option key={item.eventId} value={item.eventId}>
                        {formatVietnamDateTime(item.createdAt)} · {item.eventType === "ReportResolved" ? "Báo cáo" : item.eventType === "AccountViolationConfirmed" ? "Xử lý vi phạm" : "Đóng góp"} · {displayLabel(eventStatusLabels, item.status)}
                      </option>)}
                    </select>
                    <span className="mt-1 block font-normal text-slate-500">Tối đa 15 sự kiện gần nhất; hệ thống kiểm tra loại vi phạm và bằng chứng hợp lệ.</span>
                  </label>
                ) : adjustAction !== "ManualAdjust" && (
                  <label className="block text-xs font-bold text-slate-700">Chọn lịch sử điểm làm căn cứ
                    <select value={selectedHistoryId} onChange={(e) => { setSelectedHistoryId(e.target.value); setSelectedEvent(null); setSelectedEvidence(""); setViolationCategory(""); setEventError(null); }} required className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs">
                      <option value="">Chọn sự kiện gần đây...</option>
                      {(activity?.scoreHistory ?? [])
                        .filter((item) => {
                          const publication = ["NewLocationPublished", "ExistingLocationEnriched"].includes(item.eventType);
                          if (adjustAction === "RevokeReward") return item.scoreType === "ReputationPoints" && item.appliedDelta > 0 && (publication || item.eventType === "ReportResolved");
                          if (adjustAction === "RestoreReward") return item.scoreType === "ReputationPoints" && item.appliedDelta < 0 && item.eventType === "RewardRevoked";
                          return item.scoreType === "AccountStanding" && ["ReviewedConductPenalty", "ModerationCaseStandingDeduction", "PublicationStanding"].includes(item.effectKey);
                        })
                        .map((item) => <option key={item.historyId} value={item.historyId}>{formatVietnamDateTime(item.appliedAt)} · {displayLabel(scoreTypeLabels, item.scoreType)} · {item.appliedDelta > 0 ? "+" : ""}{item.appliedDelta} · {item.reason}</option>)}
                    </select>
                    <span className="mt-1 block font-normal text-slate-500">Hiển thị tối đa 15 mục gần nhất; hệ thống kiểm tra tính hợp lệ của nguồn đã chọn.</span>
                  </label>
                )}

                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-700">
                      Lý do điều chỉnh <span className="text-red-600">*</span>
                    </label>
                    <span className="text-[11px] text-slate-500">
                      {adjustReason.trim().length}/10+ ký tự
                    </span>
                  </div>
                  <textarea
                    required
                    minLength={10}
                    maxLength={1500}
                    value={adjustReason}
                    onChange={(e) => setAdjustReason(e.target.value)}
                    placeholder="Nhập lý do chi tiết (tối thiểu 10 ký tự)..."
                    className="min-h-20 w-full rounded-lg border border-slate-200 p-3 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
                  />
                </div>

                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setAdjustOpen(false)}
                  >
                    Hủy
                  </Button>
                  <Button
                    type="submit"
                    disabled={actionBusy || adjustReason.trim().length < 10}
                  >
                    {actionBusy ? "Đang lưu..." : "Xác nhận điều chỉnh"}
                  </Button>
                </div>
              </form>
            </Card>
          )}

          <div className="flex flex-wrap gap-2">
            {(
              [
                {
                  id: "submissions",
                  label: `Hồ sơ đã đóng góp (${activity?.submissions.length ?? 0})`,
                  icon: FileText,
                },
                {
                  id: "comments",
                  label: `Bình luận (${activity?.comments.length ?? 0})`,
                  icon: MessageSquare,
                },
                {
                  id: "reports",
                  label: `Báo cáo gửi/nhận (${(activity?.reports ?? []).length})`,
                  icon: Flag,
                },
                {
                  id: "scores",
                  label: "Lịch sử điểm",
                  icon: Award,
                },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    if (tab !== t.id) scoreRequest.current++;
                    if (t.id === "scores" && tab !== "scores") {
                      setScoreLoading(true);
                      setScoreHistory([]);
                      setScoreError(null);
                      setScoreCursor(null);
                    }
                    setTab(t.id);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                    tab === t.id
                      ? "bg-teal-700 text-white"
                      : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  <Icon className="size-3.5" /> {t.label}
                </button>
              );
            })}
          </div>

          <Card className="p-4 border-slate-200">
            {tab === "submissions" && (
              <div className="space-y-2.5">
                {!activity?.submissions.length ? (
                  <p className="text-sm text-slate-500">
                    Người dùng chưa đăng hồ sơ đóng góp nào.
                  </p>
                ) : (
                  activity.submissions.map((sub) => (
                    <div
                      key={sub.submissionId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3"
                    >
                      <div>
                        <p className="font-semibold text-slate-900">
                          {sub.locationName ||
                            sub.businessCode ||
                            sub.submissionId}
                        </p>
                        <p className="text-xs text-slate-500">
                          {sub.businessCode} ·{" "}
                          {formatVietnamDateTime(sub.createdAt)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant="neutral">{displayLabel(submissionStatusLabels, sub.status)}</Badge>
                        <Link
                          href={`/admin/ho-so-dong-gop/${encodeURIComponent(sub.submissionId)}`}
                          className="text-xs font-semibold text-teal-700 hover:underline"
                        >
                          Xem hồ sơ →
                        </Link>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {tab === "comments" && (
              <div className="space-y-2.5">
                {!activity?.comments.length ? (
                  <p className="text-sm text-slate-500">
                    Người dùng chưa có bình luận nào.
                  </p>
                ) : (
                  activity.comments.map((c) => (
                    <div
                      key={c.commentId}
                      className="rounded-xl border border-slate-200 p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-700">
                          {c.locationName || "Địa điểm"}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {c.reportCount > 0 && (
                            <Badge variant="red">{c.reportCount} báo cáo</Badge>
                          )}
                          <Badge
                            variant={c.status === "Hidden" ? "red" : "teal"}
                          >
                            {displayLabel(commentStatusLabels, c.status)}
                          </Badge>
                        </div>
                      </div>
                      <p className="mt-1 text-sm text-slate-900">{c.body}</p>
                      <p className="mt-1 text-[11px] text-slate-400">
                        {formatVietnamDateTime(c.createdAt)}
                      </p>
                    </div>
                  ))
                )}
              </div>
            )}

            {tab === "reports" && (
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">
                    <Flag className="size-3.5 text-amber-600" /> Báo cáo đã gửi
                    ({sentReports.length})
                  </h3>
                  {!sentReports.length ? (
                    <p className="text-xs text-slate-400">
                      Chưa gửi báo cáo nào.
                    </p>
                  ) : (
                    sentReports.map((r) => (
                      <div
                        key={r.reportId}
                        className="rounded-lg border border-slate-200 p-2.5 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-slate-800">
                            {displayLabel(reportReasonLabels, r.reason)}
                          </span>
                          <Badge variant="neutral">{displayLabel(reportStatusLabels, r.status)}</Badge>
                        </div>
                        <p className="mt-1 text-slate-600">{r.description}</p>
                      </div>
                    ))
                  )}
                </div>
                <div className="space-y-2">
                  <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">
                    <ShieldAlert className="size-3.5 text-red-600" /> Bị người
                    khác báo cáo ({receivedReports.length})
                  </h3>
                  {!receivedReports.length ? (
                    <p className="text-xs text-slate-400">
                      Chưa bị báo cáo lần nào.
                    </p>
                  ) : (
                    receivedReports.map((r) => (
                      <div
                        key={r.reportId}
                        className="rounded-lg border border-red-200 bg-red-50/40 p-2.5 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-red-900">
                            {displayLabel(reportReasonLabels, r.reason)}
                          </span>
                          <Badge variant="red">{displayLabel(reportStatusLabels, r.status)}</Badge>
                        </div>
                        <p className="mt-1 text-slate-700">{r.description}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {tab === "scores" && (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-2" role="tablist" aria-label="Loại điểm">
                  {([
                    { id: "AccountStanding", label: "Điểm uy tín" },
                    { id: "ReputationPoints", label: "Điểm danh vọng" },
                  ] as const).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={scoreTab === item.id}
                      onClick={() => {
                        if (item.id === scoreTab) return;
                        scoreRequest.current++;
                        setScoreLoading(true);
                        setScoreHistory([]);
                        setScoreError(null);
                        setScoreCursor(null);
                        setScoreTab(item.id);
                      }}
                      className={`rounded-full px-3 py-1.5 text-xs font-semibold ${scoreTab === item.id ? "bg-teal-700 text-white" : "border border-slate-200 text-slate-600"}`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
                {scoreError && <p role="alert" className="text-xs text-red-600">Không thể tải lịch sử điểm: {scoreError}</p>}
                {!scoreLoading && !scoreError && scoreHistory.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    Chưa có biến động điểm thuộc loại này.
                  </p>
                ) : (
                  scoreHistory.map((s) => (
                    <div
                      key={s.historyId}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-slate-800">
                          {displayLabel(scoreReasonLabels, s.reason)}
                        </span>
                        <span className="ml-2 text-slate-400">
                          ({displayLabel(scoreTypeLabels, s.scoreType)})
                        </span>
                        <p className="text-[11px] text-slate-400">
                          {formatVietnamDateTime(s.appliedAt)}
                        </p>
                      </div>
                      <Badge variant={s.appliedDelta >= 0 ? "teal" : "red"}>
                        {s.appliedDelta >= 0
                          ? `+${s.appliedDelta}`
                          : s.appliedDelta}{" "}
                        ({formatNumber(s.balanceAfter)})
                      </Badge>
                    </div>
                  ))
                )}
                {(scoreCursor || scoreError) && (
                  <Button type="button" disabled={scoreLoading} onClick={() => void loadScoreHistory(scoreHistory.length ? scoreCursor : null, scoreRequest.current)}>
                    {scoreLoading ? "Đang tải..." : scoreError ? "Thử lại" : "Tải thêm"}
                  </Button>
                )}
                {scoreLoading && <p className="text-xs text-slate-500">Đang tải lịch sử điểm...</p>}
                {!scoreCursor && !scoreLoading && !scoreError && <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                  <div>
                    <span className="font-semibold text-slate-800">Mức điểm khởi tạo mặc định</span>
                    <p className="text-[11px] text-slate-500">Khi tạo tài khoản · {formatVietnamDateTime(profile.createdAt)} · Không phải giao dịch</p>
                  </div>
                  <Badge variant="neutral">{scoreTab === "AccountStanding" ? 50 : 0} điểm</Badge>
                </div>}
              </div>
            )}
          </Card>
        </>
      ) : null}
    </div>
  );
}
