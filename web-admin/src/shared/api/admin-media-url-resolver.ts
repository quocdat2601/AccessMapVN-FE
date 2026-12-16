"use client";

import { ApiError, apiRequest } from "./api-client";

const SIGNED_URL_CACHE_TTL_MS = 90_000;
const BATCH_CHUNK_SIZE = 30;
const signedUrlCache = new Map<string, { url: string; expiresAt: number }>();

interface BatchMediaItem {
  mediaId?: string;
  url?: string | null;
  expiresAt?: string | null;
  errorCode?: string | null;
}

interface BatchMediaResponse {
  items?: BatchMediaItem[];
}

function getCachedUrl(mediaId: string): string | undefined {
  const entry = signedUrlCache.get(mediaId);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    signedUrlCache.delete(mediaId);
    return undefined;
  }
  return entry.url;
}

function setCachedUrl(mediaId: string, url: string) {
  if (!url) return;
  signedUrlCache.set(mediaId, {
    url,
    expiresAt: Date.now() + SIGNED_URL_CACHE_TTL_MS,
  });
}

async function resolveSingleFallback(
  mediaId: string,
  signal?: AbortSignal,
): Promise<string> {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    try {
      const res = await apiRequest<{ url?: string }>(
        `/api/v1/admin/media/${encodeURIComponent(mediaId)}/url`,
        { signal },
      );
      if (res.data?.url) {
        setCachedUrl(mediaId, res.data.url);
        return res.data.url;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") throw err;
    }
    if (attempt === 0 && !signal?.aborted) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 350);
        signal?.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true });
      });
    }
  }
  return "";
}

/**
 * Resolves signed URLs for multiple admin media IDs in a single batch request
 * (`POST /api/v1/admin/media/urls`), with 90s client-side caching and automatic
 * fallback to per-item `GET /api/v1/admin/media/{id}/url` when the batch route
 * is not yet available.
 */
export async function resolveAdminMediaUrlMap(
  mediaIds: readonly string[],
  signal?: AbortSignal,
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const missing: string[] = [];

  for (const rawId of mediaIds) {
    const id = String(rawId ?? "").trim();
    if (!id || result.has(id) || missing.includes(id)) continue;
    const cached = getCachedUrl(id);
    if (cached) {
      result.set(id, cached);
    } else {
      missing.push(id);
    }
  }

  if (missing.length === 0) return result;

  for (let i = 0; i < missing.length; i += BATCH_CHUNK_SIZE) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const chunk = missing.slice(i, i + BATCH_CHUNK_SIZE);
    let batchWorked = false;
    try {
      const response = await apiRequest<BatchMediaResponse>("/api/v1/admin/media/urls", {
        method: "POST",
        body: { mediaIds: chunk },
        signal,
        skipCacheInvalidation: true,
      });
      if (Array.isArray(response.data?.items)) {
        batchWorked = true;
        for (const item of response.data.items) {
          const id = String(item.mediaId ?? "").trim();
          const url = typeof item.url === "string" ? item.url : "";
          if (id && url) {
            setCachedUrl(id, url);
            result.set(id, url);
          }
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") throw err;
      const isFallbackable =
        err instanceof ApiError
          ? err.status === 404 || err.status === 405 || err.status === 501
          : true;
      if (!isFallbackable) {
        // Non-404/405 failure: still attempt per-item fallback so partial items can load.
      }
    }

    if (!batchWorked) {
      const fallbackEntries = await Promise.all(
        chunk.map(async (id) => [id, await resolveSingleFallback(id, signal)] as const),
      );
      for (const [id, url] of fallbackEntries) {
        if (url) result.set(id, url);
      }
    }
  }

  return result;
}
