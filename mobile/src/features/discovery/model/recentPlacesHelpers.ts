export interface RecentPlaceItem {
  id: string;
  name: string;
  category: string;
  address?: string | null;
  lat: number;
  lng: number;
  viewedAt: number;
}

export const RECENT_PLACES_MAX_ITEMS = 20;
export const RECENT_PLACES_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Removes invalid or expired items (>30 days), deduplicates by id (keeping newest),
 * sorts newest viewedAt first, and caps at 20 entries.
 */
export function pruneRecentPlaces(
  items: RecentPlaceItem[],
  nowMs: number = Date.now()
): RecentPlaceItem[] {
  const cutoff = nowMs - RECENT_PLACES_TTL_MS;
  const byId = new Map<string, RecentPlaceItem>();

  for (const item of items) {
    if (!item || typeof item.id !== 'string' || !item.id.trim()) continue;
    if (typeof item.viewedAt !== 'number' || Number.isNaN(item.viewedAt)) continue;
    if (item.viewedAt < cutoff) continue;

    const existing = byId.get(item.id);
    if (!existing || item.viewedAt > existing.viewedAt) {
      byId.set(item.id, item);
    }
  }

  return Array.from(byId.values())
    .sort((a, b) => b.viewedAt - a.viewedAt)
    .slice(0, RECENT_PLACES_MAX_ITEMS);
}
