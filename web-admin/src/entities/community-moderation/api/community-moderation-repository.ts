"use client";

import type { CaseResolution } from "./wf04";
import { apiRequest, type ApiResponse } from "@/shared/api/api-client";
import { resolveAdminMediaUrlMap } from "@/shared/api/admin-media-url-resolver";
import type {
  AdminQueueQuery,
  AdminQueueResponse,
  AdminReportedCommentItem,
  AdminUserActivity360,
  AdminUserModerationCase,
  CommentModerationInput,
  CommentModerationPolicy,
  CommunityCommentQueueItem,
  DisputeDecisionInput,
  DisputeDetail,
  DisputeQueueItem,
  DisputeReportCandidate,
  MetadataCorrectionInput,
  ReportDetail,
  ReportQueueItem,
  ReportTransitionInput,
  ReputationPolicyConfig,
} from "../model/types";

function queryString(query: AdminQueueQuery & { onlyFlagged?: boolean } = {}) {
  const params = new URLSearchParams();
  if (query.search) params.set("search", query.search);
  if (query.status && query.status !== "All") params.set("status", query.status);
  if (query.page) params.set("page", String(query.page));
  if (query.pageSize) params.set("pageSize", String(query.pageSize));
  if (query.onlyFlagged) params.set("onlyFlagged", "true");
  const value = params.toString();
  return value ? `?${value}` : "";
}

function normalizeQueue<T>(payload: AdminQueueResponse<T> | T[], query: AdminQueueQuery) {
  if (Array.isArray(payload)) {
    return {
      items: payload,
      total: payload.length,
      page: query.page ?? 1,
      pageSize: query.pageSize ?? Math.max(payload.length, 1),
      totalPages: 1,
    } satisfies AdminQueueResponse<T>;
  }

  const pageSize = payload.pageSize || query.pageSize || 20;
  return {
    ...payload,
    items: payload.items ?? [],
    total: payload.total ?? payload.items?.length ?? 0,
    page: payload.page || query.page || 1,
    pageSize,
    totalPages:
      payload.totalPages ||
      Math.max(1, Math.ceil((payload.total ?? payload.items?.length ?? 0) / pageSize)),
  };
}

function isRouteUnavailable(err: unknown): boolean {
  if (!err || typeof err !== "object" || !("status" in err)) return false;
  const status = (err as { status: number }).status;
  return status === 404 || status === 405;
}

function normalizeReportSummary(raw: unknown): ReportQueueItem {
  if (raw && typeof raw === "object" && "report" in raw && raw.report && typeof raw.report === "object") {
    const rec = raw as Record<string, unknown>;
    const r = raw.report as Record<string, unknown>;
    return {
      id: String(r.reportId ?? ""),
      locationId: String(r.locationId ?? ""),
      locationName: r.locationName ? String(r.locationName) : undefined,
      featureType: r.featureType as ReportQueueItem["featureType"],
      observedFeatureVersion:
        typeof rec.observedFeatureVersion === "number" ? rec.observedFeatureVersion : undefined,
      reason: (rec.reason as ReportQueueItem["reason"]) ?? "Other",
      description: String(rec.description ?? ""),
      status: (r.status as ReportQueueItem["status"]) ?? "Submitted",
      isStaleBaseline: Boolean(rec.isStaleBaseline),
      createdAt: String(r.createdAt ?? new Date().toISOString()),
      updatedAt: r.updatedAt ? String(r.updatedAt) : undefined,
    };
  }
  return raw as ReportQueueItem;
}

function normalizeReportDetail(raw: unknown): ReportDetail {
  const outerRec = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  const outer =
    outerRec?.report &&
    typeof outerRec.report === "object" &&
    "report" in (outerRec.report as Record<string, unknown>)
      ? (outerRec.report as Record<string, unknown>)
      : null;
  if (!outer || !outerRec) return raw as ReportDetail;
  const base = normalizeReportSummary(outer);
  const innerReport = outer.report as Record<string, unknown>;
  const proposedPos = outerRec.proposedPosition as { latitude?: number; longitude?: number } | undefined;
  const rawEvidence = Array.isArray(outerRec.evidence)
    ? (outerRec.evidence as Array<Record<string, unknown>>)
    : [];
  const rawHistory = Array.isArray(outerRec.history)
    ? (outerRec.history as Array<Record<string, unknown>>)
    : [];
  const rawLocationCtx = outerRec.locationContext as Record<string, unknown> | undefined;
  const rawFeatures = Array.isArray(outerRec.currentFeatures)
    ? (outerRec.currentFeatures as Array<Record<string, unknown>>)
    : [];
  const rawCurrentMedia = Array.isArray(outerRec.currentMedia)
    ? (outerRec.currentMedia as Array<Record<string, unknown>>)
    : [];
  const rawRecentComments = Array.isArray(outerRec.recentComments)
    ? (outerRec.recentComments as Array<Record<string, unknown>>)
    : [];
  const rawEvidenceRefs = Array.isArray(outerRec.evidenceRefs)
    ? (outerRec.evidenceRefs as Array<Record<string, unknown>>)
    : [];
  return {
    ...base,
    targetType: typeof outer.targetType === "string" ? outer.targetType : undefined,
    actorInvolved: typeof outer.actorInvolved === "boolean" ? outer.actorInvolved : undefined,
    linkedDisputeCaseId: typeof outer.linkedDisputeCaseId === "string" ? outer.linkedDisputeCaseId : undefined,
    reporterDisplayName:
      typeof outerRec.reporterDisplayName === "string"
        ? outerRec.reporterDisplayName
        : undefined,
    locationFeatureId:
      typeof outer.locationFeatureId === "string" ? outer.locationFeatureId : undefined,
    description: String(outerRec.description ?? base.description ?? ""),
    proposedAddress:
      typeof outerRec.proposedAddress === "string" ? outerRec.proposedAddress : undefined,
    proposedLatitude: proposedPos?.latitude,
    proposedLongitude: proposedPos?.longitude,
    linkedSubmissionId:
      typeof outerRec.linkedSubmissionId === "string" ? outerRec.linkedSubmissionId : undefined,
    currentAddress:
      typeof rawLocationCtx?.formattedAddress === "string"
        ? rawLocationCtx.formattedAddress
        : undefined,
    currentLatitude:
      typeof rawLocationCtx?.latitude === "number" ? rawLocationCtx.latitude : undefined,
    currentLongitude:
      typeof rawLocationCtx?.longitude === "number" ? rawLocationCtx.longitude : undefined,
    locationStatus:
      typeof rawLocationCtx?.status === "string" ? rawLocationCtx.status : undefined,
    locationMetadataVersion:
      typeof rawLocationCtx?.metadataVersion === "number"
        ? rawLocationCtx.metadataVersion
        : undefined,
    currentFeatures: rawFeatures.map((f) => ({
      featureId: String(f.featureId ?? ""),
      featureType: String(f.featureType ?? "") as ReportDetail["featureType"] & string,
      currentStatus: String(f.currentStatus ?? "Available"),
      version: Number(f.version ?? 1),
      updatedAt: String(f.updatedAt ?? base.createdAt),
    })),
    currentMedia: rawCurrentMedia.map((m) => ({
      mediaId: String(m.mediaId ?? ""),
      submissionId: String(m.submissionId ?? ""),
      createdAt: String(m.createdAt ?? base.createdAt),
    })),
    recentComments: rawRecentComments.map((c) => ({
      commentId: String(c.commentId ?? ""),
      authorName: String(c.authorName ?? "Thành viên"),
      body: String(c.body ?? ""),
      createdAt: String(c.createdAt ?? base.createdAt),
    })),
    evidenceRefs: rawEvidenceRefs
      .filter((x) => typeof x.sourceType === "string" && typeof x.sourceId === "string")
      .map((x) => ({ sourceType: String(x.sourceType), sourceId: String(x.sourceId) })),
    evidence: rawEvidence.map((e) => ({
      id: String(e.evidenceId ?? e.id ?? ""),
      linkedSubmissionId: typeof e.linkedSubmissionId === "string" ? e.linkedSubmissionId : undefined,
      description: typeof e.description === "string" ? e.description : undefined,
      mediaIds: Array.isArray(e.mediaIds) ? e.mediaIds.map(String) : undefined,
      mediaContentTypes: Array.isArray(e.mediaContentTypes)
        ? e.mediaContentTypes.map(String)
        : undefined,
      mediaContentType:
        Array.isArray(e.mediaContentTypes) && typeof e.mediaContentTypes[0] === "string"
          ? e.mediaContentTypes[0]
          : undefined,
      aiConfidence: typeof e.aiConfidence === "number" ? e.aiConfidence : undefined,
      gpsDistanceMeters:
        typeof e.gpsDistanceMeters === "number" ? e.gpsDistanceMeters : undefined,
      aiSummary: typeof e.aiSummary === "string" ? e.aiSummary : undefined,
      createdAt: String(e.createdAt ?? base.createdAt),
    })),
    history: rawHistory.map((h) => ({
      id: String(h.decisionId ?? h.id ?? ""),
      fromStatus: h.fromStatus as ReportDetail["status"] | undefined,
      toStatus: (h.toStatus as ReportDetail["status"]) ?? base.status,
      reason: String(h.reason ?? ""),
      outcome:
        typeof h.verificationOutcome === "string"
          ? h.verificationOutcome
          : typeof h.findingType === "string"
            ? h.findingType
            : undefined,
      occurredAt: String(h.occurredAt ?? base.createdAt),
      verificationOutcome: typeof h.verificationOutcome === "string" ? h.verificationOutcome : undefined,
      findingType: typeof h.findingType === "string" ? h.findingType : undefined,
    })),
    publishedMediaIds: Array.isArray(outerRec.publishedMediaIds) ? outerRec.publishedMediaIds.map(String) : undefined,
    hiddenMediaIds: Array.isArray(outerRec.hiddenMediaIds) ? outerRec.hiddenMediaIds.map(String) : undefined,
    previousFeatureStatus: typeof outerRec.previousFeatureStatus === "string" ? outerRec.previousFeatureStatus : undefined,
    newFeatureStatus: typeof outerRec.newFeatureStatus === "string" ? outerRec.newFeatureStatus : undefined,
    version: Number(innerReport.version ?? 1),
  };
}

const DISPUTE_REASON_LABELS: Record<string, string> = {
  COMMUNITY_CONTRADICTION: "Nhiều phản hồi cộng đồng trái chiều với trạng thái đang công bố",
  FIELD_RECHECK_REQUESTED: "Yêu cầu kiểm tra lại hiện trạng thực tế từ quản trị viên",
  INACCURACY_REPORT_ESCALATION: "Chuyển tiếp từ báo cáo sai lệch thông tin tiếp cận",
};

function normalizeDisputeSummary(raw: unknown): DisputeQueueItem {
  if (!raw || typeof raw !== "object") return raw as DisputeQueueItem;
  const r = raw as Record<string, unknown>;
  const id = String(r.id ?? r.caseId ?? "");
  const reasonCode = String(r.openReason ?? r.reasonCode ?? "");
  return {
    id,
    locationId: String(r.locationId ?? ""),
    locationName: r.locationName ? String(r.locationName) : undefined,
    locationAddress: r.locationAddress ? String(r.locationAddress) : undefined,
    featureType: (r.featureType as DisputeQueueItem["featureType"]) ?? "Ramp",
    featureVersion: Number(r.featureVersion ?? 1),
    publishedStatus: (r.publishedStatus ?? r.baselineStatus) as DisputeQueueItem["publishedStatus"],
    openReason: DISPUTE_REASON_LABELS[reasonCode] ?? (reasonCode || "Mâu thuẫn dữ liệu tiếp cận"),
    status: (r.status as DisputeQueueItem["status"]) ?? "Open",
    contradictingVoterCount:
      typeof r.contradictingVoterCount === "number"
        ? r.contradictingVoterCount
        : typeof r.distinctEligibleVoters === "number"
          ? r.distinctEligibleVoters
          : 2,
    openedAt: String(r.openedAt ?? r.createdAt ?? new Date().toISOString()),
    updatedAt: r.updatedAt ? String(r.updatedAt) : undefined,
  };
}

function normalizeMediaList(list: unknown) {
  return Array.isArray(list)
    ? list.map((item) => {
        const entry = item as Record<string, unknown>;
        return { mediaId: String(entry.mediaId), mediaType: String(entry.mediaType) };
      })
    : null;
}

async function resolveAdminMediaUrlWithRetry(
  mediaId: string,
  signal?: AbortSignal,
): Promise<string> {
  const retryDelays = [350, 800];
  for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    try {
      const { data } = await apiRequest<{ url?: string }>(
        `/api/v1/admin/media/${encodeURIComponent(mediaId)}/url`,
        { signal },
      );
      if (data?.url) return data.url;
    } catch (error) {
      if (signal?.aborted || (error instanceof DOMException && error.name === "AbortError")) {
        throw error;
      }
      if (attempt >= retryDelays.length) return "";
    }
    if (attempt < retryDelays.length) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, retryDelays[attempt]);
        signal?.addEventListener("abort", () => {
          clearTimeout(timer);
          resolve();
        }, { once: true });
      });
    }
  }
  return "";
}

async function resolveAdminMediaUrls(
  items: { mediaId: string; mediaType: string; url?: string }[] | null | undefined,
  signal?: AbortSignal,
) {
  if (!items) return null;
  const urlMap = await resolveAdminMediaUrlMap(
    items.filter((item) => !item.url && item.mediaId).map((item) => item.mediaId),
    signal,
  );
  return items.map((item) => {
    const url = item.url || urlMap.get(item.mediaId);
    return url ? { ...item, url } : item;
  });
}

function normalizeDisputeDetail(raw: unknown): DisputeDetail {
  if (!raw || typeof raw !== "object") return raw as DisputeDetail;
  const r = raw as Record<string, unknown>;
  const base = normalizeDisputeSummary(raw);
  if (!Array.isArray(r.linkedReportIds)) {
    throw new Error("Backend chưa hỗ trợ danh sách báo cáo liên kết. Hãy cập nhật backend.");
  }
  const rawVotes = Array.isArray(r.linkedVotes)
    ? (r.linkedVotes as Array<Record<string, unknown>>)
    : Array.isArray(r.votes)
      ? (r.votes as Array<Record<string, unknown>>)
      : [];
  const rawDecisions = Array.isArray(r.decisions) ? (r.decisions as Array<Record<string, unknown>>) : [];
  const rawReports = Array.isArray(r.relatedReports) ? (r.relatedReports as Array<Record<string, unknown>>) : [];
  const adv = (r.advisory ??
    r.activeAdvisory ??
    (Array.isArray(r.advisories) && r.advisories.length > 0 ? r.advisories[0] : undefined)) as
    | Record<string, unknown>
    | undefined;
  return {
    ...base,
    baselineStatus: r.baselineStatus as DisputeDetail["baselineStatus"],
    publishedStatus: (r.currentPublishedStatus ?? base.publishedStatus) as DisputeDetail["publishedStatus"],
    votes: rawVotes.map((v, idx) => ({
      id: String(v.id ?? v.voteId ?? `vote-${idx}`),
      voteType:
        String(v.voteType ?? v.stance ?? "").toLowerCase().includes("confirm") ||
        String(v.voteType ?? v.stance ?? "").toLowerCase().includes("stillaccurate")
          ? "StillAccurate"
          : "Changed",
      proposedStatus: v.proposedStatus as DisputeDetail["publishedStatus"] | undefined,
      comment: typeof v.comment === "string" ? v.comment : undefined,
      status: typeof v.status === "string" ? v.status : undefined,
      createdAt: String(v.createdAt ?? base.openedAt),
      evidenceSubmissionId: typeof v.evidenceSubmissionId === "string" ? v.evidenceSubmissionId : undefined,
      voterDisplayName: String(
        v.voterDisplayName ??
          v.voterLabel ??
          (v.voterId ? `Thành viên #${String(v.voterId).slice(0, 6)}` : `Thành viên #${idx + 1}`),
      ),
      voterReputationScore:
        typeof v.voterReputationScore === "number" ? v.voterReputationScore : undefined,
      evidenceMediaIds: Array.isArray(v.evidenceMediaIds)
        ? v.evidenceMediaIds.map(String)
        : undefined,
      evidenceMediaTypes: Array.isArray(v.evidenceMediaTypes)
        ? v.evidenceMediaTypes.map(String)
        : undefined,
      aiConfidence: typeof v.aiConfidence === "number" ? v.aiConfidence : undefined,
      gpsDistanceMeters:
        typeof v.gpsDistanceMeters === "number" ? v.gpsDistanceMeters : undefined,
      aiSummary: typeof v.aiSummary === "string" ? v.aiSummary : undefined,
    })),
    decisions: rawDecisions.map((h, idx) => ({
      id: String(h.id ?? h.decisionId ?? `dec-${idx}`),
      decisionType: (h.decisionType ?? h.decision ?? "RequestEvidence") as DisputeDetail["decisions"][number]["decisionType"],
      reason: String(h.reason ?? ""),
      moderatorDisplayName: String(h.moderatorDisplayName ?? h.actorLabel ?? "Quản trị viên"),
      correctionSubmissionId: typeof h.correctionSubmissionId === "string" ? h.correctionSubmissionId : undefined,
      evidenceSubmissionId: typeof h.evidenceSubmissionId === "string" ? h.evidenceSubmissionId : undefined,
      advisoryId: typeof h.advisoryId === "string" ? h.advisoryId : undefined,
      decidedAt: String(h.decidedAt ?? h.createdAt ?? base.openedAt),
      caseVersion: Number(h.caseVersion ?? r.version ?? 1),
    })),
    advisory: adv
      ? {
          id: String(adv.id ?? adv.advisoryId ?? ""),
          status: (adv.status as "Scheduled" | "Active" | "Expired" | "Revoked") ?? "Active",
          reason: String(adv.reason ?? adv.message ?? ""),
          startsAt: String(adv.startsAt ?? base.openedAt),
          endsAt: String(adv.endsAt ?? adv.expiresAt ?? base.openedAt),
        }
      : undefined,
    relatedReports: rawReports.map((rep, idx) => ({
      id: String(rep.id ?? rep.reportId ?? `rep-${idx}`),
      version: Number(rep.version),
      linkedSubmissionId: typeof rep.linkedSubmissionId === "string" ? rep.linkedSubmissionId : undefined,
      reporterDisplayName: typeof rep.reporterDisplayName === "string" ? rep.reporterDisplayName : undefined,
      reason: (rep.reason as ReportQueueItem["reason"]) ?? "Other",
      description: String(rep.description ?? ""),
      status: (rep.status as ReportQueueItem["status"]) ?? "Submitted",
      createdAt: String(rep.createdAt ?? base.openedAt),
      evidence: Array.isArray(rep.evidence) ? rep.evidence : [],
    })),
    linkedReportIds: r.linkedReportIds.map(String),
    baselineMedia: normalizeMediaList(r.baselineMedia),
    submissionMedia: normalizeMediaList(r.submissionMedia),
    correctionSubmissionId:
      typeof r.linkedCorrectionSubmissionId === "string"
        ? r.linkedCorrectionSubmissionId
        : typeof r.correctionSubmissionId === "string"
          ? r.correctionSubmissionId
          : undefined,
    baselineVerifiedAt: typeof r.baselineVerifiedAt === "string" ? r.baselineVerifiedAt : undefined,
    weightedAgreement: typeof r.weightedAgreement === "number" ? r.weightedAgreement : undefined,
    eligibleVoterCount: typeof r.eligibleVoterCount === "number" ? r.eligibleVoterCount : base.contradictingVoterCount,
    freshnessFactor: typeof r.freshnessFactor === "number" ? r.freshnessFactor : undefined,
    version: Number(r.version ?? 1),
  };
}

export const communityModerationRepository = {
  async getDisputes(query: AdminQueueQuery = {}, signal?: AbortSignal) {
    const response = await apiRequest<AdminQueueResponse<DisputeQueueItem> | DisputeQueueItem[]>(
      `/api/v1/admin/community-disputes${queryString(query)}`,
      { signal },
    );
    const normalized = normalizeQueue(response.data, query);
    return {
      ...normalized,
      items: normalized.items.map((item) => normalizeDisputeSummary(item)),
    };
  },

  async getDispute(id: string, signal?: AbortSignal) {
    const response = await apiRequest<DisputeDetail>(
      `/api/v1/admin/community-disputes/${encodeURIComponent(id)}`,
      { signal },
    );
    const normalized = normalizeDisputeDetail(response.data);
    const allDisputeMediaIds = [
      ...(normalized.baselineMedia ?? []).filter((m) => !m.url).map((m) => m.mediaId),
      ...(normalized.submissionMedia ?? []).filter((m) => !m.url).map((m) => m.mediaId),
      ...normalized.votes.flatMap((v) => v.evidenceMediaIds ?? []),
    ];
    const disputeUrlMap = await resolveAdminMediaUrlMap(allDisputeMediaIds, signal);
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const baselineMedia = normalized.baselineMedia
      ? normalized.baselineMedia.map((item) => {
          const url = item.url || disputeUrlMap.get(item.mediaId);
          return url ? { ...item, url } : item;
        })
      : null;
    const submissionMedia = normalized.submissionMedia
      ? normalized.submissionMedia.map((item) => {
          const url = item.url || disputeUrlMap.get(item.mediaId);
          return url ? { ...item, url } : item;
        })
      : null;
    const votesWithMedia = normalized.votes.map((vote) => {
      const mediaIds = vote.evidenceMediaIds ?? [];
      if (!mediaIds.length) return vote;
      const urls = mediaIds.map((mediaId) => disputeUrlMap.get(mediaId) ?? "");
      return {
        ...vote,
        evidenceMediaUrls: urls,
        mediaLoadError: urls.some((u) => !u)
          ? "Không thể tải một số tệp minh chứng bình chọn."
          : undefined,
      };
    });
    return {
      ...response,
      data: {
        ...normalized,
        baselineMedia,
        submissionMedia,
        votes: votesWithMedia,
      },
    };
  },

  decideDispute(
    id: string,
    input: DisputeDecisionInput,
    etag: string,
    idempotencyKey = crypto.randomUUID(),
  ) {
    return apiRequest<DisputeDetail>(
      `/api/v1/admin/community-disputes/${encodeURIComponent(id)}`,
      { method: "PATCH", body: input, etag, idempotencyKey },
    );
  },

  createDisputeOverride(
    input: {
      locationFeatureId: string;
      observedFeatureVersion: number;
      reason: string;
      evidenceSubmissionId?: string;
      reportId?: string;
      reports?: Array<{ reportId: string; expectedVersion: number }>;
    },
    idempotencyKey = crypto.randomUUID(),
  ) {
    const body = {
      locationFeatureId: input.locationFeatureId.trim(),
      observedFeatureVersion: input.observedFeatureVersion,
      reason: input.reason.trim(),
      ...(input.evidenceSubmissionId?.trim()
        ? { evidenceSubmissionId: input.evidenceSubmissionId.trim() }
        : {}),
      ...(input.reportId?.trim() ? { reportId: input.reportId.trim() } : {}),
      ...(input.reports ? { reports: input.reports } : {}),
    };
    return apiRequest<{ caseId: string; version: number }>(`/api/v1/admin/community-disputes`, {
      method: "POST",
      body,
      idempotencyKey,
    });
  },

  async getDisputeReportCandidates(featureId: string, version: number, cursor?: string, signal?: AbortSignal) {
    const query = new URLSearchParams({
      disputeFeatureId: featureId,
      disputeFeatureVersion: String(version),
      pageSize: "20",
    });
    if (cursor) query.set("cursor", cursor);
    const response = await apiRequest<{
      items: Array<{
        report: { reportId: string; version: number; status: DisputeReportCandidate["status"]; createdAt: string };
        reporterId: string;
        reason: DisputeReportCandidate["reason"];
        actorInvolved: boolean;
      }>;
      nextCursor: string | null;
    }>(`/api/v1/admin/reports?${query}`, { signal });
    return {
      items: response.data.items.map((item): DisputeReportCandidate => ({
        id: item.report.reportId,
        version: item.report.version,
        status: item.report.status,
        createdAt: item.report.createdAt,
        reporterId: item.reporterId,
        reason: item.reason,
        actorInvolved: item.actorInvolved,
      })),
      nextCursor: response.data.nextCursor,
    };
  },

  async getReports(query: AdminQueueQuery = {}, signal?: AbortSignal) {
    const response = await apiRequest<AdminQueueResponse<ReportQueueItem> | ReportQueueItem[]>(
      `/api/v1/admin/reports${queryString(query)}`,
      { signal },
    );
    const normalized = normalizeQueue(response.data, query);
    return {
      ...normalized,
      items: normalized.items.map((item) => normalizeReportSummary(item)),
    };
  },

  async getReport(id: string, signal?: AbortSignal) {
    const response = await apiRequest<ReportDetail>(
      `/api/v1/admin/reports/${encodeURIComponent(id)}`,
      { signal },
    );
    const normalized = normalizeReportDetail(response.data);
    const reportMediaIds = [
      ...normalized.evidence.map((ev) => (!ev.mediaUrl ? ev.mediaIds?.[0] : undefined)).filter((id): id is string => Boolean(id)),
      ...(normalized.currentMedia ?? []).map((m) => (!m.url ? m.mediaId : undefined)).filter((id): id is string => Boolean(id)),
    ];
    const reportUrlMap = await resolveAdminMediaUrlMap(reportMediaIds, signal);
    const evidenceWithUrls = normalized.evidence.map((ev) => {
      const firstId = ev.mediaIds?.[0];
      if (!firstId || ev.mediaUrl) return ev;
      const url = reportUrlMap.get(firstId);
      return url ? { ...ev, mediaUrl: url } : ev;
    });
    const currentMediaWithUrls = (normalized.currentMedia ?? []).map((m) => {
      if (m.url || !m.mediaId) return m;
      const url = reportUrlMap.get(m.mediaId);
      return url ? { ...m, url } : m;
    });
    return {
      ...response,
      data: {
        ...normalized,
        evidence: evidenceWithUrls,
        currentMedia: currentMediaWithUrls,
      },
    };
  },

  async getEvidenceAccess(reportId: string, mediaId: string, signal?: AbortSignal) {
    const res = await apiRequest<{ mediaId?: string; url?: string; expiresAt?: string }>(
      `/api/v1/admin/reports/${encodeURIComponent(reportId)}/media/${encodeURIComponent(mediaId)}`,
      { signal },
    );
    return {
      ...res,
      data: {
        evidenceId: String(res.data?.mediaId ?? mediaId),
        accessUrl: String(res.data?.url ?? ""),
        contentType: "image/jpeg",
        expiresAt: String(res.data?.expiresAt ?? new Date(Date.now() + 300_000).toISOString()),
      },
    };
  },

  transitionReport(
    id: string,
    input: ReportTransitionInput,
    etag: string,
    idempotencyKey = crypto.randomUUID(),
  ) {
    return apiRequest<ReportDetail>(`/api/v1/admin/reports/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: input,
      etag,
      idempotencyKey,
    });
  },

  correctMetadata(
    locationId: string,
    input: MetadataCorrectionInput,
    etag: string,
    idempotencyKey = crypto.randomUUID(),
  ) {
    return apiRequest<{
      reportId: string;
      status: string;
      version: number;
      locationMetadataVersion: number;
      updatedAt: string;
    }>(
      `/api/v1/admin/locations/${encodeURIComponent(locationId)}/metadata`,
      { method: "PATCH", body: input, etag, idempotencyKey },
    );
  },

  async getComments(query: AdminQueueQuery & { onlyFlagged?: boolean } = {}, signal?: AbortSignal) {
    try {
      const response = await apiRequest<
        AdminQueueResponse<Record<string, unknown>> | Array<Record<string, unknown>>
      >(`/api/v1/admin/comments${queryString(query)}`, { signal });
      const normalized = normalizeQueue(response.data, query);
      return {
        ...normalized,
        items: normalized.items.map((raw): CommunityCommentQueueItem => ({
          id: String(raw.id ?? ""),
          locationId: String(raw.locationId ?? raw.placeId ?? ""),
          locationName: raw.locationName
            ? String(raw.locationName)
            : raw.placeName
              ? String(raw.placeName)
              : undefined,
          userId: raw.userId ? String(raw.userId) : undefined,
          authorDisplayName: raw.authorDisplayName ? String(raw.authorDisplayName) : undefined,
          authorTier: raw.authorTier ? String(raw.authorTier) : undefined,
          body: String(raw.body ?? raw.content ?? ""),
          uncensoredBody: raw.uncensoredBody ? String(raw.uncensoredBody) : undefined,
          matchedBannedTerms: Array.isArray(raw.matchedBannedTerms)
            ? raw.matchedBannedTerms.map(String)
            : undefined,
          wasCensored: Boolean(raw.wasCensored),
          reportCount: typeof raw.reportCount === "number" ? raw.reportCount : 0,
          status: (raw.status === "Visible" ? "Approved" : String(raw.status ?? "PendingReview")) as CommunityCommentQueueItem["status"],
          createdAt: String(raw.createdAt ?? new Date().toISOString()),
          version: typeof raw.version === "number" ? raw.version : 1,
        })),
      };
    } catch (err: unknown) {
      if (!isRouteUnavailable(err)) throw err;
      return normalizeQueue<CommunityCommentQueueItem>([], query);
    }
  },

  moderateComment(
    locationId: string,
    commentId: string,
    input: CommentModerationInput,
    etag: string,
    idempotencyKey = crypto.randomUUID(),
  ): Promise<ApiResponse<CommunityCommentQueueItem>> {
    return apiRequest<CommunityCommentQueueItem>(
      `/api/v1/admin/locations/${encodeURIComponent(locationId)}/comments/${encodeURIComponent(commentId)}/moderation`,
      { method: "POST", body: input, etag, idempotencyKey },
    );
  },

  getCommentPolicy(signal?: AbortSignal) {
    return apiRequest<CommentModerationPolicy>(`/api/v1/admin/settings/comment-moderation`, { signal });
  },

  saveCommentPolicy(input: CommentModerationPolicy) {
    return apiRequest<CommentModerationPolicy>(`/api/v1/admin/settings/comment-moderation`, {
      method: "PUT",
      body: input,
    });
  },

  getReputationPolicy(signal?: AbortSignal) {
    return apiRequest<ReputationPolicyConfig>(`/api/v1/admin/settings/reputation-policy`, { signal });
  },

  saveReputationPolicy(input: ReputationPolicyConfig) {
    return apiRequest<ReputationPolicyConfig>(`/api/v1/admin/settings/reputation-policy`, {
      method: "PUT",
      body: input,
    });
  },

  async getUserModerationCases(
    query: AdminQueueQuery & { caseType?: string } = {},
    signal?: AbortSignal,
  ) {
    const params = new URLSearchParams();
    if (query.status && query.status !== "All") params.set("status", query.status);
    if (query.caseType && query.caseType !== "All") params.set("caseType", query.caseType);
    if (query.search) params.set("search", query.search);
    if (query.page) params.set("page", String(query.page));
    if (query.pageSize) params.set("pageSize", String(query.pageSize));
    const qs = params.toString() ? `?${params.toString()}` : "";
    const response = await apiRequest<AdminQueueResponse<AdminUserModerationCase>>(
      `/api/v1/admin/user-moderation/cases${qs}`,
      { signal },
    );
    return normalizeQueue(response.data, query);
  },

  getUserActivity360(userId: string, signal?: AbortSignal) {
    return apiRequest<AdminUserActivity360>(
      `/api/v1/admin/user-moderation/users/${encodeURIComponent(userId)}/activity`,
      { signal },
    );
  },

  resolveUserModerationCase(
    caseId: string,
    input: CaseResolution,
    idempotencyKey: string,
  ) {
    return apiRequest<{ caseId: string; status: string; code: string }>(
      `/api/v1/admin/user-moderation/cases/${encodeURIComponent(caseId)}/resolve`,
      { method: "POST", body: input, idempotencyKey },
    );
  },

  async getReportedComments(
    query: { status?: string; search?: string; page?: number; pageSize?: number } = {},
    signal?: AbortSignal,
  ) {
    const params = new URLSearchParams();
    if (query.status && query.status !== "All") params.set("status", query.status);
    if (query.search) params.set("search", query.search);
    if (query.page) params.set("page", String(query.page));
    if (query.pageSize) params.set("pageSize", String(query.pageSize));
    const qs = params.toString() ? `?${params.toString()}` : "";
    const response = await apiRequest<AdminQueueResponse<AdminReportedCommentItem>>(
      `/api/v1/admin/comments/reports${qs}`,
      { signal },
    );
    return normalizeQueue(response.data, query);
  },
};
