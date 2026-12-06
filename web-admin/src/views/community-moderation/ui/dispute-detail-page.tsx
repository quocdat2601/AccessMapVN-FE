"use client";

import { useState, type FormEvent } from "react";
import {
  disputeStatusLabels,
  type DisputeDecisionInput,
} from "@/entities/community-moderation";
import { useDisputeDetail } from "@/features/community-moderation/model/use-dispute-detail";
import { usePublicLocationMedia } from "@/features/community-moderation/model/use-public-location-media";
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/empty-state";
import { Skeleton } from "@/shared/ui/skeleton";
import { DisputeCaseTabs } from "./dispute/dispute-case-tabs";
import { DisputeDecisionPanel } from "./dispute/dispute-decision-panel";
import { DisputeHero } from "./dispute/dispute-hero";
import { MediaLightbox, type LightboxMedia } from "./dispute/media-lightbox";
import type { ReportDraft } from "./dispute/report-verdict-card";

type ReportOutcome = NonNullable<DisputeDecisionInput["reportOutcomes"]>[number];

function emptyDraft(version: number): ReportDraft {
  return { version, outcome: "", finding: "", reason: "", publishMediaIds: [] };
}

export function DisputeDetailPage({ id }: { id: string }) {
  const detail = useDisputeDetail(id);
  const [reason, setReason] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<"RecordPublication" | "ResumeReview" | "">("");
  const [updatedFeatureStatus, setUpdatedFeatureStatus] = useState<"" | "Available" | "Limited" | "NotAvailable" | "Unknown">("");
  const [reportDrafts, setReportDrafts] = useState<Record<string, ReportDraft>>({});
  const [hideMediaIds, setHideMediaIds] = useState<string[]>([]);
  const [previewMedia, setPreviewMedia] = useState<LightboxMedia | null>(null);
  const [mediaReloadKey, setMediaReloadKey] = useState(0);

  const data = detail.data;
  const publicMedia = usePublicLocationMedia(
    data?.locationId,
    data?.featureType,
    mediaReloadKey,
  );

  if (detail.isLoading) {
    return (
      <div className="space-y-4 p-6">
        <Skeleton className="h-12" />
        <Skeleton className="h-44" />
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

  const reports = data.relatedReports ?? [];
  const unresolvedReports = reports.filter(
    (report) => report.status !== "Resolved" && report.status !== "Rejected",
  );
  const resolved = data.status === "ResolvedBaseline" || data.status === "ResolvedUpdated";
  const correctionPending = data.status === "CorrectionPending";
  const decision = correctionPending ? pendingAction : "RetainBaseline";
  const closing = decision === "RetainBaseline" || decision === "RecordPublication";
  const cannotCloseReports = unresolvedReports.some(
    (report) => report.status !== "LinkedToDispute",
  );
  const incompleteReports = unresolvedReports.some((report) => {
    const draft = reportDrafts[report.id];
    return (
      !draft ||
      draft.version !== report.version ||
      !draft.outcome ||
      !draft.finding ||
      Array.from(draft.reason.trim()).length < 10
    );
  });

  const verdictsByReportId: Record<string, string> = {};
  for (const report of unresolvedReports) {
    const draft = reportDrafts[report.id];
    if (draft?.version === report.version && draft.outcome) {
      verdictsByReportId[report.id] = draft.outcome;
    }
  }

  function updateDraft(reportId: string, version: number, patch: Partial<ReportDraft>) {
    setReportDrafts((existing) => {
      const previous = existing[reportId];
      const next = {
        ...existing,
        [reportId]: {
          ...(previous?.version === version ? previous : emptyDraft(version)),
          ...patch,
        },
      };
      const stillHasValid = unresolvedReports.some(
        (r) => next[r.id]?.version === r.version && next[r.id]?.outcome === "ConfirmedValid",
      );
      if (!stillHasValid) {
        setHideMediaIds([]);
      }
      return next;
    });
  }

  function toggleHideMedia(mediaId: string) {
    setHideMediaIds((prev) =>
      prev.includes(mediaId) ? prev.filter((item) => item !== mediaId) : [...prev, mediaId],
    );
  }

  function togglePublishMedia(reportId: string, version: number, mediaId: string) {
    setReportDrafts((existing) => {
      const previous = existing[reportId];
      const current = previous?.version === version ? previous : emptyDraft(version);
      const nextIds = current.publishMediaIds.includes(mediaId)
        ? current.publishMediaIds.filter((item) => item !== mediaId)
        : [...current.publishMediaIds, mediaId];
      return {
        ...existing,
        [reportId]: { ...current, publishMediaIds: nextIds },
      };
    });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (resolved || !decision || (closing && (cannotCloseReports || incompleteReports))) return;
    const reportOutcomes: ReportOutcome[] = [];
    const seenPublishIds = new Set<string>();
    const hasAnyValid = unresolvedReports.some(
      (r) => reportDrafts[r.id]?.version === r.version && reportDrafts[r.id]?.outcome === "ConfirmedValid",
    );

    if (closing) {
      for (const report of unresolvedReports) {
        const draft = reportDrafts[report.id];
        if (!draft || draft.version !== report.version || !draft.outcome || !draft.finding) return;
        const uniquePublishIds =
          draft.outcome === "ConfirmedValid"
            ? draft.publishMediaIds.filter((mid) => {
                if (hideMediaIds.includes(mid) || seenPublishIds.has(mid)) return false;
                seenPublishIds.add(mid);
                return true;
              })
            : [];
        reportOutcomes.push({
          reportId: report.id,
          expectedVersion: draft.version,
          verificationOutcome: draft.outcome,
          findingType: draft.finding,
          reason: draft.reason.trim(),
          ...(uniquePublishIds.length > 0 ? { publishMediaIds: uniquePublishIds } : {}),
        });
      }
    }

    setFeedback(null);
    const ok = await detail.decide({
      decision,
      reason: reason.trim(),
      ...(reportOutcomes.length ? { reportOutcomes } : {}),
      ...(closing && hasAnyValid && hideMediaIds.length > 0 ? { hideMediaIds } : {}),
      ...(decision === "RetainBaseline" && updatedFeatureStatus ? { updatedFeatureStatus } : {}),
      ...(decision === "RecordPublication" && data?.correctionSubmissionId
        ? { correctionSubmissionId: data.correctionSubmissionId }
        : {}),
    });
    if (ok) {
      setFeedback(
        decision === "ResumeReview"
          ? "Đã đưa tranh chấp về bước xem xét."
          : updatedFeatureStatus
            ? "Đã lưu kết quả, cập nhật trạng thái tiện ích và đóng tranh chấp."
            : "Đã lưu kết quả và đóng tranh chấp.",
      );
      setReason("");
      setReportDrafts({});
      setHideMediaIds([]);
      setPendingAction("");
      setUpdatedFeatureStatus("");
      setMediaReloadKey((k) => k + 1);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-4 p-4 sm:px-6 sm:py-4">
      <DisputeHero data={data} />

      {feedback && (
        <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          {feedback}
        </div>
      )}
      {detail.error && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {detail.error}
        </div>
      )}
      {detail.conflict && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Tranh chấp hoặc báo cáo đã thay đổi; hãy xem lại dữ liệu mới nhất.
        </div>
      )}

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_460px]">
        <DisputeCaseTabs
          data={data}
          publicMedia={publicMedia.items}
          publicMediaLoading={publicMedia.isLoading}
          verdictsByReportId={verdictsByReportId}
          onPreviewMedia={setPreviewMedia}
        />

        <div className="xl:sticky xl:top-20">
          {resolved ? (
            <Card className="border-teal-200 bg-teal-50/40">
              <CardHeader>
                <CardTitle>Tranh chấp đã hoàn tất</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-slate-700">
                {disputeStatusLabels[data.status] ?? data.status}
              </CardContent>
            </Card>
          ) : (
            <DisputeDecisionPanel
              data={data}
              unresolvedReports={unresolvedReports}
              reportDrafts={reportDrafts}
              publicMedia={publicMedia.items}
              publicMediaLoading={publicMedia.isLoading}
              publicMediaError={publicMedia.error}
              hideMediaIds={hideMediaIds}
              pendingAction={pendingAction}
              updatedFeatureStatus={updatedFeatureStatus}
              reason={reason}
              isMutating={detail.isMutating}
              cannotCloseReports={cannotCloseReports}
              incompleteReports={incompleteReports}
              onChangePendingAction={setPendingAction}
              onChangeUpdatedFeatureStatus={setUpdatedFeatureStatus}
              onUpdateDraft={updateDraft}
              onToggleHideMedia={toggleHideMedia}
              onTogglePublishMedia={togglePublishMedia}
              onChangeReason={setReason}
              onPreviewMedia={setPreviewMedia}
              onSubmit={submit}
            />
          )}
        </div>
      </div>

      <MediaLightbox media={previewMedia} onClose={() => setPreviewMedia(null)} />
    </div>
  );
}
