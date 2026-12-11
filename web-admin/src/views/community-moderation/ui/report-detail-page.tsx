"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, AlertTriangle, Bot, Camera, CheckCircle2, ExternalLink, GitCompareArrows, MapPin, MessageSquare, Scale, ShieldCheck, Video } from "lucide-react";
import {
  featureLabels,
  formatAdminDate,
  publishedStatusLabels,
  reportReasonLabels,
  reportStatusLabels,
  communityModerationRepository,
  type DisputeReportCandidate,
  type PublishedFeatureStatus,
  type ReportDecision,
  type ReportFindingType,
  type ReportStatus,
} from "@/entities/community-moderation";
import { displayLabel, locationStatusLabels } from "@/entities/community-moderation/lib/presentation";
import { useReportDetail } from "@/features/community-moderation/model/use-report-detail";
import { ApiError } from "@/shared/api/api-client";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/empty-state";
import { Skeleton } from "@/shared/ui/skeleton";

const PRIMARY_REPORT_ACTIONS: Array<{
  decision: ReportDecision;
  title: string;
  description: string;
}> = [
  {
    decision: "Resolve",
    title: "Xác nhận đúng và giải quyết",
    description: "Ghi nhận báo cáo chính xác và cộng điểm uy tín cho người báo cáo.",
  },
  {
    decision: "RequestEvidence",
    title: "Yêu cầu bổ sung minh chứng",
    description: "Trả về người báo để chụp/gửi thêm ảnh thực địa.",
  },
  {
    decision: "Reject",
    title: "Từ chối báo cáo",
    description: "Báo cáo không đúng thực tế hoặc thiếu cơ sở.",
  },
];

function getAvailableDecisions(status: ReportStatus): ReportDecision[] {
  if (status === "Submitted" || status === "UnderReview") {
    return ["Resolve", "RequestEvidence", "Reject"];
  }
  if (status === "AwaitingMoreInfo") {
    return ["ResumeReview", "Reject"];
  }
  if (status === "LinkedToDispute") {
    return ["ResumeReview", "Resolve"];
  }
  return [];
}

const inputClass =
  "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100";

export function ReportDetailPage({ id }: { id: string }) {
  const detail = useReportDetail(id);
  const [selectedDecision, setSelectedDecision] = useState<ReportDecision | null>(null);
  const [findingType, setFindingType] = useState<ReportFindingType>("ChangedSinceObservation");
  const [hideMediaIds, setHideMediaIds] = useState<string[]>([]);
  const [publishMediaIds, setPublishMediaIds] = useState<string[]>([]);
  const [updatedFeatureStatus, setUpdatedFeatureStatus] = useState<"" | "Available" | "Limited" | "NotAvailable" | "Unknown">("");
  const [relatedOpenReports, setRelatedOpenReports] = useState<DisputeReportCandidate[]>([]);
  const [closeRelatedReports, setCloseRelatedReports] = useState(false);
  const [baselineMediaIdx, setBaselineMediaIdx] = useState(0);
  const [note, setNote] = useState("");
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [createdDisputeId, setCreatedDisputeId] = useState<string | null>(null);
  const [showDisputePicker, setShowDisputePicker] = useState(false);
  const [disputeCandidates, setDisputeCandidates] = useState<DisputeReportCandidate[]>([]);
  const [candidateCursor, setCandidateCursor] = useState<string | null>(null);
  const [candidateLoading, setCandidateLoading] = useState(false);
  const [candidateError, setCandidateError] = useState<string | null>(null);
  const [selectedReports, setSelectedReports] = useState<Array<{ reportId: string; expectedVersion: number }>>([]);
  const candidateRequest = useRef<AbortController | null>(null);
  const [address, setAddress] = useState("");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");

  const availableDecisions = detail.data ? getAvailableDecisions(detail.data.status) : [];
  const decision: ReportDecision =
    selectedDecision && availableDecisions.includes(selectedDecision)
      ? selectedDecision
      : (availableDecisions[0] ?? "Resolve");

  const reportEvidenceMedia = (() => {
    if (!detail.data?.evidence?.length) return [];
    const seen = new Set<string>();
    const list: Array<{ mediaId: string; url?: string; isVideo: boolean; label: string }> = [];
    detail.data.evidence.forEach((ev, idx) => {
      const ids = ev.mediaIds ?? [];
      const isVideo = Boolean(
        ev.mediaContentType?.startsWith("video/") ||
          /\.(mp4|mov|m4v|webm)(\?|$)/i.test(ev.mediaUrl ?? ""),
      );
      ids.forEach((mediaId, mIdx) => {
        if (!mediaId || seen.has(mediaId)) return;
        seen.add(mediaId);
        list.push({
          mediaId,
          url: mIdx === 0 ? ev.mediaUrl : undefined,
          isVideo,
          label: `Minh chứng #${idx + 1}${ids.length > 1 ? `.${mIdx + 1}` : ""}`,
        });
      });
    });
    return list;
  })();

  function toggleHideMedia(mediaId: string) {
    setHideMediaIds((prev) =>
      prev.includes(mediaId) ? prev.filter((id) => id !== mediaId) : [...prev, mediaId],
    );
  }

  function togglePublishMedia(mediaId: string) {
    setPublishMediaIds((prev) =>
      prev.includes(mediaId) ? prev.filter((id) => id !== mediaId) : [...prev, mediaId],
    );
  }

  async function transition(event: FormEvent) {
    event.preventDefault();
    if (!detail.data || availableDecisions.length === 0) return;
    setActionFeedback(null);
    const evidenceRefs =
      detail.data.evidenceRefs && detail.data.evidenceRefs.length > 0
        ? detail.data.evidenceRefs
        : [{ sourceType: "InaccurateInformationReport", sourceId: detail.data.id }];
    const ok = await detail.transition({
      decision,
      expectedVersion: detail.data.version,
      note: note.trim(),
      ...(decision === "Resolve"
        ? {
            verificationOutcome: "ConfirmedValid" as const,
            findingType,
            evidenceRefs,
            ...(hideMediaIds.length > 0 ? { hideMediaIds } : {}),
            ...(publishMediaIds.length > 0 ? { publishMediaIds } : {}),
            ...(updatedFeatureStatus ? { updatedFeatureStatus } : {}),
            ...(closeRelatedReports && relatedOpenReports.length > 0 ? { closeRelatedReports: true } : {}),
          }
        : decision === "Reject"
          ? {
              verificationOutcome: "ConfirmedInvalid" as const,
              findingType: "Other" as const,
              evidenceRefs,
            }
          : {}),
    });
    if (ok) {
      setActionFeedback(
        decision === "Resolve" && (hideMediaIds.length > 0 || publishMediaIds.length > 0 || updatedFeatureStatus)
          ? "Đã lưu quyết định xử lý báo cáo và cập nhật dữ liệu hiển thị lên bản đồ."
          : "Đã lưu quyết định xử lý báo cáo.",
      );
      setNote("");
      setHideMediaIds([]);
      setPublishMediaIds([]);
      setUpdatedFeatureStatus("");
      if (decision === "Resolve" && closeRelatedReports) {
        setRelatedOpenReports([]);
      }
      setCloseRelatedReports(false);
    }
  }

  useEffect(() => () => candidateRequest.current?.abort(), [id]);

  useEffect(() => {
    const featureId = detail.data?.locationFeatureId;
    const version = detail.data?.observedFeatureVersion;
    const status = detail.data?.status;
    if (
      !featureId ||
      !version ||
      (status !== "Submitted" && status !== "UnderReview" && status !== "AwaitingMoreInfo")
    ) {
      setRelatedOpenReports([]);
      return;
    }
    const controller = new AbortController();
    communityModerationRepository
      .getDisputeReportCandidates(featureId, version, undefined, controller.signal)
      .then((page) => {
        if (controller.signal.aborted) return;
        setRelatedOpenReports(page.items.filter((item) => item.id !== detail.data?.id));
      })
      .catch(() => {
        if (!controller.signal.aborted) setRelatedOpenReports([]);
      });
    return () => controller.abort();
  }, [detail.data?.id, detail.data?.locationFeatureId, detail.data?.observedFeatureVersion, detail.data?.status]);

  async function loadDisputeCandidates(cursor?: string) {
    if (!detail.data?.locationFeatureId || !detail.data.observedFeatureVersion) return;
    candidateRequest.current?.abort();
    const controller = new AbortController();
    candidateRequest.current = controller;
    setCandidateLoading(true);
    setCandidateError(null);
    try {
      const page = await communityModerationRepository.getDisputeReportCandidates(
        detail.data.locationFeatureId,
        detail.data.observedFeatureVersion,
        cursor,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setDisputeCandidates((previous) => cursor ? [...previous, ...page.items] : page.items);
      setCandidateCursor(page.nextCursor);
    } catch (error) {
      if (!controller.signal.aborted) {
        if (error instanceof ApiError && error.code === "INVALID_REPORT_PAGE") {
          setCandidateError("Backend từ chối bộ lọc báo cáo (INVALID_REPORT_PAGE). Nếu backend đang chạy bản cũ, hãy build và khởi động lại backend rồi thử lại.");
        } else if (error instanceof ApiError && error.code === "FEATURE_VERSION_CHANGED") {
          setCandidateError("Tiện ích đã được cập nhật sang phiên bản khác. Hãy tải lại báo cáo để kiểm tra.");
        } else {
          setCandidateError(error instanceof Error ? error.message : "Không thể tải báo cáo phù hợp.");
        }
      }
    } finally {
      if (!controller.signal.aborted) setCandidateLoading(false);
    }
  }

  function showCandidates() {
    if (!detail.data) return;
    setSelectedReports([{ reportId: detail.data.id, expectedVersion: detail.data.version }]);
    setDisputeCandidates([]);
    setCandidateCursor(null);
    setShowDisputePicker(true);
    void loadDisputeCandidates();
  }

  async function handleOpenDispute() {
    if (!detail.data || selectedReports[0]?.reportId !== detail.data.id || selectedReports.length < 2) return;
    setActionFeedback(null);
    const disputeReason =
      note.trim().length >= 10
        ? note.trim()
        : `Mở xử lý mâu thuẫn từ báo cáo sai lệch: ${detail.data.description.slice(0, 120)}`;
    const result = await detail.openAndLinkDispute(disputeReason, selectedReports);
    if (result?.caseId) {
      setCreatedDisputeId(result.caseId);
      setShowDisputePicker(false);
      setActionFeedback("Đã mở hồ sơ xử lý mâu thuẫn và liên kết tất cả báo cáo tương đồng đã chọn.");
    }
  }

  async function correctMetadata(event: FormEvent) {
    event.preventDefault();
    if (!detail.data?.locationMetadataVersion) return;
    setActionFeedback(null);
    const ok = await detail.correctMetadata({
      expectedMetadataVersion: detail.data.locationMetadataVersion,
      sourceReportId: detail.data.id,
      decision: "Approve",
      reason: note.trim(),
      formattedAddress: address.trim() || undefined,
      latitude: latitude ? Number(latitude) : undefined,
      longitude: longitude ? Number(longitude) : undefined,
    });
    if (ok) {
      setActionFeedback("Đã cập nhật địa chỉ / tọa độ địa điểm.");
    }
  }

  if (detail.isLoading)
    return (
      <div className="space-y-4 p-6">
        <Skeleton className="h-10" />
        <Skeleton className="h-72" />
      </div>
    );
  if (!detail.data)
    return (
      <div className="p-6">
        <EmptyState
          title="Không tải được báo cáo"
          description={detail.error ?? "Không tìm thấy báo cáo."}
        />
      </div>
    );
  const data = detail.data;

  return (
    <div className="mx-auto w-full max-w-[1300px] space-y-4 p-4 sm:p-6">
      <Link
        href="/admin/bao-cao-sai-lech"
        className="inline-flex items-center gap-2 text-sm font-semibold text-teal-700"
      >
        <ArrowLeft className="size-4" /> Quay lại hàng đợi
      </Link>
      <header>
        <p className="text-xs font-semibold text-teal-700">Báo cáo sai lệch · Phiên bản {data.version}</p>
        <h1 className="mt-1 text-2xl font-extrabold text-slate-950">
          {data.locationName || data.locationId}
        </h1>
        <div className="mt-2 flex flex-wrap gap-2">
          <Badge variant="red">{reportReasonLabels[data.reason] ?? data.reason}</Badge>
          <Badge variant="blue">{reportStatusLabels[data.status] ?? data.status}</Badge>
          {data.featureType && (
            <Badge>
              {featureLabels[data.featureType] ?? data.featureType}
              {data.observedFeatureVersion ? ` · Phiên bản ${data.observedFeatureVersion}` : ""}
            </Badge>
          )}
        </div>
        {(data.currentAddress || (data.currentLatitude != null && data.currentLongitude != null) || data.locationStatus) && (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="size-4 shrink-0 text-teal-700" />
              <span>{data.currentAddress || "Chưa có địa chỉ chuẩn hóa"}</span>
            </span>
            {data.currentLatitude != null && data.currentLongitude != null && (
              <span className="font-mono text-xs text-slate-400">
                ({data.currentLatitude.toFixed(5)}, {data.currentLongitude.toFixed(5)})
              </span>
            )}
            {data.locationStatus && (
              <Badge variant="teal" className="text-[11px]">
                {displayLabel(locationStatusLabels, data.locationStatus)}
              </Badge>
            )}
          </div>
        )}
      </header>
      {detail.error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {detail.error}
        </div>
      )}
      {detail.conflict && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Phiên bản dữ liệu đã thay đổi; trang đang tải lại dữ liệu mới.
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-[1.2fr_.8fr]">
        <div className="space-y-4">
          {/* Vị trí #1: Khối thống nhất Nội dung báo cáo + Đối chiếu 2 ảnh + Kiểm định AI */}
          <Card className="overflow-hidden border-slate-200">
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-3">
              <div>
                <CardTitle className="flex items-center gap-2 text-base font-extrabold text-slate-950">
                  <AlertTriangle className="size-4 shrink-0 text-amber-600" />
                  Nội dung báo cáo sai lệch ({reportReasonLabels[data.reason] ?? data.reason})
                </CardTitle>
                <p className="mt-0.5 text-xs text-slate-500">
                  Gửi lúc {formatAdminDate(data.createdAt)} ·{" "}
                  <strong className="text-slate-700">{data.reporterDisplayName ?? "Người báo cáo"}</strong>
                </p>
              </div>
              <Badge variant="amber" className="shrink-0">
                <GitCompareArrows className="mr-1 size-3" />
                Đối chiếu thực địa
              </Badge>
            </CardHeader>

            <CardContent className="space-y-4 p-4 text-sm">
              {/* Phần trên: Trích dẫn nội dung phản ánh của người dùng */}
              <div className="space-y-2.5">
                <div className="rounded-xl border border-amber-200/90 border-l-4 border-l-amber-500 bg-amber-50/45 p-3.5">
                  <p className="whitespace-pre-wrap text-sm font-medium leading-relaxed text-slate-900">
                    “{data.description}”
                  </p>
                </div>
                {data.proposedAddress && (
                  <p className="rounded-lg border border-amber-200 bg-amber-100/70 px-3 py-2 text-xs font-semibold text-amber-950">
                    Địa chỉ đề xuất thay thế: {data.proposedAddress}
                  </p>
                )}
                {data.proposedLatitude != null && data.proposedLongitude != null && (
                  <p className="rounded-lg border border-amber-200 bg-amber-100/70 px-3 py-2 font-mono text-xs font-semibold text-amber-950">
                    Tọa độ đề xuất: {data.proposedLatitude.toFixed(6)}, {data.proposedLongitude.toFixed(6)}
                  </p>
                )}
              </div>

              {/* Phần giữa & dưới: Lưới 2 ảnh đối chiếu + Thanh kiểm định AI */}
              {data.evidence.length ? (
                <div className="space-y-4">
                  {data.evidence.map((item, idx) => {
                    const currentMediaList = data.currentMedia ?? [];
                    const safeBaselineIdx = currentMediaList.length > 0 ? Math.min(baselineMediaIdx, currentMediaList.length - 1) : 0;
                    const currentPhoto = currentMediaList[safeBaselineIdx]?.url;
                    const rawAi = item.aiConfidence;
                    const aiScore =
                      typeof rawAi === "number"
                        ? Math.round(rawAi <= 1 ? rawAi * 100 : rawAi)
                        : null;
                    const gpsMeters =
                      typeof item.gpsDistanceMeters === "number"
                        ? Math.round(item.gpsDistanceMeters)
                        : null;
                    const isVideo = Boolean(
                      item.mediaContentType?.startsWith("video/") ||
                        /\.(mp4|mov|m4v|webm)(\?|$)/i.test(item.mediaUrl ?? ""),
                    );
                    return (
                      <div key={item.id} className="space-y-3">
                        {/* Lưới 2 cột đối chiếu ảnh */}
                        <div className="grid gap-3 md:grid-cols-2">
                          <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                            <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-100/80 px-3 py-1.5 text-xs font-bold text-slate-700">
                              <span>
                                Ảnh đang công bố{currentMediaList.length > 1 ? ` (${safeBaselineIdx + 1}/${currentMediaList.length})` : ""}
                              </span>
                              <div className="flex items-center gap-1.5">
                                {currentMediaList.length > 1 && (
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => setBaselineMediaIdx((prev) => (prev - 1 + currentMediaList.length) % currentMediaList.length)}
                                      className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] font-bold text-slate-700 hover:bg-slate-100"
                                      aria-label="Ảnh công bố trước"
                                    >
                                      ‹
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setBaselineMediaIdx((prev) => (prev + 1) % currentMediaList.length)}
                                      className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] font-bold text-slate-700 hover:bg-slate-100"
                                      aria-label="Ảnh công bố tiếp"
                                    >
                                      ›
                                    </button>
                                  </div>
                                )}
                                <Badge variant="neutral">Dữ liệu gốc</Badge>
                                {currentPhoto && (
                                  <a
                                    href={currentPhoto}
                                    target="_blank"
                                    rel="noreferrer"
                                    title="Mở ảnh gốc"
                                    className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-teal-700 hover:underline"
                                  >
                                    <ExternalLink className="size-3" />
                                  </a>
                                )}
                              </div>
                            </div>
                            {currentPhoto ? (
                              <a href={currentPhoto} target="_blank" rel="noreferrer" className="block bg-slate-950/5">
                                <img
                                  src={currentPhoto}
                                  alt="Ảnh hiện tại của địa điểm"
                                  className="h-[240px] w-full object-cover sm:h-[260px]"
                                />
                              </a>
                            ) : (
                              <div className="flex h-[240px] flex-col items-center justify-center p-4 text-center text-xs text-slate-400 sm:h-[260px]">
                                <Camera className="mb-1.5 size-6" />
                                Chưa có ảnh công bố cho địa điểm này
                              </div>
                            )}
                            {currentMediaList.length > 1 && (
                              <div className="flex gap-1.5 overflow-x-auto border-t border-slate-200 bg-white p-1.5">
                                {currentMediaList.map((cm, cmIdx) => (
                                  <button
                                    key={cm.mediaId}
                                    type="button"
                                    onClick={() => setBaselineMediaIdx(cmIdx)}
                                    className={`relative h-10 w-14 shrink-0 overflow-hidden rounded border transition ${
                                      cmIdx === safeBaselineIdx ? "border-teal-600 ring-1 ring-teal-600" : "border-slate-200 opacity-70 hover:opacity-100"
                                    }`}
                                  >
                                    {cm.url ? (
                                      <img src={cm.url} alt={`Ảnh gốc #${cmIdx + 1}`} className="h-full w-full object-cover" />
                                    ) : (
                                      <span className="grid h-full w-full place-items-center bg-slate-100 text-[9px] text-slate-500">#{cmIdx + 1}</span>
                                    )}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>

                          <div className="flex flex-col overflow-hidden rounded-xl border border-amber-300 bg-amber-50/30">
                            <div className="flex items-center justify-between gap-2 border-b border-amber-200 bg-amber-100/70 px-3 py-1.5 text-xs font-bold text-amber-950">
                              <span className="inline-flex items-center gap-1.5">
                                {isVideo ? <Video className="size-3.5" /> : <Camera className="size-3.5" />}
                                {isVideo ? `Video minh chứng #${idx + 1}` : `Ảnh minh chứng #${idx + 1}`}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <Badge variant="amber">Thực địa</Badge>
                                {item.mediaUrl && (
                                  <a
                                    href={item.mediaUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    title="Mở tệp gốc"
                                    className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-amber-900 hover:underline"
                                  >
                                    <ExternalLink className="size-3" />
                                  </a>
                                )}
                              </div>
                            </div>
                            {item.mediaUrl ? (
                              isVideo ? (
                                <video
                                  controls
                                  playsInline
                                  preload="metadata"
                                  src={item.mediaUrl}
                                  className="h-[240px] w-full bg-slate-950 object-contain sm:h-[260px]"
                                />
                              ) : (
                                <a href={item.mediaUrl} target="_blank" rel="noreferrer" className="block bg-slate-950/5">
                                  <img
                                    src={item.mediaUrl}
                                    alt="Minh chứng báo cáo"
                                    className="h-[240px] w-full object-cover sm:h-[260px]"
                                  />
                                </a>
                              )
                            ) : (item.mediaIds?.length ?? 0) > 0 ? (
                              <div className="flex h-[240px] flex-col items-center justify-center gap-2 p-4 text-center text-xs text-amber-800 sm:h-[260px]">
                                <Camera className="size-6 opacity-80" />
                                <p className="font-semibold">Đang tải lại ảnh minh chứng...</p>
                                <p className="text-[11px] text-amber-700/80">
                                  Đã có tệp đính kèm nhưng đường dẫn ảnh chưa sẵn sàng.
                                </p>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => detail.reload()}
                                >
                                  Tải lại ảnh
                                </Button>
                              </div>
                            ) : (
                              <div className="flex h-[240px] flex-col items-center justify-center p-4 text-center text-xs text-amber-700/70 sm:h-[260px]">
                                <Camera className="mb-1.5 size-6" />
                                Minh chứng dạng văn bản (không đính kèm ảnh/video)
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Phần dưới: Thanh Thông số kiểm định AI gọn với viền emerald */}
                        <div className="rounded-xl border border-emerald-200 border-l-4 border-l-emerald-600 bg-emerald-50/45 p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-emerald-950">
                              <Bot className="size-4 text-emerald-700" />
                              Thông số kiểm định AI
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                              <span className="rounded-md bg-[#047857] px-2 py-0.5 text-white">
                                Độ tin cậy: {aiScore !== null ? `${aiScore}/100` : "Chưa có"}
                              </span>
                              <span className="rounded-md border border-emerald-200 bg-white px-2 py-0.5 text-emerald-900">
                                GPS: {gpsMeters !== null ? `${gpsMeters}m (${gpsMeters <= 50 ? "Đạt" : "Cảnh báo"})` : "Chưa có"}
                              </span>
                              {item.mediaUrl && (
                                <a
                                  href={item.mediaUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-teal-800 hover:bg-slate-50"
                                >
                                  <ExternalLink className="size-3" /> Ảnh gốc
                                </a>
                              )}
                            </div>
                          </div>
                          <p className="mt-2 text-xs leading-5 text-slate-700">
                            <strong className="text-emerald-950">Nhận định AI / Minh chứng:</strong>{" "}
                            {item.aiSummary ||
                              item.description ||
                              "Minh chứng thực địa đã gắn với hồ sơ báo cáo."}{" "}
                            <span className="text-[11px] text-slate-500">
                              · {formatAdminDate(item.createdAt)}
                            </span>
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-500">
                    Báo cáo này chưa có ảnh hoặc video minh chứng thực địa đính kèm.
                  </p>
                  {data.currentMedia && data.currentMedia.length > 0 && (
                    <div>
                      <p className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">
                        <Camera className="size-3.5 text-teal-700" />
                        Hình ảnh hiện tại đang công bố ({data.currentMedia.length})
                      </p>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {data.currentMedia.map((m) =>
                          m.url ? (
                            <a
                              key={m.mediaId}
                              href={m.url}
                              target="_blank"
                              rel="noreferrer"
                              className="group relative overflow-hidden rounded-lg border border-slate-200 bg-slate-100"
                            >
                              <img
                                src={m.url}
                                alt="Ảnh hiện tại của địa điểm"
                                className="h-28 w-full object-cover transition group-hover:scale-105"
                              />
                            </a>
                          ) : null,
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Vị trí #2: Khối Hiện trạng tiện ích đang công bố (thu gọn, không lặp địa chỉ/tọa độ) */}
          <Card className="border-slate-200">
            <CardHeader className="border-b border-slate-100 bg-slate-50/70 px-4 py-3">
              <CardTitle className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                <MapPin className="size-4 text-teal-700" />
                Tiện ích tiếp cận đang công bố ({data.currentFeatures?.length ?? 0})
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 p-4 text-sm">
              {data.currentFeatures && data.currentFeatures.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {data.currentFeatures.map((feat) => {
                    const isReportedTarget =
                      data.featureType && feat.featureType === data.featureType;
                    return (
                      <div
                        key={feat.featureId}
                        className={
                          isReportedTarget
                            ? "inline-flex items-center gap-2 rounded-lg border-2 border-amber-400 bg-amber-50/80 px-3 py-1.5"
                            : "inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5"
                        }
                      >
                        <span className="text-xs font-bold text-slate-900">
                          {featureLabels[feat.featureType] ?? feat.featureType}{" "}
                          <span className="font-normal text-slate-500">(Phiên bản {feat.version})</span>
                        </span>
                        {isReportedTarget && (
                          <span className="rounded bg-amber-200/80 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-950">
                            Bị báo cáo
                          </span>
                        )}
                        <Badge
                          variant={
                            feat.currentStatus === "Available"
                              ? "teal"
                              : feat.currentStatus === "Limited"
                                ? "amber"
                                : "red"
                          }
                        >
                          {publishedStatusLabels[feat.currentStatus as PublishedFeatureStatus] ??
                            feat.currentStatus}
                        </Badge>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  Địa điểm này chưa có tiện ích tiếp cận nào được công bố.
                </p>
              )}

              {data.recentComments && data.recentComments.length > 0 && (
                <div className="border-t border-slate-100 pt-3">
                  <p className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">
                    <MessageSquare className="size-3.5 text-teal-700" />
                    Nhận xét cộng đồng gần đây ({data.recentComments.length})
                  </p>
                  <div className="space-y-1.5">
                    {data.recentComments.map((c) => (
                      <div
                        key={c.commentId}
                        className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
                      >
                        <div className="flex items-center justify-between text-slate-500">
                          <strong className="text-slate-800">{c.authorName}</strong>
                          <span>{formatAdminDate(c.createdAt)}</span>
                        </div>
                        <p className="mt-1 text-slate-700">{c.body}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Lịch sử trạng thái</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {data.history.map((item) => (
                <div key={item.id} className="border-l-2 border-teal-200 pl-3 text-sm">
                  <strong>{reportStatusLabels[item.toStatus]}</strong>
                  <p className="text-slate-600">{item.reason === "Report submitted by authenticated owner." ? "Người dùng đã xác thực gửi báo cáo." : item.reason}</p>
                  <span className="text-xs text-slate-400">
                    {formatAdminDate(item.occurredAt)}
                  </span>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
        <div
          className="space-y-4 lg:sticky lg:top-20 lg:self-start"
          style={{ position: "sticky", top: "5.25rem", alignSelf: "start" }}
        >
          {actionFeedback && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-medium text-emerald-800">
              <CheckCircle2 className="size-4 shrink-0" />
              <span>{actionFeedback}</span>
            </div>
          )}

          {data.status === "Resolved" || data.status === "Rejected" ? (() => {
            const finalDecision =
              [...data.history]
                .reverse()
                .find((h) => h.toStatus === data.status && (h.verificationOutcome || h.findingType || h.reason)) ??
              [...data.history].reverse().find((h) => h.toStatus === data.status);
            const outcomeLabel =
              finalDecision?.verificationOutcome === "ConfirmedValid"
                ? "Xác nhận báo cáo đúng"
                : finalDecision?.verificationOutcome === "ConfirmedInvalid"
                  ? "Xác nhận báo cáo không hợp lệ"
                  : finalDecision?.verificationOutcome === "Duplicate"
                    ? "Báo cáo trùng lặp"
                    : finalDecision?.verificationOutcome === "Inconclusive"
                      ? "Chưa đủ căn cứ"
                      : null;
            const findingLabel =
              finalDecision?.findingType === "ChangedSinceObservation"
                ? "Thực tế mới thay đổi"
                : finalDecision?.findingType === "IncorrectAtObservation"
                  ? "Dữ liệu gốc ban đầu bị sai"
                  : finalDecision?.findingType === "Other"
                    ? "Vấn đề khác"
                    : null;
            const resolvedFeature = data.locationFeatureId || data.featureType
              ? data.currentFeatures?.find(
                  (f) => f.featureId === data.locationFeatureId || f.featureType === data.featureType,
                )
              : undefined;
            const publishedIds = data.publishedMediaIds ?? [];
            const hiddenIds = data.hiddenMediaIds ?? [];
            const publishedItems = reportEvidenceMedia.filter((m) => publishedIds.includes(m.mediaId));
            const hiddenItems = (data.currentMedia ?? []).filter((m) => hiddenIds.includes(m.mediaId));
            return (
              <Card className="border-slate-200">
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2">
                    <CheckCircle2 className={`size-4 ${data.status === "Resolved" ? "text-teal-700" : "text-rose-600"}`} />
                    {data.status === "Resolved" ? "Báo cáo đã được giải quyết" : "Báo cáo đã bị từ chối"}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <div className="space-y-1.5 rounded-lg bg-slate-50 p-3">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Quyết định cuối</p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant={data.status === "Resolved" ? "teal" : "red"}>
                        {reportStatusLabels[data.status]}
                      </Badge>
                      {outcomeLabel && <Badge variant="neutral">{outcomeLabel}</Badge>}
                    </div>
                    {findingLabel && (
                      <p className="text-xs text-slate-600">
                        Nguyên nhân: <strong className="text-slate-800">{findingLabel}</strong>
                      </p>
                    )}
                    {finalDecision?.occurredAt && (
                      <p className="text-[11px] text-slate-400">
                        Xử lý lúc: {formatAdminDate(finalDecision.occurredAt)}
                      </p>
                    )}
                  </div>

                  {data.featureType && (
                    <div className="rounded-lg border border-teal-100 bg-teal-50/40 p-3 text-xs">
                      <p className="text-[11px] font-bold uppercase tracking-wide text-teal-800">
                        Tiện ích sau xử lý
                      </p>
                      <p className="mt-1 text-slate-700">
                        {displayLabel(featureLabels, data.featureType)}:{" "}
                        {data.previousFeatureStatus && data.newFeatureStatus ? (
                          <strong className="text-slate-950">
                            {displayLabel(publishedStatusLabels, data.previousFeatureStatus)} →{" "}
                            {displayLabel(publishedStatusLabels, data.newFeatureStatus)}
                          </strong>
                        ) : (
                          <strong className="text-slate-950">
                            Giữ nguyên (
                            {resolvedFeature
                              ? displayLabel(publishedStatusLabels, resolvedFeature.currentStatus)
                              : "Chưa có dữ liệu"}
                            )
                          </strong>
                        )}
                      </p>
                    </div>
                  )}

                  {(finalDecision?.reason || data.publicResolutionNote) && (
                    <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs">
                      <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Ghi chú xử lý</p>
                      <p className="mt-1 leading-5 text-slate-700">
                        “{finalDecision?.reason || data.publicResolutionNote}”
                      </p>
                    </div>
                  )}

                  {(publishedIds.length > 0 || hiddenIds.length > 0) && (
                    <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs">
                      <p className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
                        Cập nhật ảnh trên bản đồ
                      </p>
                      {publishedIds.length > 0 && (
                        <div className="space-y-1.5">
                          <p className="font-semibold text-teal-800">
                            Đã công bố {publishedIds.length} ảnh minh chứng lên bản đồ:
                          </p>
                          <div className="grid grid-cols-3 gap-1.5">
                            {(publishedItems.length > 0
                              ? publishedItems
                              : publishedIds.map((pid, idx) => ({ mediaId: pid, url: undefined, isVideo: false, label: `Ảnh #${idx + 1}` }))
                            ).map((m) => (
                              <div key={m.mediaId} className="overflow-hidden rounded border border-teal-200 bg-white">
                                {m.url && !m.isVideo ? (
                                  <img src={m.url} alt={m.label} className="h-14 w-full object-cover" />
                                ) : (
                                  <div className="flex h-14 items-center justify-center bg-teal-50 text-[10px] font-semibold text-teal-800">
                                    {m.label}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                      {hiddenIds.length > 0 && (
                        <div className="space-y-1.5">
                          <p className="font-semibold text-rose-700">
                            Đã ẩn {hiddenIds.length} ảnh gốc cũ khỏi bản đồ:
                          </p>
                          <div className="grid grid-cols-3 gap-1.5">
                            {(hiddenItems.length > 0
                              ? hiddenItems.map((m, idx) => ({ mediaId: m.mediaId, url: m.url, label: `Ảnh ẩn #${idx + 1}` }))
                              : hiddenIds.map((hid, idx) => ({ mediaId: hid, url: undefined, label: `Ảnh ẩn #${idx + 1}` }))
                            ).map((m) => (
                              <div key={m.mediaId} className="overflow-hidden rounded border border-rose-200 bg-white">
                                {m.url ? (
                                  <img src={m.url} alt={m.label} className="h-14 w-full object-cover opacity-55 grayscale" />
                                ) : (
                                  <div className="flex h-14 items-center justify-center bg-rose-50 text-[10px] font-semibold text-rose-700">
                                    {m.label}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {data.linkedSubmissionId && (
                    <Link
                      href={`/admin/ho-so-dong-gop/${data.linkedSubmissionId}`}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-800 transition hover:bg-teal-100"
                    >
                      <ExternalLink className="size-3.5" /> Xem hồ sơ minh chứng đính kèm
                    </Link>
                  )}
                  {(createdDisputeId || data.linkedDisputeCaseId) && (
                    <Link
                      href={`/admin/tranh-chap-tiep-can/${createdDisputeId || data.linkedDisputeCaseId}`}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 transition hover:bg-amber-100"
                    >
                      <ExternalLink className="size-3.5" /> Xem hồ sơ xử lý mâu thuẫn liên quan
                    </Link>
                  )}
                </CardContent>
              </Card>
            );
          })() : (
            <>
              <Card variant="action">
                <CardHeader className="border-b border-slate-100 bg-slate-50/70 pb-3">
                  <CardTitle className="flex items-center gap-2 text-base font-extrabold text-slate-950">
                    <ShieldCheck className="size-5 shrink-0 text-emerald-700" />
                    Xử lý báo cáo
                  </CardTitle>
                </CardHeader>
                <CardContent className="pt-4">
                  <form className="space-y-3" onSubmit={transition}>
                    <div className="space-y-2">
                      <span className="block text-xs font-bold text-slate-700">Chọn hướng xử lý</span>
                      {[
                        ...(availableDecisions.includes("ResumeReview")
                          ? [
                              {
                                decision: "ResumeReview" as ReportDecision,
                                title: "Tiếp tục xem xét",
                                description: "Mở lại bước xem xét để hoàn tất hoặc từ chối.",
                              },
                            ]
                          : []),
                        ...PRIMARY_REPORT_ACTIONS.filter((a) => availableDecisions.includes(a.decision)),
                      ].map((opt) => {
                        const active = decision === opt.decision;
                        return (
                          <button
                            key={opt.decision}
                            type="button"
                            onClick={() => setSelectedDecision(opt.decision)}
                            className={`w-full rounded-xl border p-3 text-left transition ${
                              active
                                ? "border-teal-600 bg-teal-50/70 ring-1 ring-teal-600"
                                : "border-slate-200 bg-white hover:bg-slate-50"
                            }`}
                          >
                            <p className={`text-sm font-bold ${active ? "text-teal-950" : "text-slate-900"}`}>
                              {opt.title}
                            </p>
                            <p className="mt-0.5 text-xs text-slate-600">{opt.description}</p>
                          </button>
                        );
                      })}
                    </div>

                    {decision === "Resolve" && (
                      <div className="space-y-3">
                        <div>
                          <label htmlFor="report-finding-type" className="mb-1 block text-xs font-bold text-slate-700">
                            Kết luận nguyên nhân
                          </label>
                          <select
                            id="report-finding-type"
                            className={inputClass}
                            value={findingType}
                            onChange={(e) => setFindingType(e.target.value as ReportFindingType)}
                          >
                            <option value="ChangedSinceObservation">Thực tế mới thay đổi</option>
                            <option value="IncorrectAtObservation">Dữ liệu gốc ban đầu bị sai</option>
                            <option value="Other">Vấn đề khác</option>
                          </select>
                        </div>

                        {data.locationFeatureId && data.featureType && (() => {
                          const reportedFeature = data.currentFeatures?.find(
                            (f) => f.featureId === data.locationFeatureId || f.featureType === data.featureType,
                          );
                          const statusChoices: Array<{ value: "" | "Unknown" | "NotAvailable" | "Available"; label: string }> = [
                            { value: "", label: "Giữ nguyên" },
                            { value: "Unknown", label: "Chưa rõ" },
                            { value: "NotAvailable", label: "Không" },
                            { value: "Available", label: "Có" },
                          ];
                          return (
                            <div className="space-y-2 rounded-xl border border-teal-200 bg-teal-50/50 p-3">
                              <div className="flex items-center justify-between gap-2">
                                <p className="text-xs font-bold text-slate-800">
                                  Điều chỉnh tiện ích bị báo cáo
                                </p>
                                <Badge variant="teal">
                                  {displayLabel(featureLabels, data.featureType)}
                                </Badge>
                              </div>
                              <p className="text-[11px] text-slate-600">
                                Hiện tại trên bản đồ:{" "}
                                <strong>
                                  {reportedFeature
                                    ? displayLabel(publishedStatusLabels, reportedFeature.currentStatus)
                                    : "Chưa có dữ liệu"}
                                </strong>
                              </p>
                              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                                {statusChoices.map((choice) => {
                                  const active = updatedFeatureStatus === choice.value;
                                  return (
                                    <button
                                      key={choice.value || "keep"}
                                      type="button"
                                      onClick={() => setUpdatedFeatureStatus(choice.value)}
                                      className={`whitespace-nowrap rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition ${
                                        active
                                          ? "border-teal-700 bg-teal-700 text-white"
                                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                                      }`}
                                    >
                                      {choice.label}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })()}

                        {((data.currentMedia && data.currentMedia.length > 0) ||
                          reportEvidenceMedia.length > 0) && (
                          <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/80 p-3">
                            <div>
                              <p className="text-xs font-bold text-slate-800">
                                Cập nhật ảnh hiển thị trên bản đồ (Admin)
                              </p>
                              <p className="mt-0.5 text-[11px] text-slate-500">
                                Tùy chọn ẩn ảnh cũ bị sai lệch hoặc công bố ảnh thực địa từ báo cáo ngay khi duyệt.
                              </p>
                            </div>

                            {data.currentMedia && data.currentMedia.length > 0 && (
                              <div className="space-y-1.5">
                                <span className="block text-[11px] font-bold uppercase tracking-wide text-rose-700">
                                  Ảnh đang công bố ({hideMediaIds.length}/{data.currentMedia.length} sẽ ẩn)
                                </span>
                                <div className="grid grid-cols-2 gap-2">
                                  {data.currentMedia.map((m, idx) => {
                                    const checked = hideMediaIds.includes(m.mediaId);
                                    return (
                                      <label
                                        key={m.mediaId}
                                        className={`flex cursor-pointer flex-col overflow-hidden rounded-lg border text-xs transition ${
                                          checked
                                            ? "border-rose-500 bg-rose-50/70 ring-1 ring-rose-500"
                                            : "border-slate-200 bg-white hover:border-slate-300"
                                        }`}
                                      >
                                        {m.url ? (
                                          <img
                                            src={m.url}
                                            alt={`Ảnh công bố #${idx + 1}`}
                                            className={`h-20 w-full object-cover ${checked ? "opacity-55 grayscale" : ""}`}
                                          />
                                        ) : (
                                          <div className="flex h-20 items-center justify-center bg-slate-100 text-[10px] text-slate-400">
                                            Không có ảnh xem trước
                                          </div>
                                        )}
                                        <div className="flex items-center gap-1.5 px-2 py-1.5">
                                          <input
                                            type="checkbox"
                                            checked={checked}
                                            onChange={() => toggleHideMedia(m.mediaId)}
                                            className="size-3.5 accent-rose-600"
                                          />
                                          <span className={`truncate text-[11px] font-semibold ${checked ? "text-rose-800" : "text-slate-700"}`}>
                                            {checked ? "Ẩn ảnh này" : `Ảnh gốc #${idx + 1}`}
                                          </span>
                                        </div>
                                      </label>
                                    );
                                  })}
                                </div>
                              </div>
                            )}

                            {reportEvidenceMedia.length > 0 && (
                              <div className="space-y-1.5">
                                <span className="block text-[11px] font-bold uppercase tracking-wide text-teal-800">
                                  Ảnh minh chứng báo cáo ({publishMediaIds.length}/{reportEvidenceMedia.length} sẽ công bố)
                                </span>
                                <div className="grid grid-cols-2 gap-2">
                                  {reportEvidenceMedia.map((m) => {
                                    const checked = publishMediaIds.includes(m.mediaId);
                                    return (
                                      <label
                                        key={m.mediaId}
                                        className={`flex cursor-pointer flex-col overflow-hidden rounded-lg border text-xs transition ${
                                          checked
                                            ? "border-teal-600 bg-teal-50/70 ring-1 ring-teal-600"
                                            : "border-slate-200 bg-white hover:border-slate-300"
                                        }`}
                                      >
                                        {m.url && !m.isVideo ? (
                                          <img
                                            src={m.url}
                                            alt={m.label}
                                            className="h-20 w-full object-cover"
                                          />
                                        ) : (
                                          <div className="flex h-20 items-center justify-center bg-slate-100 text-[11px] text-slate-500">
                                            {m.isVideo ? "Video minh chứng" : m.label}
                                          </div>
                                        )}
                                        <div className="flex items-center gap-1.5 px-2 py-1.5">
                                          <input
                                            type="checkbox"
                                            checked={checked}
                                            onChange={() => togglePublishMedia(m.mediaId)}
                                            className="size-3.5 accent-teal-700"
                                          />
                                          <span className={`truncate text-[11px] font-semibold ${checked ? "text-teal-900" : "text-slate-700"}`}>
                                            {checked ? "Công bố lên map" : m.label}
                                          </span>
                                        </div>
                                      </label>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        {relatedOpenReports.length > 0 && (
                          <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50/80 p-3">
                            <div>
                              <p className="text-xs font-bold text-amber-950">
                                Còn {relatedOpenReports.length} báo cáo khác đang mở cùng hạng mục & phiên bản
                              </p>
                              <p className="mt-0.5 text-[11px] text-amber-900/90">
                                Dữ liệu bản đồ sẽ tự gỡ cờ khi lên phiên bản mới, nhưng bạn có thể xử lý đồng bộ hàng đợi ngay:
                              </p>
                            </div>
                            <div className="space-y-1.5">
                              <button
                                type="button"
                                onClick={showCandidates}
                                className="flex w-full items-center justify-between rounded-lg border border-teal-300 bg-white px-2.5 py-2 text-left text-xs font-semibold text-teal-900 hover:bg-teal-50"
                              >
                                <span>1. Gom báo cáo tương đồng vào Xử lý mâu thuẫn</span>
                                <span className="text-[11px] font-bold text-teal-700">Mở chọn →</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setCloseRelatedReports(true)}
                                className={`flex w-full items-start gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition ${
                                  closeRelatedReports
                                    ? "border-amber-600 bg-amber-100/80 font-semibold text-amber-950"
                                    : "border-amber-200 bg-white text-slate-700 hover:bg-amber-50/50"
                                }`}
                              >
                                <span className="mt-0.5">{closeRelatedReports ? "●" : "○"}</span>
                                <span>
                                  2. Duyệt báo cáo này &amp; đóng {relatedOpenReports.length} báo cáo tương đồng
                                  <span className="block text-[11px] font-normal text-slate-600">
                                    Đánh dấu trùng (Duplicate), không cộng/trừ điểm uy tín trùng.
                                  </span>
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setCloseRelatedReports(false)}
                                className={`flex w-full items-start gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition ${
                                  !closeRelatedReports
                                    ? "border-teal-600 bg-teal-50/80 font-semibold text-teal-950"
                                    : "border-amber-200 bg-white text-slate-700 hover:bg-amber-50/50"
                                }`}
                              >
                                <span className="mt-0.5">{!closeRelatedReports ? "●" : "○"}</span>
                                <span>
                                  3. Chỉ duyệt báo cáo này
                                  <span className="block text-[11px] font-normal text-slate-600">
                                    Giữ các báo cáo khác nếu chúng phản ánh vấn đề khác nhau.
                                  </span>
                                </span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <label htmlFor="report-decision-note" className="text-xs font-bold text-slate-700">
                          Ghi chú / Lý do xử lý <span className="text-red-600">*</span>
                        </label>
                        <span className="text-[11px] text-slate-500">
                          {note.trim().length}/10+ ký tự
                        </span>
                      </div>
                      <textarea
                        id="report-decision-note"
                        required
                        minLength={10}
                        className="min-h-24 w-full rounded-lg border border-slate-200 p-3 text-sm outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
                        placeholder="Nhập lý do xử lý (tối thiểu 10 ký tự)..."
                        value={note}
                        onChange={(event) => setNote(event.target.value)}
                      />
                    </div>

                    <Button
                      className="w-full"
                      disabled={detail.isMutating || note.trim().length < 10}
                      type="submit"
                    >
                      <ShieldCheck className="size-4" />{" "}
                      {detail.isMutating ? "Đang lưu..." : "Xác nhận & Lưu trạng thái"}
                    </Button>
                  </form>
                </CardContent>
              </Card>

              {(data.linkedSubmissionId ||
                (data.locationFeatureId && data.observedFeatureVersion) ||
                createdDisputeId ||
                data.linkedDisputeCaseId) && (
                <Card className="border-teal-200 bg-teal-50/35">
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center gap-2 text-sm font-bold text-teal-950">
                      <Scale className="size-4 text-teal-700" />
                      Cập nhật bản đồ &amp; Xử lý mâu thuẫn
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2.5 text-xs text-slate-700">
                    <p className="leading-5 text-slate-600">
                      Xác nhận báo cáo chỉ ghi nhận &amp; cộng điểm. Để đổi trạng thái/ảnh trên bản đồ, hãy duyệt hồ sơ đính kèm hoặc mở hồ sơ xử lý mâu thuẫn để phát hành cảnh báo.
                    </p>
                    {data.linkedSubmissionId && (
                      <Link
                        href={`/admin/ho-so-dong-gop/${data.linkedSubmissionId}`}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 font-semibold text-white transition hover:bg-teal-800"
                      >
                        <ExternalLink className="size-3.5" /> Mở hồ sơ đính kèm để cập nhật bản đồ
                      </Link>
                    )}
                    {data.locationFeatureId &&
                      data.observedFeatureVersion &&
                      data.targetType === "Feature" &&
                      (data.status === "Submitted" || data.status === "UnderReview") &&
                      !data.isStaleBaseline &&
                      !data.actorInvolved &&
                      !createdDisputeId && (
                        <Button
                          type="button"
                          variant="outline"
                          className="w-full bg-white"
                          disabled={detail.isMutating}
                          onClick={showCandidates}
                        >
                          <Scale className="size-3.5" /> Chọn báo cáo tương đồng để xử lý mâu thuẫn
                        </Button>
                      )}
                    {showDisputePicker && selectedReports[0]?.reportId === data.id && (
                      <div className="space-y-2 rounded-lg border border-teal-200 bg-white p-3">
                        <p className="font-semibold">Chỉ hiển thị và cho phép gom các báo cáo tương đồng (cùng địa điểm, cùng hạng mục tiện ích và cùng phiên bản dữ liệu).</p>
                        <p>Chọn ít nhất một báo cáo khác cùng tiện ích và phiên bản. Báo cáo hiện tại đã được chọn. Đã chọn {selectedReports.length}/100 báo cáo.</p>
                        {disputeCandidates.filter((candidate) => candidate.id !== data.id).map((candidate) => {
                          const checked = selectedReports.some((item) => item.reportId === candidate.id);
                          return (
                            <div key={candidate.id} className="rounded border border-slate-200 p-2">
                            <label className="flex items-start gap-2">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={candidate.actorInvolved || (!checked && selectedReports.length >= 100) || detail.isMutating}
                                onChange={() => setSelectedReports((previous) => checked
                                  ? previous.filter((item) => item.reportId !== candidate.id)
                                  : [...previous, { reportId: candidate.id, expectedVersion: candidate.version }])}
                              />
                              <span>
                                {reportReasonLabels[candidate.reason] ?? candidate.reason} · {reportStatusLabels[candidate.status]}
                                <br />{formatAdminDate(candidate.createdAt)} · Người báo cáo: {candidate.reporterId.slice(0, 8)}
                                {candidate.actorInvolved && <span className="block text-amber-700">Bạn có liên quan, không thể chọn.</span>}
                              </span>
                            </label>
                            <Link href={`/admin/bao-cao-sai-lech/${candidate.id}`} target="_blank" className="ml-5 mt-1 inline-block font-semibold text-teal-700 underline">
                              Xem báo cáo và minh chứng
                            </Link>
                            </div>
                          );
                        })}
                        {candidateError && <p className="text-red-700">{candidateError}</p>}
                        {candidateError && (
                          <Button type="button" variant="outline" onClick={() => void loadDisputeCandidates(candidateCursor ?? undefined)}>Thử tải lại</Button>
                        )}
                        {candidateLoading && <p>Đang tải báo cáo...</p>}
                        {!candidateLoading && !candidateError && !candidateCursor &&
                          !disputeCandidates.some((candidate) => candidate.id !== data.id) && (
                            <p>Chưa có báo cáo khác phù hợp với cùng tiện ích và phiên bản.</p>
                          )}
                        {!candidateLoading && candidateCursor && (
                          <Button type="button" variant="outline" onClick={() => void loadDisputeCandidates(candidateCursor)}>Tải thêm báo cáo</Button>
                        )}
                        <div className="flex gap-2">
                          <Button type="button" disabled={selectedReports.length < 2 || detail.isMutating || candidateLoading || !!candidateError} onClick={() => void handleOpenDispute()}>
                            {detail.isMutating ? "Đang lưu..." : "Mở xử lý mâu thuẫn"}
                          </Button>
                          <Button type="button" variant="outline" onClick={() => { candidateRequest.current?.abort(); setShowDisputePicker(false); }}>Hủy</Button>
                        </div>
                      </div>
                    )}
                    {(createdDisputeId || data.linkedDisputeCaseId) && (
                      <Link
                        href={`/admin/tranh-chap-tiep-can/${createdDisputeId || data.linkedDisputeCaseId}`}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-3 py-2 font-semibold text-white hover:bg-amber-700"
                      >
                        <ExternalLink className="size-3.5" /> Đi tới hồ sơ xử lý mâu thuẫn
                      </Link>
                    )}
                  </CardContent>
                </Card>
              )}

              {data.reason === "WrongAddressOrPin" && (
                <Card>
                  <CardHeader>
                    <CardTitle>Sửa thông tin vị trí</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <form className="space-y-3" onSubmit={correctMetadata}>
                      <input
                        aria-label="Địa chỉ mới"
                        className={inputClass}
                        placeholder={data.currentAddress || "Địa chỉ mới"}
                        value={address}
                        onChange={(event) => setAddress(event.target.value)}
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          aria-label="Vĩ độ mới"
                          className={inputClass}
                          inputMode="decimal"
                          placeholder="Vĩ độ (Latitude)"
                          value={latitude}
                          onChange={(event) => setLatitude(event.target.value)}
                        />
                        <input
                          aria-label="Kinh độ mới"
                          className={inputClass}
                          inputMode="decimal"
                          placeholder="Kinh độ (Longitude)"
                          value={longitude}
                          onChange={(event) => setLongitude(event.target.value)}
                        />
                      </div>
                      <Button
                        variant="outline"
                        className="w-full"
                        disabled={!data.locationMetadataVersion || note.trim().length < 10}
                        type="submit"
                      >
                        <MapPin className="size-4" /> Áp dụng cập nhật vị trí
                      </Button>
                      <p className="text-xs text-slate-500">
                        Phiên bản metadata hiện tại: {data.locationMetadataVersion ?? "không có"}
                      </p>
                    </form>
                  </CardContent>
                </Card>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
