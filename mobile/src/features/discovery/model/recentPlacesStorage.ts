import AsyncStorage from '@react-native-async-storage/async-storage';
import type { PlaceDto } from '@/entities/place';
import {
  pruneRecentPlaces,
  RECENT_PLACES_MAX_ITEMS,
  RECENT_PLACES_TTL_MS,
  type RecentPlaceItem,
} from './recentPlacesHelpers';

export { pruneRecentPlaces, RECENT_PLACES_MAX_ITEMS, RECENT_PLACES_TTL_MS, type RecentPlaceItem };

const RECENT_PLACES_STORAGE_KEY = '@accessmap_recent_places_v1';

/** Loads non-expired recent places from AsyncStorage (newest first, capped at 20). */
export async function getRecentPlaces(): Promise<RecentPlaceItem[]> {
  try {
    const raw = await AsyncStorage.getItem(RECENT_PLACES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const pruned = pruneRecentPlaces(parsed as RecentPlaceItem[]);
    if (pruned.length !== parsed.length) {
      await AsyncStorage.setItem(RECENT_PLACES_STORAGE_KEY, JSON.stringify(pruned)).catch(() => {});
    }
    return pruned;
  } catch {
    return [];
  }
}

/** Records a viewed place into device-local AsyncStorage history. */
export async function recordRecentPlace(place: PlaceDto): Promise<RecentPlaceItem[]> {
  if (!place?.id || place.id.startsWith('search-') || place.id.startsWith('osm-')) {
    return getRecentPlaces();
  }

  const nextItem: RecentPlaceItem = {
    id: place.id,
    name: place.name,
    category: place.category || 'other',
    address: place.address ?? null,
    lat: place.lat,
    lng: place.lng,
    viewedAt: Date.now(),
  };

  try {
    const current = await getRecentPlaces();
    const updated = pruneRecentPlaces([nextItem, ...current]);
    await AsyncStorage.setItem(RECENT_PLACES_STORAGE_KEY, JSON.stringify(updated));
    return updated;
  } catch {
    return [nextItem];
  }
}

/** Clears all device-local recent places. */
export async function clearRecentPlaces(): Promise<void> {
  try {
    await AsyncStorage.removeItem(RECENT_PLACES_STORAGE_KEY);
  } catch {}
}
