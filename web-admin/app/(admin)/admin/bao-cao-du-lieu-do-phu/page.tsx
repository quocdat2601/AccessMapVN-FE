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

const REGION_LABELS: Record<string, string> = {
  "hcm-thu-duc-pilot": "TP. Thủ Đức (FPT & Vinhomes Grand Park)",
  "hcm-quan-1": "Quận 1 (Trung tâm TP.HCM)",
  "hcm-binh-thanh": "Quận Bình Thạnh",
  "VN-HCM": "TP. Hồ Chí Minh",
};

const FEATURE_LABELS: Record<string, string> = {
  Ramp: "Ram dốc lối vào",
  Elevator: "Thang máy tiếp cận",
  EntranceDoor: "Cửa ra vào chuẩn",
  AccessibleRestroom: "Nhà vệ sinh tiếp cận",
  TactilePaving: "Đường dẫn xúc giác",
  AccessibleParking: "Bãi đỗ xe tiếp cận",
};

const SCOPE_LABELS: Record<string, string> = {
  BuildingGeneral: "Toàn công trình",
  Entrance: "Lối vào chính",
  Floor: "Theo tầng",
  Restroom: "Khu vệ sinh",
};

const SNAPSHOT_STATUS_LABELS: Record<string, string> = {
  Requested: "Đang chờ xử lý",
  Aggregating: "Đang tổng hợp",
  Generated: "Sẵn sàng xuất",
  Reviewed: "Sẵn sàng xuất",
  Exported: "Đã xuất file",
  SharedRecorded: "Đã phát hành",
  Failed: "Lỗi tổng hợp",
};

function formatSnapshotTime(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function groupCleanDistrictBreakdown(items: CategoryBreakdown[]): CategoryBreakdown[] {
  const valid: CategoryBreakdown[] = [];
  let otherTotal = 0;
  let otherVerified = 0;

  for (const item of items) {
    const label = (item.category ?? "").trim();
    // Gộp các chuỗi số nhà/mã hẻm bị tách nhầm từ địa chỉ thô (vd: "11BIS", "175/10-12", "2")
    const looksLikeHouseNumber = !label || label.length < 3 || /^\d/.test(label);
    if (looksLikeHouseNumber) {
      otherTotal += item.totalPlaces;
      otherVerified += item.verifiedPlaces;
    } else {
      valid.push(item);
    }
  }

  if (otherTotal > 0) {
    valid.push({
      category: "Khu vực khác / Chưa chuẩn hóa",
      totalPlaces: otherTotal,
      verifiedPlaces: otherVerified,
    });
  }

  return valid;
}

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
  const [snapshotToInput, setSnapshotToInput] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const triggerReload = useCallback(() => {
    setIsLoading(true);
    setReloadToken((prev) => prev + 1);
  }, []);

  const refreshSilently = useCallback(() => {
    setReloadToken((prev) => prev + 1);
  }, []);

  useEffect(() => {
    if (!statusNotice) return;
    const timer = setTimeout(() => setStatusNotice(null), 4500);
    return () => clearTimeout(timer);
  }, [statusNotice]);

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
      const targetTo = snapshotToInput
        ? normalizeUtcMicrosecondIso(new Date(snapshotToInput))
        : normalizeUtcMicrosecondIso();
      await apiRequest<{ reportId: string; status: string }>("/api/v1/admin/coverage-reports", {
        method: "POST",
        idempotencyKey: crypto.randomUUID(),
        body: {
          regionId: selectedRegion,
          timeMode: "AsOf",
          from: null,
          to: targetTo,
          featureTypes: [...ALL_COVERAGE_FEATURES],
          purpose: purpose.trim(),
        },
      });
      setStatusNotice({
        tone: "info",
        text: "Đã tạo bản chụp. Worker đang tổng hợp số liệu...",
      });
      refreshSilently();
      setTimeout(() => refreshSilently(), 2500);
    } catch (cause) {
      setStatusNotice({
        tone: "error",
        text: cause instanceof Error ? cause.message : "Không thể tạo bản chụp báo cáo.",
      });
    } finally {
      setIsCreating(false);
    }
  }

  async function handleExport(reportId: string, format: ExportFormat, needsAutoReview = false) {
    const key = `${reportId}:${format}`;
    setDownloadingKey(key);
    setStatusNotice(null);
    try {
      if (needsAutoReview) {
        const detailRes = await apiRequest<CoverageReportDetailResponse>(
          `/api/v1/admin/coverage-reports/${encodeURIComponent(reportId)}`,
        );
        const detail = detailRes.data;
        if (!detail.snapshotAt) {
          throw new Error(
            detail.aggregation?.status === "Failed"
              ? `Tổng hợp snapshot thất bại (${detail.aggregation.failureCode ?? "FAILED"}).`
              : "Bản chụp đang được worker tổng hợp. Vui lòng thử lại sau vài giây.",
          );
        }
        await apiRequest(`/api/v1/admin/coverage-reports/${encodeURIComponent(reportId)}/review`, {
          method: "POST",
          body: {
            snapshotAt: detail.snapshotAt,
            parametersHash: detail.parametersHash,
            policyVersion: detail.policyVersion,
            decisionNote: "Admin xác nhận xuất báo cáo trực tiếp",
          },
        });
      }

      const exportAccepted = await apiRequest<CoverageExportAccepted>(
        `/api/v1/admin/coverage-reports/${encodeURIComponent(reportId)}/exports`,
        {
          method: "POST",
          idempotencyKey: crypto.randomUUID(),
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
      refreshSilently();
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
                  {groupCleanDistrictBreakdown(data.categoryBreakdown).map((cat) => (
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
              <CardHeader className="flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle>
                    Đối soát chất lượng dữ liệu — {REGION_LABELS[insights.regionId] ?? insights.regionId}
                  </CardTitle>
                  <CardDescription>
                    Theo dõi mức độ đầy đủ dữ liệu theo từng hạng mục (ẩn số liệu nhóm có ít hơn {insights.smallCellThreshold} mẫu để bảo vệ riêng tư)
                  </CardDescription>
                </div>
                <select
                  aria-label="Chọn khu vực đối soát"
                  value={selectedRegion}
                  onChange={(e) => setSelectedRegion(e.target.value)}
                  className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700"
                >
                  {CONFIGURED_REGIONS.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-start gap-2 rounded-lg border border-teal-200 bg-teal-50/70 px-3.5 py-2.5 text-xs leading-5 text-teal-900">
                  <Info className="mt-0.5 size-4 shrink-0 text-teal-700" />
                  <span>
                    Bảng này giúp Admin biết hạng mục nào đang thiếu khảo sát thực tế. Các dòng ghi <strong>Chưa đủ {insights.smallCellThreshold} mẫu</strong> là do khu vực đó chưa có đủ {insights.smallCellThreshold} địa điểm/quan sát theo quy tắc bảo mật thống kê trong đặc tả.
                  </span>
                </div>

                {(() => {
                  const sortedChanges = [...insights.featureChanges].sort(
                    (a, b) => Number(a.suppressed) - Number(b.suppressed),
                  );
                  const visibleChanges = sortedChanges.filter((f) => !f.suppressed);
                  const totalPublishedInVisible = visibleChanges.reduce((acc, f) => acc + (f.publishedCount ?? 0), 0);
                  const totalMissingInVisible = visibleChanges.reduce((acc, f) => acc + (f.missingCount ?? 0), 0);
                  const visibleReports = insights.reports.filter((r) => !r.suppressed);
                  const visibleCorrections = insights.corrections.filter((c) => !c.suppressed);

                  return (
                    <>
                      <div className="grid gap-3 sm:grid-cols-3">
                        <div className="rounded-lg border border-slate-200 p-3">
                          <p className="text-xs text-slate-500">Hạng mục đủ ngưỡng thống kê</p>
                          <p className="mt-1 text-xl font-bold text-slate-900">
                            {visibleChanges.length} / {insights.featureChanges.length} phạm vi
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            {visibleReports.length > 0
                              ? `${visibleReports.reduce((acc, r) => acc + (r.count ?? 0), 0)} báo cáo đủ ngưỡng`
                              : `Các nhóm báo cáo đang < ${insights.smallCellThreshold} mẫu`}
                          </p>
                        </div>
                        <div className="rounded-lg border border-slate-200 p-3">
                          <p className="text-xs text-slate-500">Đã công bố (nhóm đạt ngưỡng)</p>
                          <p className="mt-1 text-xl font-bold text-teal-700">
                            {totalPublishedInVisible} hạng mục
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            {visibleCorrections.length > 0
                              ? `${visibleCorrections.reduce((acc, c) => acc + (c.count ?? 0), 0)} chỉnh sửa đã duyệt`
                              : "Chưa phát sinh chỉnh sửa vượt ngưỡng"}
                          </p>
                        </div>
                        <div className="rounded-lg border border-slate-200 p-3">
                          <p className="text-xs text-slate-500">Cần ưu tiên khảo sát thêm</p>
                          <p className="mt-1 text-xl font-bold text-amber-600">
                            {totalMissingInVisible} vị trí
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            Tính trên các phạm vi đã đủ {insights.smallCellThreshold}+ địa điểm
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
                              <th className="py-2 px-3 text-right">Tổng địa điểm</th>
                              <th className="py-2 px-3 text-right">Còn thiếu dữ liệu</th>
                              <th className="py-2 pl-3 text-right">Trạng thái thống kê</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {sortedChanges.map((item, idx) => (
                              <tr key={`${item.featureType}-${item.scopeKind}-${idx}`} className={item.suppressed ? "opacity-70" : "bg-emerald-50/30"}>
                                <td className="py-2.5 pr-3 font-medium text-slate-900">
                                  {FEATURE_LABELS[item.featureType] ?? item.featureType}
                                </td>
                                <td className="py-2.5 px-3 text-slate-600">
                                  {SCOPE_LABELS[item.scopeKind] ?? item.scopeKind}
                                </td>
                                <td className="py-2.5 px-3 text-right font-semibold text-teal-700">
                                  {item.suppressed ? "—" : item.publishedCount ?? 0}
                                </td>
                                <td className="py-2.5 px-3 text-right text-slate-700">
                                  {item.suppressed ? "—" : item.denominator ?? 0}
                                </td>
                                <td className="py-2.5 px-3 text-right font-semibold text-amber-700">
                                  {item.suppressed ? "—" : item.missingCount ?? 0}
                                </td>
                                <td className="py-2.5 pl-3 text-right">
                                  <Badge variant={item.suppressed ? "neutral" : "teal"}>
                                    {item.suppressed ? `Chưa đủ ${insights.smallCellThreshold} mẫu` : "Đủ dữ liệu hiển thị"}
                                  </Badge>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  );
                })()}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Tạo bản chụp (Snapshot) &amp; Kết xuất CSV / GeoJSON / PDF</CardTitle>
              <CardDescription>
                Quy trình: Tạo snapshot theo mốc thời gian → Worker tổng hợp số liệu → Tải tệp CSV / GeoJSON / PDF
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form onSubmit={handleCreateSnapshot} className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-12">
                <div className="sm:col-span-4">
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
                <div className="sm:col-span-3">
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
                <div className="sm:col-span-3">
                  <label htmlFor="coverage-snapshot-time" className="mb-1 block text-xs font-medium text-slate-700">
                    Mốc thời gian (trống = hiện tại)
                  </label>
                  <input
                    id="coverage-snapshot-time"
                    type="datetime-local"
                    value={snapshotToInput}
                    onChange={(e) => setSnapshotToInput(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                  />
                </div>
                <div className="flex items-end sm:col-span-2">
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
                      <th className="py-2.5 px-3">Thời gian tạo</th>
                      <th className="py-2.5 px-3">Trạng thái</th>
                      <th className="py-2.5 px-3 text-right">Đã xác minh / Tổng</th>
                      <th className="py-2.5 pl-3 text-right">Xuất file</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(() => {
                      const visibleSnapshots = data.snapshots.filter(
                        (snap) => !/^testing\s+failure/i.test(snap.title.trim()),
                      );
                      if (visibleSnapshots.length === 0) {
                        return (
                          <tr>
                            <td colSpan={6} className="py-6 text-center text-xs text-slate-500">
                              Chưa có bản chụp báo cáo nào. Hãy nhập mục đích và bấm «Tạo snapshot» ở trên.
                            </td>
                          </tr>
                        );
                      }
                      return visibleSnapshots.map((snap) => {
                        const canExport =
                          snap.status === "Generated" ||
                          snap.status === "Reviewed" ||
                          snap.status === "Exported" ||
                          snap.status === "SharedRecorded";
                        const needsAutoReview = snap.status === "Generated";
                        return (
                          <tr key={snap.id}>
                            <td className="py-3 pr-3 font-semibold text-slate-900">{snap.title}</td>
                            <td className="py-3 px-3 text-slate-600">
                              {REGION_LABELS[snap.region] ?? snap.region} {snap.category ? `· ${snap.category}` : ""}
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap text-xs text-slate-500">
                              {formatSnapshotTime(snap.createdAt)}
                            </td>
                            <td className="py-3 px-3">
                              <Badge variant={canExport ? "teal" : snap.status === "Failed" ? "red" : "amber"}>
                                {SNAPSHOT_STATUS_LABELS[snap.status] ?? snap.status}
                              </Badge>
                            </td>
                            <td className="py-3 px-3 text-right text-slate-700">
                              {snap.verifiedPlaces} / {snap.totalPlaces}
                            </td>
                            <td className="py-3 pl-3 text-right">
                              <div className="flex flex-wrap justify-end gap-1.5">
                                {(["CSV", "GeoJSON", "PDF"] as const).map((fmt) => {
                                  const dlKey = `${snap.id}:${fmt}`;
                                  return (
                                    <Button
                                      key={fmt}
                                      size="sm"
                                      variant="outline"
                                      disabled={!canExport || downloadingKey === dlKey}
                                      title={
                                        canExport
                                          ? `Xuất tệp ${fmt}`
                                          : "Đang chờ Worker tổng hợp xong"
                                      }
                                      onClick={() => void handleExport(snap.id, fmt, needsAutoReview)}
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
                      });
                    })()}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </>
      )}

      {statusNotice && (
        <div
          role={statusNotice.tone === "error" ? "alert" : "status"}
          className={`fixed bottom-5 right-5 z-50 flex max-w-md items-center gap-2.5 rounded-xl border px-4 py-3 text-sm font-medium shadow-lg ${
            statusNotice.tone === "error"
              ? "border-red-200 bg-red-50 text-red-800"
              : "border-teal-200 bg-white text-teal-900"
          }`}
        >
          {statusNotice.tone === "error" ? (
            <ShieldAlert className="size-4 shrink-0 text-red-600" />
          ) : (
            <CheckCircle2 className="size-4 shrink-0 text-teal-600" />
          )}
          <span className="flex-1">{statusNotice.text}</span>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            className="ml-1 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="Đóng thông báo"
          >
            ✕
          </button>
        </div>
      )}
    </div>
  );
}
