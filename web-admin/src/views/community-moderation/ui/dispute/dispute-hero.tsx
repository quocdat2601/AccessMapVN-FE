"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, Copy, MapPin } from "lucide-react";
import {
  disputeStatusLabels,
  featureLabels,
  formatAdminDate,
  publishedStatusLabels,
  type DisputeDetail,
} from "@/entities/community-moderation";
import { displayLabel, disputeReasonLabels } from "@/entities/community-moderation/lib/presentation";
import { Badge } from "@/shared/ui/badge";

export function DisputeHero({ data }: { data: DisputeDetail }) {
  const [copied, setCopied] = useState(false);
  const shortCode = `#${data.id.slice(0, 8).toUpperCase()}`;
  const statusBadgeVariant =
    data.status === "ResolvedBaseline" || data.status === "ResolvedUpdated"
      ? "teal"
      : data.status === "CorrectionPending"
        ? "amber"
        : "blue";
  const currentStatusText = data.publishedStatus
    ? publishedStatusLabels[data.publishedStatus] ?? data.publishedStatus
    : "Chưa có dữ liệu";

  function copyId() {
    void navigator.clipboard?.writeText(data.id).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/admin/tranh-chap-tiep-can"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-teal-700 hover:text-teal-800"
        >
          <ArrowLeft className="size-4" /> Quay lại danh sách xử lý mâu thuẫn
        </Link>
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <span>Hồ sơ {shortCode} · Mở lúc {formatAdminDate(data.openedAt)}</span>
          <button
            type="button"
            onClick={copyId}
            title={`Sao chép mã đầy đủ: ${data.id}`}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 transition hover:bg-slate-50"
          >
            {copied ? <Check className="size-3 text-emerald-600" /> : <Copy className="size-3" />}
            {copied ? "Đã chép" : "Sao chép"}
          </button>
        </div>
      </div>

      <header className="rounded-2xl border border-slate-200 bg-white px-4 py-3.5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="amber">
                {featureLabels[data.featureType] ?? data.featureType} · v{data.featureVersion}
              </Badge>
              <Badge variant={statusBadgeVariant}>
                {disputeStatusLabels[data.status] ?? data.status}
              </Badge>
              <Badge variant="teal">Đang công bố: {currentStatusText}</Badge>
              {data.weightedAgreement != null && (
                <Badge variant="neutral">Đồng thuận: {Math.round(data.weightedAgreement * 100)}%</Badge>
              )}
            </div>
            <h1 className="mt-2 text-lg font-extrabold tracking-tight text-slate-950 sm:text-xl">
              {data.locationName || data.locationId}
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
              {data.locationAddress && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="size-3.5 shrink-0 text-slate-400" />
                  {data.locationAddress}
                </span>
              )}
              <span className="text-slate-500">
                Nguồn mở: <strong className="text-slate-700">{displayLabel(disputeReasonLabels, data.openReason)}</strong>
              </span>
            </div>
          </div>
        </div>
      </header>
    </div>
  );
}
