"use client";

import { useState, type FormEvent } from "react";
import {
  disputeStatusLabels,
  type DisputeDecisionInput,
} from "@/entities/community-moderation";
import { useDisputeDetail } from "@/features/community-moderation/model/use-dispute-detail";
import { usePublicLocationMedia } from "@/features/community-moderation/model/use-public-location-media";
import { reportMediaOptions } from "@/entities/community-moderation/lib/dispute-evidence";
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
  const [validation, setValidation] = useState<string[]>([]);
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
    const errors: string[] = [];
    const validReason = (value: string) => {
      const length = Array.from(value.trim().normalize("NFC")).length;
      return length >= 10 && length <= 1500 && !/[\p{Cc}\p{Cs}]/u.test(value.replace(/[\r\n\t]/g, ""));
    };
    if (resolved || detail.isMutating) return;
    if (!decision) errors.push("Chọn quyết định xử lý tranh chấp.");
    if (!validReason(reason)) errors.push("Lý do chung phải có từ 10 đến 1.500 ký tự hợp lệ.");
    if (decision === "RecordPublication" && !data?.correctionSubmissionId) errors.push("Cần liên kết hồ sơ đính chính đã công bố.");
    if (closing && cannotCloseReports) errors.push("Các báo cáo cần kết luận phải ở trạng thái đã liên kết với tranh chấp.");
    const reportOutcomes: ReportOutcome[] = [];
    const seenPublishIds = new Set<string>();
    const hasAnyValid = unresolvedReports.some(
      (r) => reportDrafts[r.id]?.version === r.version && reportDrafts[r.id]?.outcome === "ConfirmedValid",
    );

    if (closing) {
      const currentMedia = new Set(publicMedia.items.map((item) => item.mediaId));
      if (hideMediaIds.length > 20 || hideMediaIds.some((mediaId) => !currentMedia.has(mediaId))) {
        errors.push("Ảnh yêu cầu ẩn phải còn công bố cho tiện ích này (tối đa 20 tệp).");
      }
      if (hideMediaIds.length && !hasAnyValid) errors.push("Cần ít nhất một báo cáo được xác nhận hợp lệ để ẩn ảnh.");
      for (const [index, report] of unresolvedReports.entries()) {
        const draft = reportDrafts[report.id];
        const label = `Báo cáo ${index + 1}`;
        if (!draft || draft.version !== report.version) {
          errors.push(`${label}: nhập kết quả, phân loại và lý do cho phiên bản hiện tại.`);
          continue;
        }
        if (!draft.outcome) errors.push(`${label}: chọn kết quả xác minh.`);
        if (!draft.finding) errors.push(`${label}: chọn phân loại kết luận.`);
        if (!validReason(draft.reason)) errors.push(`${label}: lý do riêng phải có từ 10 đến 1.500 ký tự hợp lệ.`);
        const allowedMedia = new Set(reportMediaOptions(report).map((item) => item.mediaId));
        const uniquePublishIds = draft.publishMediaIds;
        if (uniquePublishIds.length > 20 || (uniquePublishIds.length && draft.outcome !== "ConfirmedValid") ||
            uniquePublishIds.some((mediaId) => !allowedMedia.has(mediaId) || hideMediaIds.includes(mediaId) || seenPublishIds.has(mediaId))) {
          errors.push(`${label}: ảnh công bố phải thuộc minh chứng của báo cáo hợp lệ, không trùng hoặc đồng thời bị ẩn (tối đa 20 tệp).`);
        }
        uniquePublishIds.forEach((mediaId) => seenPublishIds.add(mediaId));
        if (!draft.outcome || !draft.finding) continue;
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
    setValidation(errors);
    if (errors.length || !decision) return;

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
              validation={validation}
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
