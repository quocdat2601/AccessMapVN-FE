"use client";

import { Eye, EyeOff, Maximize2, Video } from "lucide-react";
import type { LightboxMedia } from "./media-lightbox";

export interface SelectableMediaItem {
  mediaId: string;
  url?: string;
  isVideo: boolean;
  label: string;
}

interface MediaVisibilityPickerProps {
  mode: "hide" | "publish";
  items: SelectableMediaItem[];
  selectedIds: string[];
  onToggle: (mediaId: string) => void;
  onPreview: (media: LightboxMedia) => void;
  emptyText?: string;
}

export function MediaVisibilityPicker({
  mode,
  items,
  selectedIds,
  onToggle,
  onPreview,
  emptyText,
}: MediaVisibilityPickerProps) {
  if (items.length === 0) {
    return emptyText ? (
      <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
        {emptyText}
      </p>
    ) : null;
  }

  const isHide = mode === "hide";

  return (
    <div className="grid grid-cols-2 gap-2">
      {items.map((item) => {
        const checked = selectedIds.includes(item.mediaId);
        const activeRing = isHide
          ? "border-rose-500 bg-rose-50/70 ring-1 ring-rose-500"
          : "border-teal-600 bg-teal-50/70 ring-1 ring-teal-600";

        return (
          <div
            key={item.mediaId}
            className={`group flex flex-col overflow-hidden rounded-lg border text-xs transition ${
              checked ? activeRing : "border-slate-200 bg-white hover:border-slate-300"
            }`}
          >
            <div className="relative h-20 w-full bg-slate-100">
              {item.url && !item.isVideo ? (
                <img
                  src={item.url}
                  alt={item.label}
                  className={`h-full w-full object-cover transition ${
                    isHide && checked ? "opacity-55 grayscale" : ""
                  }`}
                />
              ) : (
                <div className="flex h-full items-center justify-center gap-1 text-[11px] text-slate-500">
                  {item.isVideo && <Video className="size-3.5" />}
                  <span className="truncate px-2">{item.isVideo ? "Video" : item.label}</span>
                </div>
              )}

              {item.url && (
                <button
                  type="button"
                  onClick={() => onPreview({ url: item.url!, title: item.label, isVideo: item.isVideo })}
                  title="Phóng to xem rõ"
                  className="absolute right-1.5 top-1.5 inline-flex items-center gap-1 rounded-md bg-slate-950/70 px-1.5 py-1 text-[10px] font-semibold text-white opacity-90 transition hover:bg-slate-950"
                >
                  <Maximize2 className="size-3" />
                </button>
              )}
            </div>

            <label className="flex cursor-pointer items-center gap-1.5 px-2 py-1.5">
              <input
                type="checkbox"
                checked={checked}
                onChange={() => onToggle(item.mediaId)}
                className={`size-3.5 ${isHide ? "accent-rose-600" : "accent-teal-700"}`}
              />
              <span
                className={`inline-flex min-w-0 flex-1 items-center gap-1 truncate text-[11px] font-semibold ${
                  checked
                    ? isHide
                      ? "text-rose-800"
                      : "text-teal-900"
                    : "text-slate-700"
                }`}
              >
                {checked ? (
                  isHide ? (
                    <>
                      <EyeOff className="size-3 shrink-0" /> Ẩn ảnh này
                    </>
                  ) : (
                    <>
                      <Eye className="size-3 shrink-0" /> Công bố lên map
                    </>
                  )
                ) : (
                  item.label
                )}
              </span>
            </label>
          </div>
        );
      })}
    </div>
  );
}
