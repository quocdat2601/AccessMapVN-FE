"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Camera, Clock3, ExternalLink, Maximize2, MessageSquare, Scale, Video } from "lucide-react";
import {
  disputeDecisionLabels,
  formatAdminDate,
  publishedStatusLabels,
  reportReasonLabels,
  reportStatusLabels,
  type DisputeDetail,
  type DisputeRelatedReport,
  type DisputeVoteSummary,
} from "@/entities/community-moderation";
import { reportMediaOptions } from "@/entities/community-moderation/lib/dispute-evidence";
import { advisoryStatusLabels, displayLabel, disputeReasonLabels } from "@/entities/community-moderation/lib/presentation";
import type { PublicLocationMediaItem } from "@/features/community-moderation/model/use-public-location-media";
import { Badge } from "@/shared/ui/badge";
import { Card, CardContent } from "@/shared/ui/card";
import type { LightboxMedia } from "./media-lightbox";

type TabKey = "overview" | "history";

const VERDICT_BADGE: Record<string, { label: string; variant: "teal" | "red" | "amber" }> = {
  ConfirmedValid: { label: "Hợp lệ", variant: "teal" },
  ConfirmedInvalid: { label: "Không hợp lệ", variant: "red" },
  Duplicate: { label: "Trùng lặp", variant: "amber" },
};

interface ReporterComparisonCard {
  key: string;
  author: string;
  createdAt: string;
  report?: DisputeRelatedReport;
  vote?: DisputeVoteSummary;
  media: Array<{ key: string; url?: string; isVideo: boolean; label: string }>;
}

function buildComparisonCards(
  reports: DisputeRelatedReport[],
  votes: DisputeVoteSummary[],
): { cards: ReporterComparisonCard[]; standaloneVotes: DisputeVoteSummary[] } {
  const usedVoteIds = new Set<string>();
  const cards: ReporterComparisonCard[] = [];

  for (const report of reports) {
    const reportSubId = report.linkedSubmissionId;
    const reportOpts = reportMediaOptions(report);
    const reportMediaIds = new Set(reportOpts.map((m) => m.mediaId));

    const matchingVote = votes.find((v) => {
      if (usedVoteIds.has(v.id)) return false;
      if (reportSubId && v.evidenceSubmissionId && v.evidenceSubmissionId === reportSubId) return true;
      if (reportMediaIds.size > 0 && (v.evidenceMediaIds ?? []).some((mid) => reportMediaIds.has(mid))) {
        return true;
      }
      if (
        report.reporterDisplayName &&
        v.voterDisplayName &&
        report.reporterDisplayName === v.voterDisplayName &&
        Math.abs(new Date(report.createdAt).getTime() - new Date(v.createdAt).getTime()) < 120_000
      ) {
        return true;
      }
      return false;
    });
    if (matchingVote) usedVoteIds.add(matchingVote.id);

    const media = reportOpts.map((m) => ({
      key: m.mediaId,
      url: m.url,
      isVideo: m.isVideo,
      label: m.label,
    }));

    if (matchingVote) {
      const voteIds = matchingVote.evidenceMediaIds ?? [];
      const voteUrls = matchingVote.evidenceMediaUrls ?? [];
      voteIds.forEach((mid, idx) => {
        if (media.some((item) => item.key === mid)) return;
        const url = voteUrls[idx];
        const isVideo = Boolean(
          matchingVote.evidenceMediaTypes?.[idx] === "Video" ||
            (url && /\.(mp4|mov|webm|m4v)(\?|$)/i.test(url)),
        );
        media.push({
          key: mid,
          url: url || undefined,
          isVideo,
          label: isVideo ? `Video #${media.length + 1}` : `Ảnh minh chứng #${media.length + 1}`,
        });
      });
    }

    cards.push({
      key: `report-${report.id}`,
      author: report.reporterDisplayName || matchingVote?.voterDisplayName || "Người báo cáo",
      createdAt: report.createdAt,
      report,
      vote: matchingVote,
      media,
    });
  }

  const standaloneVotes = votes.filter((v) => !usedVoteIds.has(v.id));
  return { cards, standaloneVotes };
}

export function DisputeCaseTabs({
  data,
  publicMedia,
  publicMediaLoading,
  verdictsByReportId,
  onPreviewMedia,
}: {
  data: DisputeDetail;
  publicMedia: PublicLocationMediaItem[];
  publicMediaLoading: boolean;
  verdictsByReportId: Record<string, string>;
  onPreviewMedia: (media: LightboxMedia) => void;
}) {
  const [activeTab, setActiveTab] = useState<TabKey>("overview");
  const reports = data.relatedReports ?? [];

  const { cards, standaloneVotes } = useMemo(
    () => buildComparisonCards(reports, data.votes),
    [reports, data.votes],
  );

  const tabs: Array<{ key: TabKey; label: string; count: number; icon: typeof Camera }> = [
    { key: "overview", label: "Đối chiếu bằng chứng", count: cards.length, icon: Scale },
    { key: "history", label: "Lịch sử xử lý", count: data.decisions.length, icon: Clock3 },
  ];

  return (
    <div className="space-y-3">
      {data.advisory && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-sm text-amber-950">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="text-xs font-bold uppercase tracking-wide text-amber-800">
              Cảnh báo tiếp cận tạm thời · {displayLabel(advisoryStatusLabels, data.advisory.status)}
            </strong>
            <span className="text-xs text-amber-800">
              {formatAdminDate(data.advisory.startsAt)} → {formatAdminDate(data.advisory.endsAt)}
            </span>
          </div>
          <p className="mt-1 text-sm">{data.advisory.reason}</p>
        </div>
      )}

      <Card className="overflow-hidden">
        <div className="flex flex-wrap gap-1 border-b border-slate-200 bg-slate-50/80 px-3 pt-2.5">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-bold transition ${
                  active
                    ? "rounded-t-lg border-teal-700 bg-white text-teal-800"
                    : "border-transparent text-slate-600 hover:text-slate-900"
                }`}
              >
                <Icon className="size-3.5" />
                <span>{tab.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                    active ? "bg-teal-100 text-teal-800" : "bg-slate-200 text-slate-700"
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <CardContent className="p-4">
          {activeTab === "overview" && (
            <div className="space-y-5">
              <section className="space-y-2.5">
                <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                  <Camera className="size-4 text-teal-700" /> Minh chứng của phiên bản bị tranh chấp
                </h2>
                {data.baselineMedia == null ? (
                  <div className="space-y-2">
                    <p className="text-xs text-slate-500">Chưa xác minh được danh sách minh chứng gốc riêng cho hạng mục này.</p>
                    {data.submissionMedia && data.submissionMedia.length > 0 && (
                      <details className="rounded-xl border border-amber-200 bg-amber-50/50 p-3">
                        <summary className="cursor-pointer text-xs font-semibold text-amber-900">
                          Ảnh từ hồ sơ gốc đa hạng mục (chưa gắn riêng cho hạng mục này) ({data.submissionMedia.length})
                        </summary>
                        <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                          {data.submissionMedia.map((media, index) => (
                            <div key={media.mediaId} className="overflow-hidden rounded-xl border border-amber-200 bg-white">
                              {media.url ? media.mediaType === "Video" ? (
                                <video controls playsInline preload="metadata" src={media.url} className="h-48 w-full bg-black object-contain" />
                              ) : (
                                <button type="button" className="block w-full" onClick={() => onPreviewMedia({ url: media.url!, title: `Ảnh hồ sơ gốc đa hạng mục ${index + 1}`, isVideo: false })}>
                                  <img src={media.url} alt={`Ảnh hồ sơ gốc đa hạng mục ${index + 1}`} className="h-48 w-full object-contain" />
                                </button>
                              ) : <p className="p-3 text-xs text-slate-500">Ảnh hồ sơ gốc {index + 1} hiện không thể truy cập.</p>}
                            </div>
                          ))}
                        </div>
                      </details>
                    )}
                  </div>
                ) : data.baselineMedia.length === 0 ? (
                  <p className="text-xs text-slate-500">Phiên bản gốc không có minh chứng hiển thị.</p>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {data.baselineMedia.map((media, index) => (
                      <div key={media.mediaId} className="overflow-hidden rounded-xl border border-slate-200">
                        {media.url ? media.mediaType === "Video" ? (
                          <video controls playsInline preload="metadata" src={media.url} className="h-48 w-full bg-black object-contain" />
                        ) : (
                          <button type="button" className="block w-full" onClick={() => onPreviewMedia({ url: media.url!, title: `Minh chứng gốc ${index + 1}`, isVideo: false })}>
                            <img src={media.url} alt={`Minh chứng gốc ${index + 1}`} className="h-48 w-full object-contain" />
                          </button>
                        ) : <p className="p-3 text-xs text-slate-500">Minh chứng gốc {index + 1} hiện không thể truy cập.</p>}
                      </div>
                    ))}
                  </div>
                )}
              </section>
              <section className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                    <Camera className="size-4 text-teal-700" />
                    Minh chứng hiện đang công bố ({publicMedia.length})
                  </h2>
                  <span className="text-[11px] text-slate-500">
                    Dữ liệu hiển thị hiện tại, gồm các thay đổi sau xử lý
                  </span>
                </div>

                {publicMediaLoading ? (
                  <p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-4 text-center text-xs text-slate-500">
                    Đang tải ảnh đang công bố...
                  </p>
                ) : publicMedia.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3 py-4 text-center text-xs text-slate-500">
                    Hiện chưa có ảnh nào đang công bố trên bản đồ cho tiện ích này.
                  </p>
                ) : (
                  <div
                    className={`grid gap-3 ${
                      publicMedia.length === 1
                        ? "mx-auto w-full max-w-2xl grid-cols-1"
                        : publicMedia.length === 2
                          ? "grid-cols-1 sm:grid-cols-2"
                          : "grid-cols-2 sm:grid-cols-3"
                    }`}
                  >
                    {publicMedia.map((item) => (
                      <div
                        key={item.mediaId}
                        className="group overflow-hidden rounded-xl border border-teal-200 bg-teal-50/20 shadow-xs"
                      >
                        <div
                          className={`relative w-full bg-slate-100 ${
                            publicMedia.length === 1 ? "h-72" : "h-56"
                          }`}
                        >
                          {item.isVideo ? (
                            <video
                              controls
                              playsInline
                              preload="metadata"
                              src={item.url}
                              className="h-full w-full bg-black object-contain"
                            />
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                onPreviewMedia({
                                  url: item.url,
                                  title: `Ảnh đang công bố · ${item.label}`,
                                  isVideo: false,
                                })
                              }
                              className="relative h-full w-full focus:outline-none"
                              title="Bấm để phóng to"
                            >
                              <img
                                src={item.url}
                                alt={item.label}
                                className="h-full w-full object-cover transition group-hover:scale-[1.02]"
                              />
                              <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-md bg-slate-950/75 px-2 py-1 text-[10px] font-semibold text-white">
                                <Maximize2 className="size-3" /> Phóng to
                              </span>
                            </button>
                          )}
                        </div>
                        <div className="flex items-center justify-between px-2.5 py-1.5 text-[11px] font-semibold text-teal-900">
                          <span className="truncate">{item.label}</span>
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex shrink-0 items-center gap-1 text-teal-700 hover:underline"
                          >
                            <ExternalLink className="size-3" /> Gốc
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Khối 2: Chia đôi 2 cột song song — Mỗi cột là 1 bài báo cáo hoàn chỉnh (Ảnh + Nội dung + Đề xuất) */}
              <section className="space-y-2.5 border-t border-slate-100 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                    <Scale className="size-4 text-teal-700" />
                    Chi tiết báo cáo đối chiếu ({cards.length})
                  </h2>
                  <span className="text-[11px] text-slate-500">
                    Mỗi thẻ gồm ảnh minh chứng và nội dung báo cáo của từng người
                  </span>
                </div>

                {cards.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-200 py-5 text-center text-sm text-slate-500">
                    Chưa có báo cáo liên kết.
                  </p>
                ) : (
                  <div
                    className={`grid gap-3.5 ${
                      cards.length === 1 ? "grid-cols-1" : "grid-cols-1 md:grid-cols-2"
                    }`}
                  >
                    {cards.map((card) => {
                      const { report, vote } = card;
                      const verdictKey = report ? verdictsByReportId[report.id] : undefined;
                      const verdictBadge = verdictKey ? VERDICT_BADGE[verdictKey] : undefined;

                      return (
                        <article
                          key={card.key}
                          id={report ? `feedback-report-${report.id}` : undefined}
                          className={`flex flex-col overflow-hidden rounded-xl border bg-white shadow-xs transition ${
                            verdictKey === "ConfirmedValid"
                              ? "border-teal-400 ring-1 ring-teal-400/40"
                              : verdictKey === "ConfirmedInvalid"
                                ? "border-rose-300"
                                : "border-slate-200"
                          }`}
                        >
                          {/* Header của thẻ báo cáo — giữ chiều cao đồng đều để ảnh 2 bên thẳng hàng */}
                          <div className="flex items-start justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-3.5 py-2.5">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <strong className="truncate text-sm text-slate-950">{card.author}</strong>
                                <span className="shrink-0 text-[11px] text-slate-500">
                                  {formatAdminDate(card.createdAt)}
                                </span>
                              </div>
                              {report && (
                                <p className="mt-0.5 truncate text-[11px] font-medium text-slate-600">
                                  {reportReasonLabels[report.reason] ?? report.reason}
                                </p>
                              )}
                            </div>

                            <div className="shrink-0">
                              {verdictBadge ? (
                                <Badge variant={verdictBadge.variant}>{verdictBadge.label}</Badge>
                              ) : report ? (
                                <Badge variant="neutral">
                                  {reportStatusLabels[report.status] ?? report.status}
                                </Badge>
                              ) : null}
                            </div>
                          </div>

                          {/* Hình ảnh minh chứng của chính người báo cáo này */}
                          {card.media.length > 0 ? (
                            <div
                              className={`grid gap-1 bg-slate-100 ${
                                card.media.length === 1 ? "grid-cols-1" : "grid-cols-2"
                              }`}
                            >
                              {card.media.map((m, idx) => (
                                <div key={`${m.key}-${idx}`} className="group relative h-56 w-full bg-slate-100">
                                  {m.url ? (
                                    m.isVideo ? (
                                      <video
                                        controls
                                        playsInline
                                        preload="metadata"
                                        src={m.url}
                                        className="h-full w-full bg-black object-contain"
                                      />
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onPreviewMedia({
                                            url: m.url!,
                                            title: `${card.author} · ${m.label}`,
                                            isVideo: false,
                                          })
                                        }
                                        className="relative h-full w-full focus:outline-none"
                                        title="Bấm để phóng to"
                                      >
                                        <img
                                          src={m.url}
                                          alt={`${card.author} - ${m.label}`}
                                          className="h-full w-full object-cover transition group-hover:scale-[1.02]"
                                        />
                                        <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-md bg-slate-950/75 px-2 py-1 text-[10px] font-semibold text-white">
                                          <Maximize2 className="size-3" /> Phóng to
                                        </span>
                                      </button>
                                    )
                                  ) : (
                                    <div className="flex h-full items-center justify-center gap-1 text-xs text-red-700">
                                      <Video className="size-3.5" /> Không tải được tệp
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="flex h-24 items-center justify-center bg-slate-50 text-xs text-slate-400">
                              Báo cáo không kèm ảnh minh chứng
                            </div>
                          )}

                          {/* Nội dung báo cáo & Đề xuất */}
                          <div className="flex flex-1 flex-col justify-between gap-2.5 p-3.5 text-sm">
                            <div className="space-y-2">
                              {vote?.proposedStatus && (
                                <div className="inline-flex items-center gap-1 rounded-md bg-teal-50 px-2 py-1 text-xs font-semibold text-teal-800">
                                  Đề xuất: {publishedStatusLabels[vote.proposedStatus] ?? vote.proposedStatus}
                                </div>
                              )}
                              {(report?.description || vote?.comment) && (
                                <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-800">
                                  {report?.description || vote?.comment}
                                </p>
                              )}
                            </div>

                            {report && (
                              <div className="flex items-center justify-between border-t border-slate-100 pt-2 text-xs">
                                <span className="text-slate-400">#{report.id.slice(0, 8)}</span>
                                <Link
                                  href={`/admin/bao-cao-sai-lech/${report.id}`}
                                  className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline"
                                >
                                  <ExternalLink className="size-3" /> Xem báo cáo gốc
                                </Link>
                              </div>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Khối 3 (chỉ hiện nếu có bình chọn độc lập không trùng với các báo cáo ở trên) */}
              {standaloneVotes.length > 0 && (
                <section className="space-y-2 border-t border-slate-100 pt-4">
                  <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-700">
                    <MessageSquare className="size-3.5 text-teal-700" />
                    Bình chọn cộng đồng bổ sung ({standaloneVotes.length})
                  </h3>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {standaloneVotes.map((vote) => (
                      <div
                        key={vote.id}
                        className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <strong className="text-slate-900">
                            {vote.voterDisplayName || "Thành viên cộng đồng"}
                          </strong>
                          <span className="text-slate-500">{formatAdminDate(vote.createdAt)}</span>
                        </div>
                        <p className="mt-1 text-slate-600">
                          {vote.voteType === "Changed"
                            ? "Hiện trạng đã thay đổi"
                            : "Trạng thái vẫn chính xác"}
                          {vote.proposedStatus
                            ? ` · Đề xuất: ${publishedStatusLabels[vote.proposedStatus] ?? vote.proposedStatus}`
                            : ""}
                        </p>
                        {vote.comment && <p className="mt-1.5 text-slate-800">{vote.comment}</p>}
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}

          {activeTab === "history" && (
            <div className="space-y-2.5">
              {data.decisions.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">Chưa có quyết định xử lý.</p>
              ) : (
                data.decisions.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-sm"
                  >
                    <div className="flex flex-wrap justify-between gap-2">
                      <strong>
                        {disputeDecisionLabels[item.decisionType] ??
                          displayLabel(disputeReasonLabels, item.decisionType)}
                      </strong>
                      <span className="text-xs text-slate-500">{formatAdminDate(item.decidedAt)}</span>
                    </div>
                    <p className="mt-1 text-slate-700">{item.reason}</p>
                    {item.moderatorDisplayName && (
                      <p className="mt-1 text-xs font-medium text-teal-700">
                        Người ra quyết định: {item.moderatorDisplayName}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
