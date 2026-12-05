"use client";

import { useEffect, useState } from "react";
import { featureLabels, type AccessibilityFeatureType } from "@/entities/community-moderation";
import { apiRequest } from "@/shared/api/api-client";

export interface PublicLocationMediaItem {
  mediaId: string;
  url: string;
  isVideo: boolean;
  label: string;
}

interface RawMediaItem {
  mediaId?: string;
  contentType?: string;
  url?: string;
}

interface RawFeatureItem {
  featureType?: string;
  approvedMedia?: RawMediaItem[];
}

interface RawLocationDetailResponse {
  features?: RawFeatureItem[];
  generalApprovedMedia?: RawMediaItem[];
}

export function usePublicLocationMedia(
  locationId: string | undefined,
  featureType: AccessibilityFeatureType | undefined,
  reloadKey = 0,
) {
  const [items, setItems] = useState<PublicLocationMediaItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!locationId) {
      setItems([]);
      return;
    }
    const controller = new AbortController();
    setIsLoading(true);
    setError(null);

    void apiRequest<RawLocationDetailResponse>(
      `/api/v1/locations/${encodeURIComponent(locationId)}`,
      { signal: controller.signal },
    )
      .then((res) => {
        if (controller.signal.aborted) return;
        const data = res.data;
        const seen = new Set<string>();
        const list: PublicLocationMediaItem[] = [];

        const pushMedia = (raw: RawMediaItem, label: string) => {
          const mediaId = String(raw.mediaId ?? "");
          const url = String(raw.url ?? "");
          if (!mediaId || !url || seen.has(mediaId)) return;
          seen.add(mediaId);
          const isVideo =
            Boolean(raw.contentType?.startsWith("video/")) ||
            /\.(mp4|mov|webm|m4v)(\?|$)/i.test(url);
          list.push({ mediaId, url, isVideo, label });
        };

        const targetFeat = (data?.features ?? []).find((f) => f.featureType === featureType);
        const featLabel = featureType ? (featureLabels[featureType] ?? featureType) : "Tiện ích";
        (targetFeat?.approvedMedia ?? []).forEach((m, idx) =>
          pushMedia(m, `${featLabel} #${idx + 1}`),
        );
        (data?.generalApprovedMedia ?? []).forEach((m, idx) =>
          pushMedia(m, `Minh chứng chung #${idx + 1}`),
        );

        setItems(list);
        setIsLoading(false);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError("Không thể tải ảnh đang công bố trên bản đồ.");
        setIsLoading(false);
      });

    return () => controller.abort();
  }, [locationId, featureType, reloadKey]);

  return { items, isLoading, error };
}
