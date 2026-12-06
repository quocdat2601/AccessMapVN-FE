"use client";

import Link from "next/link";
import { useState } from "react";
import { AlertCircle, ArrowLeft, BookOpen, Check, ChevronDown, ChevronLeft, ChevronRight, Copy, ExternalLink, Fingerprint, LocateFixed, Navigation, ShieldCheck } from "lucide-react";
import type { ContributionDetail } from "@/entities/contribution";
import { contributionStatusMeta, contributionTypeLabels, formatDateTime } from "@/entities/contribution/lib/presentation";
import { useContributionDetail } from "@/features/contribution-moderation/model/use-contribution-detail";
import { ModerationPanel } from "@/features/contribution-moderation/ui/moderation-panel";
import { ClaimsTable, ContributorCard, EvidenceViewer, TimelineCard } from "@/widgets/contribution-detail";
import { Badge } from "@/shared/ui/badge";
import { buttonVariants } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/empty-state";
import { Skeleton } from "@/shared/ui/skeleton";

export function ContributionDetailPage({ id }: { id: string }) {
  const moderation = useContributionDetail(id);

  if (moderation.isLoading) return <div className="mx-auto max-w-[1500px] space-y-3 p-4 sm:p-5"><Skeleton className="h-20" /><div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]"><div className="space-y-4"><Skeleton className="h-[520px]" /><Skeleton className="h-80" /></div><Skeleton className="h-[460px]" /></div></div>;
  if (!moderation.data) return <div className="p-6"><EmptyState title="Không tìm thấy hồ sơ" description={moderation.error ?? "Hồ sơ này không tồn tại trong dữ liệu hiện tại."} /></div>;

  return <DetailContent detail={moderation.data} moderation={moderation} />;
}

function DetailContent({ detail, moderation }: { detail: ContributionDetail; moderation: ReturnType<typeof useContributionDetail> }) {
  const [selectedClaimIds, setSelectedClaimIds] = useState(() => detail.claims.filter((claim) => claim.eligibleForApproval).map((claim) => claim.id));
  const [selectedMediaIds, setSelectedMediaIds] = useState<string[]>(() => {
    const latestRev = detail.submissionSequence ?? 1;
    const latestMedia = detail.evidence.filter((e) => (e.revision ?? latestRev) === latestRev);
    return (latestMedia.length > 0 ? latestMedia : detail.evidence).map((e) => e.id);
  });
  const [copiedCode, setCopiedCode] = useState(false);

  const toggleMediaSelection = (mediaId: string) => {
    setSelectedMediaIds((prev) =>
      prev.includes(mediaId) ? prev.filter((item) => item !== mediaId) : [...prev, mediaId],
    );
  };
  const status = contributionStatusMeta[detail.status];
  const integrity = detail.locationIntegrity;
  const fullCode = detail.code ?? detail.id;
  const shortCode = fullCode.length > 16 ? `${fullCode.slice(0, 12)}…` : fullCode;

  const handleCopyCode = () => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(fullCode).then(() => {
        setCopiedCode(true);
        setTimeout(() => setCopiedCode(false), 1800);
      });
    }
  };

  return <div className="mx-auto w-full max-w-[1500px] space-y-3 p-4 sm:p-5 xl:px-6 xl:py-4">
    <div className="flex flex-col justify-between gap-2 lg:flex-row lg:items-center"><div><p className="text-xs font-medium text-slate-400">Quản trị <span className="mx-1">›</span> Kiểm duyệt <span className="mx-1">›</span> <Link href="/admin/ho-so-dong-gop" className="hover:text-teal-700">Hồ sơ đóng góp</Link> <span className="mx-1">›</span> <strong className="text-slate-600">{fullCode}</strong></p></div><div className="flex items-center gap-2"><Link href="/admin/ho-so-dong-gop" className={buttonVariants({ variant: "outline", size: "sm" })}><ArrowLeft className="size-3.5" />Quay lại danh sách</Link><div className="flex items-center rounded-lg border border-slate-200 bg-white"><Link href={moderation.navigation?.previousId ? `/admin/ho-so-dong-gop/${moderation.navigation.previousId}` : "#"} aria-disabled={!moderation.navigation?.previousId} className={`grid size-8 place-items-center ${!moderation.navigation?.previousId ? "pointer-events-none text-slate-300" : "text-slate-600 hover:bg-slate-50"}`}><ChevronLeft className="size-4" /></Link><span className="border-x border-slate-200 px-2 text-[10px] font-semibold text-slate-500">{moderation.navigation?.current ?? "—"}/{moderation.navigation?.total ?? "—"}</span><Link href={moderation.navigation?.nextId ? `/admin/ho-so-dong-gop/${moderation.navigation.nextId}` : "#"} aria-disabled={!moderation.navigation?.nextId} className={`grid size-8 place-items-center ${!moderation.navigation?.nextId ? "pointer-events-none text-slate-300" : "text-slate-600 hover:bg-slate-50"}`}><ChevronRight className="size-4" /></Link></div></div></div>

    {/* Unified Compact Header (gộp tiêu đề hồ sơ + thông tin địa điểm) */}
    <Card className="px-4 py-3">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h1 className="text-lg font-extrabold tracking-tight text-slate-950 sm:text-xl">{detail.place.name}</h1>
          <Badge variant={status.badge} className="gap-1.5"><span className="size-1.5 rounded-full bg-current" />{status.label}</Badge>
          <Badge variant="neutral">{contributionTypeLabels[detail.type]}</Badge>
          <Badge variant={integrity.gpsAccuracyMeters != null && integrity.gpsAccuracyMeters <= 5 ? "teal" : "amber"}>
            <LocateFixed className="mr-1 size-3" />
            {integrity.gpsAccuracyMeters != null ? `GPS sai số ${integrity.gpsAccuracyMeters} m` : "Không có GPS"}
          </Badge>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {detail.status === "published" && <Badge variant="teal" className="gap-1"><ShieldCheck className="size-3" />Bản ghi lịch sử chỉ đọc</Badge>}
          {integrity.mapHref && (
            <a
              href={integrity.mapHref}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1 text-xs font-semibold text-[#047857] transition hover:bg-emerald-100/80 whitespace-nowrap"
            >
              <Navigation className="size-3.5" />
              Mở bản đồ
              <ExternalLink className="size-3" />
            </a>
          )}
        </div>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
        <span className="inline-flex items-center gap-1" title={fullCode}>
          <span>Mã hồ sơ:</span>
          <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-700">{shortCode}</code>
          <button
            type="button"
            onClick={handleCopyCode}
            aria-label="Sao chép mã hồ sơ"
            title={copiedCode ? "Đã sao chép" : "Sao chép mã hồ sơ"}
            className="inline-grid size-5 place-items-center rounded text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            {copiedCode ? <Check className="size-3 text-[#047857]" /> : <Copy className="size-3" />}
          </button>
        </span>
        <span aria-hidden="true" className="text-slate-300">•</span>
        <span>Tọa độ: <strong className="font-medium text-slate-700">{integrity.latitude.toFixed(6)}° N, {integrity.longitude.toFixed(6)}° E</strong></span>
        {integrity.surveyArea ? (
          <>
            <span aria-hidden="true" className="text-slate-300">•</span>
            <span>Khu vực: <strong className="font-medium text-[#047857]">{integrity.surveyArea}</strong></span>
          </>
        ) : null}
        <span aria-hidden="true" className="text-slate-300">•</span>
        <span>Gửi lúc: <strong className="font-medium text-slate-700">{formatDateTime(detail.submittedAt)}</strong></span>
        <span aria-hidden="true" className="text-slate-300">•</span>
        {(detail.submissionSequence ?? 1) > 1 ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">
            Nộp bổ sung · {detail.attemptLabel}
          </span>
        ) : (
          <span>{detail.attemptLabel}</span>
        )}
      </div>
    </Card>

    {moderation.error && <div role="alert" className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"><AlertCircle className="size-4" />{moderation.error}</div>}

    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
      <main className="min-w-0 space-y-4">
        <EvidenceViewer
          evidence={detail.evidence}
          userClaims={detail.userClaims}
          locationWarning={integrity.warning}
          revisions={detail.revisions}
          currentRevision={detail.submissionSequence ?? 1}
          selectable={detail.status === "pending"}
          selectedMediaIds={selectedMediaIds}
          onToggleMedia={toggleMediaSelection}
          approvedMediaIds={detail.approvedMediaIds}
        />
        <ClaimsTable claims={detail.claims} status={detail.status} selectedIds={selectedClaimIds} onSelectionChange={setSelectedClaimIds} />
        <SecondaryDetails detail={detail} />
      </main>
      <aside className="space-y-4 xl:sticky xl:top-[89px]">
        <ModerationPanel
          detail={detail}
          selectedClaimIds={selectedClaimIds}
          selectedMediaIds={selectedMediaIds}
          isMutating={moderation.isMutating}
          onApprove={moderation.approve}
          onRequestMoreInfo={moderation.requestMoreInfo}
          onReject={moderation.reject}
          onSendReminder={moderation.sendReminder}
        />
        <ContributorCard detail={detail} />
        <TimelineCard events={detail.timeline} />
      </aside>
    </div>
  </div>;
}

function SecondaryDetails({ detail }: { detail: ContributionDetail }) {
  const sections = [
    { icon: Fingerprint, title: "Chi tiết kiểm định kỹ thuật và dữ liệu EXIF", content: [...detail.technicalNotes, `Mã hồ sơ: ${detail.id}`] },
    { icon: BookOpen, title: "Tiêu chuẩn kỹ thuật áp dụng", content: detail.applicableStandards },
  ];
  return <div className="space-y-2">{sections.map((section) => { const Icon = section.icon; return <details key={section.title} className="group rounded-xl border border-slate-200 bg-white"><summary className="flex cursor-pointer list-none items-center gap-2 p-4 text-sm font-bold text-slate-800"><Icon className="size-4 text-teal-700" /><span className="flex-1">{section.title}</span><ChevronDown className="size-4 text-slate-400 transition group-open:rotate-180" /></summary><div className="border-t border-slate-100 px-4 py-3"><ul className="space-y-2">{section.content.map((item) => <li key={item} className="flex items-start gap-2 text-xs leading-5 text-slate-600"><span className="mt-2 size-1.5 shrink-0 rounded-full bg-teal-500" />{item}</li>)}</ul></div></details>; })}</div>;
}
