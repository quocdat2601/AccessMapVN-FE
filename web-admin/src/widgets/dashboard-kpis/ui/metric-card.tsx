import {
  ArrowDownRight,
  ArrowUpRight,
  CircleCheckBig,
  ClockAlert,
  Inbox,
  Minus,
  Timer,
} from "lucide-react";
import type { DashboardMetric } from "@/entities/dashboard";
import { Card } from "@/shared/ui/card";
import { cn } from "@/shared/lib/cn";

const icons = {
  inbox: Inbox,
  "clock-alert": ClockAlert,
  timer: Timer,
  "circle-check": CircleCheckBig,
};

const toneStyles = {
  normal: {
    icon: "bg-sky-50 text-sky-700",
    value: "text-slate-950",
    border: "border-l-4 border-l-sky-500",
  },
  warning: {
    icon: "bg-amber-50 text-amber-700",
    value: "text-slate-950",
    border: "border-l-4 border-l-amber-500",
  },
  critical: {
    icon: "bg-rose-50 text-rose-700",
    value: "text-rose-700",
    border: "border-l-4 border-l-rose-500",
  },
  positive: {
    icon: "bg-emerald-50 text-emerald-700",
    value: "text-emerald-800",
    border: "border-l-4 border-l-emerald-600",
  },
};

function isFavorable(metric: DashboardMetric) {
  if (metric.trendDirection === "flat") return null;
  return metric.id === "on-time"
    ? metric.trendDirection === "up"
    : metric.trendDirection === "down";
}

export function MetricCard({ metric }: { metric: DashboardMetric }) {
  const Icon = icons[metric.icon];
  const favorable = isFavorable(metric);
  const isOverdue = metric.id === "overdue";
  const isOnTime = metric.id === "on-time";
  const isResolutionMetric = metric.id === "processing-time" || isOnTime;
  const numberFormat = isResolutionMetric ? { maximumFractionDigits: 1 } : undefined;
  const badgeValue = metric.trend != null && Number.isFinite(metric.trend)
    ? metric.trend.toLocaleString("vi-VN", numberFormat)
    : null;
  const showBadge = badgeValue != null && (isOverdue || (isResolutionMetric && badgeValue !== "0" && badgeValue !== "-0"));
  const badgeTitle = isOverdue
    ? "Tỷ lệ vụ việc quá hạn trong tổng số vụ việc đang chờ xử lý."
    : isOnTime
      ? `${metric.comparison}. Giá trị là hiệu giữa tỷ lệ đúng hạn kỳ hiện tại và kỳ liền trước.`
      : metric.comparison;
  const TrendIcon =
    metric.trendDirection === "up"
      ? ArrowUpRight
      : metric.trendDirection === "down"
        ? ArrowDownRight
        : Minus;
  const styles = toneStyles[metric.tone];

  return (
    <Card
      className={cn(
        "p-3.5 transition hover:-translate-y-0.5 hover:shadow-md",
        styles.border,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div
          className={cn(
            "grid size-8 place-items-center rounded-lg",
            styles.icon,
          )}
        >
          <Icon className="size-4" strokeWidth={2} />
        </div>
        {showBadge && (
          <span
            title={badgeTitle}
            className={cn(
              "inline-flex items-center gap-0.5 rounded-full px-2 py-1 text-[11px] font-bold",
              isOverdue || favorable === false
                ? "bg-red-50 text-red-700"
                : favorable
                  ? "bg-emerald-50 text-emerald-700"
                  : "bg-slate-100 text-slate-500",
            )}
          >
            {!isOverdue && <TrendIcon className="size-3" />}
            {badgeValue}{metric.id === "processing-time" ? " phút" : "%"}
          </span>
        )}
      </div>
      <div className="mt-2.5 flex items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.07em] text-slate-500">
            {metric.label}
          </p>
          <p
            className={cn(
              "mt-1 font-extrabold leading-none tracking-tight",
              metric.value == null ? "text-base" : "text-[27px]",
              styles.value,
            )}
          >
            {metric.value == null ? "Chưa có dữ liệu" : metric.value.toLocaleString("vi-VN", numberFormat)}{" "}
            {metric.value != null && metric.unit && (
              <span className="text-base font-bold">{metric.unit}</span>
            )}
          </p>
        </div>
      </div>
      <p
        className="mt-2 truncate text-[11px] font-medium text-slate-500"
        title={metric.comparison}
      >
        {metric.supportingText}
      </p>
    </Card>
  );
}
