import type { DisputeRelatedReport, DisputeVoteSummary } from "../model/types";

export interface EvidenceSource {
  type: "report" | "vote";
  id: string;
  author: string;
}

export interface GroupedDisputeMedia {
  key: string;
  mediaId?: string;
  url?: string;
  isVideo: boolean;
  sources: EvidenceSource[];
}

export interface ReportMediaOption {
  mediaId: string;
  url?: string;
  isVideo: boolean;
  label: string;
}

export function reportMediaOptions(report: DisputeRelatedReport): ReportMediaOption[] {
  const seen = new Set<string>();
  const list: ReportMediaOption[] = [];
  report.evidence.forEach((evidence) => {
    const ids = evidence.mediaIds ?? [];
    const urls = evidence.mediaUrls ?? [];
    for (let index = 0; index < ids.length; index++) {
      const mediaId = ids[index];
      if (!mediaId || seen.has(mediaId)) continue;
      seen.add(mediaId);
      const url = urls[index];
      const isVideo = Boolean(
        evidence.mediaContentTypes?.[index]?.startsWith("video/") || isVideoUrl(url),
      );
      list.push({
        mediaId,
        url: url || undefined,
        isVideo,
        label: isVideo ? `Video #${list.length + 1}` : `Ảnh minh chứng #${list.length + 1}`,
      });
    }
  });
  return list;
}

export function groupDisputeMedia(
  reports: DisputeRelatedReport[],
  votes: DisputeVoteSummary[],
): GroupedDisputeMedia[] {
  const grouped = new Map<string, GroupedDisputeMedia>();

  function add(
    source: EvidenceSource,
    mediaId: string | undefined,
    url: string | undefined,
    isVideo: boolean,
    fallbackKey: string,
  ) {
    const key = mediaId ? `media:${mediaId}` : fallbackKey;
    const existing = grouped.get(key);
    if (existing) {
      if (!existing.url && url) existing.url = url;
      if (isVideo) existing.isVideo = true;
      if (!existing.sources.some((item) => item.type === source.type && item.id === source.id)) {
        existing.sources.push(source);
      }
    } else {
      grouped.set(key, { key, mediaId, url: url || undefined, isVideo, sources: [source] });
    }
  }

  reports.forEach((report) => {
    const source: EvidenceSource = { type: "report", id: report.id, author: report.reporterDisplayName || "Người báo cáo" };
    report.evidence.forEach((evidence, evidenceIndex) => {
      const ids = evidence.mediaIds ?? [];
      const urls = evidence.mediaUrls ?? [];
      for (let index = 0; index < Math.max(ids.length, urls.length); index++) {
        const url = urls[index];
        add(source, ids[index], url,
          evidence.mediaContentTypes?.[index]?.startsWith("video/") || isVideoUrl(url),
          `report:${report.id}:${evidenceIndex}:${index}`);
      }
    });
  });

  votes.forEach((vote) => {
    const source: EvidenceSource = { type: "vote", id: vote.id, author: vote.voterDisplayName || "Thành viên cộng đồng" };
    const ids = vote.evidenceMediaIds ?? [];
    const urls = vote.evidenceMediaUrls ?? [];
    for (let index = 0; index < Math.max(ids.length, urls.length); index++) {
      const url = urls[index];
      add(source, ids[index], url,
        vote.evidenceMediaTypes?.[index] === "Video" || isVideoUrl(url),
        `vote:${vote.id}:${index}`);
    }
  });

  return Array.from(grouped.values());
}

function isVideoUrl(url?: string): boolean {
  return Boolean(url && /\.(mp4|mov|webm|m4v)(\?|$)/i.test(url));
}
