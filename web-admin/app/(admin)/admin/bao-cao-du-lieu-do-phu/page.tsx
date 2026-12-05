"use client";

import { useCallback, useEffect, useState } from "react";
import { ChartNoAxesCombined, Info, RefreshCw } from "lucide-react";
import { apiRequest } from "@/shared/api/api-client";
import { formatNumber, formatPercent } from "@/shared/lib/format";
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
  Ramp: "Đường dốc lối vào",
  Elevator: "Thang máy tiếp cận",
  EntranceDoor: "Lối vào tiếp cận",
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

interface CoverageOverviewResponse {
  totalPlaces: number;
  verifiedPlaces: number;
  verifiedPercentage: number;
  featureBreakdown: FeatureBreakdown[];
  categoryBreakdown: CategoryBreakdown[];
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

export default function CoverageReportsPage() {
  const [data, setData] = useState<CoverageOverviewResponse | null>(null);
  const [insights, setInsights] = useState<QualityInsightsResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedRegion, setSelectedRegion] = useState<string>(CONFIGURED_REGIONS[0].id);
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
            Theo dõi tỷ lệ địa điểm đã thẩm định theo tiêu chí QCVN 10:2024/BXD và đối soát chất lượng dữ liệu.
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
                <p className="text-xs font-semibold uppercase text-slate-500">Tổng số địa điểm đang hoạt động</p>
                <p className="mt-2 text-3xl font-extrabold text-slate-950">{formatNumber(data.totalPlaces)}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-5">
                <p className="text-xs font-semibold uppercase text-slate-500">Địa điểm đã có thẩm định</p>
                <p className="mt-2 text-3xl font-extrabold text-teal-700">{formatNumber(data.verifiedPlaces)}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-5">
                <p className="text-xs font-semibold uppercase text-slate-500">Tỷ lệ độ phủ xác minh</p>
                <p className="mt-2 text-3xl font-extrabold text-amber-600">{formatPercent(data.verifiedPercentage, 1)}</p>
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
                        {formatNumber(item.supportedCount)} địa điểm ({formatPercent(item.percentage, 1)})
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
                    Bảng này cho biết hạng mục nào còn thiếu khảo sát thực tế. Các dòng ghi <strong>Chưa đủ {insights.smallCellThreshold} mẫu</strong> là do khu vực đó chưa có đủ {insights.smallCellThreshold} địa điểm/quan sát theo quy tắc bảo mật thống kê trong đặc tả.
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

        </>
      )}
    </div>
  );
}
