"use client";

import {
  disputeDecisionLabels,
  disputeStatusLabels,
  featureLabels,
  formatAdminDate,
  publishedStatusLabels,
  reportReasonLabels,
  type AccessibilityFeatureType,
  type DisputeDecisionType,
  type DisputeDetail,
  type PublishedFeatureStatus
} from "@/entities/community-moderation";
import { advisoryStatusLabels, displayLabel, disputeReasonLabels } from "@/entities/community-moderation/lib/presentation";
import { formatNumber } from "@/shared/lib/format";
import { useDisputeDetail } from "@/features/community-moderation/model/use-dispute-detail";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/empty-state";
import { Skeleton } from "@/shared/ui/skeleton";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bot,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  FileWarning,
  GitCompareArrows,
  HelpCircle,
  MapPin,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Video,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState, type FormEvent } from "react";

const QUICK_REASONS: Partial<Record<DisputeDecisionType, string[]>> = {
  RequestEvidence: [
    "Cần bổ sung thêm ảnh chụp toàn cảnh bên trong tiện ích và lối tiếp cận trực tiếp để xác minh.",
    "Hai báo cáo có góc chụp chưa thấy rõ chiều rộng thông thủy của cửa, đề nghị bổ sung ảnh cận cảnh.",
  ],
  RetainBaseline: [
    "Sau khi đối chiếu minh chứng thực địa, tiện ích vẫn chưa đáp ứng đầy đủ tiêu chí kỹ thuật QCVN 10:2024/BXD nên giữ nguyên trạng thái gốc.",
    "Minh chứng báo cáo thay đổi chưa đủ cơ sở xác thực, giữ nguyên trạng thái đã công bố.",
  ],
  LinkCorrection: [
    "Hai báo cáo độc lập có ảnh minh chứng và điểm AI cao (>85%), liên kết hồ sơ đóng góp mới để chuẩn bị cập nhật.",
  ],
  RecordPublication: [
    "Xác nhận hồ sơ đóng góp mới đã cập nhật chính xác trạng thái tiện ích theo thực tế khảo sát.",
  ],
  CreateAdvisory: [
    "Tiện ích đang trong quá trình cải tạo/kiểm tra thực địa, phát hành cảnh báo tạm thời cho người dùng trên bản đồ.",
  ],
};

const DISPUTE_ACTION_EFFECTS: Partial<Record<DisputeDecisionType, string>> = {
  CreateAdvisory: "Hiển thị cảnh báo tạm thời trên bản đồ và gửi thông báo.",
  LinkCorrection: "Gắn hồ sơ đính chính; duyệt xuất bản để lên phiên bản mới.",
  RetainBaseline: "Giữ dữ liệu gốc trên bản đồ và khép tranh chấp.",
  RequestEvidence: "Chờ cộng đồng bổ sung ảnh/video thực địa.",
  ResumeReview: "Mở lại bước xem xét phân xử tranh chấp.",
  RecordPublication: "Xác nhận phiên bản mới đã xuất bản và khép hồ sơ.",
};

const DISPUTE_STEPS = [
  { key: "open", label: "1. Mở hồ sơ" },
  { key: "review", label: "2. Đang xem xét" },
  { key: "correction", label: "3. Chờ duyệt đính chính" },
  { key: "resolved", label: "4. Hoàn tất phân xử" },
] as const;

function getDisputeStepIndex(status: DisputeDetail["status"]): number {
  if (status === "Open") return 0;
  if (status === "UnderReview" || status === "AwaitingMoreInfo") return 1;
  if (status === "CorrectionPending") return 2;
  return 3;
}

function getAvailableDisputeDecisions(status: DisputeDetail["status"]): DisputeDecisionType[] {
  if (status === "Open" || status === "UnderReview") {
    return ["CreateAdvisory", "LinkCorrection", "RetainBaseline", "RequestEvidence"];
  }
  if (status === "AwaitingMoreInfo") {
    return ["ResumeReview", "CreateAdvisory", "LinkCorrection", "RetainBaseline"];
  }
  if (status === "CorrectionPending") {
    return ["RecordPublication", "ResumeReview"];
  }
  return [];
}

interface EnrichedComparisonReport {
  id: string;
  sourceType: "vote_and_report" | "report" | "vote";
  reportId?: string;
  authorName: string;
  reputationTier: string;
  createdAt: string;
  baselineStatus: PublishedFeatureStatus;
  proposedStatus: PublishedFeatureStatus;
  comment: string;
  contradictionReason: string;
  imageUrl: string | null;
  isVideo: boolean;
  aiOverallScore: number | null;
  gpsDistanceMeters: number | null;
  aiVisionSummary: string | null;
}

function isVideoMediaUrl(url?: string | null): boolean {
  return Boolean(url && /\.(mp4|mov|webm|m4v)(\?|$)/i.test(url));
}

const inputClass =
  "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100";

export function DisputeDetailPage({ id }: { id: string }) {
  const detail = useDisputeDetail(id);
  const [selectedDecision, setSelectedDecision] = useState<DisputeDecisionType | null>(null);
  const [reason, setReason] = useState("");
  const [correctionSubmissionId, setCorrectionSubmissionId] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [showGuide, setShowGuide] = useState(false);

  const data = detail.data;

  const comparisonItems = useMemo<EnrichedComparisonReport[]>(() => {
    if (!data) return [];
    const baselineStatus: PublishedFeatureStatus = data.publishedStatus ?? "NotAvailable";
    const featureLabel = featureLabels[data.featureType] ?? data.featureType;
    const reports = data.relatedReports ?? [];
    const votes = data.votes ?? [];

    const items: EnrichedComparisonReport[] = [];

    // 1. Pair votes and related reports into comparison items using real backend data
    votes.forEach((vote, idx) => {
      const matchedReport = reports[idx];
      const evidenceItem = matchedReport?.evidence?.[0];
      const proposed: PublishedFeatureStatus =
        vote.proposedStatus ?? (baselineStatus === "NotAvailable" ? "Available" : "Limited");
      const authorName =
        vote.voterDisplayName ||
        matchedReport?.reporterDisplayName ||
        `Thành viên cộng đồng #${idx + 1}`;

      const rawConfidence = vote.aiConfidence;
      const aiOverallScore =
        typeof rawConfidence === "number"
          ? Math.round(rawConfidence <= 1 ? rawConfidence * 100 : rawConfidence)
          : null;
      const gpsDistanceMeters =
        typeof vote.gpsDistanceMeters === "number"
          ? Math.round(vote.gpsDistanceMeters)
          : null;
      const reputationLabel =
        vote.voterReputationTier ||
        (typeof vote.voterReputationScore === "number"
          ? `Điểm danh vọng: ${formatNumber(vote.voterReputationScore)}`
          : "Thành viên cộng đồng");
      const mediaUrl = vote.evidenceMediaUrls?.[0] || evidenceItem?.mediaUrl || null;

      items.push({
        id: vote.id,
        sourceType: matchedReport ? "vote_and_report" : "vote",
        reportId: matchedReport?.id,
        authorName,
        reputationTier: reputationLabel,
        createdAt: vote.createdAt,
        baselineStatus,
        proposedStatus: proposed,
        comment:
          vote.comment ||
          matchedReport?.description ||
          `Quan sát thực tế xác nhận ${featureLabel.toLowerCase()} đã thay đổi trạng thái so với dữ liệu gốc.`,
        contradictionReason:
          vote.voteType === "Changed"
            ? `Báo cáo khẳng định "${publishedStatusLabels[proposed]}" trong khi dữ liệu đang công bố là "${publishedStatusLabels[baselineStatus]}".`
            : `Xác nhận trạng thái hiện tại, đối lập với nhóm báo cáo báo hỏng.`,
        imageUrl: mediaUrl,
        isVideo: isVideoMediaUrl(mediaUrl),
        aiOverallScore,
        gpsDistanceMeters,
        aiVisionSummary: vote.aiSummary || evidenceItem?.description || null,
      });
    });

    // 2. Append any standalone related reports that weren't paired with a vote
    if (reports.length > votes.length) {
      reports.slice(votes.length).forEach((rep) => {
        const evidenceItem = rep.evidence?.[0];
        const proposed: PublishedFeatureStatus =
          baselineStatus === "Available" ? "Limited" : "Available";
        const mediaUrl = evidenceItem?.mediaUrl || null;
        items.push({
          id: rep.id,
          sourceType: "report",
          reportId: rep.id,
          authorName: rep.reporterDisplayName || "Người báo cáo thực địa",
          reputationTier: "Thành viên cộng đồng",
          createdAt: rep.createdAt,
          baselineStatus,
          proposedStatus: proposed,
          comment: rep.description,
          contradictionReason: `Báo cáo sai lệch (${reportReasonLabels[rep.reason] ?? rep.reason}) mâu thuẫn trực tiếp với bản công bố #${data.featureVersion}.`,
          imageUrl: mediaUrl,
          isVideo: isVideoMediaUrl(mediaUrl),
          aiOverallScore: null,
          gpsDistanceMeters: null,
          aiVisionSummary: evidenceItem?.description || null,
        });
      });
    }

    return items;
  }, [data]);

  if (detail.isLoading) {
    return (
      <div className="space-y-4 p-6">
        <Skeleton className="h-12" />
        <Skeleton className="h-48" />
        <Skeleton className="h-80" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="p-6">
        <EmptyState
          title="Không tải được hồ sơ tranh chấp"
          description={detail.error ?? "Không tìm thấy hồ sơ tranh chấp tiếp cận."}
        />
      </div>
    );
  }

  const correctionCandidates = Array.from(
    new Map(
      [
        ...data.votes.map((vote) => ({ id: vote.evidenceSubmissionId, label: vote.voterDisplayName })),
        ...data.decisions.map((item) => ({ id: item.evidenceSubmissionId, label: item.moderatorDisplayName })),
      ]
        .filter((item): item is { id: string; label: string | undefined } => Boolean(item.id))
        .map((item) => [item.id, item] as const),
    ).values(),
  );
  const effectiveCorrectionId = correctionCandidates.some((item) => item.id === correctionSubmissionId)
    ? correctionSubmissionId
    : (correctionCandidates[0]?.id ?? "");
  const availableDecisions = getAvailableDisputeDecisions(data.status);
  const decision: DisputeDecisionType =
    selectedDecision && availableDecisions.includes(selectedDecision)
      ? selectedDecision
      : (availableDecisions[0] ?? "RetainBaseline");
  const baselineStatus: PublishedFeatureStatus = data.publishedStatus ?? "NotAvailable";
  const dominantProposedStatus: PublishedFeatureStatus =
    comparisonItems[0]?.proposedStatus ??
    (baselineStatus === "NotAvailable" ? "Available" : "Limited");
  const isDisputeResolved =
    data.status === "ResolvedBaseline" || data.status === "ResolvedUpdated";
  const scoredItems = comparisonItems.filter((item) => item.aiOverallScore != null);
  const avgAiConfidence = scoredItems.length
    ? Math.round(
      scoredItems.reduce((sum, item) => sum + (item.aiOverallScore ?? 0), 0) /
      scoredItems.length,
    )
    : null;
  const gpsDistances = comparisonItems
    .map((item) => item.gpsDistanceMeters)
    .filter((d): d is number => d != null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (isDisputeResolved || availableDecisions.length === 0) return;
    setActionFeedback(null);
    const now = new Date();
    const defaultEnds = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const ok = await detail.decide({
      decision,
      reason: reason.trim(),
      correctionSubmissionId:
        decision === "LinkCorrection" || decision === "RecordPublication"
          ? effectiveCorrectionId || undefined
          : undefined,
      ...(decision === "CreateAdvisory"
        ? {
            advisoryStartsAt: startsAt ? new Date(startsAt).toISOString() : now.toISOString(),
            advisoryEndsAt: endsAt ? new Date(endsAt).toISOString() : defaultEnds.toISOString(),
            advisoryReason: reason.trim(),
          }
        : {}),
    });
    if (ok) {
      setActionFeedback("Đã lưu quyết định xử lý tranh chấp.");
      setReason("");
    }
  }

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-3.5 p-4 sm:px-6 sm:py-4">
      {/* Breadcrumb & Top Action */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <Link
          href="/admin/tranh-chap-tiep-can"
          className="inline-flex items-center gap-2 text-sm font-semibold text-teal-700 hover:text-teal-800"
        >
          <ArrowLeft className="size-4" /> Quay lại hàng đợi tranh chấp
        </Link>
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <span className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-mono">
            Mã hồ sơ: {data.id}
          </span>
          <span className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-teal-700">
            Phiên bản {data.featureVersion}
          </span>
        </div>
      </div>

      {/* Header */}
      <header className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="amber">
                Tiện ích: {featureLabels[data.featureType] ?? data.featureType} (Phiên bản {data.featureVersion})
              </Badge>
              <Badge variant="blue">{disputeStatusLabels[data.status] ?? data.status}</Badge>
              <Badge variant="red">
                {comparisonItems.length} báo cáo / quan sát mâu thuẫn
              </Badge>
            </div>
            <h1 className="mt-1.5 text-xl font-extrabold tracking-tight text-slate-950 sm:text-2xl">
              {data.locationName || data.locationId}
            </h1>
            {data.locationAddress && (
              <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-600 sm:text-sm">
                <MapPin className="size-3.5 shrink-0 text-teal-700" />
                {data.locationAddress}
              </p>
            )}
          </div>

          <div className="flex flex-wrap gap-3 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2.5 text-xs">
            <div className="px-1.5">
              <p className="text-slate-500">Thời điểm phát sinh</p>
              <p className="mt-0.5 font-bold text-slate-900">{formatAdminDate(data.openedAt)}</p>
            </div>
            <div className="border-l border-slate-200 px-3">
              <p className="text-slate-500">Điểm tin cậy AI TB</p>
              <p className="mt-0.5 font-bold text-teal-700">
                {avgAiConfidence != null ? `${avgAiConfidence}%` : "Chưa có dữ liệu"}
              </p>
            </div>
            <div className="border-l border-slate-200 px-1.5">
              <p className="text-slate-500">Mức đồng thuận gốc</p>
              <p className="mt-0.5 font-bold text-rose-600">
                {data.weightedAgreement != null ? `${Math.round(data.weightedAgreement * 100)}%` : "0%"} (Xung đột)
              </p>
            </div>
          </div>
        </div>
        <ol className="mt-3 grid gap-2 border-t border-slate-100 pt-3 sm:grid-cols-4">
          {DISPUTE_STEPS.map((step, idx) => {
            const currentIdx = getDisputeStepIndex(data.status);
            const done = idx < currentIdx || (idx === 3 && currentIdx === 3);
            const active = idx === currentIdx && !(idx === 3 && currentIdx === 3);
            return (
              <li
                key={step.key}
                className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs transition ${
                  active
                    ? "border-emerald-600 bg-emerald-50 font-semibold text-emerald-900 ring-1 ring-emerald-600/20"
                    : done
                      ? "border-emerald-200 bg-emerald-50/50 font-medium text-emerald-800"
                      : "border-slate-200 bg-slate-50 font-medium text-slate-500"
                }`}
              >
                {done ? (
                  <Check className="size-3.5 shrink-0 text-emerald-600" />
                ) : active ? (
                  <span className="size-2 shrink-0 rounded-full bg-emerald-600" />
                ) : null}
                <span>{step.label}</span>
              </li>
            );
          })}
        </ol>
      </header>

      {actionFeedback && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-medium text-emerald-800">
          {actionFeedback}
        </div>
      )}
      {detail.error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-medium text-red-700">
          {detail.error}
        </div>
      )}
      {detail.conflict && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm font-medium text-amber-800">
          Phiên bản ETag đã thay đổi bởi quản trị viên khác; biểu mẫu vừa tải lại dữ liệu mới nhất.
        </div>
      )}

      {/* Section 1: Contradiction Matrix (Compact) */}
      <Card className="overflow-hidden border-slate-200">
        <CardHeader className="border-b border-slate-100 bg-slate-50/70 px-4 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
              <GitCompareArrows className="size-4 text-teal-700" />
              Phân tích nguyên nhân mâu thuẫn & Đối chiếu trạng thái
            </CardTitle>
            <span className="text-[11px] font-medium text-slate-500">
              Kích hoạt khi ≥ 2 quan sát thực địa ngược dữ liệu gốc
            </span>
          </div>
        </CardHeader>
        <CardContent className="p-3">
          <div className="grid gap-3 lg:grid-cols-3">
            {/* Column 1: Published Baseline */}
            <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/60 p-3">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    1. Dữ liệu gốc
                  </span>
                  <Badge variant="neutral">Phiên bản {data.featureVersion}</Badge>
                </div>
                <p className="mt-1.5 text-base font-extrabold text-slate-900">
                  {publishedStatusLabels[baselineStatus] ?? baselineStatus}
                </p>
                {data.baselineReason && (
                  <p className="mt-1 line-clamp-2 text-xs leading-4 text-slate-600">
                    {data.baselineReason}
                  </p>
                )}
              </div>
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-2 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <Clock className="size-3" />
                  {formatAdminDate(data.baselineVerifiedAt ?? data.openedAt)}
                </span>
                {data.freshnessFactor != null && (
                  <span className="rounded bg-white px-1.5 py-0.5 font-semibold text-slate-700">
                    Độ mới: {Math.round(data.freshnessFactor * 100)}%
                  </span>
                )}
              </div>
            </div>

            {/* Column 2: Why It Contradicts */}
            <div className="flex flex-col justify-between rounded-xl border border-amber-200 border-l-4 border-l-amber-500 bg-amber-50/70 p-3">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-amber-900">
                    <AlertTriangle className="size-3.5 text-amber-600" />
                    2. Lý do tranh chấp
                  </span>
                  <Badge variant="amber">Mâu thuẫn</Badge>
                </div>
                <p className="mt-1.5 line-clamp-2 text-xs font-bold leading-4 text-amber-950">
                  {displayLabel(disputeReasonLabels, data.openReason)}
                </p>
              </div>
              <p className="mt-2 border-t border-amber-200/70 pt-2 text-[11px] leading-4 text-amber-900">
                <strong>{comparisonItems.length} quan sát độc lập</strong> báo{" "}
                <span className="font-semibold underline">{publishedStatusLabels[dominantProposedStatus]}</span>{" "}
                (ngược với <span className="underline">{publishedStatusLabels[baselineStatus]}</span>).
              </p>
            </div>

            {/* Column 3: Proposed Community Consensus */}
            <div className="flex flex-col justify-between rounded-xl border border-emerald-200 border-l-4 border-l-emerald-600 bg-emerald-50/60 p-3">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-teal-900">
                    <Sparkles className="size-3.5 text-teal-700" />
                    3. Đề xuất từ Báo cáo & AI
                  </span>
                  <Badge variant="teal">Đồng thuận mới</Badge>
                </div>
                <p className="mt-1.5 text-base font-extrabold text-teal-900">
                  {publishedStatusLabels[dominantProposedStatus] ?? dominantProposedStatus}
                </p>
              </div>
              <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-teal-200/70 pt-2 text-[11px] font-semibold text-teal-800">
                <span>AI TB: {avgAiConfidence != null ? `${avgAiConfidence}/100` : "—"}</span>
                <span>
                  {gpsDistances.length > 0
                    ? `GPS: ${Math.min(...gpsDistances)}m – ${Math.max(...gpsDistances)}m`
                    : "Chưa có GPS"}
                </span>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid items-start gap-4 xl:grid-cols-[1.35fr_.65fr]">
        {/* Left Column: Detailed Report Comparison & Audit History */}
        <div className="space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-extrabold text-slate-950">
                <Scale className="size-5 text-teal-700" />
                So sánh chi tiết từng báo cáo & Minh chứng AI ({comparisonItems.length})
              </h2>
              <p className="text-xs text-slate-500">
                Đối chiếu hình ảnh thực địa, kết quả kiểm định AI (hình ảnh, văn bản và GPS) và nhận xét của từng người báo cáo.
              </p>
            </div>
          </div>

          {comparisonItems.length === 0 ? (
            <Card className="border-dashed border-slate-300 bg-slate-50/70">
              <CardContent className="flex flex-col items-center justify-center py-10 text-center">
                <Camera className="size-8 text-slate-400" />
                <p className="mt-2 text-sm font-bold text-slate-700">
                  Chưa có quan sát thực địa nào được liên kết
                </p>
                <p className="mt-1 max-w-md text-xs text-slate-500">
                  Hồ sơ tranh chấp này hiện chưa ghi nhận ảnh hoặc nhận xét thực địa từ cộng đồng.
                </p>
              </CardContent>
            </Card>
          ) : (
            <div className="grid items-stretch gap-4 md:grid-cols-2">
            {comparisonItems.map((item, index) => (
              <Card
                key={item.id}
                className="flex h-full flex-col overflow-hidden border-slate-200 shadow-xs"
              >
                {/* Card Header: Reporter & Timestamp */}
                <div className="border-b border-slate-100 bg-slate-50/80 px-4 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-teal-700 text-xs font-extrabold text-white">
                        #{index + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-extrabold text-slate-900">
                          {item.authorName}
                        </p>
                        <p className="flex items-center gap-1 text-[11px] text-slate-500">
                          <UserCheck className="size-3 shrink-0 text-teal-700" />
                          <span className="truncate">{item.reputationTier} · {formatAdminDate(item.createdAt)}</span>
                        </p>
                      </div>
                    </div>
                    <Badge variant={item.aiOverallScore != null ? "teal" : "neutral"} className="shrink-0">
                      {item.aiOverallScore != null ? `AI: ${item.aiOverallScore}%` : "Chưa có điểm AI"}
                    </Badge>
                  </div>

                  {/* Status Comparison Pill */}
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs">
                    <span className="font-semibold text-slate-600">
                      Công bố: {publishedStatusLabels[item.baselineStatus]}
                    </span>
                    <ArrowRight className="size-3.5 text-amber-700" />
                    <span className="font-extrabold text-teal-800">
                      Báo cáo: {publishedStatusLabels[item.proposedStatus]}
                    </span>
                  </div>
                </div>

                {/* Evidence Media */}
                <div className="relative bg-slate-950/5">
                  {item.imageUrl ? (
                    item.isVideo ? (
                      <video
                        controls
                        playsInline
                        preload="metadata"
                        src={item.imageUrl}
                        className="h-52 w-full bg-black object-contain"
                      />
                    ) : (
                      <img
                        src={item.imageUrl}
                        alt={`Minh chứng báo cáo #${index + 1}`}
                        className="h-52 w-full object-cover"
                      />
                    )
                  ) : (
                    <div className="flex h-36 flex-col items-center justify-center gap-1.5 text-slate-400">
                      <Camera className="size-6" />
                      <span className="text-xs">Không có ảnh/video minh chứng đính kèm</span>
                    </div>
                  )}
                  {item.imageUrl && (
                    <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50 px-3 py-2">
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700">
                        {item.isVideo ? (
                          <Video className="size-3.5 text-teal-700" />
                        ) : (
                          <Camera className="size-3.5 text-teal-700" />
                        )}
                        {item.gpsDistanceMeters != null
                          ? `Thực địa · Cách tâm ${item.gpsDistanceMeters}m`
                          : "Minh chứng thực địa"}
                      </span>
                      <a
                        href={item.imageUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-teal-800 hover:bg-slate-50"
                      >
                        <ExternalLink className="size-3" /> Mở tệp gốc
                      </a>
                    </div>
                  )}
                </div>

                {/* User Observation & AI Box (flex-1 + mt-auto keeps AI boxes aligned across columns) */}
                <div className="flex flex-1 flex-col gap-3 p-3.5">
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                      Nội dung người dùng báo cáo
                    </p>
                    <p className="mt-1 text-sm font-medium leading-relaxed text-slate-900">
                      “{item.comment}”
                    </p>
                    <p className="mt-2 text-xs text-amber-800">
                      <strong>Điểm mâu thuẫn:</strong> {item.contradictionReason}
                    </p>
                  </div>

                  {/* AI Verification Matrix Box */}
                  <div className="mt-auto rounded-xl border border-teal-200 bg-teal-50/50 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-teal-900">
                        <Bot className="size-4 shrink-0 text-teal-700" />
                        Kiểm định AI & Đánh giá tự động
                      </span>
                      {item.aiOverallScore != null && (
                        <span className="shrink-0 rounded bg-teal-700 px-1.5 py-0.5 text-[10px] font-bold text-white">
                          Độ tin cậy {item.aiOverallScore}/100
                        </span>
                      )}
                    </div>

                    {item.aiOverallScore != null || item.gpsDistanceMeters != null || item.aiVisionSummary ? (
                      <div className="mt-2 space-y-1.5 text-xs leading-5 text-slate-700">
                        <div className="flex flex-wrap gap-2 text-[11px]">
                          <span className="rounded-md border border-teal-100 bg-white px-2 py-1 font-semibold text-teal-800">
                            AI: {item.aiOverallScore != null ? `${item.aiOverallScore}%` : "Chưa có"}
                          </span>
                          <span className="rounded-md border border-teal-100 bg-white px-2 py-1 font-semibold text-teal-800">
                            GPS: {item.gpsDistanceMeters != null ? `${item.gpsDistanceMeters}m` : "Chưa có"}
                          </span>
                        </div>
                        {item.aiVisionSummary && (
                          <p>
                            <strong className="text-teal-900">• Tóm tắt AI / Minh chứng:</strong>{" "}
                            {item.aiVisionSummary}
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="mt-2 text-xs text-slate-500">
                        Chưa có phân tích AI đính kèm cho quan sát này.
                      </p>
                    )}
                  </div>
                </div>

                {/* Card Footer */}
                <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/50 px-4 py-2.5 text-xs text-slate-500">
                  <span className="font-mono text-[11px]">ID: {item.id.slice(0, 13)}…</span>
                  {item.reportId ? (
                    <Link
                      href={`/admin/bao-cao-sai-lech/${item.reportId}`}
                      className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline"
                    >
                      <Eye className="size-3.5" /> Mở hồ sơ báo cáo gốc
                    </Link>
                  ) : (
                    <span className="inline-flex items-center gap-1 font-medium text-teal-700">
                      <CheckCircle2 className="size-3.5" /> Đã xác thực chữ ký thiết bị
                    </span>
                  )}
                </div>
              </Card>
            ))}
            </div>
          )}

          {/* Active Advisory Banner if present */}
          {data.advisory && (
            <Card className="border-amber-200 bg-amber-50/40">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base text-amber-900">
                  <FileWarning className="size-5 text-amber-600" />
                  Cảnh báo tiếp cận tạm thời · {displayLabel(advisoryStatusLabels, data.advisory.status)}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-1 text-sm text-amber-950">
                <p className="font-medium">{data.advisory.reason}</p>
                <p className="text-xs text-amber-800">
                  Hiệu lực từ {formatAdminDate(data.advisory.startsAt)} đến{" "}
                  {formatAdminDate(data.advisory.endsAt)}
                </p>
              </CardContent>
            </Card>
          )}

          {/* Decision Audit History */}
          <Card>
            <CardHeader>
              <CardTitle>Lịch sử phán quyết & Xử lý tranh chấp</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {(data.decisions ?? []).length ? (
                (data.decisions ?? []).map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-slate-200 border-l-4 border-l-teal-600 bg-slate-50/60 p-3.5 text-sm"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <strong className="text-slate-900">
                        {disputeDecisionLabels[item.decisionType] ?? displayLabel(disputeReasonLabels, item.decisionType)}
                      </strong>
                      <span className="text-xs text-slate-500">
                        {formatAdminDate(item.decidedAt)} · Phiên bản {item.caseVersion}
                      </span>
                    </div>
                    <p className="mt-1.5 text-slate-700">{item.reason}</p>
                    {item.moderatorDisplayName && (
                      <p className="mt-1 text-xs font-medium text-teal-700">
                        Người ra quyết định: {item.moderatorDisplayName}
                      </p>
                    )}
                  </div>
                ))
              ) : (
                <p className="text-sm text-slate-500">
                  Chưa có quyết định xử lý nào được ghi nhận cho hồ sơ tranh chấp này.
                </p>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Admin Arbitration & Decision Form */}
        <div className="space-y-4">
          {isDisputeResolved ? (
            <Card className="sticky top-6 border-teal-200 bg-teal-50/40 shadow-xs">
              <CardHeader className="border-b border-teal-100">
                <CardTitle className="flex items-center gap-2 text-base font-extrabold text-teal-950">
                  <ShieldCheck className="size-5 text-teal-700" />
                  Hồ sơ tranh chấp đã được phân xử
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 p-5 text-sm">
                <div className="rounded-xl bg-white p-3.5 border border-teal-100">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Kết quả cuối cùng</p>
                  <p className="mt-1 text-base font-extrabold text-teal-900">
                    {disputeStatusLabels[data.status] ?? data.status}
                  </p>
                  <p className="mt-1 text-xs text-slate-600">
                    Trạng thái đang công bố: <strong>{publishedStatusLabels[baselineStatus]}</strong> (Phiên bản {data.featureVersion})
                  </p>
                </div>
                {(data.decisions ?? []).length > 0 && (
                  <p className="text-xs leading-5 text-slate-600">
                    Phán quyết gần nhất: “{data.decisions[data.decisions.length - 1].reason}”
                  </p>
                )}
              </CardContent>
            </Card>
          ) : (
            <Card variant="action" className="sticky top-20">
              <CardHeader className="relative flex-col items-start gap-1 border-b border-slate-100 bg-slate-50/70 px-4 py-3">
                <div className="flex w-full items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2 text-base font-extrabold text-slate-950">
                    <ShieldCheck className="size-5 shrink-0 text-emerald-700" />
                    Ra quyết định phân xử tranh chấp
                  </CardTitle>
                  <button
                    type="button"
                    onClick={() => setShowGuide((prev) => !prev)}
                    aria-label="Hướng dẫn quy trình phân xử"
                    title="Hướng dẫn quy trình phân xử"
                    className={`inline-grid size-7 shrink-0 place-items-center rounded-full border transition ${
                      showGuide
                        ? "border-emerald-600 bg-emerald-50 text-emerald-700"
                        : "border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:text-slate-700"
                    }`}
                  >
                    <HelpCircle className="size-4" />
                  </button>
                </div>
                <p className="text-xs leading-snug text-slate-500">
                  Chọn phương án giải quyết dựa trên minh chứng thực địa.
                </p>

                {showGuide && (
                  <div className="mt-2 w-full rounded-xl border border-slate-200 bg-white p-3 text-xs leading-5 text-slate-600 shadow-sm">
                    <p className="font-bold text-slate-800">Hướng dẫn quy trình phân xử:</p>
                    <ul className="mt-1 space-y-1">
                      <li>
                        • <strong>Liên kết hồ sơ đính chính:</strong> Chọn hồ sơ ảnh/video thực địa; bản đồ chỉ chuyển sang phiên bản dữ liệu mới khi hồ sơ đó được duyệt xuất bản.
                      </li>
                      <li>
                        • <strong>Ghi nhận bản đã công bố:</strong> Dùng sau khi hồ sơ đính chính đã xuất bản để khép tranh chấp.
                      </li>
                      <li>
                        • <strong>Giữ dữ liệu gốc:</strong> Bác bỏ các phản ánh nếu minh chứng chưa thuyết phục.
                      </li>
                      <li>
                        • <strong>Tạo cảnh báo tạm thời:</strong> Hiện cảnh báo trên ứng dụng khi tiện ích đang bảo trì hoặc bị cản trở tạm thời.
                      </li>
                    </ul>
                  </div>
                )}
              </CardHeader>
              <CardContent className="p-4">
                <form className="space-y-3.5" onSubmit={submit}>
                  <div className="space-y-2">
                    <span className="block text-xs font-bold text-slate-700">
                      Chọn phương án xử lý
                    </span>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {availableDecisions.map((value) => {
                        const active = decision === value;
                        return (
                          <button
                            key={value}
                            type="button"
                            onClick={() => setSelectedDecision(value)}
                            className={`flex flex-col justify-between rounded-xl border p-2.5 text-left transition ${
                              active
                                ? "border-[#047857] bg-emerald-50/70 ring-1 ring-[#047857]"
                                : "border-slate-200 bg-white hover:bg-slate-50"
                            }`}
                          >
                            <p className={`text-xs font-bold leading-snug ${active ? "text-emerald-950" : "text-slate-900"}`}>
                              {disputeDecisionLabels[value]}
                            </p>
                            {DISPUTE_ACTION_EFFECTS[value] && (
                              <p className="mt-1 line-clamp-2 text-[11px] leading-4 text-slate-500">
                                {DISPUTE_ACTION_EFFECTS[value]}
                              </p>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {decision === "RecordPublication" && (
                    <div className="rounded-lg border border-teal-100 bg-teal-50/50 p-2.5 text-xs text-teal-900">
                      Hồ sơ đóng góp đã được duyệt và công bố. Bấm xác nhận để ghi nhận hoàn tất tranh chấp.
                    </div>
                  )}

                  {/* Quick Reason Templates */}
                  <div>
                    <p className="mb-1.5 text-xs font-bold text-slate-700">
                      Mẫu lý do phân xử nhanh
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {(QUICK_REASONS[decision] ?? []).map((template, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setReason(template)}
                          className="rounded-lg border border-teal-200 bg-teal-50/70 px-2.5 py-1.5 text-left text-xs font-medium text-teal-900 transition hover:bg-teal-100"
                        >
                          + {template}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-bold text-slate-700">
                      Ghi chú hoặc lý do phán quyết (bắt buộc)
                    </label>
                    <textarea
                      required
                      minLength={3}
                      className="min-h-24 w-full rounded-lg border border-slate-200 p-3 text-sm outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
                      placeholder="Nhập lý do chi tiết sau khi đối chiếu hình ảnh và thông tin thực tế..."
                      value={reason}
                      onChange={(event) => setReason(event.target.value)}
                    />
                  </div>

                  {decision === "LinkCorrection" && (
                    <div>
                      <label
                        htmlFor="dispute-correction-submission"
                        className="mb-1.5 block text-xs font-bold text-slate-700"
                      >
                        Hồ sơ đóng góp đính chính
                      </label>
                      {correctionCandidates.length > 0 ? (
                        <>
                          <select
                            id="dispute-correction-submission"
                            className={inputClass}
                            value={effectiveCorrectionId}
                            onChange={(event) => setCorrectionSubmissionId(event.target.value)}
                          >
                            {correctionCandidates.map((item) => (
                              <option key={item.id} value={item.id}>
                                Hồ sơ #{item.id.slice(0, 8)}{item.label ? ` — ${item.label}` : ""}
                              </option>
                            ))}
                          </select>
                          <Link
                            href={`/admin/ho-so-dong-gop/${effectiveCorrectionId}`}
                            className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline"
                          >
                            <ExternalLink className="size-3" /> Mở hồ sơ này để xem ảnh/video và duyệt xuất bản
                          </Link>
                        </>
                      ) : (
                        <p className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs leading-5 text-amber-900">
                          Chưa có hồ sơ đóng góp đính kèm trong tranh chấp này. Hãy chờ người dùng gửi ảnh/video minh chứng,
                          hoặc chọn «Phát hành cảnh báo tạm thời».
                        </p>
                      )}
                    </div>
                  )}

                  {decision === "CreateAdvisory" && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-bold text-slate-700">
                          Bắt đầu
                        </label>
                        <input
                          type="datetime-local"
                          className={inputClass}
                          value={startsAt}
                          onChange={(event) => setStartsAt(event.target.value)}
                        />
                        <p className="mt-1 text-[11px] text-slate-500">Để trống = Ngay lập tức</p>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-bold text-slate-700">
                          Kết thúc
                        </label>
                        <input
                          type="datetime-local"
                          className={inputClass}
                          value={endsAt}
                          onChange={(event) => setEndsAt(event.target.value)}
                        />
                        <p className="mt-1 text-[11px] text-slate-500">Để trống = +7 ngày</p>
                      </div>
                    </div>
                  )}

                  <Button
                    className="w-full"
                    disabled={
                      detail.isMutating ||
                      !reason.trim() ||
                      (decision === "LinkCorrection" && !effectiveCorrectionId)
                    }
                    type="submit"
                  >
                    <ShieldAlert className="size-4" />
                    {detail.isMutating ? "Đang lưu phán quyết..." : "Xác nhận quyết định xử lý"}
                  </Button>
                </form>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
