"use client";

import { useEffect, useState } from "react";
import { RotateCcw, RotateCw, X, ZoomIn, ZoomOut } from "lucide-react";

export interface LightboxMedia {
  url: string;
  title: string;
  isVideo?: boolean;
}

const ZOOM_STEPS = [1, 1.5, 2, 3];

export function MediaLightbox({
  media,
  onClose,
}: {
  media: LightboxMedia | null;
  onClose: () => void;
}) {
  const [zoomIdx, setZoomIdx] = useState(0);
  const [rotation, setRotation] = useState(0);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [dragOrigin, setDragOrigin] = useState({ x: 0, y: 0 });

  const zoom = ZOOM_STEPS[zoomIdx] ?? 1;

  useEffect(() => {
    setZoomIdx(0);
    setRotation(0);
    setPan({ x: 0, y: 0 });
  }, [media?.url]);

  useEffect(() => {
    if (!media) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [media, onClose]);

  if (!media) return null;

  const zoomIn = () => setZoomIdx((i) => Math.min(ZOOM_STEPS.length - 1, i + 1));
  const zoomOut = () => {
    setZoomIdx((i) => {
      const next = Math.max(0, i - 1);
      if (next === 0) setPan({ x: 0, y: 0 });
      return next;
    });
  };
  const resetTransform = () => {
    setZoomIdx(0);
    setRotation(0);
    setPan({ x: 0, y: 0 });
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={media.title}
    >
      <div
        className="relative flex max-h-[90vh] w-full max-w-4xl flex-col items-center gap-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex w-full flex-wrap items-center justify-between gap-2 text-white">
          <span className="truncate text-sm font-bold">{media.title}</span>
          <div className="flex flex-wrap items-center gap-1.5">
            {!media.isVideo && (
              <>
                <button
                  type="button"
                  onClick={() => setRotation((r) => (r + 270) % 360)}
                  aria-label="Xoay trái 90 độ"
                  className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-white/25"
                >
                  <RotateCcw className="size-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setRotation((r) => (r + 90) % 360)}
                  aria-label="Xoay phải 90 độ"
                  className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-white/25"
                >
                  <RotateCw className="size-3.5" />
                </button>
                <button
                  type="button"
                  onClick={zoomOut}
                  disabled={zoomIdx === 0}
                  aria-label="Thu nhỏ"
                  className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-white/25 disabled:opacity-40"
                >
                  <ZoomOut className="size-3.5" />
                </button>
                <span className="min-w-[44px] text-center text-xs font-semibold text-slate-200">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={zoomIn}
                  disabled={zoomIdx === ZOOM_STEPS.length - 1}
                  aria-label="Phóng to"
                  className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-white/25 disabled:opacity-40"
                >
                  <ZoomIn className="size-3.5" />
                </button>
                {(zoomIdx > 0 || rotation !== 0) && (
                  <button
                    type="button"
                    onClick={resetTransform}
                    className="rounded-lg bg-white/15 px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-white/25"
                  >
                    Đặt lại
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-white/25"
            >
              <X className="size-3.5" /> Đóng
            </button>
          </div>
        </div>
        {media.isVideo ? (
          <video
            controls
            autoPlay
            playsInline
            src={media.url}
            className="max-h-[80vh] w-full rounded-xl bg-black object-contain shadow-2xl"
          />
        ) : (
          <div
            className="flex max-h-[80vh] w-full items-center justify-center overflow-hidden rounded-xl bg-slate-900/60"
            onWheel={(e) => {
              e.preventDefault();
              if (e.deltaY < 0) zoomIn();
              else zoomOut();
            }}
            onMouseDown={(e) => {
              if (zoom <= 1) return;
              setDragging(true);
              setDragOrigin({ x: e.clientX - pan.x, y: e.clientY - pan.y });
            }}
            onMouseMove={(e) => {
              if (!dragging || zoom <= 1) return;
              setPan({ x: e.clientX - dragOrigin.x, y: e.clientY - dragOrigin.y });
            }}
            onMouseUp={() => setDragging(false)}
            onMouseLeave={() => setDragging(false)}
          >
            <img
              src={media.url}
              alt={media.title}
              draggable={false}
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom}) rotate(${rotation}deg)`,
                cursor: zoom > 1 ? (dragging ? "grabbing" : "grab") : "default",
              }}
              className="max-h-[80vh] max-w-full rounded-xl object-contain shadow-2xl transition-transform duration-150 select-none"
            />
          </div>
        )}
      </div>
    </div>
  );
}
