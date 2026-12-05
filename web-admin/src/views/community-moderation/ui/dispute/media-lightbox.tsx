"use client";

import { useEffect } from "react";
import { X } from "lucide-react";

export interface LightboxMedia {
  url: string;
  title: string;
  isVideo?: boolean;
}

export function MediaLightbox({
  media,
  onClose,
}: {
  media: LightboxMedia | null;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!media) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [media, onClose]);

  if (!media) return null;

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
        <div className="flex w-full items-center justify-between text-white">
          <span className="truncate text-sm font-bold">{media.title}</span>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-white/25"
          >
            <X className="size-3.5" /> Đóng
          </button>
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
          <img
            src={media.url}
            alt={media.title}
            className="max-h-[80vh] max-w-full rounded-xl object-contain shadow-2xl"
          />
        )}
      </div>
    </div>
  );
}
