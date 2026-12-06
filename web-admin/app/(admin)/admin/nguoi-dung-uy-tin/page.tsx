"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  Award,
  CheckCircle2,
  ClockAlert,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trophy,
  UserCheck,
  UserX,
  UsersRound,
  Vote,
} from "lucide-react";
import {
  ApiError,
  apiRequest,
  getStoredPortalAuth,
} from "@/shared/api/api-client";
import {
  appendHeldEvents,
  getAdminMetrics,
  getContributionEvent,
  heldEventReview,
  MutationAttempt,
  standingReversal,
  validateAdminMetrics,
  wf04Error,
  type ContributionEvent,
} from "@/entities/community-moderation/api/wf04";
import {
  accountStatusLabels,
  contributionEventLabels,
  contributionEventStatusLabels,
  displayLabel,
  evidenceSourceLabels,
  featureLabels,
  holdReasonLabels,
  voteTypeLabels,
} from "@/entities/community-moderation/lib/presentation";
import {
  contributionAccuracyDescription,
  formatAccuracy,
  formatAccuracyCounts,
  formatNumber,
  formatVietnamDateTime,
} from "@/shared/lib/format";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/empty-state";
import { Skeleton } from "@/shared/ui/skeleton";

type ActiveTab = "users" | "events" | "votes";

interface AdminUserItem {
  userId: string;
  name: string;
  email: string;
  phoneNumber?: string | null;
  emailVerified: boolean;
  phoneVerified: boolean;
  status: "Active" | "Disabled" | string;
  profileVersion: number;
  createdAt: string;
  accountStandingScore: number;
  contributionAccuracyRate: number | null;
  correctClaimCount?: number | null;
  incorrectClaimCount?: number | null;
  reputationPoints: number;
}

interface UnifiedAdminUser {
  id: string;
  name: string;
  email: string;
  status: string;
  profileVersion: number;
  accountStandingScore: number;
  contributionAccuracyRate: number | null;
  correctClaimCount?: number | null;
  incorrectClaimCount?: number | null;
  reputationPoints: number;
}

interface LeaderboardEntry {
  rank: number;
  rankBadge: string;
  userId: string;
  displayName: string;
  reputationScore: number;
  contributionsCount: number;
}

interface LeaderboardResponse {
  items: LeaderboardEntry[];
  totalContributors: number;
}

interface EvidenceRefItem {
  sourceType: string;
  sourceId: string;
}

interface HeldContributionEventItem {
  eventId: string;
  subjectUserId: string;
  type: string;
  status: string;
  version: number;
  sourceDecisionVersion: number;
  policyVersion: string;
  holdReasonCode?: string | null;
  heldAt?: string | null;
  reviewDueAt?: string | null;
  overdue: boolean;
  evidenceRefs: EvidenceRefItem[];
}

interface HeldContributionEventPage {
  items: HeldContributionEventItem[];
  nextCursor?: string | null;
}

interface HeldCommunityVoteItem {
  voteId: string;
  voterId: string;
  locationId: string;
  scopeId: string;
  locationFeatureId: string;
  featureType: string;
  voteType: string;
  proposedStatus?: string | null;
  comment?: string | null;
  status: string;
  version: number;
  createdAt: string;
  holdReasonCode: string;
}

interface HeldCommunityVotePage {
  items: HeldCommunityVoteItem[];
  page: number;
  pageSize: number;
  hasMore: boolean;
}

function toAdminUser(item: AdminUserItem): UnifiedAdminUser {
  const current = validateAdminMetrics(item);
  return {
    id: current.userId,
    name: current.name,
    email: current.email,
    status: current.status,
    profileVersion: current.profileVersion,
    accountStandingScore: current.accountStandingScore,
    contributionAccuracyRate: current.contributionAccuracyRate,
    correctClaimCount: current.correctClaimCount,
    incorrectClaimCount: current.incorrectClaimCount,
    reputationPoints: current.reputationPoints,
  };
}

function isContributorAccount(
  email?: string | null,
  name?: string | null,
): boolean {
  const e = (email ?? "").trim().toLowerCase();
  const n = (name ?? "").trim().toLowerCase();
  if (!e && !n) return false;
  if (
    e === "admin@gmail.com" ||
    e === "admin@accessmap.vn" ||
    n === "admin accessmap"
  )
    return false;
  if (e.endsWith("@example.test") || n.startsWith("logout fixture"))
    return false;
  return true;
}

export default function AdminUsersReputationPage() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("users");
  useEffect(() => {
    const review = new URLSearchParams(window.location.search).get("heldReview");
    if (review !== "events" && review !== "votes") return;
    const timer = window.setTimeout(() => setActiveTab(review), 0);
    return () => window.clearTimeout(timer);
  }, []);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [userPage, setUserPage] = useState(1);
  const USERS_PAGE_SIZE = 10;

  const [users, setUsers] = useState<UnifiedAdminUser[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [leaderboardError, setLeaderboardError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const [statusTarget, setStatusTarget] = useState<UnifiedAdminUser | null>(
    null,
  );
  const [statusReason, setStatusReason] = useState("");

  const [selectedUser, setSelectedUser] = useState<UnifiedAdminUser | null>(
    null,
  );
  const [adjustAction, setAdjustAction] = useState<
    | "ConfirmViolation"
    | "ReverseStandingEffect"
    | "RevokeReward"
    | "RestoreReward"
  >("ConfirmViolation");
  const [sourceEventId, setSourceEventId] = useState("");
  const [originalHistoryEntryId, setOriginalHistoryEntryId] = useState("");
  const [expectedVersion, setExpectedVersion] = useState("1");
  const [amount, setAmount] = useState("10");
  const [violationCategory, setViolationCategory] = useState(
    "AttributableFalseSubmission",
  );
  const [evidenceSourceType, setEvidenceSourceType] = useState("Submission");
  const [evidenceSourceId, setEvidenceSourceId] = useState("");
  const [reason, setReason] = useState("");

  const [heldEvents, setHeldEvents] = useState<HeldContributionEventItem[]>([]);
  const [eventsNextCursor, setEventsNextCursor] = useState<string | null>(null);
  const [loadingMoreEvents, setLoadingMoreEvents] = useState(false);
  const [reversalSource, setReversalSource] = useState<ContributionEvent>();
  const [adjustment, setAdjustment] = useState<{
    eventId: string;
    status: string;
    subject: UnifiedAdminUser;
    action: typeof adjustAction;
  }>();
  const [adjustmentError, setAdjustmentError] = useState<string>();
  const adjustmentAttempt = useRef(new MutationAttempt());
  const reviewAttempt = useRef(new MutationAttempt());
  const reviewLookup = useRef<AbortController | null>(null);
  const pageRequest = useRef<AbortController | null>(null);
  const [selectedEvent, setSelectedEvent] =
    useState<HeldContributionEventItem | null>(null);
  const [eventDecision, setEventDecision] = useState<"Release" | "Cancel">(
    "Release",
  );
  const [eventReason, setEventReason] = useState("");
  const [reviewEvidence, setReviewEvidence] = useState<EvidenceRefItem[]>([]);

  const [heldVotes, setHeldVotes] = useState<HeldCommunityVoteItem[]>([]);
  const [votePage, setVotePage] = useState(1);
  const [voteHasMore, setVoteHasMore] = useState(false);
  const [selectedVote, setSelectedVote] =
    useState<HeldCommunityVoteItem | null>(null);
  const [voteDecision, setVoteDecision] = useState<"Accept" | "Reject">(
    "Accept",
  );
  const [voteReason, setVoteReason] = useState("");

  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const triggerReload = useCallback(() => {
    pageRequest.current?.abort();
    setLoadingMoreEvents(false);
    setIsLoading(true);
    setReloadToken((prev) => prev + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    async function fetchTabData() {
      setIsLoading(true);
      try {
        if (activeTab === "users") {
          async function fetchAllContributors(): Promise<UnifiedAdminUser[]> {
            const collected: UnifiedAdminUser[] = [];
            let pageCursor: string | null = null;
            for (let page = 0; page < 5; page += 1) {
              const params = new URLSearchParams({ limit: "100" });
              if (search.trim()) params.set("q", search.trim());
              if (statusFilter !== "ALL") params.set("status", statusFilter);
              if (pageCursor) params.set("cursor", pageCursor);
              const res = await apiRequest<{
                items: AdminUserItem[];
                nextCursor: string | null;
              }>("/api/v1/admin/users?" + params, { signal });
              const filtered = res.data.items
                .filter((item) => isContributorAccount(item.email, item.name))
                .map(toAdminUser);
              collected.push(...filtered);
              if (!res.data.nextCursor || res.data.nextCursor === pageCursor)
                break;
              pageCursor = res.data.nextCursor;
            }
            return collected.sort(
              (a, b) => b.reputationPoints - a.reputationPoints,
            );
          }

          const [usersResult, boardResult] = await Promise.allSettled([
            fetchAllContributors(),
            apiRequest<LeaderboardResponse>(
              "/api/v1/admin/users/leaderboard?limit=10",
              { signal },
            ),
          ]);
          if (signal.aborted) return;
          if (boardResult.status === "fulfilled") {
            setLeaderboard(boardResult.value.data.items);
            setLeaderboardError(null);
          } else {
            setLeaderboard([]);
            setLeaderboardError(wf04Error(boardResult.reason));
          }
          if (usersResult.status === "rejected") throw usersResult.reason;
          setUsers(usersResult.value);
          setError(null);
        } else if (activeTab === "events") {
          const params = new URLSearchParams({
            status: "HeldForReview",
            limit: "20",
          });
          const res = await apiRequest<HeldContributionEventPage>(
            `/api/v1/admin/contribution-events?${params.toString()}`,
            { signal },
          );
          if (!signal.aborted) {
            setHeldEvents(res.data.items);
            setEventsNextCursor(res.data.nextCursor ?? null);
            setError(null);
          }
        } else {
          const res = await apiRequest<HeldCommunityVotePage>(
            `/api/v1/admin/community-votes?page=${votePage}&pageSize=20`,
            { signal },
          );
          if (!signal.aborted) {
            setHeldVotes(res.data.items ?? []);
            setVoteHasMore(Boolean(res.data.hasMore));
            setError(null);
          }
        }
      } catch (cause) {
        if (!signal.aborted) {
          setError(wf04Error(cause));
          if (activeTab === "users") {
            setUsers([]);
          }
          if (activeTab === "events") {
            setHeldEvents([]);
            setEventsNextCursor(null);
          }
        }
      } finally {
        if (!signal.aborted) setIsLoading(false);
      }
    }

    const timer = window.setTimeout(() => void fetchTabData(), 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
      pageRequest.current?.abort();
      reviewLookup.current?.abort();
    };
  }, [activeTab, search, statusFilter, votePage, reloadToken]);

  async function handleStatusToggleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!statusTarget) return;
    setActionError(null);
    setActionSuccess(null);

    if (statusReason.trim().length < 10) {
      setActionError(
        "Lý do thay đổi trạng thái tài khoản phải dài tối thiểu 10 ký tự.",
      );
      return;
    }

    const nextStatus = statusTarget.status === "Active" ? "Disabled" : "Active";
    setIsSubmitting(true);
    try {
      const res = await apiRequest<{
        userId: string;
        status: string;
        profileVersion: number;
      }>(`/api/v1/admin/users/${encodeURIComponent(statusTarget.id)}/status`, {
        method: "PATCH",
        body: {
          status: nextStatus,
          reason: statusReason.trim(),
          expectedProfileVersion: statusTarget.profileVersion,
        },
      });
      setActionSuccess(
        `Đã chuyển trạng thái tài khoản ${statusTarget.name} sang ${displayLabel(accountStatusLabels, res.data.status)} (phiên bản hồ sơ ${res.data.profileVersion}).`,
      );
      setStatusTarget(null);
      setStatusReason("");
      triggerReload();
    } catch (cause) {
      setActionError(
        cause instanceof Error
          ? cause.message
          : "Không thể cập nhật trạng thái tài khoản.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleAdjustSubmit(event: FormEvent) {
    event.preventDefault();
    if (!selectedUser || isSubmitting) return;

    setActionError(null);
    setActionSuccess(null);

    if (reason.trim().length < 10 || reason.trim().length > 1500) {
      setActionError("Lý do điều chỉnh phải có 10–1500 ký tự.");
      return;
    }

    let bodyPayload: Record<string, unknown> = {
      userId: selectedUser.id,
      scoreType:
        adjustAction === "ConfirmViolation" ||
        adjustAction === "ReverseStandingEffect"
          ? "AccountStanding"
          : "ReputationPoints",
      action: adjustAction,
      expectedVersion: Math.max(1, Number(expectedVersion) || 1),
      reason: reason.trim(),
    };
    if (sourceEventId.trim()) bodyPayload.sourceEventId = sourceEventId.trim();
    if (originalHistoryEntryId.trim())
      bodyPayload.originalHistoryEntryId = originalHistoryEntryId.trim();
    if (adjustAction === "RevokeReward" || adjustAction === "RestoreReward") {
      bodyPayload.amount = Math.max(1, Number(amount) || 1);
    }
    if (adjustAction === "ConfirmViolation") {
      bodyPayload.confirmedViolationCategory = violationCategory;
      if (evidenceSourceId.trim()) {
        bodyPayload.evidenceRefs = [
          { sourceType: evidenceSourceType, sourceId: evidenceSourceId.trim() },
        ];
      }
    }

    setIsSubmitting(true);
    try {
      if (adjustAction === "ReverseStandingEffect") {
        if (!reversalSource || reversalSource.eventId !== sourceEventId.trim())
          throw new Error("Hãy tải sự kiện nguồn hiện tại.");
        bodyPayload = standingReversal(reversalSource, selectedUser.id, reason);
      }
      const res = await adjustmentAttempt.current.run(
        "reputation-adjustment",
        bodyPayload,
        (idempotencyKey) =>
          apiRequest<{ eventId: string; status: string }>(
            "/api/v1/admin/reputation-adjustments",
            { method: "POST", body: bodyPayload, idempotencyKey },
          ),
      );
      if (!res) return;
      setAdjustment({
        ...res.data,
        subject: selectedUser,
        action: adjustAction,
      });
      setAdjustmentError(undefined);
      setActionSuccess(
        `Đã tiếp nhận yêu cầu điều chỉnh (mã ${res.data.eventId}, ${displayLabel(contributionEventStatusLabels, res.data.status)}).`,
      );
      setSelectedUser(null);
      setReason("");
      triggerReload();
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 403) {
        setActionError(
          "Bị từ chối (403): Quản trị viên không được tự điều chỉnh hoặc có xung đột lợi ích với hồ sơ nguồn.",
        );
      } else {
        setActionError(wf04Error(cause));
      }
      if (
        cause instanceof ApiError &&
        cause.isConcurrencyConflict &&
        adjustAction === "ReverseStandingEffect"
      )
        setReversalSource(undefined);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleReviewEventSubmit(event: FormEvent) {
    event.preventDefault();
    if (!selectedEvent || isSubmitting) return;
    setActionError(null);
    setActionSuccess(null);

    setIsSubmitting(true);
    try {
      const body = heldEventReview(
        { ...selectedEvent, evidenceRefs: reviewEvidence },
        eventDecision,
        eventReason,
      );
      const res = await reviewAttempt.current.run(
        selectedEvent.eventId,
        body,
        (idempotencyKey) =>
          apiRequest<{ eventId: string; status: string }>(
            "/api/v1/admin/contribution-events/" +
              encodeURIComponent(selectedEvent.eventId) +
              "/review",
            { method: "POST", body, idempotencyKey },
          ),
      );
      if (!res) return;
      setActionSuccess(
        `Đã xử lý sự kiện ${res.data.eventId} (${displayLabel(contributionEventStatusLabels, res.data.status)}).`,
      );
      setSelectedEvent(null);
      setEventReason("");
      triggerReload();
    } catch (cause) {
      setActionError(wf04Error(cause));
      if (cause instanceof ApiError && cause.isConcurrencyConflict) {
        setSelectedEvent(null);
        triggerReload();
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  async function loadMoreEvents() {
    if (!eventsNextCursor || pageRequest.current) return;
    const controller = new AbortController();
    pageRequest.current = controller;
    setLoadingMoreEvents(true);
    setActionError(null);
    try {
      const params = new URLSearchParams({
        status: "HeldForReview",
        limit: "20",
        cursor: eventsNextCursor,
      });
      const { data } = await apiRequest<HeldContributionEventPage>(
        "/api/v1/admin/contribution-events?" + params,
        { signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      setHeldEvents((previous) => appendHeldEvents(previous, data.items));
      setEventsNextCursor(
        data.nextCursor === eventsNextCursor ? null : (data.nextCursor ?? null),
      );
    } catch (cause) {
      if (!controller.signal.aborted) setActionError(wf04Error(cause));
    } finally {
      if (pageRequest.current === controller) {
        pageRequest.current = null;
        setLoadingMoreEvents(false);
      }
    }
  }

  async function openReview(id: string, decision: "Release" | "Cancel") {
    reviewLookup.current?.abort();
    const controller = new AbortController();
    reviewLookup.current = controller;
    setActionError(null);
    setSelectedEvent(null);
    try {
      const { data } = await apiRequest<HeldContributionEventItem>(
        "/api/v1/admin/contribution-events/" + encodeURIComponent(id),
        { signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      if (data.status !== "HeldForReview")
        throw new Error("Sự kiện không còn ở trạng thái tạm giữ.");
      setEventDecision(decision);
      setEventReason("");
      setReviewEvidence(
        data.evidenceRefs.length <= 32 ? data.evidenceRefs : [],
      );
      setSelectedEvent(data);
    } catch (cause) {
      if (!controller.signal.aborted) setActionError(wf04Error(cause));
    }
  }

  const loadReversalSource = useCallback(
    async (eventId: string, userId: string, signal?: AbortSignal) => {
      try {
        const event = await getContributionEvent(eventId, signal);
        standingReversal(event, userId, "Xem xét hiệu lực uy tín.");
        if (!signal?.aborted) {
          setReversalSource(event);
          setActionError(null);
        }
      } catch (cause) {
        if (!signal?.aborted) {
          setReversalSource(undefined);
          setActionError(wf04Error(cause));
        }
      }
    },
    [],
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const eventId = params.get("reversalEvent");
    const userId = params.get("userId");
    if (!eventId || !userId) return;
    const controller = new AbortController();
    void getAdminMetrics<AdminUserItem>(userId, controller.signal)
      .then(async (account) => {
        if (controller.signal.aborted) return;
        setSelectedUser(toAdminUser(account));
        setAdjustAction("ReverseStandingEffect");
        setSourceEventId(eventId);
        await loadReversalSource(eventId, userId, controller.signal);
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setActionError(wf04Error(cause));
      });
    return () => controller.abort();
  }, [loadReversalSource]);

  const adjustmentId = adjustment?.eventId;
  const adjustmentStatus = adjustment?.status;
  useEffect(() => {
    if (!adjustmentId || adjustmentStatus !== "Pending" || adjustmentError)
      return;
    const controller = new AbortController();
    const sessionId = getStoredPortalAuth()?.sessionId;
    let timer: number;
    const poll = async () => {
      if (
        controller.signal.aborted ||
        getStoredPortalAuth()?.sessionId !== sessionId
      )
        return;
      try {
        const event = await getContributionEvent(
          adjustmentId,
          controller.signal,
        );
        if (
          controller.signal.aborted ||
          getStoredPortalAuth()?.sessionId !== sessionId
        )
          return;
        if (event.status === "Pending") timer = window.setTimeout(poll, 5000);
        else {
          setAdjustment((previous) =>
            previous?.eventId === adjustmentId
              ? { ...previous, status: event.status }
              : previous,
          );
          triggerReload();
        }
      } catch (cause) {
        if (!controller.signal.aborted) setAdjustmentError(wf04Error(cause));
      }
    };
    timer = window.setTimeout(poll, 5000);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [adjustmentError, adjustmentId, adjustmentStatus, triggerReload]);

  async function handleValidateVoteSubmit(event: FormEvent) {
    event.preventDefault();
    if (!selectedVote) return;
    setActionError(null);
    setActionSuccess(null);

    if (voteReason.trim().length < 10) {
      setActionError("Lý do kiểm duyệt phiếu bầu phải dài tối thiểu 10 ký tự.");
      return;
    }

    setIsSubmitting(true);
    try {
      await apiRequest(
        `/api/v1/admin/community-votes/${encodeURIComponent(selectedVote.voteId)}/validation`,
        {
          method: "POST",
          etag: `"${selectedVote.version}"`,
          body: {
            decision: voteDecision,
            reason: voteReason.trim(),
          },
        },
      );
      setActionSuccess(
        `Đã ${voteDecision === "Accept" ? "chấp nhận" : "từ chối"} phiếu bầu ${selectedVote.voteId.slice(0, 8)}.`,
      );
      setSelectedVote(null);
      setVoteReason("");
      triggerReload();
    } catch (cause) {
      setActionError(
        cause instanceof Error
          ? cause.message
          : "Không thể xác nhận phiếu bầu cộng đồng.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[1400px] space-y-4 p-4 sm:p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-teal-700">
            Nền tảng · Quản trị thành viên và uy tín
          </p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-extrabold text-slate-950">
            <UsersRound className="size-6 text-teal-700" />
            Người dùng và uy tín
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Quản lý điểm uy tín, độ tin cậy đóng góp và điểm danh vọng.
          </p>
        </div>
        <Button variant="outline" onClick={triggerReload} disabled={isLoading}>
          <RefreshCw className={`size-4 ${isLoading ? "animate-spin" : ""}`} />
          Làm mới
        </Button>
      </header>

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        <Button
          variant={activeTab === "users" ? "default" : "outline"}
          size="sm"
          onClick={() => {
            setActiveTab("users");
            setActionError(null);
            setActionSuccess(null);
          }}
        >
          <UsersRound className="size-4" />
          Tài khoản & Chỉ số uy tín
        </Button>
      </div>

      {actionError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          <ShieldAlert className="size-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}
      {actionSuccess && (
        <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-3 text-sm font-medium text-teal-800">
          {actionSuccess}
        </div>
      )}

      {activeTab === "users" && (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_310px]">
          <Card className="min-w-0">
            <CardHeader className="flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>Danh sách tài khoản ({users.length})</CardTitle>
                <CardDescription>
                  Theo dõi chỉ số uy tín và kiểm soát trạng thái tài khoản
                </CardDescription>
              </div>
              <div className="flex flex-wrap gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-slate-400" />
                  <input
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setUserPage(1);
                    }}
                    placeholder="Tìm tên, email hoặc SĐT..."
                    className="h-9 w-56 rounded-lg border border-slate-200 pl-9 pr-3 text-sm outline-none focus:border-teal-500"
                  />
                </div>
                <select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setUserPage(1);
                  }}
                  className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-teal-500"
                >
                  <option value="ALL">Tất cả trạng thái</option>
                  <option value="Active">Đang hoạt động</option>
                  <option value="Disabled">Đã vô hiệu hóa</option>
                </select>
              </div>
            </CardHeader>

            <CardContent className="space-y-4">
              {isLoading ? (
                <div className="space-y-3">
                  <Skeleton className="h-12" />
                  <Skeleton className="h-12" />
                  <Skeleton className="h-12" />
                </div>
              ) : error ? (
                <EmptyState
                  title="Không tải được danh sách"
                  description={error}
                />
              ) : users.length === 0 ? (
                <EmptyState
                  title="Chưa có tài khoản phù hợp"
                  description="Thử thay đổi từ khóa tìm kiếm hoặc bộ lọc trạng thái."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                        <th className="py-2.5 pr-2 whitespace-nowrap">
                          Thành viên
                        </th>
                        <th className="py-2.5 px-2 whitespace-nowrap">
                          Trạng thái
                        </th>
                        <th className="py-2.5 px-2 text-right">Điểm uy tín</th>
                        <th className="py-2.5 px-2 text-right">
                          Điểm danh vọng
                        </th>
                        <th className="py-2.5 px-2 text-right">
                          Độ tin cậy đóng góp
                        </th>
                        <th className="py-2.5 pl-2 text-right whitespace-nowrap">
                          Thao tác
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {users
                        .slice(
                          (userPage - 1) * USERS_PAGE_SIZE,
                          userPage * USERS_PAGE_SIZE,
                        )
                        .map((u) => (
                          <tr key={u.id} className="hover:bg-slate-50/70">
                            <td className="max-w-[200px] py-3 pr-2">
                              <Link
                                href={`/admin/nguoi-dung-uy-tin/${encodeURIComponent(u.id)}`}
                                className="block truncate font-semibold text-teal-700 hover:underline"
                              >
                                {u.name}
                              </Link>
                              <div
                                className="truncate text-xs text-slate-500"
                                title={u.email}
                              >
                                {u.email}
                              </div>
                            </td>
                            <td className="py-3 px-2 whitespace-nowrap">
                              <Badge
                                variant={u.status === "Active" ? "teal" : "red"}
                              >
                                {displayLabel(accountStatusLabels, u.status)}
                              </Badge>
                            </td>
                            <td className="py-3 px-2 text-right whitespace-nowrap">
                              <div className="font-semibold text-slate-800">
                                {u.accountStandingScore}/100
                              </div>
                            </td>

                            <td className="py-3 px-2 text-right whitespace-nowrap">
                              <div className="font-bold text-slate-900">
                                {formatNumber(u.reputationPoints)} điểm
                              </div>
                            </td>
                            <td className="py-3 px-2 text-right text-xs text-slate-600">
                              <div title={contributionAccuracyDescription}>{formatAccuracy(u.contributionAccuracyRate)}</div>
                              <div className="mt-0.5 text-slate-500">
                                {formatAccuracyCounts(u.correctClaimCount, u.incorrectClaimCount)}
                              </div>
                            </td>
                            <td className="py-3 pl-2 text-right whitespace-nowrap">
                              <div className="flex justify-end gap-1.5">
                                <Link
                                  href={`/admin/nguoi-dung-uy-tin/${encodeURIComponent(u.id)}`}
                                  className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-md border border-emerald-200 bg-emerald-50/70 px-2.5 text-xs font-semibold text-[#047857] hover:bg-emerald-100"
                                >
                                  Hồ sơ
                                </Link>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="shrink-0 whitespace-nowrap"
                                  onClick={() => {
                                    setStatusTarget(u);
                                    setSelectedUser(null);
                                    setActionError(null);
                                    setActionSuccess(null);
                                  }}
                                >
                                  {u.status === "Active" ? (
                                    <UserX className="size-3.5" />
                                  ) : (
                                    <UserCheck className="size-3.5" />
                                  )}
                                  {u.status === "Active" ? "Khóa" : "Mở"}
                                </Button>
                              </div>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}

              {users.length > USERS_PAGE_SIZE && (
                <div className="flex items-center justify-between border-t border-slate-100 pt-3">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={userPage <= 1}
                    onClick={() => setUserPage((p) => Math.max(1, p - 1))}
                  >
                    Trang trước
                  </Button>
                  <span className="text-xs font-medium text-slate-500">
                    Trang {userPage} /{" "}
                    {Math.ceil(users.length / USERS_PAGE_SIZE)}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={userPage * USERS_PAGE_SIZE >= users.length}
                    onClick={() => setUserPage((p) => p + 1)}
                  >
                    Trang sau
                  </Button>
                </div>
              )}

              {statusTarget && (
                <form
                  onSubmit={handleStatusToggleSubmit}
                  className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/50 p-4"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900">
                      {statusTarget.status === "Active"
                        ? "Vô hiệu hóa tài khoản"
                        : "Kích hoạt lại tài khoản"}
                      : {statusTarget.name} (v{statusTarget.profileVersion})
                    </h3>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setStatusTarget(null)}
                    >
                      Đóng
                    </Button>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">
                      Lý do bắt buộc (tối thiểu 10 ký tự)
                    </label>
                    <input
                      value={statusReason}
                      onChange={(e) => setStatusReason(e.target.value)}
                      placeholder="VD: Tài khoản vi phạm nghiêm trọng chính sách cộng đồng hoặc xác minh mở lại..."
                      required
                      className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setStatusTarget(null)}
                    >
                      Hủy
                    </Button>
                    <Button type="submit" disabled={isSubmitting}>
                      {isSubmitting ? "Đang lưu..." : "Xác nhận đổi trạng thái"}
                    </Button>
                  </div>
                </form>
              )}

              {selectedUser && (
                <form
                  onSubmit={handleAdjustSubmit}
                  className="space-y-3 rounded-xl border border-teal-200 bg-teal-50/40 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900">
                      Điều chỉnh uy tín: {selectedUser.name}
                    </h3>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setSelectedUser(null)}
                      >
                        Đóng
                      </Button>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-600">
                        Loại điều chỉnh
                      </label>
                      <select
                        value={adjustAction}
                        onChange={(e) =>
                          setAdjustAction(e.target.value as typeof adjustAction)
                        }
                        className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                      >
                        <option value="ConfirmViolation">
                          Xác nhận vi phạm (trừ điểm uy tín)
                        </option>
                        <option value="ReverseStandingEffect">
                          Đảo hiệu lực điều chỉnh điểm uy tín
                        </option>
                        <option value="RevokeReward">
                          Thu hồi điểm danh vọng
                        </option>
                        <option value="RestoreReward">
                          Khôi phục điểm danh vọng
                        </option>
                      </select>
                    </div>
                    <div>
                      <p className="mb-1 text-xs font-semibold text-slate-600">
                        Loại chỉ số
                      </p>
                      <p className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
                        {adjustAction === "ConfirmViolation" ||
                        adjustAction === "ReverseStandingEffect"
                          ? "Điểm uy tín"
                          : "Điểm danh vọng"}
                      </p>
                    </div>
                    {adjustAction !== "ReverseStandingEffect" && (
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-600">
                          Phiên bản kỳ vọng (ExpectedVersion)
                        </label>
                        <input
                          type="number"
                          min="1"
                          value={expectedVersion}
                          onChange={(e) => setExpectedVersion(e.target.value)}
                          className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                        />
                      </div>
                    )}
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-600">
                        SourceEventId (UUID)
                      </label>
                      <input
                        value={sourceEventId}
                        onChange={(e) => {
                          setSourceEventId(e.target.value);
                          setReversalSource(undefined);
                        }}
                        placeholder="Mã từ sự kiện nguồn hoặc vụ việc…"
                        className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-mono"
                      />
                    </div>
                    {adjustAction === "ReverseStandingEffect" && (
                      <div className="space-y-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={!sourceEventId.trim() || isSubmitting}
                          onClick={() =>
                            void loadReversalSource(
                              sourceEventId.trim(),
                              selectedUser.id,
                            )
                          }
                        >
                          Tải sự kiện nguồn
                        </Button>
                        {reversalSource && (
                          <p className="text-xs text-slate-600">
                            Phiên bản {reversalSource.version} ·{" "}
                            {displayLabel(
                              contributionEventLabels,
                              reversalSource.type,
                            )}{" "}
                            ·{" "}
                            {
                              reversalSource.evidenceRefs.filter(
                                (ref) => ref.sourceType === "UserScoreHistory",
                              ).length
                            }{" "}
                            bản ghi điểm
                          </p>
                        )}
                      </div>
                    )}
                    {adjustAction !== "ReverseStandingEffect" && (
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-600">
                          OriginalHistoryEntryId (tùy chọn)
                        </label>
                        <input
                          value={originalHistoryEntryId}
                          onChange={(e) =>
                            setOriginalHistoryEntryId(e.target.value)
                          }
                          placeholder="UUID bản ghi lịch sử..."
                          className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-mono"
                        />
                      </div>
                    )}
                    {adjustAction === "ConfirmViolation" ? (
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-600">
                          Loại vi phạm
                        </label>
                        <select
                          value={violationCategory}
                          onChange={(e) => setViolationCategory(e.target.value)}
                          className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                        >
                          <option value="AttributableFalseSubmission">
                            Đóng góp sai có thể quy trách nhiệm
                          </option>
                          <option value="Fabrication">
                            Làm giả minh chứng
                          </option>
                          <option value="MaliciousReport">Báo cáo ác ý</option>
                          <option value="SpamAdvertising">
                            Tin rác hoặc quảng cáo
                          </option>
                          <option value="HarassmentHate">
                            Quấy rối hoặc kích động thù ghét
                          </option>
                          <option value="PrivacyThreat">
                            Đe dọa quyền riêng tư
                          </option>
                          <option value="CoordinatedManipulation">
                            Thông đồng thao túng
                          </option>
                          <option value="Other">Khác</option>
                        </select>
                      </div>
                    ) : adjustAction === "RevokeReward" ||
                      adjustAction === "RestoreReward" ? (
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-600">
                          Số lượng điểm
                        </label>
                        <input
                          type="number"
                          min="1"
                          value={amount}
                          onChange={(e) => setAmount(e.target.value)}
                          className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                        />
                      </div>
                    ) : null}
                    {adjustAction === "ConfirmViolation" && (
                      <>
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-slate-600">
                            Loại minh chứng
                          </label>
                          <input
                            value={evidenceSourceType}
                            onChange={(e) =>
                              setEvidenceSourceType(e.target.value)
                            }
                            className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-slate-600">
                            Mã minh chứng
                          </label>
                          <input
                            value={evidenceSourceId}
                            onChange={(e) =>
                              setEvidenceSourceId(e.target.value)
                            }
                            placeholder="UUID bằng chứng..."
                            className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-mono"
                          />
                        </div>
                      </>
                    )}
                    <div className="sm:col-span-2 lg:col-span-3">
                      <label className="mb-1 block text-xs font-semibold text-slate-600">
                        Lý do điều chỉnh (10–1500 ký tự)
                      </label>
                      <input
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder="Mô tả rõ căn cứ và quyết định kiểm duyệt..."
                        required
                        className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setSelectedUser(null)}
                    >
                      Hủy
                    </Button>
                    <Button type="submit" disabled={isSubmitting}>
                      {isSubmitting ? "Đang gửi..." : "Xác nhận điều chỉnh"}
                    </Button>
                  </div>
                </form>
              )}
            </CardContent>
          </Card>

          <Card className="h-fit">
            <CardHeader className="flex-col items-start gap-1">
              <CardTitle className="flex items-center gap-2">
                <Trophy className="size-4 text-amber-500" />
                Bảng xếp hạng 10 người dẫn đầu
              </CardTitle>
              <CardDescription className="mt-0">
                Xếp theo điểm danh vọng từ đóng góp đủ điều kiện
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {leaderboardError ? (
                <div className="space-y-2 text-sm text-red-700" role="alert">
                  <p>{leaderboardError}</p>
                  <Button variant="outline" size="sm" onClick={triggerReload}>
                    Thử lại
                  </Button>
                </div>
              ) : leaderboard.length === 0 ? (
                <p className="text-sm text-slate-500">
                  Chưa có thành viên đủ điều kiện xếp hạng.
                </p>
              ) : (
                leaderboard.map((entry) => (
                  <Link
                    key={entry.userId}
                    href={`/admin/nguoi-dung-uy-tin/${encodeURIComponent(entry.userId)}`}
                    className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 transition hover:border-emerald-300 hover:bg-emerald-50/50"
                  >
                    <div className="min-w-0 flex items-center gap-2.5">
                      <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-teal-700 text-xs font-bold text-white">
                        {entry.rank}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-900">
                          {entry.displayName}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {entry.rankBadge.replace(/^Top\s*(\d+)$/i, "Hạng $1")}
                          {entry.contributionsCount > 0
                            ? ` · ${entry.contributionsCount} nhận định`
                            : " · Điểm danh vọng"}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1 text-sm font-bold text-amber-700">
                      <Award className="size-3.5" />
                      {formatNumber(entry.reputationScore)} điểm
                    </div>
                  </Link>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {adjustment && (
        <Card className="space-y-2 p-4 text-sm">
          <p role="status">
            Điều chỉnh {adjustment.eventId} ·{" "}
            {displayLabel(contributionEventStatusLabels, adjustment.status)}
          </p>
          {adjustment.status === "Credited" &&
            adjustment.action === "ConfirmViolation" && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setSelectedUser(adjustment.subject);
                  setAdjustAction("ReverseStandingEffect");
                  setSourceEventId(adjustment.eventId);
                  setReason("");
                  void loadReversalSource(
                    adjustment.eventId,
                    adjustment.subject.id,
                  );
                }}
              >
                Xem xét đảo hiệu lực điều chỉnh điểm uy tín
              </Button>
            )}
          {adjustmentError && (
            <div className="text-red-700" role="alert">
              {adjustmentError}{" "}
              <Button
                size="sm"
                variant="outline"
                onClick={() => setAdjustmentError(undefined)}
              >
                Thử lại
              </Button>
            </div>
          )}
        </Card>
      )}

      {activeTab === "events" && (
        <Card>
          <CardHeader>
            <CardTitle>
              Sự kiện đóng góp đang tạm giữ ({heldEvents.length})
            </CardTitle>
            <CardDescription>
              Xác nhận bỏ tạm giữ hoặc hủy sự kiện kèm minh chứng đối chiếu.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {isLoading ? (
              <div className="space-y-3">
                <Skeleton className="h-12" />
                <Skeleton className="h-12" />
              </div>
            ) : error ? (
              <EmptyState
                title="Không tải được hàng đợi sự kiện"
                description={error}
              />
            ) : heldEvents.length === 0 ? (
              <EmptyState
                title="Không có sự kiện đang giữ chờ"
                description="Mọi sự kiện đóng góp đã được xử lý xong."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                      <th className="py-2.5 pr-3">Mã và loại sự kiện</th>
                      <th className="py-2.5 px-3">Tài khoản liên quan</th>
                      <th className="py-2.5 px-3">Lý do giữ</th>
                      <th className="py-2.5 px-3">Hạn xử lý</th>
                      <th className="py-2.5 pl-3 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {heldEvents.map((ev) => (
                      <tr key={ev.eventId} className="hover:bg-slate-50/70">
                        <td className="py-3 pr-3">
                          <div className="font-semibold text-slate-900">
                            {displayLabel(contributionEventLabels, ev.type)}
                          </div>
                          <div className="font-mono text-[11px] text-slate-400">
                            {ev.eventId}
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono text-xs text-slate-600">
                          {ev.subjectUserId}
                        </td>
                        <td className="py-3 px-3">
                          <Badge variant="amber">
                            {ev.holdReasonCode
                              ? displayLabel(
                                  holdReasonLabels,
                                  ev.holdReasonCode,
                                )
                              : "Tạm giữ để xem xét"}
                          </Badge>
                        </td>
                        <td className="py-3 px-3">
                          <div className="text-xs text-slate-600">
                            {formatVietnamDateTime(ev.reviewDueAt)}
                          </div>
                          {ev.overdue && <Badge variant="red">Quá hạn</Badge>}
                        </td>
                        <td className="py-3 pl-3 text-right">
                          <div className="flex justify-end gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                void openReview(ev.eventId, "Release")
                              }
                            >
                              <ShieldCheck className="size-3.5" />
                              Bỏ tạm giữ
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                void openReview(ev.eventId, "Cancel")
                              }
                            >
                              Hủy sự kiện
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {eventsNextCursor && (
              <Button
                variant="outline"
                size="sm"
                disabled={loadingMoreEvents}
                onClick={() => void loadMoreEvents()}
              >
                {loadingMoreEvents ? "Đang tải…" : "Tải thêm"}
              </Button>
            )}

            {selectedEvent && (
              <form
                onSubmit={handleReviewEventSubmit}
                className="space-y-3 rounded-xl border border-teal-200 bg-teal-50/40 p-4"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900">
                    Xét {eventDecision === "Release" ? "bỏ tạm giữ" : "hủy"} sự
                    kiện {selectedEvent.eventId} (phiên bản{" "}
                    {selectedEvent.version})
                  </h3>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setSelectedEvent(null)}
                  >
                    Đóng
                  </Button>
                </div>
                <div>
                  <ul className="mb-2 text-xs text-slate-600">
                    {selectedEvent.evidenceRefs.map((ref) => (
                      <li key={ref.sourceType + ref.sourceId}>
                        <label className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={reviewEvidence.includes(ref)}
                            onChange={(event) =>
                              setReviewEvidence((current) =>
                                event.target.checked
                                  ? [...current, ref]
                                  : current.filter((item) => item !== ref),
                              )
                            }
                          />
                          {displayLabel(evidenceSourceLabels, ref.sourceType)} ·{" "}
                          {ref.sourceId}
                        </label>
                      </li>
                    ))}
                  </ul>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Lý do kiểm duyệt (10–1500 ký tự)
                  </label>
                  <input
                    minLength={10}
                    maxLength={1500}
                    value={eventReason}
                    onChange={(e) => setEventReason(e.target.value)}
                    placeholder="Ghi rõ lý do phê duyệt hoặc hủy bỏ sự kiện đóng góp..."
                    required
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setSelectedEvent(null)}
                  >
                    Hủy
                  </Button>
                  <Button type="submit" disabled={isSubmitting}>
                    {isSubmitting
                      ? "Đang xử lý..."
                      : `Xác nhận ${eventDecision === "Release" ? "bỏ tạm giữ" : "hủy sự kiện"}`}
                  </Button>
                </div>
              </form>
            )}
          </CardContent>
        </Card>
      )}

      {activeTab === "votes" && (
        <Card>
          <CardHeader>
            <CardTitle>
              Phiếu bầu cộng đồng tạm giữ ({heldVotes.length})
            </CardTitle>
            <CardDescription>
              Xác thực hoặc từ chối phiếu bầu theo phiên bản hiện tại.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {isLoading ? (
              <div className="space-y-3">
                <Skeleton className="h-12" />
                <Skeleton className="h-12" />
              </div>
            ) : error ? (
              <EmptyState
                title="Không tải được hàng đợi phiếu bầu"
                description={error}
              />
            ) : heldVotes.length === 0 ? (
              <EmptyState
                title="Không có phiếu bầu tạm giữ"
                description="Chưa có phiếu bầu nào cần xác nhận thủ công."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                      <th className="py-2.5 pr-3">Tiện ích / Loại phiếu</th>
                      <th className="py-2.5 px-3">Lý do tạm giữ</th>
                      <th className="py-2.5 px-3">Ghi chú</th>
                      <th className="py-2.5 px-3">Phiên bản</th>
                      <th className="py-2.5 pl-3 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {heldVotes.map((v) => (
                      <tr key={v.voteId} className="hover:bg-slate-50/70">
                        <td className="py-3 pr-3">
                          <div className="font-semibold text-slate-900">
                            {displayLabel(featureLabels, v.featureType)} ·{" "}
                            {displayLabel(voteTypeLabels, v.voteType)}
                          </div>
                          <div className="font-mono text-[11px] text-slate-400">
                            {v.voteId}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <Badge variant="amber">
                            {displayLabel(holdReasonLabels, v.holdReasonCode)}
                          </Badge>
                        </td>
                        <td className="py-3 px-3 text-slate-600">
                          {v.comment || "—"}
                        </td>
                        <td className="py-3 px-3 font-mono text-xs text-slate-500">
                          v{v.version}
                        </td>
                        <td className="py-3 pl-3 text-right">
                          <div className="flex justify-end gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setSelectedVote(v);
                                setVoteDecision("Accept");
                              }}
                            >
                              <CheckCircle2 className="size-3.5" />
                              Accept
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setSelectedVote(v);
                                setVoteDecision("Reject");
                              }}
                            >
                              Reject
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {(votePage > 1 || voteHasMore) && (
              <div className="flex items-center justify-between border-t border-slate-100 pt-3">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={votePage <= 1}
                  onClick={() => setVotePage((p) => Math.max(1, p - 1))}
                >
                  Trang trước
                </Button>
                <span className="text-xs text-slate-500">Trang {votePage}</span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!voteHasMore}
                  onClick={() => setVotePage((p) => p + 1)}
                >
                  Trang sau
                </Button>
              </div>
            )}

            {selectedVote && (
              <form
                onSubmit={handleValidateVoteSubmit}
                className="space-y-3 rounded-xl border border-teal-200 bg-teal-50/40 p-4"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900">
                    {voteDecision === "Accept" ? "Xác thực" : "Từ chối"} phiếu
                    bầu {selectedVote.voteId} (phiên bản {selectedVote.version})
                  </h3>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setSelectedVote(null)}
                  >
                    Đóng
                  </Button>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Lý do kiểm duyệt (10–1500 ký tự)
                  </label>
                  <input
                    value={voteReason}
                    onChange={(e) => setVoteReason(e.target.value)}
                    placeholder="Ghi rõ cơ sở chấp nhận hoặc từ chối phiếu bầu..."
                    required
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setSelectedVote(null)}
                  >
                    Hủy
                  </Button>
                  <Button type="submit" disabled={isSubmitting}>
                    {isSubmitting
                      ? "Đang lưu..."
                      : `Xác nhận ${voteDecision === "Accept" ? "xác thực" : "từ chối"}`}
                  </Button>
                </div>
              </form>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
