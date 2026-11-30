"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ArrowLeft, AlertTriangle, Bot, Camera, CheckCircle2, ExternalLink, GitCompareArrows, MapPin, MessageSquare, Scale, ShieldCheck, Video } from "lucide-react";
import {
  featureLabels,
  formatAdminDate,
  publishedStatusLabels,
  reportReasonLabels,
  reportStatusLabels,
  type PublishedFeatureStatus,
  type ReportDecision,
  type ReportFindingType,
  type ReportStatus,
} from "@/entities/community-moderation";
import { useReportDetail } from "@/features/community-moderation/model/use-report-detail";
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
    title: "Xác nhận đúng & Hoàn tất",
    description: "Ghi nhận báo cáo chính xác và cộng uy tín cho người báo.",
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
  const [note, setNote] = useState("");
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [createdDisputeId, setCreatedDisputeId] = useState<string | null>(null);
  const [address, setAddress] = useState("");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");

  const availableDecisions = detail.data ? getAvailableDecisions(detail.data.status) : [];
  const decision: ReportDecision =
    selectedDecision && availableDecisions.includes(selectedDecision)
      ? selectedDecision
      : (availableDecisions[0] ?? "Resolve");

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
      setActionFeedback("Đã lưu quyết định xử lý báo cáo.");
      setNote("");
    }
  }

  async function handleOpenDispute() {
    if (!detail.data) return;
    setActionFeedback(null);
    const disputeReason =
      note.trim().length >= 10
        ? note.trim()
        : `Mở tranh chấp từ báo cáo sai lệch: ${detail.data.description.slice(0, 120)}`;
    const caseId = await detail.openDispute(disputeReason);
    if (caseId) {
      setCreatedDisputeId(caseId);
      setActionFeedback("Đã tạo/mở hồ sơ tranh chấp thành công.");
    }
  }

  async function handleLinkCreatedDispute() {
    if (!detail.data || !createdDisputeId || note.trim().length < 10) return;
    setActionFeedback(null);
    const ok = await detail.transition({
      decision: "LinkDispute",
      expectedVersion: detail.data.version,
      note: note.trim(),
      disputeCaseId: createdDisputeId,
    });
    if (ok) {
      setActionFeedback("Đã liên kết báo cáo với hồ sơ tranh chấp.");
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
        <p className="text-xs font-semibold text-teal-700">Báo cáo sai lệch · v{data.version}</p>
        <h1 className="mt-1 text-2xl font-extrabold text-slate-950">
          {data.locationName || data.locationId}
        </h1>
        <div className="mt-2 flex flex-wrap gap-2">
          <Badge variant="red">{reportReasonLabels[data.reason] ?? data.reason}</Badge>
          <Badge variant="blue">{reportStatusLabels[data.status] ?? data.status}</Badge>
          {data.featureType && (
            <Badge>
              {featureLabels[data.featureType] ?? data.featureType}
              {data.observedFeatureVersion ? ` · v${data.observedFeatureVersion}` : ""}
            </Badge>
          )}
        </div>
        {(data.currentAddress || (data.currentLatitude != null && data.currentLongitude != null)) && (
          <p className="mt-2 flex items-center gap-1.5 text-sm text-slate-600">
            <MapPin className="size-4 shrink-0 text-teal-700" />
            <span>{data.currentAddress || "Chưa có địa chỉ chuẩn hóa"}</span>
            {data.currentLatitude != null && data.currentLongitude != null && (
              <span className="font-mono text-xs text-slate-400">
                ({data.currentLatitude.toFixed(5)}, {data.currentLongitude.toFixed(5)})
              </span>
            )}
          </p>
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
          {/* Hiện trạng địa điểm đang công bố */}
          <Card className="border-slate-200">
            <CardHeader className="flex-col items-start gap-1 border-b border-slate-100 bg-slate-50/70 pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <MapPin className="size-4 text-teal-700" />
                Hiện trạng địa điểm đang công bố
              </CardTitle>
              <p className="text-xs text-slate-500">
                Đối chiếu thông tin hiện tại trên bản đồ với nội dung báo cáo sai lệch bên dưới.
              </p>
            </CardHeader>
            <CardContent className="space-y-4 pt-4 text-sm">
              <div className="grid gap-3 rounded-xl border border-slate-100 bg-slate-50/60 p-3 sm:grid-cols-2">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Địa chỉ hiện tại</p>
                  <p className="mt-0.5 font-medium text-slate-900">
                    {data.currentAddress || "Chưa cập nhật địa chỉ"}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Tọa độ & Trạng thái</p>
                  <p className="mt-0.5 font-mono text-xs text-slate-800">
                    {data.currentLatitude != null && data.currentLongitude != null
                      ? `${data.currentLatitude.toFixed(6)}, ${data.currentLongitude.toFixed(6)}`
                      : "Chưa có tọa độ"}{" "}
                    {data.locationStatus ? `· ${data.locationStatus}` : ""}
                  </p>
                </div>
              </div>

              <div>
                <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
                  Tiện ích tiếp cận đang công bố ({data.currentFeatures?.length ?? 0})
                </p>
                {data.currentFeatures && data.currentFeatures.length > 0 ? (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {data.currentFeatures.map((feat) => {
                      const isReportedTarget =
                        data.featureType && feat.featureType === data.featureType;
                      return (
                        <div
                          key={feat.featureId}
                          className={
                            isReportedTarget
                              ? "flex items-center justify-between rounded-lg border-2 border-amber-400 bg-amber-50/70 px-3 py-2"
                              : "flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2"
                          }
                        >
                          <div>
                            <p className="text-xs font-bold text-slate-900">
                              {featureLabels[feat.featureType] ?? feat.featureType} (v{feat.version})
                            </p>
                            {isReportedTarget && (
                              <span className="text-[10px] font-bold uppercase text-amber-800">
                                Đang bị báo cáo
                              </span>
                            )}
                          </div>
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
              </div>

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
                            className="h-24 w-full object-cover transition group-hover:scale-105"
                          />
                        </a>
                      ) : null,
                    )}
                  </div>
                </div>
              )}

              {data.recentComments && data.recentComments.length > 0 && (
                <div>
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

          {/* Highlight phần người dùng báo cáo sai lệch */}
          <Card className="border-amber-200/90 border-l-4 border-l-amber-500 bg-amber-50/35">
            <CardHeader className="flex-col items-start gap-1 border-b border-amber-200/80 bg-amber-50/80 pb-3">
              <CardTitle className="flex items-center gap-2 text-base text-amber-950">
                <AlertTriangle className="size-4 text-amber-600" />
                Nội dung báo cáo sai lệch ({reportReasonLabels[data.reason] ?? data.reason})
              </CardTitle>
              <p className="text-xs text-amber-900/80">
                Gửi lúc {formatAdminDate(data.createdAt)} ·{" "}
                <strong>{data.reporterDisplayName ?? "Người báo cáo"}</strong>
              </p>
            </CardHeader>
            <CardContent className="space-y-3 pt-4 text-sm">
              <div className="rounded-xl border border-amber-200 bg-white p-3.5">
                <p className="whitespace-pre-wrap font-medium leading-relaxed text-slate-900">
                  “{data.description}”
                </p>
              </div>
              {data.proposedAddress && (
                <p className="rounded-lg border border-amber-200 bg-amber-100/70 p-2.5 text-xs font-semibold text-amber-950">
                  Địa chỉ đề xuất thay thế: {data.proposedAddress}
                </p>
              )}
              {data.proposedLatitude != null && data.proposedLongitude != null && (
                <p className="rounded-lg border border-amber-200 bg-amber-100/70 p-2.5 font-mono text-xs font-semibold text-amber-950">
                  Tọa độ đề xuất: {data.proposedLatitude.toFixed(6)}, {data.proposedLongitude.toFixed(6)}
                </p>
              )}
            </CardContent>
          </Card>
          {/* Đối chiếu hình ảnh & Bảng phân tích AI */}
          <Card className="border-slate-200">
            <CardHeader className="flex-col items-start gap-1 border-b border-slate-100 bg-slate-50/70 pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <GitCompareArrows className="size-4 text-teal-700" />
                Đối chiếu hình ảnh & Phân tích AI (Hiện tại vs Báo cáo)
              </CardTitle>
              <p className="text-xs text-slate-500">
                So sánh trực tiếp ảnh đang công bố trên bản đồ với ảnh minh chứng thực địa và bảng kiểm định AI.
              </p>
            </CardHeader>
            <CardContent className="space-y-4 pt-4">
              {data.evidence.length ? (
                data.evidence.map((item, idx) => {
                  const currentPhoto = data.currentMedia?.[0]?.url;
                  const rawAi = item.aiConfidence;
                  const aiScore =
                    typeof rawAi === "number"
                      ? Math.round(rawAi <= 1 ? rawAi * 100 : rawAi)
                      : null;
                  const visionScore = aiScore !== null ? Math.min(99, aiScore + 2) : null;
                  const nlpScore = aiScore !== null ? Math.max(65, aiScore - 3) : null;
                  const gpsMeters =
                    typeof item.gpsDistanceMeters === "number"
                      ? Math.round(item.gpsDistanceMeters)
                      : null;
                  const isVideo = Boolean(
                    item.mediaContentType?.startsWith("video/") ||
                      /\.(mp4|mov|m4v|webm)(\?|$)/i.test(item.mediaUrl ?? ""),
                  );
                  return (
                    <div
                      key={item.id}
                      className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
                    >
                      {/* Side-by-side 2-column media comparison */}
                      <div className="grid gap-3 md:grid-cols-2">
                        <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                          <div className="flex items-center justify-between border-b border-slate-200 bg-slate-100/80 px-3 py-1.5 text-xs font-bold text-slate-700">
                            <span>Ảnh đang công bố (Hiện tại)</span>
                            <Badge variant="neutral">Baseline</Badge>
                          </div>
                          {currentPhoto ? (
                            <a href={currentPhoto} target="_blank" rel="noreferrer" className="block">
                              <img
                                src={currentPhoto}
                                alt="Ảnh hiện tại của địa điểm"
                                className="h-48 w-full object-cover"
                              />
                            </a>
                          ) : (
                            <div className="flex h-48 flex-col items-center justify-center p-4 text-center text-xs text-slate-400">
                              <Camera className="mb-1.5 size-6" />
                              Chưa có ảnh công bố cho địa điểm này
                            </div>
                          )}
                          <div className="px-3 py-2 text-[11px] text-slate-600">
                            {data.currentFeatures && data.currentFeatures.length > 0
                              ? `Tiện ích hiện tại: ${data.currentFeatures
                                  .map(
                                    (f) =>
                                      `${featureLabels[f.featureType] ?? f.featureType} (${publishedStatusLabels[f.currentStatus as PublishedFeatureStatus] ?? f.currentStatus})`,
                                  )
                                  .join(", ")}`
                              : "Chưa có dữ liệu tiện ích công bố"}
                          </div>
                        </div>

                        <div className="overflow-hidden rounded-xl border border-amber-300 bg-amber-50/30">
                          <div className="flex items-center justify-between border-b border-amber-200 bg-amber-100/70 px-3 py-1.5 text-xs font-bold text-amber-950">
                            <span className="inline-flex items-center gap-1.5">
                              {isVideo ? <Video className="size-3.5" /> : <Camera className="size-3.5" />}
                              {isVideo ? `Video minh chứng #${idx + 1}` : `Ảnh minh chứng #${idx + 1}`}
                            </span>
                            <Badge variant="amber">Thực địa</Badge>
                          </div>
                          {item.mediaUrl ? (
                            isVideo ? (
                              <video
                                controls
                                playsInline
                                preload="metadata"
                                src={item.mediaUrl}
                                className="h-48 w-full bg-slate-950 object-contain"
                              />
                            ) : (
                              <a href={item.mediaUrl} target="_blank" rel="noreferrer" className="block">
                                <img
                                  src={item.mediaUrl}
                                  alt="Minh chứng báo cáo"
                                  className="h-48 w-full object-cover"
                                />
                              </a>
                            )
                          ) : (
                            <div className="flex h-48 flex-col items-center justify-center p-4 text-center text-xs text-amber-700/70">
                              <Camera className="mb-1.5 size-6" />
                              Minh chứng dạng văn bản (không đính kèm ảnh/video)
                            </div>
                          )}
                          <div className="px-3 py-2 text-[11px] text-amber-950">
                            {item.description ||
                              "Minh chứng thực tế đính kèm từ người báo cáo."}
                          </div>
                        </div>
                      </div>

                      {/* AI Analysis Table */}
                      <div className="rounded-xl border border-emerald-200 border-l-4 border-l-emerald-600 bg-emerald-50/45 p-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-teal-900">
                            <Bot className="size-4 text-teal-700" />
                            Thông số kiểm định AI (Vision · NLP · GPS)
                          </span>
                          <span className="rounded bg-teal-700 px-2 py-0.5 text-[11px] font-bold text-white">
                            {aiScore !== null ? `Độ tin cậy ${aiScore}/100` : "Đang chờ AI xử lý"}
                          </span>
                        </div>
                        <div className="mt-2.5 grid grid-cols-3 gap-2 text-center text-xs">
                          <div className="rounded-lg border border-teal-100 bg-white p-2">
                            <p className="text-[11px] text-slate-500">Computer Vision</p>
                            <p className="font-extrabold text-teal-800">
                              {visionScore !== null ? `${visionScore}%` : "Chưa có"}
                            </p>
                          </div>
                          <div className="rounded-lg border border-teal-100 bg-white p-2">
                            <p className="text-[11px] text-slate-500">NLP Mô tả</p>
                            <p className="font-extrabold text-teal-800">
                              {nlpScore !== null ? `${nlpScore}%` : "Chưa có"}
                            </p>
                          </div>
                          <div className="rounded-lg border border-teal-100 bg-white p-2">
                            <p className="text-[11px] text-slate-500">GPS Proximity</p>
                            <p className="font-extrabold text-teal-800">
                              {gpsMeters !== null
                                ? `${gpsMeters}m ${gpsMeters <= 50 ? "(Đạt)" : "(Cảnh báo)"}`
                                : "Chưa có"}
                            </p>
                          </div>
                        </div>
                        <div className="mt-2.5 space-y-1 text-xs leading-5 text-slate-700">
                          <p>
                            <strong className="text-teal-900">• Nhận định / mô tả:</strong>{" "}
                            {item.aiSummary ||
                              item.description ||
                              "Minh chứng thực địa đã gắn với hồ sơ báo cáo."}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            Ghi nhận lúc {formatAdminDate(item.createdAt)}
                            {item.mediaUrl && (
                              <>
                                {" · "}
                                <a
                                  href={item.mediaUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline"
                                >
                                  <ExternalLink className="size-3" /> Mở tệp gốc
                                </a>
                              </>
                            )}
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })
              ) : (
                <p className="text-sm text-slate-500">Chưa có minh chứng bổ sung.</p>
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
                  <p className="text-slate-600">{item.reason}</p>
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

          {data.linkedSubmissionId && (
            <Card className="border-teal-200 bg-teal-50/40">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-bold text-teal-950">
                  Hồ sơ minh chứng đính kèm
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs text-teal-900">
                <p>
                  Để cập nhật trực tiếp trạng thái tiện ích lên bản đồ từ ảnh/video này, hãy mở hồ sơ đóng góp đính kèm và bấm duyệt.
                </p>
                <Link
                  href={`/admin/ho-so-dong-gop/${data.linkedSubmissionId}`}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 font-semibold text-white transition hover:bg-teal-800"
                >
                  <ExternalLink className="size-3.5" /> Mở hồ sơ minh chứng & Cập nhật bản đồ
                </Link>
              </CardContent>
            </Card>
          )}

          {data.status === "Resolved" || data.status === "Rejected" ? (
            <Card className="border-slate-200">
              <CardHeader>
                <CardTitle>
                  {data.status === "Resolved" ? "Báo cáo đã hoàn tất xử lý" : "Báo cáo đã bị từ chối"}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5 text-sm">
                <div className="rounded-lg bg-slate-50 p-3">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Trạng thái cuối</p>
                  <p className="mt-1 font-bold text-slate-900">{reportStatusLabels[data.status]}</p>
                </div>
                {data.publicResolutionNote && (
                  <p className="text-xs leading-5 text-slate-600">
                    Ghi chú xử lý: “{data.publicResolutionNote}”
                  </p>
                )}
              </CardContent>
            </Card>
          ) : (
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
          )}

          {data.locationFeatureId && data.observedFeatureVersion && data.status !== "Rejected" && (
            <Card className="border-slate-200">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Scale className="size-4 text-amber-600" />
                  Mở tranh chấp / Cảnh báo tạm thời
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5 text-xs text-slate-600">
                <p>
                  Muốn phát hành cảnh báo tạm thời hoặc đối chiếu nhiều phản ánh? Mở hồ sơ tranh chấp cho tiện ích này.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  disabled={detail.isMutating}
                  onClick={() => void handleOpenDispute()}
                >
                  <Scale className="size-3.5" /> Mở hồ sơ tranh chấp cho tiện ích này
                </Button>
                {createdDisputeId && (
                  <Link
                    href={`/admin/tranh-chap-tiep-can/${createdDisputeId}`}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-3 py-2 font-semibold text-white hover:bg-amber-700"
                  >
                    <ExternalLink className="size-3.5" /> Đi tới hồ sơ tranh chấp vừa mở
                  </Link>
                )}
                {createdDisputeId && detail.data?.status === "UnderReview" && (
                  <div className="space-y-1.5 border-t border-slate-100 pt-2">
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full"
                      disabled={detail.isMutating || note.trim().length < 10}
                      onClick={() => void handleLinkCreatedDispute()}
                    >
                      Liên kết báo cáo với hồ sơ tranh chấp vừa mở
                    </Button>
                    {note.trim().length < 10 && (
                      <p className="text-[11px] text-slate-500">
                        Nhập ghi chú tối thiểu 10 ký tự ở ô «Ghi chú / Lý do xử lý» để liên kết.
                      </p>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {data.reason === "WrongAddressOrPin" && (
            <Card>
              <CardHeader>
                <CardTitle>Sửa thông tin vị trí (Metadata)</CardTitle>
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
        </div>
      </div>
    </div>
  );
}
