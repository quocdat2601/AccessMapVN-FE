"use client";

import Link from "next/link";
import { CheckCircle2, ExternalLink, Eye, EyeOff, FileCheck2 } from "lucide-react";
import {
  disputeDecisionLabels,
  disputeStatusLabels,
  featureLabels,
  formatAdminDate,
  publishedStatusLabels,
  reportStatusLabels,
  type DisputeDetail,
} from "@/entities/community-moderation";
import { reportMediaOptions } from "@/entities/community-moderation/lib/dispute-evidence";
import type { PublicLocationMediaItem } from "@/features/community-moderation/model/use-public-location-media";
import { Badge } from "@/shared/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/ui/card";
import type { LightboxMedia } from "./media-lightbox";

const VERDICT_BADGE: Record<string, { label: string; variant: "teal" | "red" | "amber" }> = {
  ConfirmedValid: { label: "Hợp lệ", variant: "teal" },
  ConfirmedInvalid: { label: "Không hợp lệ", variant: "red" },
  Duplicate: { label: "Trùng lặp", variant: "amber" },
};

const FINDING_LABELS: Record<string, string> = {
  IncorrectAtObservation: "Sai từ thời điểm khảo sát",
  ChangedSinceObservation: "Thực tế mới thay đổi",
  Other: "Lý do khác",
};

interface ResolvedMediaEntry {
  mediaId: string;
  url?: string;
  isVideo: boolean;
  label: string;
}

export function DisputeResolvedSummary({
  data,
  publicMedia,
  onPreviewMedia,
}: {
  data: DisputeDetail;
  publicMedia: PublicLocationMediaItem[];
  onPreviewMedia: (media: LightboxMedia) => void;
}) {
  const reports = data.relatedReports ?? [];
  const latestDecision =
    data.decisions.length > 0
      ? [...data.decisions].sort(
          (a, b) => new Date(b.decidedAt).getTime() - new Date(a.decidedAt).getTime(),
        )[0]
      : undefined;

  const prevStatus =
    reports.find((r) => r.previousFeatureStatus)?.previousFeatureStatus ?? data.baselineStatus;
  const currentStatus =
    reports.find((r) => r.newFeatureStatus)?.newFeatureStatus ?? data.publishedStatus;

  const publishedIds = Array.from(
    new Set(reports.flatMap((r) => r.publishedMediaIds ?? [])),
  );
  const hiddenIds = Array.from(
    new Set(reports.flatMap((r) => r.hiddenMediaIds ?? [])),
  );

  const mediaById = new Map<string, ResolvedMediaEntry>();
  for (const m of data.baselineMedia ?? []) {
    if (m.mediaId) {
      mediaById.set(m.mediaId, {
        mediaId: m.mediaId,
        url: m.url,
        isVideo: m.mediaType === "Video",
        label: "Ảnh gốc",
      });
    }
  }
  for (const m of data.submissionMedia ?? []) {
    if (m.mediaId && !mediaById.has(m.mediaId)) {
      mediaById.set(m.mediaId, {
        mediaId: m.mediaId,
        url: m.url,
        isVideo: m.mediaType === "Video",
        label: "Ảnh hồ sơ gốc",
      });
    }
  }
  for (const m of publicMedia) {
    const existing = mediaById.get(m.mediaId);
    mediaById.set(m.mediaId, {
      mediaId: m.mediaId,
      url: m.url || existing?.url,
      isVideo: m.isVideo,
      label: m.label || existing?.label || "Ảnh công bố",
    });
  }
  for (const report of reports) {
    const author = report.reporterDisplayName || "Người báo cáo";
    for (const opt of reportMediaOptions(report)) {
      const existing = mediaById.get(opt.mediaId);
      mediaById.set(opt.mediaId, {
        mediaId: opt.mediaId,
        url: opt.url || existing?.url,
        isVideo: opt.isVideo,
        label: `${author} · ${opt.label}`,
      });
    }
  }

  const publishedMedia = publishedIds.map(
    (id, index) =>
      mediaById.get(id) ?? { mediaId: id, isVideo: false, label: `Ảnh minh chứng #${index + 1}` },
  );
  const hiddenMedia = hiddenIds.map(
    (id, index) =>
      mediaById.get(id) ?? { mediaId: id, isVideo: false, label: `Ảnh gốc đã ẩn #${index + 1}` },
  );

  return (
    <Card className="border-teal-200 bg-teal-50/35 xl:max-h-[calc(100vh-6rem)] xl:overflow-y-auto">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <CheckCircle2 className="size-5 shrink-0 text-teal-700" />
          Xử lý mâu thuẫn đã hoàn tất
        </CardTitle>
      </CardHeader>

      <CardContent className="space-y-4 text-sm">
        {/* 1. Quyết định cuối */}
        <section className="space-y-2 rounded-xl border border-teal-200/80 bg-white p-3">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
            Quyết định cuối
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="teal">
              {disputeStatusLabels[data.status] ?? data.status}
            </Badge>
            {latestDecision && (
              <Badge variant="neutral">
                {disputeDecisionLabels[latestDecision.decisionType] ?? latestDecision.decisionType}
              </Badge>
            )}
          </div>
          {latestDecision && (
            <p className="text-xs text-slate-500">
              {latestDecision.moderatorDisplayName
                ? `${latestDecision.moderatorDisplayName} · `
                : ""}
              Xử lý lúc {formatAdminDate(latestDecision.decidedAt)}
            </p>
          )}
          {(latestDecision?.reason || data.baselineReason) && (
            <p className="rounded-lg bg-slate-50 px-2.5 py-2 text-xs leading-5 text-slate-700">
              <strong className="font-semibold text-slate-800">Lý do chốt:</strong>{" "}
              {latestDecision?.reason || data.baselineReason}
            </p>
          )}
        </section>

        {/* 2. Tiện ích sau xử lý */}
        <section className="space-y-1.5 rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
            Tiện ích sau xử lý
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-slate-800">
              {featureLabels[data.featureType] ?? data.featureType}
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {prevStatus && currentStatus && prevStatus !== currentStatus ? (
                <>
                  <Badge variant="neutral">
                    {publishedStatusLabels[prevStatus as keyof typeof publishedStatusLabels] ??
                      prevStatus}
                  </Badge>
                  <span className="text-slate-400">→</span>
                  <Badge variant="teal">
                    {publishedStatusLabels[currentStatus as keyof typeof publishedStatusLabels] ??
                      currentStatus}
                  </Badge>
                </>
              ) : currentStatus ? (
                <Badge variant="teal">
                  {publishedStatusLabels[currentStatus as keyof typeof publishedStatusLabels] ??
                    currentStatus}
                </Badge>
              ) : null}
            </div>
          </div>
        </section>

        {/* 3. Cập nhật ảnh trên bản đồ */}
        <section className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3 text-xs">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
            Cập nhật ảnh trên bản đồ
          </p>

          {publishedMedia.length > 0 && (
            <div className="space-y-1.5">
              <p className="flex items-center gap-1 font-semibold text-teal-800">
                <Eye className="size-3.5" />
                Đã công bố {publishedMedia.length} ảnh minh chứng lên bản đồ:
              </p>
              <div className="grid grid-cols-2 gap-2">
                {publishedMedia.map((m) => (
                  <button
                    key={m.mediaId}
                    type="button"
                    disabled={!m.url}
                    onClick={() =>
                      m.url &&
                      onPreviewMedia({
                        url: m.url,
                        title: `Đã công bố · ${m.label}`,
                        isVideo: m.isVideo,
                      })
                    }
                    className="overflow-hidden rounded-lg border border-teal-200 bg-teal-50/40 text-left disabled:cursor-default"
                  >
                    {m.url ? (
                      m.isVideo ? (
                        <video src={m.url} className="h-20 w-full bg-black object-cover" />
                      ) : (
                        <img src={m.url} alt={m.label} className="h-20 w-full object-cover" />
                      )
                    ) : (
                      <div className="grid h-20 place-items-center bg-slate-100 px-2 text-center text-[10px] text-slate-500">
                        {m.label}
                      </div>
                    )}
                    <p className="truncate px-1.5 py-1 text-[10px] font-medium text-teal-900">
                      {m.label}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {hiddenMedia.length > 0 && (
            <div className="space-y-1.5">
              <p className="flex items-center gap-1 font-semibold text-rose-700">
                <EyeOff className="size-3.5" />
                Đã ẩn {hiddenMedia.length} ảnh gốc khỏi bản đồ:
              </p>
              <div className="grid grid-cols-2 gap-2">
                {hiddenMedia.map((m) => (
                  <button
                    key={m.mediaId}
                    type="button"
                    disabled={!m.url}
                    onClick={() =>
                      m.url &&
                      onPreviewMedia({
                        url: m.url,
                        title: `Đã ẩn · ${m.label}`,
                        isVideo: m.isVideo,
                      })
                    }
                    className="overflow-hidden rounded-lg border border-rose-200 bg-rose-50/40 text-left opacity-70 transition hover:opacity-100 disabled:cursor-default"
                  >
                    {m.url ? (
                      <img src={m.url} alt={m.label} className="h-20 w-full object-cover grayscale" />
                    ) : (
                      <div className="grid h-20 place-items-center bg-slate-100 px-2 text-center text-[10px] text-slate-500">
                        {m.label}
                      </div>
                    )}
                    <p className="truncate px-1.5 py-1 text-[10px] font-medium text-rose-900">
                      {m.label}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {publishedMedia.length === 0 && hiddenMedia.length === 0 && (
            <p className="text-slate-600">Giữ nguyên danh sách ảnh gốc trên bản đồ.</p>
          )}

          <div className="space-y-1.5 border-t border-slate-100 pt-2">
            <p className="font-semibold text-slate-700">
              Ảnh đang hiển thị trên bản đồ hiện tại ({publicMedia.length}):
            </p>
            {publicMedia.length === 0 ? (
              <p className="text-[11px] text-slate-500">
                Hiện không có ảnh công khai cho tiện ích này.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {publicMedia.map((m) => (
                  <button
                    key={m.mediaId}
                    type="button"
                    onClick={() =>
                      onPreviewMedia({
                        url: m.url,
                        title: `Đang công bố · ${m.label}`,
                        isVideo: m.isVideo,
                      })
                    }
                    className="h-12 w-16 overflow-hidden rounded-md border border-slate-200 bg-slate-100 transition hover:border-teal-500"
                    title={m.label}
                  >
                    {m.isVideo ? (
                      <video src={m.url} className="h-full w-full bg-black object-cover" />
                    ) : (
                      <img src={m.url} alt={m.label} className="h-full w-full object-cover" />
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* 4. Quyết định từng báo cáo */}
        {reports.length > 0 && (
          <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
            <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
              <FileCheck2 className="size-3.5 text-teal-700" />
              Quyết định từng báo cáo ({reports.length})
            </p>

            <div className="space-y-2">
              {reports.map((report) => {
                const outcomeEntry = [...(report.history ?? [])]
                  .reverse()
                  .find(
                    (h) =>
                      Boolean(h.verificationOutcome) ||
                      h.toStatus === "Resolved" ||
                      h.toStatus === "Rejected",
                  );
                const verdict = outcomeEntry?.verificationOutcome
                  ? VERDICT_BADGE[outcomeEntry.verificationOutcome]
                  : undefined;
                const findingLabel = outcomeEntry?.findingType
                  ? (FINDING_LABELS[outcomeEntry.findingType] ?? outcomeEntry.findingType)
                  : undefined;

                return (
                  <div
                    key={report.id}
                    className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="font-bold text-slate-800">
                        {report.reporterDisplayName || "Người báo cáo"}
                      </span>
                      <div className="flex flex-wrap items-center gap-1">
                        <Badge variant="neutral">
                          {reportStatusLabels[report.status] ?? report.status}
                        </Badge>
                        {verdict && <Badge variant={verdict.variant}>{verdict.label}</Badge>}
                      </div>
                    </div>
                    {findingLabel && (
                      <p className="text-[11px] font-medium text-slate-600">
                        Phân loại: <span className="text-slate-800">{findingLabel}</span>
                      </p>
                    )}
                    {outcomeEntry?.reason && (
                      <p className="rounded border border-slate-200/80 bg-white px-2 py-1 text-[11px] text-slate-700">
                        “{outcomeEntry.reason}”
                      </p>
                    )}
                    <Link
                      href={`/admin/bao-cao-sai-lech/${report.id}`}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:underline"
                    >
                      <ExternalLink className="size-3" /> Xem chi tiết báo cáo
                    </Link>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </CardContent>
    </Card>
  );
}
