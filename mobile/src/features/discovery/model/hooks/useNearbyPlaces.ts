import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchPlacesInBBox,
  fetchPublicPlaceById,
  mergePlaceMetadata,
  type BoundingBox,
  type DiscoveryCriteriaPayload,
  type PlaceDto,
} from '@/entities/place';

const warmPlacesByCriteria = new Map<string, PlaceDto[]>();
const allLoadedPlaces = new Map<string, PlaceDto>();
const MAX_CACHED_PLACES = 2500;
const TRIM_CACHED_PLACES = 2200;
// ponytail: flat 400-place disk snapshot per criteriaKey for instant cold-start pins; replace with spatial tile/SQLite cache if needed
const PLACES_DISK_CACHE_PREFIX = '@accessmap_places_cache_v1_';
let diskCacheRevision = 0;
let diskCacheWrites = Promise.resolve();

function evictOldest(map: Map<string, PlaceDto>, maxSize: number, trimTo: number): void {
  if (map.size <= maxSize) return;
  const excess = map.size - trimTo;
  const keys = map.keys();
  for (let i = 0; i < excess; i++) {
    const k = keys.next().value;
    if (k) map.delete(k);
  }
}

function upsertAllLoadedPool(incoming: PlaceDto[]): void {
  for (const p of incoming) {
    if (p?.id) {
      allLoadedPlaces.set(p.id, mergePlaceDto(allLoadedPlaces.get(p.id), p));
    }
  }
  evictOldest(allLoadedPlaces, MAX_CACHED_PLACES, TRIM_CACHED_PLACES);
}

function invalidateDiskCaches(): void {
  diskCacheRevision++;
  diskCacheWrites = diskCacheWrites.then(async () => {
    const keys = await AsyncStorage.getAllKeys();
    await AsyncStorage.multiRemove(keys.filter((key) => key.startsWith(PLACES_DISK_CACHE_PREFIX)));
  }).catch((error) => console.warn('[PlacesCache] Cannot clear stale cache', error));
}

function saveDiskCache(key: string, places: PlaceDto[]): void {
  diskCacheWrites = diskCacheWrites.then(() =>
    AsyncStorage.setItem(PLACES_DISK_CACHE_PREFIX + key, JSON.stringify(places.slice(0, 400)))
  ).catch((error) => console.warn('[PlacesCache] Cannot save cache', error));
}

function expandBoundingBox(
  box: BoundingBox,
  padFactor: number,
  minSpanDeg: number,
  maxSpanDeg: number
): BoundingBox {
  const rawLatSpan = Math.abs(box.north - box.south);
  const rawLngSpan = Math.abs(box.east - box.west);
  const centerLat = (box.north + box.south) / 2;
  const centerLng = (box.east + box.west) / 2;
  const targetLatSpan = Math.max(
    rawLatSpan,
    Math.min(maxSpanDeg, Math.max(minSpanDeg, rawLatSpan * (1 + padFactor * 2)))
  );
  const targetLngSpan = Math.max(
    rawLngSpan,
    Math.min(maxSpanDeg, Math.max(minSpanDeg, rawLngSpan * (1 + padFactor * 2)))
  );
  const halfLat = targetLatSpan / 2;
  const halfLng = targetLngSpan / 2;
  return {
    north: Math.min(85, centerLat + halfLat),
    south: Math.max(-85, centerLat - halfLat),
    east: Math.min(180, centerLng + halfLng),
    west: Math.max(-180, centerLng - halfLng),
  };
}

function mergePlaceDto(existing: PlaceDto | undefined, updated: PlaceDto): PlaceDto {
  if (!existing) return updated;
  const existingHasDetails =
    Boolean(existing.has_ai_confidence) ||
    Boolean(existing.published_feature_statuses && Object.keys(existing.published_feature_statuses).length > 0);
  const updatedHasDetails =
    Boolean(updated.has_ai_confidence) ||
    Boolean(updated.published_feature_statuses && Object.keys(updated.published_feature_statuses).length > 0);
  const keepExistingAccessibility = existingHasDetails && !updatedHasDetails;
  const merged = mergePlaceMetadata(existing, updated);

  if (!keepExistingAccessibility) return merged;
  return {
    ...merged,
    accessibility_score: existing.accessibility_score,
    has_ai_confidence: existing.has_ai_confidence,
    published_feature_statuses: existing.published_feature_statuses,
    feature_confidences: existing.feature_confidences,
    has_ramp: existing.has_ramp,
    has_elevator: existing.has_elevator,
    has_accessible_restroom: existing.has_accessible_restroom,
    door_width_ok: existing.door_width_ok,
    has_accessible_elevator: existing.has_accessible_elevator,
    has_step_free: existing.has_step_free,
    review_count: existing.review_count,
    report_count: existing.report_count,
    last_verified_at: existing.last_verified_at,
    accessibility_note: existing.accessibility_note,
    legacy_feature_values: existing.legacy_feature_values,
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
  const lastMapFeaturesBoxRef = useRef<BoundingBox | null>(null);
  const lastFetchCappedRef = useRef<boolean>(false);
  const lastCriteriaKeyRef = useRef<string>(criteriaKey);
  const criteriaRef = useRef<DiscoveryCriteriaPayload | undefined>(discoveryCriteria);
  const fetchSeqRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryCountRef = useRef<number>(0);
  const needsRevalidationRef = useRef(true);
  const hydratedDetailIdsRef = useRef<Set<string>>(new Set());
  const isMountedRef = useRef(true);
  const fetchPlacesRef = useRef<
    ((box: BoundingBox, criteria: DiscoveryCriteriaPayload | undefined, key: string, clearBeforeMerge: boolean, replaceOnSuccess?: boolean) => Promise<void>) | null
  >(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      fetchSeqRef.current++;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    };
  }, []);

  const ensureCache = useCallback((key: string): Map<string, PlaceDto> => {
    if (!cacheRef.current) {
      const initial = warmPlacesByCriteria.get(key) ?? (allLoadedPlaces.size > 0 ? Array.from(allLoadedPlaces.values()) : []);
      cacheRef.current = new Map(initial.map((p) => [p.id, p]));
    }
    return cacheRef.current;
  }, []);

  const hydrateRatedPlaces = useCallback(
    (cache: Map<string, PlaceDto>, key: string, incoming: PlaceDto[]) => {
      const toHydrate = incoming.filter((p) => {
        if (!p?.id || hydratedDetailIdsRef.current.has(p.id)) return false;
        const hasData = (p.access_level != null && p.access_level > 0) || p.accessibility_score >= 0;
        return hasData && !p.published_feature_statuses;
      });
      if (toHydrate.length === 0) return;

      toHydrate.forEach((p) => hydratedDetailIdsRef.current.add(p.id));

      void (async () => {
        const BATCH_SIZE = 4;
        for (let i = 0; i < toHydrate.length; i += BATCH_SIZE) {
          if (!isMountedRef.current) return;
          const chunk = toHydrate.slice(i, i + BATCH_SIZE);
          const settled = await Promise.allSettled(
            chunk.map((item) => fetchPublicPlaceById(item.id, { useCache: true }))
          );
          if (!isMountedRef.current) return;

          const hydrated: PlaceDto[] = [];
          for (const res of settled) {
            if (res.status === 'fulfilled' && res.value) {
              hydrated.push(res.value);
            }
          }
          if (hydrated.length > 0) {
            hydrated.forEach((p) => cache.set(p.id, mergePlaceDto(cache.get(p.id), p)));
            upsertAllLoadedPool(hydrated);
            const nextPlaces = Array.from(cache.values());
            warmPlacesByCriteria.set(key, nextPlaces);
            setPlaces(nextPlaces);
            saveDiskCache(key, nextPlaces);
          }
        }
      })();
    },
    []
  );

  const commitCacheResults = useCallback(
    (cache: Map<string, PlaceDto>, key: string, incoming: PlaceDto[]) => {
      // Accumulative merge: keep existing loaded places so they never disappear or flash while panning
      incoming.forEach((p) => cache.set(p.id, mergePlaceDto(cache.get(p.id), p)));
      upsertAllLoadedPool(incoming);
      evictOldest(cache, MAX_CACHED_PLACES, TRIM_CACHED_PLACES);

      const nextPlaces = Array.from(cache.values());
      warmPlacesByCriteria.set(key, nextPlaces);
      setPlaces(nextPlaces);
      saveDiskCache(key, nextPlaces);
      hydrateRatedPlaces(cache, key, nextPlaces);
    },
    [hydrateRatedPlaces]
  );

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

      if (clearBeforeMerge || replaceOnSuccess) {
        lastMapFeaturesBoxRef.current = null;
      }

      const hasFilterCriteria = Boolean(
        (criteria?.requiredFeatures?.length ?? 0) > 0 ||
          (criteria?.preferredFeatures?.length ?? 0) > 0 ||
          (criteria?.categories?.length ?? 0) > 0 ||
          criteria?.travelingAlone ||
          criteria?.requestedFloor != null
      );
      const searchBox = expandBoundingBox(box, 0.55, 0.03, 0.06);
      const wideMapBox = expandBoundingBox(box, 1.2, 0.10, 0.18);
      const prevMapBox = lastMapFeaturesBoxRef.current;
      const isInsideLastMapFeaturesBox = Boolean(
        prevMapBox &&
          box.north <= prevMapBox.north &&
          box.south >= prevMapBox.south &&
          box.east <= prevMapBox.east &&
          box.west >= prevMapBox.west
      );
      const skipMapFeatures =
        !hasFilterCriteria && !clearBeforeMerge && !replaceOnSuccess && isInsideLastMapFeaturesBox;

      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      const hasStrictFeatures = (criteria?.requiredFeatures?.length ?? 0) > 0;
      const seq = ++fetchSeqRef.current;
      let clearedForStrictCriteria = !(clearBeforeMerge && hasStrictFeatures);
      const cache = ensureCache(key);

      setLoading(true);
      setError(null);
      try {
        const data = await fetchPlacesInBBox(
          searchBox,
          14,
          undefined,
          criteria,
          (batch) => {
            if (seq !== fetchSeqRef.current || replaceOnSuccess || controller.signal.aborted) return;
            if (!clearedForStrictCriteria) {
              cache.clear();
              clearedForStrictCriteria = true;
            }
            for (const p of batch) {
              cache.set(p.id, mergePlaceDto(cache.get(p.id), p));
            }
            upsertAllLoadedPool(batch);
            const nextPlaces = Array.from(cache.values());
            warmPlacesByCriteria.set(key, nextPlaces);
            setPlaces(nextPlaces);
          },
          { signal: controller.signal, mapFeaturesBBox: wideMapBox, skipMapFeatures }
        );

        if (seq !== fetchSeqRef.current || controller.signal.aborted) return;

        if (!hasFilterCriteria && !skipMapFeatures) {
          lastMapFeaturesBoxRef.current = wideMapBox;
        }
        const isCapped = hasFilterCriteria ? data.length >= 50 : data.length >= 100;
        lastFetchCappedRef.current = isCapped;
        lastFetchedBox.current = isCapped ? box : searchBox;

        if (!clearedForStrictCriteria || replaceOnSuccess) {
          cache.clear();
        }
        if (replaceOnSuccess) {
          allLoadedPlaces.clear();
          warmPlacesByCriteria.clear();
          invalidateDiskCaches();
          needsRevalidationRef.current = false;
        }
        retryCountRef.current = 0;
        commitCacheResults(cache, key, data);
      } catch (err) {
        if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
          return;
        }
        if (seq === fetchSeqRef.current) {
          // Keep existing cached places and retry automatically on transient failures
          setError('Không thể tải địa điểm gần đây');
          if (retryCountRef.current < 2) {
            const delayMs = retryCountRef.current === 0 ? 2500 : 5000;
            retryCountRef.current += 1;
            retryTimerRef.current = setTimeout(() => {
              retryTimerRef.current = null;
              void fetchPlacesRef.current?.(box, criteria, key, clearBeforeMerge, replaceOnSuccess);
            }, delayMs);
          }
        }
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        if (seq === fetchSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [commitCacheResults, ensureCache]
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
        upsertAllLoadedPool(parsed);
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
      lastCriteriaKeyRef.current = criteriaKey;
      lastFetchedBox.current = null;
      lastFetchCappedRef.current = false;
      const cache = ensureCache(criteriaKey);
      const hasStrictFeatures = (discoveryCriteria?.requiredFeatures?.length ?? 0) > 0;
      const warmHit = warmPlacesByCriteria.get(criteriaKey);
      if (hasStrictFeatures) {
        cache.clear();
        warmHit?.forEach((p) => cache.set(p.id, p));
      } else {
        allLoadedPlaces.forEach((p, id) => cache.set(id, mergePlaceDto(cache.get(id), p)));
        warmHit?.forEach((p) => cache.set(p.id, mergePlaceDto(cache.get(p.id), p)));
      }
      setPlaces(Array.from(cache.values()));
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
    lastMapFeaturesBoxRef.current = null;
    lastFetchCappedRef.current = false;
    if (replaceOnSuccess) needsRevalidationRef.current = true;
    if (bbox) {
      void fetchPlaces(bbox, criteriaRef.current, lastCriteriaKeyRef.current, false, needsRevalidationRef.current);
    }
  }, [bbox, fetchPlaces]);

  const removePlace = useCallback((id: string) => {
    fetchSeqRef.current++;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    lastFetchedBox.current = null;
    lastMapFeaturesBoxRef.current = null;
    lastFetchCappedRef.current = false;
    const key = lastCriteriaKeyRef.current;
    const cache = ensureCache(key);
    cache.delete(id);
    allLoadedPlaces.delete(id);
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
      upsertAllLoadedPool([merged]);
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
