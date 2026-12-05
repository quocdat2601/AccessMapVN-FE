import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchPlacesInBBox,
  type BoundingBox,
  type DiscoveryCriteriaPayload,
  type PlaceDto,
} from '@/entities/place';

const warmPlacesByCriteria = new Map<string, PlaceDto[]>();
// ponytail: flat 120-place disk snapshot per criteriaKey for instant cold-start pins; replace with spatial tile/SQLite cache if needed
const PLACES_DISK_CACHE_PREFIX = '@accessmap_places_cache_v1_';
let diskCacheRevision = 0;
let diskCacheWrites = Promise.resolve();

function invalidateDiskCaches(): void {
  diskCacheRevision++;
  diskCacheWrites = diskCacheWrites.then(async () => {
    const keys = await AsyncStorage.getAllKeys();
    await AsyncStorage.multiRemove(keys.filter((key) => key.startsWith(PLACES_DISK_CACHE_PREFIX)));
  }).catch((error) => console.warn('[PlacesCache] Cannot clear stale cache', error));
}

function saveDiskCache(key: string, places: PlaceDto[]): void {
  diskCacheWrites = diskCacheWrites.then(() =>
    AsyncStorage.setItem(PLACES_DISK_CACHE_PREFIX + key, JSON.stringify(places.slice(0, 120)))
  ).catch((error) => console.warn('[PlacesCache] Cannot save cache', error));
}

function mergePlaceDto(existing: PlaceDto | undefined, updated: PlaceDto): PlaceDto {
  if (!existing) return updated;
  return {
    ...existing,
    ...updated,
    matching_label: updated.matching_label ?? existing.matching_label,
    matching_degraded: updated.matching_degraded ?? existing.matching_degraded,
    matched_scope_ids: updated.matched_scope_ids ?? existing.matched_scope_ids,
    scope_matching_reasons: updated.scope_matching_reasons ?? existing.scope_matching_reasons,
  };
}

export function useNearbyPlaces(
  bbox: BoundingBox | null,
  discoveryCriteria?: DiscoveryCriteriaPayload
) {
  const criteriaKey = useMemo(() => JSON.stringify(discoveryCriteria ?? null), [discoveryCriteria]);
  const [places, setPlaces] = useState<PlaceDto[]>(() => warmPlacesByCriteria.get(criteriaKey) ?? []);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cacheRef = useRef<Map<string, PlaceDto> | null>(null);
  const lastFetchedBox = useRef<BoundingBox | null>(null);
  const lastFetchCappedRef = useRef<boolean>(false);
  const lastCriteriaKeyRef = useRef<string>(criteriaKey);
  const criteriaRef = useRef<DiscoveryCriteriaPayload | undefined>(discoveryCriteria);
  const fetchSeqRef = useRef<number>(0);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryCountRef = useRef<number>(0);
  const needsRevalidationRef = useRef(true);
  const fetchPlacesRef = useRef<
    ((box: BoundingBox, criteria: DiscoveryCriteriaPayload | undefined, key: string, clearBeforeMerge: boolean, replaceOnSuccess?: boolean) => Promise<void>) | null
  >(null);

  useEffect(() => () => {
    fetchSeqRef.current++;
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
  }, []);

  const ensureCache = useCallback((key: string): Map<string, PlaceDto> => {
    if (!cacheRef.current) {
      const initial = warmPlacesByCriteria.get(key) ?? [];
      cacheRef.current = new Map(initial.map((p) => [p.id, p]));
    }
    return cacheRef.current;
  }, []);

  const selectedPlace = places.find((p) => p.id === selectedId) ?? null;

  const fetchPlaces = useCallback(
    async (
      box: BoundingBox,
      criteria: DiscoveryCriteriaPayload | undefined,
      key: string,
      clearBeforeMerge: boolean,
      replaceOnSuccess = false
    ) => {
      const latSpan = Math.abs(box.north - box.south);
      const lngSpan = Math.abs(box.east - box.west);
      const prevBox = lastFetchedBox.current;

      if (prevBox && !clearBeforeMerge) {
        if (!lastFetchCappedRef.current) {
          // Sparse area: all venues inside prevBox were returned, skip if still inside
          if (
            box.north <= prevBox.north &&
            box.south >= prevBox.south &&
            box.east <= prevBox.east &&
            box.west >= prevBox.west
          ) {
            return;
          }
        } else {
          // Dense area hit result cap: refetch whenever user pans significantly or zooms in
          const prevLatSpan = Math.abs(prevBox.north - prevBox.south);
          const prevLngSpan = Math.abs(prevBox.east - prevBox.west);
          const newCenterLat = (box.north + box.south) / 2;
          const newCenterLng = (box.east + box.west) / 2;
          const prevCenterLat = (prevBox.north + prevBox.south) / 2;
          const prevCenterLng = (prevBox.east + prevBox.west) / 2;

          const barelyMoved =
            Math.abs(newCenterLat - prevCenterLat) < latSpan * 0.15 &&
            Math.abs(newCenterLng - prevCenterLng) < lngSpan * 0.15;
          const notZoomedIn = latSpan >= prevLatSpan * 0.7 && lngSpan >= prevLngSpan * 0.7;

          if (barelyMoved && notZoomedIn) {
            return;
          }
        }
      }

      const requestBox: BoundingBox =
        latSpan > 0.018
          ? box
          : {
              north: box.north + latSpan * 0.25,
              south: box.south - latSpan * 0.25,
              east: box.east + lngSpan * 0.25,
              west: box.west - lngSpan * 0.25,
            };

      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }

      const seq = ++fetchSeqRef.current;
      let clearedForCriteria = !clearBeforeMerge;
      const cache = ensureCache(key);

      setLoading(true);
      setError(null);
      try {
        const data = await fetchPlacesInBBox(requestBox, 14, undefined, criteria, (batch) => {
          if (seq !== fetchSeqRef.current || replaceOnSuccess) return;
          if (!clearedForCriteria) {
            cache.clear();
            clearedForCriteria = true;
          }
          for (const p of batch) {
            cache.set(p.id, mergePlaceDto(cache.get(p.id), p));
          }
          const nextPlaces = Array.from(cache.values());
          warmPlacesByCriteria.set(key, nextPlaces);
          setPlaces(nextPlaces);
        });

        if (seq !== fetchSeqRef.current) return;

        const isCapped = data.length >= 20;
        lastFetchCappedRef.current = isCapped;
        lastFetchedBox.current = isCapped ? box : requestBox;

        if (!clearedForCriteria || replaceOnSuccess) {
          cache.clear();
        }
        if (replaceOnSuccess) {
          warmPlacesByCriteria.clear();
          invalidateDiskCaches();
          needsRevalidationRef.current = false;
        }
        // Accumulative merge: keep existing loaded places so they never disappear or flash while panning
        data.forEach((p) => cache.set(p.id, mergePlaceDto(cache.get(p.id), p)));

        // LRU eviction if cache exceeds 1200 venues
        if (cache.size > 1200) {
          const excess = cache.size - 1000;
          const keys = cache.keys();
          for (let i = 0; i < excess; i++) {
            const k = keys.next().value;
            if (k) cache.delete(k);
          }
        }

        const nextPlaces = Array.from(cache.values());
        warmPlacesByCriteria.set(key, nextPlaces);
        retryCountRef.current = 0;
        setPlaces(nextPlaces);
        saveDiskCache(key, nextPlaces);
      } catch {
        if (seq === fetchSeqRef.current) {
          // Keep existing cached places and retry on next region change
          setError('Không thể tải địa điểm gần đây');
          // ponytail: fixed 2-retry backoff for cold-start 503 when cache is empty; upgrade to exponential jitter if needed
          if (cache.size === 0 && retryCountRef.current < 2) {
            const delayMs = retryCountRef.current === 0 ? 2000 : 4000;
            retryCountRef.current += 1;
            retryTimerRef.current = setTimeout(() => {
              retryTimerRef.current = null;
              void fetchPlacesRef.current?.(box, criteria, key, clearBeforeMerge, replaceOnSuccess);
            }, delayMs);
          }
        }
      } finally {
        if (seq === fetchSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [ensureCache]
  );

  fetchPlacesRef.current = fetchPlaces;

  useEffect(() => {
    const warmHit = warmPlacesByCriteria.get(criteriaKey);
    if (warmHit && warmHit.length > 0) return;
    let active = true;
    const revision = diskCacheRevision;
    void AsyncStorage.getItem(PLACES_DISK_CACHE_PREFIX + criteriaKey)
      .then((raw) => {
        if (!active || !raw || revision !== diskCacheRevision) return;
        const parsed = JSON.parse(raw) as PlaceDto[];
        if (!Array.isArray(parsed) || parsed.length === 0) return;
        const cache = ensureCache(criteriaKey);
        if (cache.size > 0) return;
        parsed.forEach((p) => {
          if (p?.id) cache.set(p.id, mergePlaceDto(cache.get(p.id), p));
        });
        const cached = Array.from(cache.values());
        warmPlacesByCriteria.set(criteriaKey, cached);
        setPlaces(cached);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [criteriaKey, ensureCache]);

  useEffect(() => {
    criteriaRef.current = discoveryCriteria;
    const clearBeforeMerge = lastCriteriaKeyRef.current !== criteriaKey;
    if (clearBeforeMerge) {
      needsRevalidationRef.current = true;
      lastCriteriaKeyRef.current = criteriaKey;
      lastFetchedBox.current = null;
      lastFetchCappedRef.current = false;
      const warmHit = warmPlacesByCriteria.get(criteriaKey);
      if (warmHit && warmHit.length > 0) {
        const cache = ensureCache(criteriaKey);
        cache.clear();
        warmHit.forEach((p) => cache.set(p.id, p));
        setPlaces(warmHit);
      }
    }

    if (bbox) {
      const replaceOnSuccess = needsRevalidationRef.current;
      void fetchPlaces(bbox, discoveryCriteria, criteriaKey, clearBeforeMerge, replaceOnSuccess);
    } else {
      const cache = ensureCache(criteriaKey);
      setPlaces(Array.from(cache.values()));
      lastFetchedBox.current = null;
      lastFetchCappedRef.current = false;
    }

    return () => {
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, [bbox, criteriaKey, discoveryCriteria, ensureCache, fetchPlaces]);

  const refresh = useCallback((replaceOnSuccess = false) => {
    lastFetchedBox.current = null;
    lastFetchCappedRef.current = false;
    if (replaceOnSuccess) needsRevalidationRef.current = true;
    if (bbox) {
      void fetchPlaces(bbox, criteriaRef.current, lastCriteriaKeyRef.current, false, needsRevalidationRef.current);
    }
  }, [bbox, fetchPlaces]);

  const removePlace = useCallback((id: string) => {
    fetchSeqRef.current++;
    lastFetchedBox.current = null;
    lastFetchCappedRef.current = false;
    const key = lastCriteriaKeyRef.current;
    const cache = ensureCache(key);
    cache.delete(id);
    const nextPlaces = Array.from(cache.values());
    warmPlacesByCriteria.clear();
    warmPlacesByCriteria.set(key, nextPlaces);
    invalidateDiskCaches();
    saveDiskCache(key, nextPlaces);
    setPlaces(nextPlaces);
    setSelectedId((current) => current === id ? null : current);
    setLoading(false);
  }, [ensureCache]);

  const upsertPlace = useCallback(
    (updated: PlaceDto) => {
      const key = lastCriteriaKeyRef.current;
      const cache = ensureCache(key);
      const merged = mergePlaceDto(cache.get(updated.id), updated);
      cache.set(updated.id, merged);
      const nextPlaces = Array.from(cache.values());
      warmPlacesByCriteria.set(key, nextPlaces);
      setPlaces(nextPlaces);
    },
    [ensureCache]
  );

  fetchPlacesRef.current = fetchPlaces;

  return {
    places,
    selectedPlace,
    selectedId,
    selectPlace: setSelectedId,
    loading,
    error,
    refresh,
    upsertPlace,
    removePlace,
  };
}
