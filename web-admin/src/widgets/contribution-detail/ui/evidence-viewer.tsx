"use client";

import Image from "next/image";
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Bot, Camera, CheckCircle2, ChevronLeft, ChevronRight, Expand, Layers, MapPinCheck, Play, RotateCcw, RotateCw, ScanSearch, ShieldCheck, ZoomIn, ZoomOut } from "lucide-react";
import type { ContributionEvidence, ContributionRevisionSummary, UserClaim, VisualSuggestion } from "@/entities/contribution";
import { getApiBaseUrl } from "@/shared/config/runtime";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/shared/ui/dialog";
import { cn } from "@/shared/lib/cn";

function resolveMediaBaseUrl(): string {
  return getApiBaseUrl() || "http://localhost:5267";
}

function getSafeEvidenceUrl(url?: string): string | null {
  if (!url) return null;
  if (url.startsWith("/uploads/")) {
    return `${resolveMediaBaseUrl()}${url}`;
  }
  if (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("/")) {
    return url;
  }
  // Mobile local device paths (e.g. file:///data/...) cannot be directly fetched by a browser
  return null;
}

function getVideoStreamUrl(url?: string): string | null {
  if (!url || url.startsWith("file:") || url.startsWith("content:")) {
    return null;
  }
  if (url.startsWith("/uploads/")) {
    return `${resolveMediaBaseUrl()}${url}`;
  }
  if (url.startsWith("http://") || url.startsWith("https://")) {
    return url;
  }
  return url.startsWith("/") ? url : null;
}

function getVideoPosterUrl(_url?: string): string {
  return "";
}

function getFeatureDisplayMeta(feature: string): {
  label: string;
  tone: "emerald" | "amber" | "cyan";
  borderClass: string;
  badgeClass: string;
} {
  const lower = feature.toLowerCase();
  if (lower.includes("ramp")) {
    return {
      label: "Ram dốc",
      tone: "emerald",
      borderClass: "border-emerald-400 bg-emerald-500/15 ring-emerald-500/30",
      badgeClass: "bg-emerald-600 text-white",
    };
  }
  if (lower.includes("stair") || lower.includes("step")) {
    return {
      label: "Bậc thang",
      tone: "amber",
      borderClass: "border-amber-400 bg-amber-500/15 ring-amber-500/30",
      badgeClass: "bg-amber-600 text-white",
    };
  }
  if (lower.includes("door")) {
    return {
      label: "Cửa ra vào",
      tone: "cyan",
      borderClass: "border-cyan-400 bg-cyan-500/15 ring-cyan-500/30",
      badgeClass: "bg-cyan-600 text-white",
    };
  }
  if (lower.includes("elevator")) {
    return {
      label: "Thang máy",
      tone: "cyan",
      borderClass: "border-cyan-400 bg-cyan-500/15 ring-cyan-500/30",
      badgeClass: "bg-cyan-600 text-white",
    };
  }
  if (lower.includes("restroom") || lower.includes("toilet") || lower.includes("sign")) {
    return {
      label: "WC tiếp cận",
      tone: "cyan",
      borderClass: "border-cyan-400 bg-cyan-500/15 ring-cyan-500/30",
      badgeClass: "bg-cyan-600 text-white",
    };
  }
  if (lower.includes("tactile")) {
    return {
      label: "Đường dẫn xúc giác",
      tone: "cyan",
      borderClass: "border-cyan-400 bg-cyan-500/15 ring-cyan-500/30",
      badgeClass: "bg-cyan-600 text-white",
    };
  }
  return {
    label: feature,
    tone: "cyan",
    borderClass: "border-cyan-400 bg-cyan-500/15 ring-cyan-500/30",
    badgeClass: "bg-cyan-600 text-white",
  };
}

function getClaimDisplayText(claim: UserClaim): string {
  if (claim.snippet) {
    return claim.snippet;
  }
  if (claim.claim === "reported_present") {
    return "Khai báo có";
  }
  if (claim.claim === "reported_absent") {
    return "Khai báo không có";
  }
  return claim.claim;
}

function BBoxOverlays({
  boxes,
  visible,
}: {
  boxes: VisualSuggestion[];
  visible: boolean;
}) {
  if (!visible || boxes.length === 0) return null;
  return (
    <>
      {boxes.map((item, idx) => {
        const [rawXmin, rawYmin, rawXmax, rawYmax] = item.bboxNormalized!;
        const xmin = Math.max(0, Math.min(1, rawXmin));
        const ymin = Math.max(0, Math.min(1, rawYmin));
        const xmax = Math.max(xmin, Math.min(1, rawXmax));
        const ymax = Math.max(ymin, Math.min(1, rawYmax));
        const meta = getFeatureDisplayMeta(item.feature);
        const insideTop = ymin < 0.08;

        return (
          <div
            key={idx}
            className={cn("pointer-events-none absolute z-10 rounded-lg border-2 shadow-sm ring-1", meta.borderClass)}
            style={{
              left: `${xmin * 100}%`,
              top: `${ymin * 100}%`,
              width: `${(xmax - xmin) * 100}%`,
              height: `${(ymax - ymin) * 100}%`,
            }}
          >
            <span
              className={cn(
                "absolute flex items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-bold shadow-md",
                insideTop ? "left-1.5 top-1.5" : "-top-6 left-0",
                meta.badgeClass,
              )}
            >
              {meta.label} {item.detectorScore ? `${Math.round(item.detectorScore * 100)}%` : ""}
            </span>
          </div>
        );
      })}
    </>
  );
}

function MediaStage({
  active,
  activeImageUrl,
  videoStreamUrl,
  posterUrl,
  isLocalDeviceFile,
  isFailed,
  retryNonce,
  dims,
  showBBoxes,
  activeBBoxes,
  maxHeightClass,
  zoomLevel = 1,
  rotation = 0,
  pan = { x: 0, y: 0 },
  onMeasure,
  onMediaError,
  onRetry,
}: {
  active: ContributionEvidence;
  activeImageUrl: string | null;
  videoStreamUrl: string | null;
  posterUrl: string;
  isLocalDeviceFile: boolean;
  isFailed: boolean;
  retryNonce: number;
  dims?: { w: number; h: number };
  showBBoxes: boolean;
  activeBBoxes: VisualSuggestion[];
  maxHeightClass: string;
  zoomLevel?: number;
  rotation?: number;
  pan?: { x: number; y: number };
  onMeasure: (w: number, h: number) => void;
  onMediaError: () => void;
  onRetry: () => void;
}) {
  const showRealVideo =
    active.type === "video" &&
    !isLocalDeviceFile &&
    !isFailed &&
    Boolean(videoStreamUrl);

  const showRealImage =
    active.type !== "video" &&
    !isFailed &&
    Boolean(activeImageUrl);

  return (
    <div
      style={{
        transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoomLevel}) rotate(${rotation}deg)`,
      }}
      className="relative inline-flex max-h-full max-w-full items-center justify-center transition-transform duration-200 select-none"
    >
      {showRealVideo && videoStreamUrl ? (
        <video
          key={`${videoStreamUrl}-${retryNonce}`}
          src={videoStreamUrl}
          poster={posterUrl || undefined}
          preload="auto"
          controls
          playsInline
          className={cn("block h-auto w-auto max-w-full object-contain", maxHeightClass)}
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            if (v.videoWidth && v.videoHeight) onMeasure(v.videoWidth, v.videoHeight);
          }}
          onError={onMediaError}
        />
      ) : showRealImage && activeImageUrl ? (
        <Image
          key={`${active.id}-${activeImageUrl}-${retryNonce}`}
          src={activeImageUrl}
          alt={active.title}
          width={dims?.w ?? 1280}
          height={dims?.h ?? 720}
          className={cn("block h-auto w-auto max-w-full object-contain", maxHeightClass)}
          unoptimized
          priority
          onLoad={(e) => {
            const img = e.currentTarget;
            if (img.naturalWidth && img.naturalHeight) onMeasure(img.naturalWidth, img.naturalHeight);
          }}
          onError={onMediaError}
        />
      ) : (
        <div className="flex min-h-[260px] flex-col items-center justify-center gap-3 px-6 py-10 text-center text-slate-300">
          <Camera className="size-8 text-slate-400" />
          <div className="space-y-1">
            <p className="text-sm font-semibold text-white">
              {isLocalDeviceFile
                ? "Ảnh đang lưu cục bộ trên thiết bị người dùng"
                : active.type === "video"
                  ? "Không tải được video minh chứng"
                  : "Không tải được ảnh minh chứng"}
            </p>
            <p className="text-xs text-slate-400">
              {isLocalDeviceFile
                ? "Trình duyệt không thể đọc đường dẫn tệp cục bộ."
                : "URL ảnh có thể vừa hết hạn hoặc đang chờ đồng bộ."}
            </p>
          </div>
          {!isLocalDeviceFile && (
            <Button type="button" size="sm" variant="outline" onClick={onRetry} className="border-slate-700 bg-slate-900 text-slate-100 hover:bg-slate-800">
              Thử tải lại ảnh
            </Button>
          )}
        </div>
      )}
      <BBoxOverlays boxes={activeBBoxes} visible={showBBoxes && Boolean(dims)} />
    </div>
  );
}

export function EvidenceViewer({
  evidence,
  userClaims,
  locationWarning,
  revisions,
  currentRevision,
  selectable,
  selectedMediaIds,
  onToggleMedia,
  approvedMediaIds,
}: {
  evidence: ContributionEvidence[];
  userClaims?: UserClaim[];
  locationWarning?: string | null;
  revisions?: ContributionRevisionSummary[];
  currentRevision?: number;
  selectable?: boolean;
  selectedMediaIds?: string[];
  onToggleMedia?: (mediaId: string) => void;
  approvedMediaIds?: string[];
}) {
  const [revisionFilter, setRevisionFilter] = useState<number | "all">("all");
  const [activeId, setActiveId] = useState(evidence[0]?.id);
  const [zoomIdx, setZoomIdx] = useState(0);
  const [rotation, setRotation] = useState(0);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [dragOrigin, setDragOrigin] = useState({ x: 0, y: 0 });
  const [fullscreen, setFullscreen] = useState(false);

  const zoomSteps = [1, 1.5, 2, 3];
  const zoomLevel = zoomSteps[zoomIdx] ?? 1;

  const resetView = useCallback(() => {
    setZoomIdx(0);
    setRotation(0);
    setPan({ x: 0, y: 0 });
    setDragging(false);
  }, []);

  const zoomIn = useCallback(() => {
    setZoomIdx((i) => Math.min(zoomSteps.length - 1, i + 1));
  }, [zoomSteps.length]);

  const zoomOut = useCallback(() => {
    setZoomIdx((i) => {
      const next = Math.max(0, i - 1);
      if (next === 0) setPan({ x: 0, y: 0 });
      return next;
    });
  }, []);
  const [showBBoxes, setShowBBoxes] = useState(true);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [failedPosters, setFailedPosters] = useState<Record<string, boolean>>({});
  const [retryNonces, setRetryNonces] = useState<Record<string, number>>({});
  const [imgDims, setImgDims] = useState<Record<string, { w: number; h: number }>>({});

  const revisionNumbers = Array.from(
    new Set(
      [
        ...(revisions?.map((r) => r.revision) ?? []),
        ...evidence.map((e) => e.revision ?? currentRevision ?? 1),
      ].filter((n) => Number.isFinite(n) && n > 0),
    ),
  ).sort((a, b) => b - a);
  const hasMultipleRevisions = revisionNumbers.length > 1;

  const filteredEvidence =
    revisionFilter === "all"
      ? evidence
      : evidence.filter((item) => (item.revision ?? currentRevision ?? 1) === revisionFilter);
  const displayEvidence = filteredEvidence.length > 0 ? filteredEvidence : evidence;

  const activeIndex = Math.max(0, displayEvidence.findIndex((item) => item.id === activeId));
  const active = displayEvidence[activeIndex] ?? displayEvidence[0];

  useEffect(() => {
    resetView();
  }, [active?.id, resetView]);

  const goPrev = useCallback(() => {
    if (displayEvidence.length <= 1) return;
    const prevIdx = (activeIndex - 1 + displayEvidence.length) % displayEvidence.length;
    setActiveId(displayEvidence[prevIdx].id);
    resetView();
  }, [activeIndex, displayEvidence, resetView]);

  const goNext = useCallback(() => {
    if (displayEvidence.length <= 1) return;
    const nextIdx = (activeIndex + 1) % displayEvidence.length;
    setActiveId(displayEvidence[nextIdx].id);
    resetView();
  }, [activeIndex, displayEvidence, resetView]);

  useEffect(() => {
    if (displayEvidence.length <= 1) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        goPrev();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        goNext();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [displayEvidence.length, goPrev, goNext]);

  if (!active) return null;

  const isActiveSelected = selectedMediaIds?.includes(active.id) ?? false;
  const activeRevisionSummary = revisions?.find(
    (r) => r.revision === (revisionFilter === "all" ? (active.revision ?? currentRevision ?? 1) : revisionFilter),
  );
  const photoCount = displayEvidence.filter((e) => e.type !== "video").length;
  const videoCount = displayEvidence.filter((e) => e.type === "video").length;
  const breakdownParts: string[] = [];
  if (photoCount > 0) breakdownParts.push(`${photoCount} ảnh`);
  if (videoCount > 0) breakdownParts.push(`${videoCount} video`);
  const mediaBreakdownText = breakdownParts.length > 0 ? ` (${breakdownParts.join(", ")})` : "";

  const isLocalDeviceFile = active.url?.startsWith("file:") || active.url?.startsWith("content:");
  const activeImageUrl = failedImages[active.id]
    ? null
    : getSafeEvidenceUrl(active.url);
  const activeVideoStreamUrl = getVideoStreamUrl(active.url);
  const activePosterUrl = failedPosters[active.id] ? "" : getVideoPosterUrl(active.url);
  const handleRetryMedia = (mediaId: string) => {
    setFailedImages((prev) => ({ ...prev, [mediaId]: false }));
    setFailedPosters((prev) => ({ ...prev, [mediaId]: false }));
    setRetryNonces((prev) => ({ ...prev, [mediaId]: (prev[mediaId] ?? 0) + 1 }));
  };
  const activeDims = imgDims[active.id];
  const displayResolution = activeDims
    ? `${activeDims.w} × ${activeDims.h}`
    : active.resolution;

  const activeBBoxes = (active.visualSuggestions ?? []).filter(
    (s) => s.bboxNormalized && s.bboxNormalized.length === 4,
  );

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-2.5 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-950">
            <Camera className="size-4 text-teal-700" />
            Thẩm định bằng chứng thực địa
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {displayEvidence.length} tệp đính kèm{mediaBreakdownText}
            {selectable && selectedMediaIds
              ? ` · Đã chọn ${selectedMediaIds.length}/${evidence.length} tệp để công bố`
              : " · Phân biệt bằng chứng gốc và phân tích AI hỗ trợ"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {active.exifStatus !== "missing" && <Badge variant={active.exifStatus === "valid" ? "teal" : "amber"}>
            <ShieldCheck className="mr-1 size-3" />
            EXIF {active.exifStatus === "valid" ? "hợp lệ" : "cần kiểm tra"}
          </Badge>}
          <Button
            variant={showBBoxes && activeBBoxes.length > 0 ? "default" : "outline"}
            size="sm"
            onClick={() => setShowBBoxes((v) => !v)}
            className={cn(
              "h-8 text-xs gap-1.5",
              showBBoxes && activeBBoxes.length > 0
                ? "bg-teal-700 hover:bg-teal-800 text-white"
                : "border-slate-200 text-slate-700 bg-white hover:bg-slate-50"
            )}
            title={activeBBoxes.length > 0 ? "Bật/tắt khung nhận diện đối tượng" : "Không có vùng đối tượng nhận diện trong ảnh này"}
          >
            <ScanSearch className="size-3.5" />
            <span>Khung nhận diện</span>
            <span
              className={cn(
                "ml-0.5 rounded px-1.5 py-0.5 text-[10px] font-bold",
                activeBBoxes.length > 0
                  ? (showBBoxes ? "bg-teal-900 text-teal-100" : "bg-slate-200 text-slate-700")
                  : "bg-slate-100 text-slate-400"
              )}
            >
              {activeBBoxes.length}
            </span>
          </Button>
          <Button variant="outline" size="icon" onClick={() => setRotation((r) => (r + 270) % 360)} aria-label="Xoay trái 90 độ" title="Xoay trái 90°">
            <RotateCcw className="size-4" />
          </Button>
          <Button variant="outline" size="icon" onClick={() => setRotation((r) => (r + 90) % 360)} aria-label="Xoay phải 90 độ" title="Xoay phải 90°">
            <RotateCw className="size-4" />
          </Button>
          <Button variant="outline" size="icon" onClick={zoomOut} disabled={zoomIdx === 0} aria-label="Thu nhỏ" title="Thu nhỏ">
            <ZoomOut className="size-4" />
          </Button>
          <span className="min-w-[40px] text-center text-xs font-semibold text-slate-600">
            {Math.round(zoomLevel * 100)}%
          </span>
          <Button variant="outline" size="icon" onClick={zoomIn} disabled={zoomIdx === zoomSteps.length - 1} aria-label="Phóng to" title="Phóng to">
            <ZoomIn className="size-4" />
          </Button>
          {(zoomIdx > 0 || rotation !== 0) && (
            <Button variant="outline" size="sm" onClick={resetView} className="h-8 px-2 text-xs">
              Đặt lại
            </Button>
          )}
          <Button variant="outline" size="icon" onClick={() => setFullscreen(true)} aria-label="Xem toàn màn hình" title="Xem toàn màn hình">
            <Expand className="size-4" />
          </Button>
        </div>
      </div>

      {hasMultipleRevisions && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/80 px-4 py-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600">
              <Layers className="size-3.5 text-teal-700" />
              Phiên bản gửi:
            </span>
            <button
              type="button"
              onClick={() => {
                setRevisionFilter("all");
                resetView();
              }}
              className={cn(
                "rounded-full px-2.5 py-1 text-[11px] font-semibold transition",
                revisionFilter === "all"
                  ? "bg-teal-700 text-white shadow-sm"
                  : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100",
              )}
            >
              Tất cả ({evidence.length})
            </button>
            {revisionNumbers.map((rev) => {
              const revCount = evidence.filter((e) => (e.revision ?? currentRevision ?? 1) === rev).length;
              const isLatest = rev === Math.max(...revisionNumbers);
              return (
                <button
                  key={rev}
                  type="button"
                  onClick={() => {
                    setRevisionFilter(rev);
                    const firstInRev = evidence.find((e) => (e.revision ?? currentRevision ?? 1) === rev);
                    if (firstInRev) setActiveId(firstInRev.id);
                    resetView();
                  }}
                  className={cn(
                    "rounded-full px-2.5 py-1 text-[11px] font-semibold transition",
                    revisionFilter === rev
                      ? "bg-teal-700 text-white shadow-sm"
                      : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100",
                  )}
                >
                  Lần nộp {rev}{isLatest ? " (Mới nhất)" : ""} ({revCount})
                </button>
              );
            })}
          </div>
          {activeRevisionSummary?.contributorNote && (
            <span className="truncate text-[11px] text-slate-500" title={activeRevisionSummary.contributorNote}>
              Ghi chú lần {activeRevisionSummary.revision}: “{activeRevisionSummary.contributorNote}”
            </span>
          )}
        </div>
      )}

      {locationWarning && (
        <div className="flex items-center gap-2 border-b border-amber-200/80 bg-amber-50/90 px-3 py-1.5 text-xs text-amber-900">
          <AlertTriangle className="size-3.5 shrink-0 text-amber-600" />
          <p className="min-w-0 leading-snug">
            <strong className="font-semibold">Lưu ý toàn vẹn vị trí:</strong> {locationWarning}
          </p>
        </div>
      )}

      <div className="p-3 sm:p-4">
        {/* Main media stage with exact natural-aspect wrapper */}
        <div className="overflow-hidden rounded-xl bg-slate-950">
          <div
            onMouseDown={(e) => {
              if (zoomLevel <= 1) return;
              setDragging(true);
              setDragOrigin({ x: e.clientX - pan.x, y: e.clientY - pan.y });
            }}
            onMouseMove={(e) => {
              if (!dragging || zoomLevel <= 1) return;
              setPan({ x: e.clientX - dragOrigin.x, y: e.clientY - dragOrigin.y });
            }}
            onMouseUp={() => setDragging(false)}
            onMouseLeave={() => setDragging(false)}
            style={{ cursor: zoomLevel > 1 ? (dragging ? "grabbing" : "grab") : undefined }}
            className="relative flex min-h-[320px] max-h-[460px] xl:max-h-[500px] w-full items-center justify-center overflow-hidden"
          >
            {displayEvidence.length > 1 && (
              <>
                <span className="pointer-events-none absolute left-3 top-3 z-20 rounded-full bg-slate-950/75 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-sm">
                  {activeIndex + 1} / {displayEvidence.length}
                </span>
                <button
                  type="button"
                  onClick={goPrev}
                  aria-label="Tệp minh chứng trước"
                  className="absolute left-3 top-1/2 z-20 grid size-9 -translate-y-1/2 place-items-center rounded-full bg-slate-950/70 text-white shadow-md backdrop-blur-sm transition hover:bg-slate-900"
                >
                  <ChevronLeft className="size-5" />
                </button>
                <button
                  type="button"
                  onClick={goNext}
                  aria-label="Tệp minh chứng tiếp theo"
                  className="absolute right-3 top-1/2 z-20 grid size-9 -translate-y-1/2 place-items-center rounded-full bg-slate-950/70 text-white shadow-md backdrop-blur-sm transition hover:bg-slate-900"
                >
                  <ChevronRight className="size-5" />
                </button>
              </>
            )}
            <MediaStage
              active={active}
              activeImageUrl={activeImageUrl}
              videoStreamUrl={activeVideoStreamUrl}
              posterUrl={activePosterUrl}
              isLocalDeviceFile={isLocalDeviceFile}
              isFailed={Boolean(failedImages[active.id])}
              retryNonce={retryNonces[active.id] ?? 0}
              dims={activeDims}
              showBBoxes={showBBoxes}
              activeBBoxes={activeBBoxes}
              maxHeightClass="max-h-[460px] xl:max-h-[500px]"
              zoomLevel={zoomLevel}
              rotation={rotation}
              pan={pan}
              onMeasure={(w, h) => setImgDims((prev) => ({ ...prev, [active.id]: { w, h } }))}
              onMediaError={() => setFailedImages((prev) => ({ ...prev, [active.id]: true }))}
              onRetry={() => handleRetryMedia(active.id)}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-900 px-3.5 py-2 text-xs text-slate-200">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <strong className="text-white">{active.title}</strong>
              {hasMultipleRevisions && (
                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-200 ring-1 ring-amber-400/30">
                  Lần nộp {active.revision ?? currentRevision ?? 1}
                </span>
              )}
              <span className="text-[11px] text-slate-400">
                {active.device}
                {displayResolution ? ` · ${displayResolution}` : ""}
              </span>
              {isLocalDeviceFile && (
                <span className="rounded bg-amber-600/90 px-1.5 py-0.5 text-[10px] text-white">
                  Lưu cục bộ ({active.url.split("/").pop()})
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {selectable && onToggleMedia && (
                <label className="flex cursor-pointer items-center gap-1.5 rounded-md bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-white ring-1 ring-white/15 hover:bg-slate-700">
                  <input
                    type="checkbox"
                    checked={isActiveSelected}
                    onChange={() => onToggleMedia(active.id)}
                    className="size-3.5 rounded accent-emerald-500"
                  />
                  <span>{isActiveSelected ? "Sẽ công bố tệp này" : "Không công bố tệp này"}</span>
                </label>
              )}
              {!selectable && approvedMediaIds && approvedMediaIds.includes(active.id) && (
                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-600/90 px-2 py-1 text-[11px] font-semibold text-white">
                  <CheckCircle2 className="size-3" /> Đã công bố
                </span>
              )}
              <div className="flex shrink-0 items-center gap-1.5 rounded-md bg-teal-900/70 px-2 py-1 text-[11px] font-medium text-teal-100">
                <Bot className="size-3.5 text-teal-300" />
                <span>
                  {activeBBoxes.length > 0
                    ? `AI nhận diện ${activeBBoxes.length} vùng đối tượng`
                    : "0 vùng đối tượng · AI tham khảo"}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Thumbnail gallery */}
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
          {displayEvidence.map((item, idx) => {
            const thumbPosterUrl = item.type === "video" ? getVideoPosterUrl(item.url) : "";
            const itemSub = [item.fileSize, item.type === "video" ? "Video" : "Ảnh gốc"].filter(Boolean).join(" · ");
            const itemBBoxCount = (item.visualSuggestions ?? []).filter(
              (s) => s.bboxNormalized && s.bboxNormalized.length === 4,
            ).length;
            const hasCriticalWarning = item.aiFindings.some((f) => f.tone === "critical");
            const hasExifWarning = item.exifStatus === "mismatch";
            const isItemSelected = selectedMediaIds?.includes(item.id) ?? false;
            const isItemApproved = approvedMediaIds?.includes(item.id) ?? false;

            return (
              <div
                key={item.id}
                onClick={() => {
                  setActiveId(item.id);
                  resetView();
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setActiveId(item.id);
                    resetView();
                  }
                }}
                className={cn(
                  "flex cursor-pointer items-center gap-2 rounded-lg border p-2 text-left transition",
                  item.id === active.id ? "border-teal-500 bg-teal-50 ring-1 ring-teal-500" : "border-slate-200 hover:border-slate-300",
                )}
              >
                {selectable && onToggleMedia && (
                  <input
                    type="checkbox"
                    checked={isItemSelected}
                    onClick={(e) => e.stopPropagation()}
                    onChange={() => onToggleMedia(item.id)}
                    aria-label={`Chọn công bố ${item.title}`}
                    title={isItemSelected ? "Bỏ chọn công bố tệp này" : "Chọn công bố tệp này"}
                    className="size-4 shrink-0 cursor-pointer rounded accent-emerald-600"
                  />
                )}
                <div className="relative h-12 w-20 shrink-0 overflow-hidden rounded-md bg-slate-900">
                  {item.type === "video" ? (
                    thumbPosterUrl && !failedPosters[item.id] ? (
                      <Image
                        src={thumbPosterUrl}
                        alt=""
                        fill
                        sizes="80px"
                        className="object-cover"
                        unoptimized
                        onError={() => setFailedPosters((prev) => ({ ...prev, [item.id]: true }))}
                      />
                    ) : (
                      <div className="h-full w-full bg-slate-900" />
                    )
                    ) : (() => {
                      const thumbUrl = failedImages[item.id] ? null : getSafeEvidenceUrl(item.url);
                      return thumbUrl ? (
                        <Image
                          key={`${item.id}-${retryNonces[item.id] ?? 0}`}
                          src={thumbUrl}
                          alt=""
                          fill
                          sizes="80px"
                          className="object-cover"
                          unoptimized
                          onError={() => setFailedImages((prev) => ({ ...prev, [item.id]: true }))}
                        />
                      ) : (
                        <div className="grid h-full w-full place-items-center bg-slate-800">
                          <Camera className="size-4 text-slate-400" />
                        </div>
                      );
                    })()}
                  <span className="absolute left-1 top-1 rounded bg-slate-950/75 px-1 text-[9px] font-bold text-white">
                    {idx + 1}
                  </span>
                  {(hasCriticalWarning || hasExifWarning) && (
                    <span
                      title={hasCriticalWarning ? "Có cảnh báo AI nghiêm trọng" : "Thiếu hoặc cần kiểm tra EXIF"}
                      className={cn(
                        "absolute right-1 top-1 size-2 rounded-full ring-1 ring-white",
                        hasCriticalWarning ? "bg-rose-500" : "bg-amber-400",
                      )}
                    />
                  )}
                  {item.type === "video" && (
                    <span className="absolute left-1/2 top-1/2 grid size-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-slate-950/70 text-white">
                      <Play className="ml-0.5 size-3.5 fill-white" />
                    </span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <p className="truncate text-[11px] font-semibold text-slate-800">{item.title}</p>
                    <div className="flex shrink-0 items-center gap-1">
                      {hasMultipleRevisions && (
                        <span className="rounded bg-amber-100 px-1 py-0.5 text-[9px] font-bold text-amber-800">
                          L{item.revision ?? currentRevision ?? 1}
                        </span>
                      )}
                      {itemBBoxCount > 0 && (
                        <span className="rounded bg-teal-100 px-1.5 py-0.5 text-[9px] font-bold text-teal-800">
                          {itemBBoxCount} AI
                        </span>
                      )}
                      {!selectable && isItemApproved && (
                        <span className="rounded bg-emerald-100 px-1 py-0.5 text-[9px] font-bold text-emerald-800">
                          Đã duyệt
                        </span>
                      )}
                    </div>
                  </div>
                  <p className="mt-1 text-[10px] text-slate-400">{itemSub}</p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Audit details: Evidence vs AI findings & User Claims */}
        <div className="mt-3 grid gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-2">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Minh chứng gốc</p>
            <p className="mt-1 text-xs leading-5 text-slate-600">{active.description}</p>
            <div className="mt-2 flex flex-wrap gap-2 text-[10px] text-slate-500">
              {displayResolution ? (
                <span className="flex items-center gap-1">
                  <CheckCircle2 className="size-3 text-teal-600" />
                  {displayResolution}
                </span>
              ) : null}
              {active.geotagStatus !== "missing" && <span className="flex items-center gap-1">
                <MapPinCheck className={active.geotagStatus === "valid" ? "size-3 text-teal-600" : "size-3 text-amber-600"} />
                Gắn thẻ địa lý {active.geotagStatus === "valid" ? "hợp lệ" : "cần đối soát"}
              </span>}
            </div>

            {/* Synchronized Audit Metadata Box */}
            <div className="mt-2.5 rounded-md border border-slate-200 bg-white p-2 text-[11px] text-slate-600">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Thông tin xác thực minh chứng (Metadata)
              </p>
              <dl className="mt-1.5 grid grid-cols-1 gap-x-3 gap-y-1 sm:grid-cols-2">
                <div>
                  <dt className="inline text-slate-400">Mã MC: </dt>
                  <dd className="inline font-mono font-semibold text-slate-800">#{active.id.slice(0, 8)}</dd>
                </div>
                <div>
                  <dt className="inline text-slate-400">Nguồn ảnh: </dt>
                  <dd className="inline font-semibold text-slate-800">
                    {active.mediaSource?.toLowerCase().includes("camera")
                      ? "Camera ứng dụng"
                      : active.mediaSource?.toLowerCase().includes("gallery")
                        ? "Thư viện"
                        : active.mediaSource || "Chưa rõ"}
                  </dd>
                </div>
                <div>
                  <dt className="inline text-slate-400">Chụp lúc: </dt>
                  <dd className="inline font-medium text-slate-800">
                    {new Date(active.assessmentObservedAt || active.capturedAt).toLocaleString("vi-VN", {
                      timeZone: "Asia/Ho_Chi_Minh",
                    })}
                  </dd>
                </div>
                {active.captureLatitude != null && active.captureLongitude != null && (
                  <div>
                    <dt className="inline text-slate-400">GPS: </dt>
                    <dd className="inline font-mono text-[10px] font-medium text-slate-800">
                      {active.captureLatitude.toFixed(5)}, {active.captureLongitude.toFixed(5)}
                      {active.gpsAccuracyMeters != null ? ` (±${Math.round(active.gpsAccuracyMeters)}m)` : ""}
                    </dd>
                  </div>
                )}
                {active.gpsFixRecordedAt && (
                  <div className="sm:col-span-2">
                    <dt className="inline text-slate-400">GPS fix lúc: </dt>
                    <dd className="inline font-medium text-slate-700">
                      {new Date(active.gpsFixRecordedAt).toLocaleString("vi-VN", {
                        timeZone: "Asia/Ho_Chi_Minh",
                      })}
                    </dd>
                  </div>
                )}
              </dl>
            </div>

            {/* Contributor User Claims */}
            {userClaims && userClaims.length > 0 && (
              <div className="mt-3 border-t border-slate-200 pt-2">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Thông tin người gửi mô tả</p>
                <div className="mt-1.5 space-y-1">
                  {userClaims.map((claim, cIdx) => {
                    const meta = getFeatureDisplayMeta(claim.feature);
                    return (
                      <div key={cIdx} className="rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700">
                        <span className="font-semibold text-slate-900">{meta.label}:</span> {getClaimDisplayText(claim)}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="border-t border-slate-200 pt-2 sm:border-l sm:border-t-0 sm:pl-3 sm:pt-0">
            <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-teal-700">
              <ScanSearch className="size-3" />
              Nhận định AI tham khảo (YOLOv8 + Pre-Scan)
            </p>
            <div className="mt-2 space-y-1.5">
              {active.aiFindings.map((finding) => (
                <div key={finding.label} className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-slate-600">{finding.label}</span>
                  {finding.confidence && (
                    <Badge variant={finding.tone === "critical" ? "red" : finding.tone === "warning" ? "amber" : "teal"}>
                      {finding.confidence}%
                    </Badge>
                  )}
                </div>
              ))}
            </div>

            {/* Visual suggestions with coordinates indicator */}
            {active.visualSuggestions && active.visualSuggestions.some((vs) => vs.value === "suggested_present" || Boolean(vs.detectorScore) || Boolean(vs.bboxNormalized)) && (
              <div className="mt-3 border-t border-slate-200 pt-2">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Đối tượng nhận diện trên ảnh</p>
                <div className="mt-1.5 space-y-1">
                  {active.visualSuggestions
                    .filter((vs) => vs.value === "suggested_present" || Boolean(vs.detectorScore) || Boolean(vs.bboxNormalized))
                    .map((vs, sIdx) => {
                      const meta = getFeatureDisplayMeta(vs.feature);
                      return (
                        <div key={sIdx} className="flex items-center justify-between rounded border border-slate-100 bg-white px-2 py-1 text-xs">
                          <span className="text-slate-700">{meta.label}</span>
                          <div className="flex items-center gap-1">
                            {vs.bboxNormalized && (
                              <span className="text-[10px] text-slate-400">[{vs.bboxNormalized.map((n) => n.toFixed(2)).join(", ")}]</span>
                            )}
                            {vs.detectorScore && (
                              <Badge variant={meta.tone === "amber" ? "amber" : "teal"}>{Math.round(vs.detectorScore * 100)}%</Badge>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Fullscreen Dialog */}
      <Dialog open={fullscreen} onOpenChange={setFullscreen}>
        <DialogContent className="max-w-6xl bg-slate-950 p-3 text-white">
          <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
            <div>
              <DialogTitle className="text-white">{active.title}</DialogTitle>
              <DialogDescription className="text-slate-300">
                Minh chứng gốc · {active.device} {displayResolution && `· ${displayResolution}`} {activeBBoxes.length > 0 && `· ${activeBBoxes.length} khung nhận diện`}
              </DialogDescription>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button type="button" variant="outline" size="icon" onClick={() => setRotation((r) => (r + 270) % 360)} className="border-slate-700 bg-slate-900 text-white hover:bg-slate-800" aria-label="Xoay trái 90 độ">
                <RotateCcw className="size-4" />
              </Button>
              <Button type="button" variant="outline" size="icon" onClick={() => setRotation((r) => (r + 90) % 360)} className="border-slate-700 bg-slate-900 text-white hover:bg-slate-800" aria-label="Xoay phải 90 độ">
                <RotateCw className="size-4" />
              </Button>
              <Button type="button" variant="outline" size="icon" onClick={zoomOut} disabled={zoomIdx === 0} className="border-slate-700 bg-slate-900 text-white hover:bg-slate-800" aria-label="Thu nhỏ">
                <ZoomOut className="size-4" />
              </Button>
              <span className="min-w-[44px] text-center text-xs font-semibold text-slate-200">
                {Math.round(zoomLevel * 100)}%
              </span>
              <Button type="button" variant="outline" size="icon" onClick={zoomIn} disabled={zoomIdx === zoomSteps.length - 1} className="border-slate-700 bg-slate-900 text-white hover:bg-slate-800" aria-label="Phóng to">
                <ZoomIn className="size-4" />
              </Button>
              {(zoomIdx > 0 || rotation !== 0) && (
                <Button type="button" variant="outline" size="sm" onClick={resetView} className="border-slate-700 bg-slate-900 text-xs text-white hover:bg-slate-800">
                  Đặt lại
                </Button>
              )}
            </div>
          </div>
          <div
            onWheel={(e) => {
              e.preventDefault();
              if (e.deltaY < 0) zoomIn();
              else zoomOut();
            }}
            onMouseDown={(e) => {
              if (zoomLevel <= 1) return;
              setDragging(true);
              setDragOrigin({ x: e.clientX - pan.x, y: e.clientY - pan.y });
            }}
            onMouseMove={(e) => {
              if (!dragging || zoomLevel <= 1) return;
              setPan({ x: e.clientX - dragOrigin.x, y: e.clientY - dragOrigin.y });
            }}
            onMouseUp={() => setDragging(false)}
            onMouseLeave={() => setDragging(false)}
            style={{ cursor: zoomLevel > 1 ? (dragging ? "grabbing" : "grab") : undefined }}
            className="relative mt-4 flex h-[72vh] w-full items-center justify-center overflow-hidden rounded-xl bg-slate-950"
          >
            {displayEvidence.length > 1 && (
              <>
                <span className="pointer-events-none absolute left-3 top-3 z-20 rounded-full bg-slate-900/80 px-2.5 py-1 text-xs font-semibold text-white">
                  {activeIndex + 1} / {displayEvidence.length}
                </span>
                <button
                  type="button"
                  onClick={goPrev}
                  aria-label="Tệp minh chứng trước"
                  className="absolute left-3 top-1/2 z-20 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-slate-900/80 text-white shadow-md transition hover:bg-slate-800"
                >
                  <ChevronLeft className="size-5" />
                </button>
                <button
                  type="button"
                  onClick={goNext}
                  aria-label="Tệp minh chứng tiếp theo"
                  className="absolute right-3 top-1/2 z-20 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-slate-900/80 text-white shadow-md transition hover:bg-slate-800"
                >
                  <ChevronRight className="size-5" />
                </button>
              </>
            )}
            <MediaStage
              active={active}
              activeImageUrl={activeImageUrl}
              videoStreamUrl={activeVideoStreamUrl}
              posterUrl={activePosterUrl}
              isLocalDeviceFile={isLocalDeviceFile}
              isFailed={Boolean(failedImages[active.id])}
              retryNonce={retryNonces[active.id] ?? 0}
              dims={activeDims}
              showBBoxes={showBBoxes}
              activeBBoxes={activeBBoxes}
              maxHeightClass="max-h-[72vh]"
              zoomLevel={zoomLevel}
              rotation={rotation}
              pan={pan}
              onMeasure={(w, h) => setImgDims((prev) => ({ ...prev, [active.id]: { w, h } }))}
              onMediaError={() => setFailedImages((prev) => ({ ...prev, [active.id]: true }))}
              onRetry={() => handleRetryMedia(active.id)}
            />
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
