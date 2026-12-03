import { useState, useCallback, useRef } from 'react';
import type { BoundingBox, MapRegion } from '../types';

const DEBOUNCE_MS = 150;

const HCMC_INITIAL: MapRegion = {
  latitude: 10.8454,
  longitude: 106.8373,
  zoom: 16,
};

function getBoundingBoxFromRegion(region: MapRegion): BoundingBox {
  const delta = Math.max(0.015, 0.45 / Math.pow(2, Math.max(1, region.zoom - 11)));
  return {
    north: region.latitude + delta,
    south: region.latitude - delta,
    east: region.longitude + delta,
    west: region.longitude - delta,
  };
}

export function useMapRegion(initialCoords?: { latitude: number; longitude: number } | null) {
  const [initialRegion] = useState<MapRegion>(() =>
    initialCoords
      ? { latitude: initialCoords.latitude, longitude: initialCoords.longitude, zoom: 16 }
      : HCMC_INITIAL
  );
  const [bbox, setBbox] = useState<BoundingBox | null>(() => getBoundingBoxFromRegion(initialRegion));
  const [isZoomedOut, setIsZoomedOut] = useState<boolean>(() => initialRegion.zoom < 13);
  const zoomRef = useRef<number>(initialRegion.zoom);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const onRegionDidChange = useCallback((event: any) => {
    const data = event?.nativeEvent ?? event;
    if (!data) return;

    let lat: number | undefined;
    let lng: number | undefined;
    let zoom: number | undefined;
    let north: number | undefined;
    let south: number | undefined;
    let east: number | undefined;
    let west: number | undefined;

    if (Array.isArray(data.center)) {
      // MapLibre RN v11 format: center is [lng, lat], bounds is [west, south, east, north]
      lng = data.center[0];
      lat = data.center[1];
      zoom = data.zoom;
      if (Array.isArray(data.bounds) && data.bounds.length === 4) {
        [west, south, east, north] = data.bounds;
      }
    } else if (data.geometry?.coordinates) {
      // Legacy GeoJSON format
      lng = data.geometry.coordinates[0];
      lat = data.geometry.coordinates[1];
      const props = data.properties as Record<string, unknown> | undefined;
      zoom = (props?.zoomLevel as number) ?? zoomRef.current;
      const b = props?.visibleBounds as [number[], number[]] | undefined;
      if (b && Array.isArray(b) && b.length >= 2) {
        north = b[0][1];
        east = b[0][0];
        south = b[1][1];
        west = b[1][0];
      }
    }

    if (lat != null && lng != null) {
      const currentZoom = zoom ?? zoomRef.current;
      zoomRef.current = currentZoom;
      const nextZoomedOut = currentZoom < 13;
      setIsZoomedOut((prev) => (prev === nextZoomedOut ? prev : nextZoomedOut));

      if (north != null && south != null && east != null && west != null) {
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => {
          if (currentZoom >= 13) {
            setBbox({ north, east, south, west });
          } else {
            setBbox(null);
          }
        }, DEBOUNCE_MS);
      }
    }
  }, []);

  const focusCoords = useCallback((latitude: number, longitude: number, zoom = 16) => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    zoomRef.current = zoom;
    const nextZoomedOut = zoom < 13;
    setIsZoomedOut((prev) => (prev === nextZoomedOut ? prev : nextZoomedOut));
    setBbox(nextZoomedOut ? null : getBoundingBoxFromRegion({ latitude, longitude, zoom }));
  }, []);

  return { bbox, isZoomedOut, onRegionDidChange, initialRegion, focusCoords };
}
