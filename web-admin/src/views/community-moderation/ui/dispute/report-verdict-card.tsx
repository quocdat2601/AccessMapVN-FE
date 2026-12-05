"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import {
  reportReasonLabels,
  type DisputeDecisionInput,
  type DisputeRelatedReport,
} from "@/entities/community-moderation";
import { Badge } from "@/shared/ui/badge";

export type ReportOutcome = NonNullable<DisputeDecisionInput["reportOutcomes"]>[number];
export type ReportDraft = {
  version: number;
  outcome: "" | ReportOutcome["verificationOutcome"];
  finding: "" | ReportOutcome["findingType"];
  reason: string;
  publishMediaIds: string[];
};

const OUTCOMES: Array<{
  value: ReportOutcome["verificationOutcome"];
  label: string;
  activeClass: string;
}> = [
  {
    value: "ConfirmedValid",
    label: "Hợp lệ",
    activeClass: "border-teal-600 bg-teal-600 text-white",
  },
  {
    value: "ConfirmedInvalid",
    label: "Không hợp lệ",
    activeClass: "border-rose-600 bg-rose-600 text-white",
  },
  {
    value: "Duplicate",
    label: "Trùng lặp",
    activeClass: "border-amber-600 bg-amber-600 text-white",
  },
];

const selectClass =
  "h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100";

export function ReportVerdictCard({
  report,
  draft,
  onChange,
}: {
  report: DisputeRelatedReport;
  draft: ReportDraft;
  onChange: (patch: Partial<ReportDraft>) => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const charCount = Array.from(draft.reason.trim()).length;
  const isComplete =
    Boolean(draft.outcome) && Boolean(draft.finding) && charCount >= 10;

  return (
    <div
      className={`rounded-xl border transition ${
        draft.outcome === "ConfirmedValid"
          ? "border-teal-300 bg-teal-50/20"
          : draft.outcome === "ConfirmedInvalid"
            ? "border-rose-200 bg-rose-50/15"
            : "border-slate-200 bg-white"
      }`}
    >
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left"
      >
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-xs font-bold text-slate-900">
            {report.reporterDisplayName || "Người báo cáo"}
          </span>
          <span className="truncate text-[11px] text-slate-500">
            · {reportReasonLabels[report.reason] ?? report.reason}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {draft.outcome ? (
            <Badge
              variant={
                draft.outcome === "ConfirmedValid"
                  ? "teal"
                  : draft.outcome === "ConfirmedInvalid"
                    ? "red"
                    : "amber"
              }
            >
              {OUTCOMES.find((o) => o.value === draft.outcome)?.label}
            </Badge>
          ) : (
            <Badge variant="neutral">Chờ chọn</Badge>
          )}
          {expanded ? (
            <ChevronUp className="size-4 text-slate-400" />
          ) : (
            <ChevronDown className="size-4 text-slate-400" />
          )}
        </div>
      </button>

      {expanded && (
        <div className="space-y-2 border-t border-slate-100 px-3 pb-3 pt-2.5">
          <div className="grid grid-cols-3 gap-1.5" role="group" aria-label={`Kết quả báo cáo ${report.id}`}>
            {OUTCOMES.map((opt) => {
              const active = draft.outcome === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() =>
                    onChange({
                      outcome: opt.value,
                      ...(opt.value !== "ConfirmedValid" ? { publishMediaIds: [] } : {}),
                    })
                  }
                  className={`rounded-lg border px-2 py-1.5 text-[11px] font-bold transition ${
                    active
                      ? opt.activeClass
                      : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <select
            aria-label={`Phân loại kết luận ${report.id}`}
            required
            className={selectClass}
            value={draft.finding}
            onChange={(event) => {
              const value = event.target.value;
              if (
                value === "" ||
                value === "IncorrectAtObservation" ||
                value === "ChangedSinceObservation" ||
                value === "Other"
              ) {
                onChange({ finding: value });
              }
            }}
          >
            <option value="">Chọn phân loại kết luận...</option>
            <option value="IncorrectAtObservation">Dữ liệu gốc ban đầu bị sai</option>
            <option value="ChangedSinceObservation">Hiện trạng đã thay đổi</option>
            <option value="Other">Khác</option>
          </select>

          <div className="relative">
            <textarea
              aria-label={`Lý do kết quả báo cáo ${report.id}`}
              required
              minLength={10}
              maxLength={1500}
              className="min-h-[54px] w-full rounded-lg border border-slate-200 bg-white p-2 pb-5 text-xs outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
              placeholder="Lý do riêng (ít nhất 10 ký tự)..."
              value={draft.reason}
              onChange={(event) => onChange({ reason: event.target.value })}
            />
            <span
              className={`pointer-events-none absolute bottom-2 right-2 text-[10px] ${
                isComplete ? "font-semibold text-teal-600" : "text-slate-400"
              }`}
            >
              {charCount}/10+
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
