"use client";

import type { FormEvent } from "react";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import {
  featureLabels,
  publishedStatusLabels,
  type DisputeDetail,
  type DisputeRelatedReport,
} from "@/entities/community-moderation";
import { displayLabel } from "@/entities/community-moderation/lib/presentation";
import { reportMediaOptions } from "@/entities/community-moderation/lib/dispute-evidence";
import type { PublicLocationMediaItem } from "@/features/community-moderation/model/use-public-location-media";
import { Button } from "@/shared/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/ui/card";
import type { LightboxMedia } from "./media-lightbox";
import { MediaVisibilityPicker, type SelectableMediaItem } from "./media-visibility-picker";
import { ReportVerdictCard, type ReportDraft } from "./report-verdict-card";

const selectClass =
  "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100";

export function DisputeDecisionPanel({
  data,
  unresolvedReports,
  reportDrafts,
  publicMedia,
  publicMediaLoading,
  publicMediaError,
  hideMediaIds,
  pendingAction,
  updatedFeatureStatus,
  reason,
  isMutating,
  cannotCloseReports,
  validation,
  onChangePendingAction,
  onChangeUpdatedFeatureStatus,
  onUpdateDraft,
  onToggleHideMedia,
  onTogglePublishMedia,
  onChangeReason,
  onPreviewMedia,
  onSubmit,
}: {
  data: DisputeDetail;
  unresolvedReports: DisputeRelatedReport[];
  reportDrafts: Record<string, ReportDraft>;
  publicMedia: PublicLocationMediaItem[];
  publicMediaLoading: boolean;
  publicMediaError: string | null;
  hideMediaIds: string[];
  pendingAction: "RecordPublication" | "ResumeReview" | "";
  updatedFeatureStatus: "" | "Available" | "Limited" | "NotAvailable" | "Unknown";
  reason: string;
  isMutating: boolean;
  cannotCloseReports: boolean;
  validation: string[];
  onChangePendingAction: (value: "RecordPublication" | "ResumeReview" | "") => void;
  onChangeUpdatedFeatureStatus: (value: "" | "Available" | "Limited" | "NotAvailable" | "Unknown") => void;
  onUpdateDraft: (reportId: string, version: number, patch: Partial<ReportDraft>) => void;
  onToggleHideMedia: (mediaId: string) => void;
  onTogglePublishMedia: (reportId: string, version: number, mediaId: string) => void;
  onChangeReason: (value: string) => void;
  onPreviewMedia: (media: LightboxMedia) => void;
  onSubmit: (event: FormEvent) => void;
}) {
  const correctionPending = data.status === "CorrectionPending";
  const decision = correctionPending ? pendingAction : "RetainBaseline";
  const closing = decision === "RetainBaseline" || decision === "RecordPublication";

  const publicMediaIdSet = new Set(publicMedia.map((m) => m.mediaId));
  const validReports = unresolvedReports.filter(
    (r) => reportDrafts[r.id]?.version === r.version && reportDrafts[r.id]?.outcome === "ConfirmedValid",
  );
  const hasValidReport = validReports.length > 0;

  const publishableItems: SelectableMediaItem[] = [];
  const ownerByMediaId = new Map<string, { reportId: string; version: number }>();
  const seenPublishMediaIds = new Set<string>();
  for (const report of validReports) {
    const authorName = report.reporterDisplayName || "Người báo cáo";
    for (const opt of reportMediaOptions(report)) {
      if (publicMediaIdSet.has(opt.mediaId) || seenPublishMediaIds.has(opt.mediaId)) continue;
      seenPublishMediaIds.add(opt.mediaId);
      ownerByMediaId.set(opt.mediaId, { reportId: report.id, version: report.version });
      publishableItems.push({
        mediaId: opt.mediaId,
        url: opt.url,
        isVideo: opt.isVideo,
        label: `${authorName} · ${opt.label}`,
      });
    }
  }

  const selectedPublishIds = Array.from(
    new Set(validReports.flatMap((r) => reportDrafts[r.id]?.publishMediaIds ?? [])),
  );
  const totalPublishCount = selectedPublishIds.length;

  const reasonLen = Array.from(reason.trim()).length;

  return (
    <Card variant="action" className="xl:max-h-[calc(100vh-6rem)] xl:overflow-y-auto">
      <CardHeader className="flex-col items-start gap-1.5 pb-3">
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="size-5 shrink-0 text-teal-700" /> Xử lý mâu thuẫn
        </CardTitle>
        <p className="text-xs leading-5 text-slate-600">
          {decision === "RetainBaseline"
            ? updatedFeatureStatus
              ? "Trạng thái tiện ích và ảnh hiển thị trên bản đồ sẽ được cập nhật khi đóng hồ sơ mâu thuẫn."
              : "Trạng thái tiện ích giữ nguyên; ảnh hiển thị trên bản đồ sẽ cập nhật theo lựa chọn bên dưới."
            : "Chỉ đóng được khi hồ sơ đính chính đã thực sự công bố cho tiện ích này."}
        </p>
      </CardHeader>

      <CardContent>
        <form noValidate className="space-y-4" onSubmit={onSubmit}>
          {correctionPending && (
            <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
              <p className="text-xs font-medium text-amber-900">
                Hồ sơ này đang chờ đính chính từ quy trình trước.
              </p>
              {data.correctionSubmissionId && (
                <Link
                  href={`/admin/ho-so-dong-gop/${data.correctionSubmissionId}`}
                  className="inline-block text-xs font-semibold text-teal-700 underline"
                >
                  Xem hồ sơ đính chính
                </Link>
              )}
              <label className="block text-xs font-bold text-slate-800" htmlFor="pending-action">
                Chọn bước tiếp theo
              </label>
              <select
                id="pending-action"
                required
                value={pendingAction}
                onChange={(event) => {
                  const value = event.target.value;
                  if (value === "" || value === "RecordPublication" || value === "ResumeReview") {
                    onChangePendingAction(value);
                  }
                }}
                className={selectClass}
              >
                <option value="">Chọn bước tiếp theo...</option>
                <option value="RecordPublication">Ghi nhận nếu đính chính đã công bố và đóng hồ sơ</option>
                <option value="ResumeReview">Đưa về xem xét nếu chưa công bố</option>
              </select>
            </div>
          )}

          {closing && unresolvedReports.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wide text-slate-800">
                  1. Kết luận từng báo cáo ({unresolvedReports.length})
                </span>
              </div>

              <div className="space-y-2">
                {unresolvedReports.map((report) => {
                  const draft = reportDrafts[report.id];
                  const current: ReportDraft =
                    draft?.version === report.version
                      ? draft
                      : { version: report.version, outcome: "", finding: "", reason: "", publishMediaIds: [] };
                  return (
                    <ReportVerdictCard
                      key={report.id}
                      report={report}
                      draft={current}
                      onChange={(patch) => onUpdateDraft(report.id, report.version, patch)}
                    />
                  );
                })}
              </div>

              {cannotCloseReports && (
                <p className="text-xs font-semibold text-red-700">
                  Có báo cáo chưa ở trạng thái liên kết xử lý mâu thuẫn. Hãy xử lý hoặc liên kết lại trước khi đóng.
                </p>
              )}
            </section>
          )}

          {closing && (
            <section className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wide text-slate-800">
                  2. Ảnh hiển thị trên bản đồ
                </span>
                {hasValidReport && (
                  <span className="text-[11px] font-semibold text-slate-600">
                    Sẽ ẩn {hideMediaIds.length} · Sẽ công bố {totalPublishCount}
                  </span>
                )}
              </div>

              {!hasValidReport ? (
                <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
                  Chọn ít nhất một báo cáo là <strong>Hợp lệ</strong> ở bước 1 để tùy chỉnh ẩn ảnh cũ hoặc công bố ảnh minh chứng mới.
                </p>
              ) : (
                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-bold uppercase tracking-wide text-rose-700">
                        Ảnh đang công bố ({hideMediaIds.length}/{publicMedia.length} sẽ ẩn)
                      </span>
                      {publicMediaLoading && <span className="text-slate-400">Đang tải...</span>}
                    </div>
                    {publicMediaError && (
                      <p className="text-[11px] text-amber-700">{publicMediaError}</p>
                    )}
                    <MediaVisibilityPicker
                      mode="hide"
                      items={publicMedia}
                      selectedIds={hideMediaIds}
                      onToggle={onToggleHideMedia}
                      onPreview={onPreviewMedia}
                      emptyText={
                        publicMediaLoading
                          ? undefined
                          : "Hiện chưa có ảnh nào đang công bố trên bản đồ cho tiện ích này."
                      }
                    />
                  </div>

                  {publishableItems.length > 0 && (
                    <div className="space-y-1.5 border-t border-slate-200/80 pt-2.5">
                      <span className="block text-[11px] font-bold uppercase tracking-wide text-teal-800">
                        Ảnh minh chứng báo cáo ({selectedPublishIds.length}/{publishableItems.length} sẽ công bố)
                      </span>
                      <MediaVisibilityPicker
                        mode="publish"
                        items={publishableItems}
                        selectedIds={selectedPublishIds}
                        onToggle={(mediaId) => {
                          const owner = ownerByMediaId.get(mediaId);
                          if (owner) onTogglePublishMedia(owner.reportId, owner.version, mediaId);
                        }}
                        onPreview={onPreviewMedia}
                      />
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {decision === "RetainBaseline" && (
            <section className="space-y-2 rounded-xl border border-teal-200 bg-teal-50/50 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wide text-teal-950">
                  Điều chỉnh trạng thái tiện ích ({displayLabel(featureLabels, data.featureType)})
                </span>
              </div>
              <p className="text-[11px] text-slate-600">
                Hiện tại trên bản đồ:{" "}
                <strong>{displayLabel(publishedStatusLabels, data.baselineStatus ?? "Unknown")}</strong>
              </p>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {(
                  [
                    { value: "", label: "Giữ nguyên" },
                    { value: "NotAvailable", label: "Không" },
                    { value: "Unknown", label: "Chưa rõ" },
                    { value: "Available", label: "Có" },
                  ] as const
                ).map((choice) => {
                  const active = updatedFeatureStatus === choice.value;
                  return (
                    <button
                      key={choice.value || "keep"}
                      type="button"
                      onClick={() => onChangeUpdatedFeatureStatus(choice.value)}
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
            </section>
          )}

          <section className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="dispute-reason" className="text-xs font-bold uppercase tracking-wide text-slate-800">
                {closing ? "3. Lý do xử lý mâu thuẫn" : "Lý do xử lý mâu thuẫn"}
              </label>
              <span className="text-[10px] text-slate-400">{reasonLen}/10+ ký tự</span>
            </div>
            <textarea
              id="dispute-reason"
              required
              minLength={10}
              maxLength={1500}
              className="min-h-20 w-full rounded-lg border border-slate-200 bg-white p-2.5 text-sm outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
              placeholder="Nhập lý do chung (ít nhất 10 ký tự)..."
              value={reason}
              onChange={(event) => onChangeReason(event.target.value)}
            />
          </section>

          {validation.length > 0 && <ul role="alert" className="list-disc space-y-1 pl-4 text-xs text-red-700">
            {validation.map((message) => <li key={message}>{message}</li>)}
          </ul>}
          <Button
            className="w-full"
            disabled={isMutating}
            type="submit"
          >
            {isMutating
              ? "Đang lưu..."
              : decision === "ResumeReview"
                ? "Đưa về xem xét"
                : "Lưu kết quả và đóng hồ sơ mâu thuẫn"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
