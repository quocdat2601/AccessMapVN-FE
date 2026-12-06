import {
  CircleCheckBig,
  ClockAlert,
  Inbox,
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

export function MetricCard({ metric }: { metric: DashboardMetric }) {
  const Icon = icons[metric.icon];
  const isResolutionMetric = metric.id === "processing-time" || metric.id === "on-time";
  const numberFormat = isResolutionMetric ? { maximumFractionDigits: 1 } : undefined;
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
