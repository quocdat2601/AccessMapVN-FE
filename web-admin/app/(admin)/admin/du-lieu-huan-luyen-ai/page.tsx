"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Database,
  Download,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { ApiError, apiRequest, apiRequestBlob } from "@/shared/api/api-client";
import { formatNumber, formatPercent, formatVietnamDateTime } from "@/shared/lib/format";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/empty-state";
import { Skeleton } from "@/shared/ui/skeleton";

interface AITrainingBox {
  classId: number;
  className: string;
  featureType: string;
  confidence: number | null;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface AITrainingCandidate {
  id: string;
  submissionId: string;
  submissionCode: string | null;
  locationName: string | null;
  mediaId: string;
  frameReference: string;
  aiAnalysisId: string;
  modelVersion: string;
  selectionReason: "AdminRuledAiWrong" | "UserDisagreedWithAi" | "LowConfidenceBand" | "RareClass";
  confidence: number | null;
  boxes: AITrainingBox[];
  imageWidth: number | null;
  imageHeight: number | null;
  isRedacted: boolean;
  inLockedTestSet: boolean;
  status: "Pending" | "Approved" | "Rejected" | "Exported";
  reviewedBy: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  reviewNotes: string | null;
  exportBatchId: string | null;
  exportBatchCode: string | null;
  createdAt: string;
  imageUrl: string | null;
}

interface AITrainingExport {
  id: string;
  batchCode: string;
  createdBy: string;
  createdByName: string | null;
  createdAt: string;
  imageCount: number;
  classCounts: Record<string, number>;
  sourceModelVersion: string | null;
  zipSha256: string;
  notes: string | null;
}

interface AITrainingOverview {
  candidates: AITrainingCandidate[];
  exports: AITrainingExport[];
  pendingCount: number;
  approvedCount: number;
  rejectedCount: number;
  exportedCount: number;
}

function getReasonLabel(reason: AITrainingCandidate["selectionReason"]) {
  switch (reason) {
    case "AdminRuledAiWrong":
      return { label: "Admin xác định AI sai", variant: "red" as const };
    case "UserDisagreedWithAi":
      return { label: "Mâu thuẫn câu trả lời", variant: "amber" as const };
    case "LowConfidenceBand":
      return { label: "Độ tin cậy 0.30–0.60", variant: "blue" as const };
    case "RareClass":
      return { label: "Lớp hiếm (Thang máy / WC)", variant: "teal" as const };
  }
}

function getStatusBadge(status: AITrainingCandidate["status"]) {
  switch (status) {
    case "Pending":
      return { label: "Chờ duyệt", variant: "amber" as const };
    case "Approved":
      return { label: "Đã duyệt xuất", variant: "teal" as const };
    case "Rejected":
      return { label: "Từ chối / Loại trừ", variant: "red" as const };
    case "Exported":
      return { label: "Đã xuất ZIP", variant: "neutral" as const };
  }
}

export default function AITrainingDataPage() {
  const [overview, setOverview] = useState<AITrainingOverview | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>("Pending");
  const [reasonFilter, setReasonFilter] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [lockedFlags, setLockedFlags] = useState<Record<string, boolean>>({});
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [exporting, setExporting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (statusFilter) qs.set("status", statusFilter);
      if (reasonFilter) qs.set("reason", reasonFilter);
      qs.set("limit", "60");
      const res = await apiRequest<AITrainingOverview>(
        `/api/v1/admin/ai-training?${qs.toString()}`,
        { noCache: true },
      );
      setOverview(res.data);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? `${err.message} (${err.code ?? err.status})`
          : "Không thể tải danh sách ứng viên huấn luyện.",
      );
    } finally {
      setLoading(false);
    }
  }, [statusFilter, reasonFilter]);

  useEffect(() => {
    setSelectedIds({});
    void loadData();
  }, [loadData]);

  const actionableCandidates = (overview?.candidates ?? []).filter(
    (c) => c.status !== "Exported",
  );
  const selectedCandidates = actionableCandidates.filter((c) => selectedIds[c.id]);
  const approvableSelected = selectedCandidates.filter(
    (c) => !Boolean(lockedFlags[c.id] ?? c.inLockedTestSet) && c.status !== "Approved",
  );
  const allActionableSelected =
    actionableCandidates.length > 0 &&
    selectedCandidates.length === actionableCandidates.length;

  const toggleSelectAll = () => {
    if (allActionableSelected) {
      setSelectedIds({});
      return;
    }
    const next: Record<string, boolean> = {};
    for (const cand of actionableCandidates) next[cand.id] = true;
    setSelectedIds(next);
  };

  const handleBulkReview = async (decision: "Approved" | "Rejected") => {
    const targets = decision === "Approved" ? approvableSelected : selectedCandidates;
    if (targets.length === 0) return;

    setBulkBusy(true);
    setFeedback(null);
    let okCount = 0;
    let failCount = 0;
    const skippedCount =
      decision === "Approved" ? selectedCandidates.length - targets.length : 0;

    for (const cand of targets) {
      const inLockedTestSet = Boolean(lockedFlags[cand.id] ?? cand.inLockedTestSet);
      try {
        await apiRequest<AITrainingCandidate>(
          `/api/v1/admin/ai-training/candidates/${cand.id}/review`,
          {
            method: "POST",
            body: {
              decision,
              inLockedTestSet,
              reviewNotes: inLockedTestSet
                ? "Đánh dấu thuộc bộ test thực địa khóa (chặn xuất)."
                : decision === "Approved"
                  ? "Duyệt hàng loạt: ảnh đạt kiểm tra quyền riêng tư & nhãn gợi ý."
                  : "Từ chối hàng loạt: loại khỏi tập huấn luyện.",
            },
          },
        );
        okCount++;
      } catch {
        failCount++;
      }
    }

    setSelectedIds({});
    setBulkBusy(false);

    const actionLabel = decision === "Approved" ? "duyệt xuất" : "từ chối";
    const skipNote = skippedCount > 0 ? ` (bỏ qua ${skippedCount} ảnh bị khóa/đã duyệt)` : "";
    if (failCount === 0) {
      setFeedback({
        ok: true,
        text: `Đã ${actionLabel} ${okCount} ảnh thành công${skipNote}.`,
      });
    } else {
      setFeedback({
        ok: okCount > 0,
        text: `Đã ${actionLabel} ${okCount}/${targets.length} ảnh (${failCount} lỗi)${skipNote}.`,
      });
    }
    await loadData();
  };

  const handleReview = async (
    candidate: AITrainingCandidate,
    decision: "Approved" | "Rejected",
  ) => {
    setBusyId(candidate.id);
    setFeedback(null);
    const inLockedTestSet = Boolean(lockedFlags[candidate.id]);
    try {
      await apiRequest<AITrainingCandidate>(
        `/api/v1/admin/ai-training/candidates/${candidate.id}/review`,
        {
          method: "POST",
          body: {
            decision,
            inLockedTestSet,
            reviewNotes: inLockedTestSet
              ? "Đánh dấu thuộc bộ test thực địa khóa (chặn xuất)."
              : decision === "Approved"
                ? "Ảnh đạt kiểm tra quyền riêng tư & nhãn gợi ý."
                : "Loại khỏi tập huấn luyện.",
          },
        },
      );
      setFeedback({
        ok: true,
        text: inLockedTestSet
          ? "Đã đánh dấu thuộc bộ test thực địa khóa và chặn xuất."
          : decision === "Approved"
            ? "Đã duyệt ứng viên sẵn sàng xuất YOLO ZIP."
            : "Đã từ chối ứng viên.",
      });
      await loadData();
    } catch (err) {
      setFeedback({
        ok: false,
        text:
          err instanceof ApiError
            ? `${err.message} (${err.code ?? err.status})`
            : "Không thể cập nhật trạng thái ứng viên.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleExportZip = async () => {
    setExporting(true);
    setFeedback(null);
    try {
      const { blob, headers } = await apiRequestBlob("/api/v1/admin/ai-training/exports", {
        method: "POST",
        body: {
          maxImages: 200,
          notes: "Web Admin pre-label YOLO export",
        },
      });
      const batchCode = headers.get("x-accessmap-export-batch") ?? `export-${Date.now()}`;
      const imageCount = headers.get("x-accessmap-image-count") ?? "?";
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${batchCode}.zip`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);

      setFeedback({
        ok: true,
        text: `Đã xuất batch ${batchCode} (${imageCount} ảnh + pre-label YOLO). Dán mã batch này vào DatasetVersion khi đăng ký model mới.`,
      });
      await loadData();
    } catch (err) {
      setFeedback({
        ok: false,
        text:
          err instanceof ApiError
            ? `${err.message} (${err.code ?? err.status})`
            : "Không thể xuất gói ZIP huấn luyện.",
      });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1400px] space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
            Hệ thống · Dữ liệu huấn luyện AI
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-950">
            Duyệt & Xuất dữ liệu huấn luyện AI
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">
            Chỉ các khung hình đã được người đóng góp cho phép dùng cho huấn luyện, đã che khuôn mặt và được kiểm duyệt viên phê duyệt mới được xuất sang gói YOLO kèm khung gợi ý để tinh chỉnh nhãn.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => void loadData()} disabled={loading}>
            <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />
            Làm mới
          </Button>
          <Button
            onClick={() => void handleExportZip()}
            disabled={exporting || (overview?.approvedCount ?? 0) === 0}
          >
            <Download className="size-4" />
            {exporting
              ? "Đang nén ZIP..."
              : `Xuất gói YOLO (.zip) (${overview?.approvedCount ?? 0})`}
          </Button>
        </div>
      </div>

      {/* Safeguards Banner */}
      <Card className="border-amber-200 bg-amber-50/70">
        <CardContent className="flex items-start gap-3 p-4 text-xs leading-5 text-amber-950">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-700" />
          <div className="space-y-1">
            <p className="font-semibold">Lưu ý khi duyệt ảnh huấn luyện</p>
            <p>
              Hệ thống đã che khuôn mặt tự động nhưng <strong>chưa che biển số xe</strong> — vui lòng kiểm tra kỹ ảnh trước khi duyệt. Không chọn ảnh thuộc bộ kiểm thử thực địa khóa; mỗi lần xuất tối đa <strong>200 ảnh</strong> và ảnh từ người rút đồng ý sẽ tự động bị loại ở các đợt xuất sau.
            </p>
          </div>
        </CardContent>
      </Card>

      {feedback ? (
        <div
          className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm ${
            feedback.ok
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-rose-200 bg-rose-50 text-rose-900"
          }`}
        >
          {feedback.ok ? (
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-700" />
          ) : (
            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-rose-700" />
          )}
          <span>{feedback.text}</span>
        </div>
      ) : null}

      {error ? (
        <Card className="border-rose-200 bg-rose-50/70">
          <CardContent className="py-4 text-sm text-rose-800">{error}</CardContent>
        </Card>
      ) : null}

      {/* Summary Counts & Filters */}
      {overview ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["Pending", `Chờ duyệt (${overview.pendingCount})`],
                ["Approved", `Đã duyệt (${overview.approvedCount})`],
                ["Exported", `Đã xuất (${overview.exportedCount})`],
                ["Rejected", `Từ chối (${overview.rejectedCount})`],
                ["", "Tất cả"],
              ] as const
            ).map(([value, label]) => (
              <Button
                key={label}
                size="sm"
                variant={statusFilter === value ? "default" : "outline"}
                onClick={() => setStatusFilter(value)}
              >
                {label}
              </Button>
            ))}
          </div>
          <select
            value={reasonFilter}
            onChange={(e) => setReasonFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
            aria-label="Lọc theo lý do chọn mẫu"
          >
            <option value="">Tất cả lý do chọn mẫu</option>
            <option value="AdminRuledAiWrong">Admin xác định AI sai</option>
            <option value="UserDisagreedWithAi">Mâu thuẫn câu trả lời</option>
            <option value="LowConfidenceBand">Độ tin cậy 0.30–0.60</option>
            <option value="RareClass">Lớp hiếm (Thang máy / WC)</option>
          </select>
        </div>
      ) : null}

      {/* Bulk Selection Bar */}
      {overview && actionableCandidates.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex cursor-pointer items-center gap-2 font-medium text-slate-800">
              <input
                type="checkbox"
                checked={allActionableSelected}
                onChange={toggleSelectAll}
                disabled={bulkBusy}
                className="size-4 rounded border-slate-300"
              />
              <span>
                {allActionableSelected
                  ? "Bỏ chọn tất cả"
                  : `Chọn tất cả (${actionableCandidates.length})`}
              </span>
            </label>
            {selectedCandidates.length > 0 ? (
              <span className="font-semibold text-emerald-700">
                Đã chọn {selectedCandidates.length} ảnh
              </span>
            ) : null}
          </div>
          {selectedCandidates.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                disabled={bulkBusy || approvableSelected.length === 0}
                onClick={() => void handleBulkReview("Approved")}
              >
                <CheckCircle2 className="size-3.5" />
                {bulkBusy
                  ? "Đang xử lý..."
                  : `Duyệt xuất (${approvableSelected.length})`}
              </Button>
              <Button
                size="sm"
                variant="danger"
                disabled={bulkBusy}
                onClick={() => void handleBulkReview("Rejected")}
              >
                <XCircle className="size-3.5" />
                {bulkBusy
                  ? "Đang xử lý..."
                  : `Từ chối (${selectedCandidates.length})`}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Candidates Grid */}
      {loading && !overview ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <Skeleton className="h-80 w-full rounded-xl" />
          <Skeleton className="h-80 w-full rounded-xl" />
          <Skeleton className="h-80 w-full rounded-xl" />
        </div>
      ) : overview && overview.candidates.length === 0 ? (
        <EmptyState
          title="Chưa có ảnh ứng viên ở bộ lọc hiện tại"
          description="Khi hồ sơ được người đóng góp cho phép dùng cho huấn luyện và thỏa tiêu chí chọn mẫu, tối đa 3 khung hình đã che mặt sẽ xuất hiện tại đây."
        />
      ) : overview ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {overview.candidates.map((cand) => {
            const reasonBadge = getReasonLabel(cand.selectionReason);
            const statusBadge = getStatusBadge(cand.status);
            const isLockedFlag = Boolean(lockedFlags[cand.id] ?? cand.inLockedTestSet);
            const isActionable = cand.status !== "Exported";
            const isSelected = Boolean(selectedIds[cand.id]);

            return (
              <Card
                key={cand.id}
                className={`flex flex-col overflow-hidden transition-shadow ${
                  isSelected ? "ring-2 ring-emerald-500" : ""
                }`}
              >
                <div className="relative aspect-video w-full bg-slate-900">
                  {isActionable ? (
                    <label className="absolute left-2 top-2 z-10 flex cursor-pointer items-center gap-1.5 rounded-md bg-white/95 px-2 py-1 text-[11px] font-semibold text-slate-800 shadow-sm backdrop-blur-sm">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={(e) =>
                          setSelectedIds((prev) => ({
                            ...prev,
                            [cand.id]: e.target.checked,
                          }))
                        }
                        disabled={bulkBusy}
                        className="size-3.5 rounded border-slate-300"
                      />
                      <span>Chọn</span>
                    </label>
                  ) : null}
                  {cand.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={cand.imageUrl}
                      alt={`Candidate ${cand.submissionCode ?? cand.id}`}
                      className="size-full object-contain"
                    />
                  ) : (
                    <div className="flex size-full items-center justify-center text-xs text-slate-400">
                      Không có URL xem trước (Object storage chưa cấu hình)
                    </div>
                  )}
                  {cand.boxes.map((box, idx) => (
                    <div
                      key={`${cand.id}-box-${idx}`}
                      className="pointer-events-none absolute border-2 border-emerald-400 bg-emerald-400/10"
                      style={{
                        left: `${Math.max(0, Math.min(100, box.x * 100))}%`,
                        top: `${Math.max(0, Math.min(100, box.y * 100))}%`,
                        width: `${Math.max(0, Math.min(100, box.width * 100))}%`,
                        height: `${Math.max(0, Math.min(100, box.height * 100))}%`,
                      }}
                    >
                      <span className="inline-block bg-emerald-600 px-1 py-0.5 text-[10px] font-semibold text-white">
                        {box.className}
                        {box.confidence != null ? ` ${formatPercent(box.confidence * 100, 0)}` : ""}
                      </span>
                    </div>
                  ))}
                </div>
                <CardHeader className="pb-2">
                  <div className="w-full space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <Badge variant={reasonBadge.variant}>{reasonBadge.label}</Badge>
                      <Badge variant={statusBadge.variant}>{statusBadge.label}</Badge>
                    </div>
                    <CardTitle className="text-sm">
                      {cand.locationName ?? "Địa điểm khảo sát"}{" "}
                      <span className="font-mono text-xs font-normal text-slate-500">
                        {cand.submissionCode ?? cand.submissionId.slice(0, 8)}
                      </span>
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Mô hình: <code>{cand.modelVersion}</code> ·{" "}
                      {cand.boxes.length} khung gợi ý
                      {cand.confidence != null
                        ? ` · Độ tin cậy ${formatPercent(cand.confidence * 100, 1)}`
                        : ""}
                    </CardDescription>
                  </div>
                </CardHeader>
                <CardContent className="mt-auto space-y-3 pt-0 text-xs">
                  {isActionable ? (
                    <>
                      <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-slate-700">
                        <input
                          type="checkbox"
                          checked={isLockedFlag}
                          onChange={(e) =>
                            setLockedFlags((prev) => ({
                              ...prev,
                              [cand.id]: e.target.checked,
                            }))
                          }
                          className="size-3.5 rounded border-slate-300"
                        />
                        <span>Thuộc bộ test thực địa khóa (chặn xuất)</span>
                      </label>
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          className="flex-1"
                          disabled={
                            bulkBusy ||
                            busyId === cand.id ||
                            isLockedFlag ||
                            cand.status === "Approved"
                          }
                          onClick={() => void handleReview(cand, "Approved")}
                        >
                          <CheckCircle2 className="size-3.5" />
                          Duyệt xuất
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          className="flex-1"
                          disabled={bulkBusy || busyId === cand.id}
                          onClick={() => void handleReview(cand, "Rejected")}
                        >
                          <XCircle className="size-3.5" />
                          Từ chối
                        </Button>
                      </div>
                    </>
                  ) : (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-slate-600">
                      Batch xuất: <code className="font-semibold">{cand.exportBatchCode ?? cand.exportBatchId}</code>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      ) : null}

      {/* Export History Audit */}
      {overview ? (
        <Card>
          <CardHeader>
            <div className="space-y-1">
              <CardTitle className="flex items-center gap-2 text-base">
                <Archive className="size-4 shrink-0 text-slate-700" />
                Nhật ký các đợt xuất dữ liệu huấn luyện
              </CardTitle>
              <CardDescription>
                Dùng mã đợt xuất (BatchCode) điền vào trường Phiên bản Dataset khi đăng ký mô hình mới sau khi huấn luyện lại.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {overview.exports.length === 0 ? (
              <EmptyState
                title="Chưa có đợt xuất dữ liệu nào"
                description="Duyệt ứng viên rồi bấm 'Xuất gói YOLO (.zip)' để tạo batch đầu tiên."
              />
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full min-w-[760px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 font-semibold uppercase text-slate-500">
                      <th className="px-3 py-2.5">BatchCode</th>
                      <th className="px-3 py-2.5">Số ảnh</th>
                      <th className="px-3 py-2.5">Phân bố lớp</th>
                      <th className="px-3 py-2.5">Mô hình nguồn</th>
                      <th className="px-3 py-2.5">ZIP SHA-256</th>
                      <th className="px-3 py-2.5">Thời gian</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {overview.exports.map((exp) => (
                      <tr key={exp.id}>
                        <td className="px-3 py-2.5 font-mono font-semibold text-slate-950">
                          {exp.batchCode}
                        </td>
                        <td className="px-3 py-2.5 font-semibold">
                          {formatNumber(exp.imageCount)}
                        </td>
                        <td className="px-3 py-2.5">
                          {Object.entries(exp.classCounts)
                            .map(([k, v]) => `${k}: ${v}`)
                            .join(" · ")}
                        </td>
                        <td className="px-3 py-2.5 font-mono">{exp.sourceModelVersion ?? "—"}</td>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-slate-500">
                          {exp.zipSha256.slice(0, 16)}…
                        </td>
                        <td className="px-3 py-2.5 text-slate-600">
                          {formatVietnamDateTime(exp.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
