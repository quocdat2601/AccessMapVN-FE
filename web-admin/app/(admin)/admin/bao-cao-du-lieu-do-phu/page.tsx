"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ChartNoAxesCombined, CheckCircle2, Download, FilePlus2, Info, RefreshCw, ShieldAlert } from "lucide-react";
import { apiRequest } from "@/shared/api/api-client";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/empty-state";
import { Progress } from "@/shared/ui/progress";
import { Skeleton } from "@/shared/ui/skeleton";

const CONFIGURED_REGIONS = [
  { id: "hcm-thu-duc-pilot", label: "TP. Thủ Đức (FPT & Vinhomes Grand Park)" },
  { id: "hcm-quan-1", label: "Quận 1 (Trung tâm TP.HCM)" },
  { id: "hcm-binh-thanh", label: "Quận Bình Thạnh (Landmark 81)" },
] as const;

const ALL_COVERAGE_FEATURES = ["Ramp", "Elevator", "EntranceDoor", "AccessibleRestroom"] as const;

interface FeatureBreakdown {
  key: string;
  label: string;
  supportedCount: number;
  percentage: number;
}

interface CategoryBreakdown {
  category: string;
  totalPlaces: number;
  verifiedPlaces: number;
}

interface CoverageSnapshot {
  id: string;
  title: string;
  region: string;
  category?: string | null;
  status: string;
  totalPlaces: number;
  verifiedPlaces: number;
  createdAt: string;
}

interface CoverageOverviewResponse {
  totalPlaces: number;
  verifiedPlaces: number;
  verifiedPercentage: number;
  featureBreakdown: FeatureBreakdown[];
  categoryBreakdown: CategoryBreakdown[];
  snapshots: CoverageSnapshot[];
}

interface CoverageReportDetailResponse {
  reportId: string;
  status: string;
  policyVersion: string;
  parametersHash: string;
  snapshotAt?: string | null;
  aggregation?: {
    status: string;
    failureCode?: string | null;
  } | null;
}

interface CoverageExportAccepted {
  reportId: string;
  exportId: string;
  status: string;
  statusUrl: string;
}

interface CoverageExportStatus {
  reportId: string;
  exportId: string;
  status: string;
  artifactId?: string | null;
  failureCode?: string | null;
}

interface CoverageDownloadLink {
  downloadUrl: string;
  expiresAt: string;
  format: string;
  sizeBytes: number;
  sha256: string;
}

interface QualityReportCountView {
  targetType: string;
  status: string;
  count: number | null;
  suppressed: boolean;
  reason: string;
  featureType?: string | null;
}

interface QualityCorrectionCountView {
  featureType?: string | null;
  correctionType: string;
  count: number | null;
  suppressed: boolean;
}

interface QualityFeatureChangeCountView {
  featureType: string;
  publishedCount: number | null;
  denominator: number | null;
  suppressed: boolean;
  floorNumber?: number | null;
  missingCount: number | null;
  scopeKind: string;
}

interface QualityInsightsResponse {
  regionId: string;
  snapshotAt: string;
  policyVersion: string;
  smallCellThreshold: number;
  disclaimer: string;
  warnings: string[];
  reports: QualityReportCountView[];
  corrections: QualityCorrectionCountView[];
  featureChanges: QualityFeatureChangeCountView[];
}

type ExportFormat = "CSV" | "GeoJSON" | "PDF";

function normalizeUtcMicrosecondIso(date = new Date()): string {
  return date.toISOString();
}

export default function CoverageReportsPage() {
  const [data, setData] = useState<CoverageOverviewResponse | null>(null);
  const [insights, setInsights] = useState<QualityInsightsResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<{ tone: "info" | "error"; text: string } | null>(null);

  const [selectedRegion, setSelectedRegion] = useState<string>(CONFIGURED_REGIONS[0].id);
  const [purpose, setPurpose] = useState("Báo cáo độ phủ tiếp cận định kỳ");
  const [isCreating, setIsCreating] = useState(false);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const triggerReload = useCallback(() => {
    setIsLoading(true);
    setReloadToken((prev) => prev + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function fetchOverview() {
      try {
        const [covRes, insightsRes] = await Promise.all([
          apiRequest<CoverageOverviewResponse>("/api/v1/admin/coverage-reports"),
          apiRequest<QualityInsightsResponse>(
            `/api/v1/admin/quality-insights?regionId=${encodeURIComponent(selectedRegion)}`,
          ).catch(() => null),
        ]);
        if (!cancelled) {
          setData(covRes.data);
          setInsights(insightsRes?.data ?? null);
          setError(null);
        }
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : "Không thể tải báo cáo độ phủ dữ liệu.");
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    void fetchOverview();
    return () => {
      cancelled = true;
    };
  }, [reloadToken, selectedRegion]);

  async function handleCreateSnapshot(event: FormEvent) {
    event.preventDefault();
    if (!purpose.trim() || !selectedRegion.trim()) return;
    setIsCreating(true);
    setStatusNotice(null);
    try {
      await apiRequest<{ reportId: string; status: string }>("/api/v1/admin/coverage-reports", {
        method: "POST",
        body: {
          regionId: selectedRegion,
          timeMode: "AsOf",
          from: null,
          to: normalizeUtcMicrosecondIso(),
          featureTypes: [...ALL_COVERAGE_FEATURES],
          purpose: purpose.trim(),
        },
      });
      setStatusNotice({
        tone: "info",
        text: "Đã gửi yêu cầu tổng hợp bản chụp. Hangfire Worker đang xử lý số liệu bất biến...",
      });
      triggerReload();
      setTimeout(() => setReloadToken((prev) => prev + 1), 2500);
    } catch (cause) {
      setStatusNotice({
        tone: "error",
        text: cause instanceof Error ? cause.message : "Không thể tạo bản chụp báo cáo.",
      });
    } finally {
      setIsCreating(false);
    }
  }

  async function handleReviewSnapshot(reportId: string) {
    setReviewingId(reportId);
    setStatusNotice(null);
    try {
      const detailRes = await apiRequest<CoverageReportDetailResponse>(
        `/api/v1/admin/coverage-reports/${encodeURIComponent(reportId)}`,
      );
      const detail = detailRes.data;
      if (!detail.snapshotAt) {
        throw new Error(
          detail.aggregation?.status === "Failed"
            ? `Tổng hợp snapshot thất bại (${detail.aggregation.failureCode ?? "FAILED"}).`
            : "Bản chụp đang được worker tổng hợp. Vui lòng làm mới sau vài giây.",
        );
      }
      await apiRequest(`/api/v1/admin/coverage-reports/${encodeURIComponent(reportId)}/review`, {
        method: "POST",
        body: {
          snapshotAt: detail.snapshotAt,
          parametersHash: detail.parametersHash,
          policyVersion: detail.policyVersion,
          decisionNote: "Đã đối soát số liệu trước khi kết xuất",
        },
      });
      setStatusNotice({ tone: "info", text: "Đã phê duyệt bản chụp báo cáo. Bạn có thể kết xuất CSV / GeoJSON / PDF." });
      triggerReload();
    } catch (cause) {
      setStatusNotice({
        tone: "error",
        text: cause instanceof Error ? cause.message : "Không thể phê duyệt bản chụp.",
      });
    } finally {
      setReviewingId(null);
    }
  }

  async function handleExport(reportId: string, format: ExportFormat) {
    const key = `${reportId}:${format}`;
    setDownloadingKey(key);
    setStatusNotice(null);
    try {
      const exportAccepted = await apiRequest<CoverageExportAccepted>(
        `/api/v1/admin/coverage-reports/${encodeURIComponent(reportId)}/exports`,
        {
          method: "POST",
          body: {
            format,
            purpose: "Kết xuất dữ liệu độ phủ tiếp cận phục vụ kiểm duyệt & cộng tác",
          },
        },
      );

      let artifactId: string | null = null;
      for (let attempt = 0; attempt < 20; attempt += 1) {
        const statusRes = await apiRequest<CoverageExportStatus>(
          `/api/v1/admin/coverage-reports/${encodeURIComponent(reportId)}/exports/${encodeURIComponent(exportAccepted.data.exportId)}`,
        );
        if (statusRes.data.status === "Ready" && statusRes.data.artifactId) {
          artifactId = statusRes.data.artifactId;
          break;
        }
        if (statusRes.data.status === "Failed") {
          throw new Error(`Kết xuất ${format} thất bại (${statusRes.data.failureCode ?? "RENDER_FAILED"}).`);
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }

      if (!artifactId) {
        throw new Error(`Tệp ${format} đang được kết xuất trên worker. Vui lòng thử tải lại sau ít giây.`);
      }

      const dlRes = await apiRequest<CoverageDownloadLink>(
        `/api/v1/admin/coverage-reports/${encodeURIComponent(reportId)}/downloads/${encodeURIComponent(artifactId)}`,
      );
      const anchor = document.createElement("a");
      anchor.href = dlRes.data.downloadUrl;
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      anchor.download = `accessmap-coverage-${reportId.slice(0, 8)}.${format === "GeoJSON" ? "geojson" : format.toLowerCase()}`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setStatusNotice({ tone: "info", text: `Đã sẵn sàng tải tệp ${format} (${dlRes.data.sizeBytes.toLocaleString("vi-VN")} bytes).` });
      triggerReload();
    } catch (cause) {
      setStatusNotice({
        tone: "error",
        text: cause instanceof Error ? cause.message : `Lỗi khi kết xuất tệp ${format}.`,
      });
    } finally {
      setDownloadingKey(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[1400px] space-y-4 p-4 sm:p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-teal-700">Nền tảng · Thống kê tiếp cận</p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-extrabold text-slate-950">
            <ChartNoAxesCombined className="size-6 text-teal-700" />
            Báo cáo Dữ liệu & Độ phủ tiếp cận
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Theo dõi tỷ lệ địa điểm đã thẩm định theo tiêu chí QCVN 10:2024/BXD, đối soát Quality Insights và xuất CSV / GeoJSON / PDF.
          </p>
        </div>
        <Button variant="outline" onClick={triggerReload} disabled={isLoading}>
          <RefreshCw className={`size-4 ${isLoading ? "animate-spin" : ""}`} />
          Làm mới
        </Button>
      </header>

      {statusNotice && (
        <div
          role={statusNotice.tone === "error" ? "alert" : "status"}
          className={`flex items-center gap-2 rounded-lg border px-4 py-3 text-sm ${
            statusNotice.tone === "error"
              ? "border-red-200 bg-red-50 text-red-700"
              : "border-teal-200 bg-teal-50 text-teal-800"
          }`}
        >
          <ShieldAlert className="size-4 shrink-0" />
          <span>{statusNotice.text}</span>
        </div>
      )}

      {isLoading ? (
        <div className="space-y-4">
          <Skeleton className="h-28" />
          <Skeleton className="h-64" />
        </div>
      ) : error || !data ? (
        <EmptyState title="Không tải được thống kê độ phủ" description={error ?? "Đã xảy ra lỗi kết nối máy chủ."} />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Card>
              <CardContent className="p-5">
                <p className="text-xs font-semibold uppercase text-slate-500">Tổng số địa điểm Active</p>
                <p className="mt-2 text-3xl font-extrabold text-slate-950">{data.totalPlaces}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-5">
                <p className="text-xs font-semibold uppercase text-slate-500">Địa điểm đã có thẩm định</p>
                <p className="mt-2 text-3xl font-extrabold text-teal-700">{data.verifiedPlaces}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-5">
                <p className="text-xs font-semibold uppercase text-slate-500">Tỷ lệ độ phủ xác minh</p>
                <p className="mt-2 text-3xl font-extrabold text-amber-600">{data.verifiedPercentage}%</p>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Tỷ lệ đáp ứng theo tiêu chí tiếp cận</CardTitle>
                <CardDescription>Số lượng địa điểm có dữ liệu đối chiếu trên tổng số địa điểm đang hoạt động</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {data.featureBreakdown.map((item) => (
                  <div key={item.key} className="space-y-1.5">
                    <div className="flex justify-between text-sm">
                      <span className="font-semibold text-slate-800">{item.label}</span>
                      <span className="text-slate-600">
                        {item.supportedCount} địa điểm ({item.percentage}%)
                      </span>
                    </div>
                    <Progress value={item.percentage} />
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Độ phủ theo khu vực / quận</CardTitle>
                <CardDescription>Phân bổ địa điểm đã kiểm định theo khu vực hành chính</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-2.5">
                  {data.categoryBreakdown.map((cat) => (
                    <div key={cat.category} className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/60 px-3 py-2 text-sm">
                      <span className="font-medium text-slate-800">{cat.category}</span>
                      <span className="text-slate-600">
                        <strong className="text-teal-700">{cat.verifiedPlaces}</strong> / {cat.totalPlaces} đã xác minh
                      </span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>

          {insights && (
            <Card>
              <CardHeader>
                <CardTitle>Quality Insights — Báo cáo thô vs. Đã xác nhận sửa lỗi ({insights.regionId})</CardTitle>
                <CardDescription>
                  Chính sách {insights.policyVersion} · Ngưỡng ẩn nhóm nhỏ: {insights.smallCellThreshold}
                  {insights.warnings.length > 0 ? ` · ${insights.warnings.join(", ")}` : ""}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-start gap-2 rounded-lg border border-teal-200 bg-teal-50/70 px-3.5 py-2.5 text-xs text-teal-900">
                  <Info className="mt-0.5 size-4 shrink-0 text-teal-700" />
                  <span>{insights.disclaimer}</span>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-lg border border-slate-200 p-3">
                    <p className="text-xs text-slate-500">Nhóm báo cáo cộng đồng</p>
                    <p className="mt-1 text-2xl font-bold text-slate-900">
                      {insights.reports.some((r) => r.suppressed)
                        ? "Có nhóm ẩn"
                        : insights.reports.reduce((acc, r) => acc + (r.count ?? 0), 0)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 p-3">
                    <p className="text-xs text-slate-500">Chỉnh sửa đã được Admin xác nhận</p>
                    <p className="mt-1 text-2xl font-bold text-teal-700">
                      {insights.corrections.some((c) => c.suppressed)
                        ? "Có nhóm ẩn"
                        : insights.corrections.reduce((acc, c) => acc + (c.count ?? 0), 0)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 p-3">
                    <p className="text-xs text-slate-500">Đơn vị thiếu quan sát tiện ích</p>
                    <p className="mt-1 text-2xl font-bold text-amber-600">
                      {insights.featureChanges.some((f) => f.suppressed)
                        ? "Có nhóm ẩn"
                        : insights.featureChanges.reduce((acc, f) => acc + (f.missingCount ?? 0), 0)}
                    </p>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                        <th className="py-2 pr-3">Hạng mục tiện ích</th>
                        <th className="py-2 px-3">Phạm vi</th>
                        <th className="py-2 px-3 text-right">Đã công bố</th>
                        <th className="py-2 px-3 text-right">Tổng phạm vi</th>
                        <th className="py-2 px-3 text-right">Chưa quan sát</th>
                        <th className="py-2 pl-3 text-right">Quyền riêng tư nhóm nhỏ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {insights.featureChanges.map((item, idx) => (
                        <tr key={`${item.featureType}-${item.scopeKind}-${idx}`}>
                          <td className="py-2.5 pr-3 font-medium text-slate-900">{item.featureType}</td>
                          <td className="py-2.5 px-3 text-slate-600">{item.scopeKind}</td>
                          <td className="py-2.5 px-3 text-right text-slate-700">
                            {item.suppressed ? "Đã ẩn" : item.publishedCount ?? 0}
                          </td>
                          <td className="py-2.5 px-3 text-right text-slate-700">
                            {item.suppressed ? "Đã ẩn" : item.denominator ?? 0}
                          </td>
                          <td className="py-2.5 px-3 text-right font-semibold text-amber-700">
                            {item.suppressed ? "Đã ẩn" : item.missingCount ?? 0}
                          </td>
                          <td className="py-2.5 pl-3 text-right">
                            <Badge variant={item.suppressed ? "amber" : "neutral"}>
                              {item.suppressed ? "Small-cell suppressed" : "Đạt ngưỡng"}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Tạo bản chụp, Phê duyệt & Kết xuất CSV / GeoJSON / PDF</CardTitle>
              <CardDescription>Tạo snapshot bất biến theo vùng cấu hình, phê duyệt trước khi xuất và tải định dạng cần thiết</CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <form onSubmit={handleCreateSnapshot} className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-4">
                <div className="sm:col-span-2">
                  <label htmlFor="coverage-purpose" className="mb-1 block text-xs font-medium text-slate-700">
                    Mục đích báo cáo
                  </label>
                  <input
                    id="coverage-purpose"
                    value={purpose}
                    onChange={(e) => setPurpose(e.target.value)}
                    placeholder="Mục đích báo cáo độ phủ"
                    required
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="coverage-region" className="mb-1 block text-xs font-medium text-slate-700">
                    Khu vực thống kê
                  </label>
                  <select
                    id="coverage-region"
                    value={selectedRegion}
                    onChange={(e) => setSelectedRegion(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                  >
                    {CONFIGURED_REGIONS.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-end">
                  <Button type="submit" disabled={isCreating} className="h-10 w-full">
                    <FilePlus2 className="size-4" />
                    {isCreating ? "Đang gửi..." : "Tạo snapshot"}
                  </Button>
                </div>
              </form>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                      <th className="py-2.5 pr-3">Tiêu đề báo cáo</th>
                      <th className="py-2.5 px-3">Khu vực</th>
                      <th className="py-2.5 px-3">Trạng thái</th>
                      <th className="py-2.5 px-3 text-right">Đã xác minh / Tổng</th>
                      <th className="py-2.5 pl-3 text-right">Phê duyệt & Xuất file</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.snapshots.map((snap) => {
                      const canExport =
                        snap.status === "Reviewed" ||
                        snap.status === "Exported" ||
                        snap.status === "SharedRecorded";
                      return (
                        <tr key={snap.id}>
                          <td className="py-3 pr-3 font-semibold text-slate-900">{snap.title}</td>
                          <td className="py-3 px-3 text-slate-600">
                            {snap.region} {snap.category ? `· ${snap.category}` : ""}
                          </td>
                          <td className="py-3 px-3">
                            <Badge variant={canExport ? "teal" : "amber"}>
                              {snap.status}
                            </Badge>
                          </td>
                          <td className="py-3 px-3 text-right text-slate-700">
                            {snap.verifiedPlaces} / {snap.totalPlaces}
                          </td>
                          <td className="py-3 pl-3 text-right">
                            <div className="flex flex-wrap justify-end gap-1.5">
                              {snap.id !== "live-default" && snap.status === "Generated" && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={reviewingId === snap.id}
                                  onClick={() => void handleReviewSnapshot(snap.id)}
                                >
                                  <CheckCircle2 className="size-3.5" />
                                  {reviewingId === snap.id ? "Đang duyệt..." : "Duyệt"}
                                </Button>
                              )}
                              {(["CSV", "GeoJSON", "PDF"] as const).map((fmt) => {
                                const dlKey = `${snap.id}:${fmt}`;
                                return (
                                  <Button
                                    key={fmt}
                                    size="sm"
                                    variant="outline"
                                    disabled={!canExport || downloadingKey === dlKey}
                                    title={canExport ? `Xuất tệp ${fmt}` : "Cần duyệt bản chụp trước khi xuất tệp"}
                                    onClick={() => void handleExport(snap.id, fmt)}
                                  >
                                    <Download className="size-3.5" />
                                    {downloadingKey === dlKey ? "..." : fmt}
                                  </Button>
                                );
                              })}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
