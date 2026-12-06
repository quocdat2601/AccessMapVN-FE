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
  suppressionKind?: "InsufficientSamples" | "PrivacySuppressed" | null;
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
  const [selectedRegion, setSelectedRegion] = useState("");
  const [regionIds, setRegionIds] = useState<string[]>([]);
  const [insightError, setInsightError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void apiRequest<string[]>("/api/v1/admin/quality-insights/regions")
      .then(({ data: ids }) => {
        if (!active) return;
        setRegionIds(ids);
        setSelectedRegion(ids.includes("hcm-thu-duc-pilot") ? "hcm-thu-duc-pilot" : ids[0] ?? "");
      })
      .catch(() => {
        if (active) setInsightError("Không thể tải danh mục khu vực đối soát.");
      });
    return () => { active = false; };
  }, []);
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
          selectedRegion ? apiRequest<QualityInsightsResponse>(
            `/api/v1/admin/quality-insights?regionId=${encodeURIComponent(selectedRegion)}`,
          ).catch(() => null) : null,
        ]);
        if (!cancelled) {
          setData(covRes.data);
          setInsights(insightsRes?.data ?? null);
          if (selectedRegion) setInsightError(insightsRes ? null : "Không thể tải dữ liệu đối soát cho khu vực này.");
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

          {(insights || insightError || regionIds.length > 0) && (
            <Card>
              <CardHeader className="flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle>
                    Đối soát chất lượng dữ liệu
                  </CardTitle>
                  <CardDescription>
                    Theo dõi mức độ đầy đủ dữ liệu theo hạng mục và phạm vi.
                  </CardDescription>
                </div>
                <select
                  aria-label="Chọn khu vực đối soát"
                  value={selectedRegion}
                  onChange={(e) => setSelectedRegion(e.target.value)}
                  className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700"
                >
                  {regionIds.map((id) => (
                    <option key={id} value={id}>
                      {REGION_LABELS[id] ?? id}
                    </option>
                  ))}
                </select>
              </CardHeader>
              <CardContent className="space-y-4">
                {insightError && <p role="alert" className="text-sm text-rose-700">{insightError}</p>}
                {insights?.regionId === selectedRegion && <>
                <div className="flex items-start gap-2 rounded-lg border border-teal-200 bg-teal-50/70 px-3.5 py-2.5 text-xs leading-5 text-teal-900">
                  <Info className="mt-0.5 size-4 shrink-0 text-teal-700" />
                  <span>
                    Chỉ hiển thị số liệu đáp ứng ngưỡng {insights.smallCellThreshold} mẫu và quy tắc ẩn ô bổ sung. Dấu gạch ngang biểu thị dữ liệu đã ẩn.
                  </span>
                </div>

                {(() => {
                  const sortedChanges = [...insights.featureChanges].sort(
                    (a, b) => a.featureType.localeCompare(b.featureType)
                      || a.scopeKind.localeCompare(b.scopeKind)
                      || (a.floorNumber ?? 0) - (b.floorNumber ?? 0),
                  );
                  if (sortedChanges.length === 0) {
                    return <p className="text-sm text-slate-500">Chưa có quan sát độ phủ cho khu vực này.</p>;
                  }
                  return (
                    <>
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
                                  {sortedChanges[idx - 1]?.featureType !== item.featureType && (FEATURE_LABELS[item.featureType] ?? item.featureType)}
                                </td>
                                <td className="py-2.5 px-3 text-slate-600">
                                  {SCOPE_LABELS[item.scopeKind] ?? item.scopeKind}
                                  {item.floorNumber != null && ` · Tầng ${formatNumber(item.floorNumber)}`}
                                </td>
                                <td className="py-2.5 px-3 text-right font-semibold text-teal-700">
                                  {item.suppressed ? "—" : item.publishedCount ?? "—"}
                                </td>
                                <td className="py-2.5 px-3 text-right text-slate-700">
                                  {item.suppressed ? "—" : item.denominator ?? "—"}
                                </td>
                                <td className="py-2.5 px-3 text-right font-semibold text-amber-700">
                                  {item.suppressed ? "—" : item.missingCount ?? "—"}
                                </td>
                                <td className="py-2.5 pl-3 text-right">
                                  <Badge variant={item.suppressed ? "neutral" : "teal"}>
                                    {item.suppressed
                                      ? (item.suppressionKind === "InsufficientSamples" ? "Chưa đủ mẫu" : "Ẩn để bảo vệ riêng tư")
                                      : (item.publishedCount === 0 ? "0 công bố trong kỳ" : "Đủ dữ liệu hiển thị")}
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
                </>}
              </CardContent>
            </Card>
          )}

        </>
      )}
    </div>
  );
}
