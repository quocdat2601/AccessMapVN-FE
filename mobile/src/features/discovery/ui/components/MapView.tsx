import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Text } from '@/shared/ui/AppText';
import { reverseGeocode, type PlaceDto } from '@/entities/place';
import type { LocationPoi, MapRegion } from '../../model';
import { AccessibilityLayer } from './AccessibilityLayer';
import { MapCanvas } from './MapCanvas';
import { UserLocationMarker } from './UserLocationMarker';

const EMPTY_PIN_COLLECTION = {
  type: 'FeatureCollection' as const,
  features: [] as any[],
};

function cleanPlaceName(rawName: string): string {
  if (!rawName) return '';
  return rawName
    .replace(/^(office|building|commercial|residential|retail|public|amenity)_+/i, '')
    .replace(/stories\s*\d+/gi, '')
    .replace(/levels\s*\d+/gi, '')
    .replace(/height\s*\d+/gi, '')
    .replace(/^[_\s-]+|[_\s-]+$/g, '')
    .trim();  
}

const isExpoGo =
  Constants.appOwnership === 'expo' ||
  (Constants.executionEnvironment as string) === 'storeClient';
const isWeb = Platform.OS === 'web';

let MapLibreGL: any = null;
if (!isExpoGo && !isWeb) {
  try {
    MapLibreGL = require('@maplibre/maplibre-react-native');
  } catch {
    MapLibreGL = null;
  }
}

// Vector tile style: supports custom MapTiler/Protomaps via env, falls back to OpenFreeMap Liberty
const DEFAULT_STYLE_URL =
  process.env.EXPO_PUBLIC_MAP_STYLE_URL ||
  'https://tiles.openfreemap.org/styles/liberty';

// ponytail: static AsyncStorage cache snapshot of stripped OpenFreeMap style; bump key if upstream schema changes
const CLEAN_STYLE_CACHE_KEY = '@accessmap_clean_map_style_v1';
let cachedCleanStyle: string | Record<string, unknown> | null = null;
let cleanStyleInFlight: Promise<string | Record<string, unknown>> | null = null;

async function loadCleanLibertyStyle(): Promise<string | Record<string, unknown>> {
  if (cachedCleanStyle) return cachedCleanStyle;
  if (cleanStyleInFlight) return cleanStyleInFlight;

  cleanStyleInFlight = (async () => {
    try {
      const stored = await AsyncStorage.getItem(CLEAN_STYLE_CACHE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored) as Record<string, unknown>;
        if (Array.isArray(parsed?.layers)) {
          cachedCleanStyle = parsed;
          return parsed;
        }
      }
    } catch {
      // Fall through to remote fetch
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2500);
    try {
      const res = await fetch(DEFAULT_STYLE_URL, { signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const styleJson = (await res.json()) as { layers?: Record<string, unknown>[] };
      if (!Array.isArray(styleJson?.layers)) {
        throw new Error('INVALID_STYLE');
      }
      const cleanedStyle: Record<string, unknown> = {
        ...styleJson,
        layers: styleJson.layers.filter((layer) => layer?.['source-layer'] !== 'poi'),
      };
      cachedCleanStyle = cleanedStyle;
      void AsyncStorage.setItem(CLEAN_STYLE_CACHE_KEY, JSON.stringify(cleanedStyle)).catch(() => {});
      return cleanedStyle;
    } catch {
      cachedCleanStyle = DEFAULT_STYLE_URL;
      return DEFAULT_STYLE_URL;
    } finally {
      clearTimeout(timeout);
    }
  })().finally(() => {
    cleanStyleInFlight = null;
  });

  return cleanStyleInFlight;
}

interface MapViewProps {
  places: PlaceDto[];
  userLatitude: number | null;
  userLongitude: number | null;
  initialRegion: MapRegion;
  onRegionDidChange?: (feature: any) => void;
  onHeadingChange?: (heading: number) => void;
  onSelectPlace?: (placeId: string | null, place?: PlaceDto | null) => void;
  onSelectOsmPlace?: (place: PlaceDto | null) => void;
  selectedPlaceId?: string | null;
  selectedPlace?: PlaceDto | null;
  showAccessibilityLayer?: boolean;
}

export interface MapViewHandle {
  recenter: () => void;
  flyTo: (lng: number, lat: number, zoom?: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  resetNorth: () => void;
}

function isFullAddress(addr?: string | null): boolean {
  if (!addr) return false;
  return addr.includes(',');
}

function getDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function extractImmediateAddress(features: any[]): string | null {
  for (const f of features) {
    const p = f?.properties;
    if (p?.['addr:street']) {
      const num = p['addr:housenumber'] ? `${p['addr:housenumber']} ` : '';
      const ward = p['addr:suburb'] || p['addr:district'] ? `, ${p['addr:suburb'] || p['addr:district']}` : '';
      return `${num}${p['addr:street']}${ward}`;
    }
    if (p?.['addr:full']) return p['addr:full'];
  }

  const roadFeature = features.find((f: any) => {
    const p = f?.properties;
    const name = p?.name || p?.['name:vi'] || p?.name_vi;
    if (!name) return false;
    const layer = (f?.layer?.id || '').toLowerCase();
    const cls = (p?.class || '').toLowerCase();
    return (
      layer.includes('road') ||
      layer.includes('transportation') ||
      layer.includes('street') ||
      ['street', 'primary', 'secondary', 'tertiary', 'residential', 'service', 'motorway', 'trunk'].includes(cls)
    );
  });

  const areaFeature = features.find((f: any) => {
    const p = f?.properties;
    const name = p?.name || p?.['name:vi'] || p?.name_vi;
    if (!name) return false;
    const layer = (f?.layer?.id || '').toLowerCase();
    const cls = (p?.class || '').toLowerCase();
    return (
      (layer.includes('place') || layer.includes('boundary') || ['suburb', 'neighbourhood', 'quarter', 'district', 'city'].includes(cls)) &&
      name !== (roadFeature?.properties?.name || roadFeature?.properties?.['name:vi'])
    );
  });

  const roadName = roadFeature?.properties?.name || roadFeature?.properties?.['name:vi'] || roadFeature?.properties?.name_vi;
  const areaName = areaFeature?.properties?.name || areaFeature?.properties?.['name:vi'] || areaFeature?.properties?.name_vi;

  if (roadName && areaName) return `${roadName}, ${areaName}`;
  if (roadName) return roadName;
  if (areaName) return areaName;
  return null;
}

export const MapView = memo(forwardRef<MapViewHandle, MapViewProps>(function MapView({
  places,
  userLatitude,
  userLongitude,
  initialRegion,
  onRegionDidChange,
  onHeadingChange,
  onSelectPlace,
  onSelectOsmPlace,
  selectedPlaceId,
  selectedPlace,
  showAccessibilityLayer = true,
}, ref) {
  const cameraRef = useRef<any>(null);
  const mapRef = useRef<any>(null);
  const [activeTapPoint, setActiveTapPoint] = useState<{ lng: number; lat: number; name?: string } | null>(null);
  const [resolvedMapStyle, setResolvedMapStyle] = useState<string | Record<string, unknown> | null>(
    () => cachedCleanStyle
  );

  useEffect(() => {
    if (resolvedMapStyle || !MapLibreGL) return;
    let active = true;
    void loadCleanLibertyStyle().then((style) => {
      if (active) setResolvedMapStyle(style);
    });
    return () => {
      active = false;
    };
  }, [resolvedMapStyle]);
  const [initialViewState] = useState(() => ({
    center: [initialRegion.longitude, initialRegion.latitude] as [number, number],
    zoom: initialRegion.zoom,
  }));
  const lastBearingRef = useRef<number>(0);
  const isMapReadyRef = useRef<boolean>(false);
  const currentZoomRef = useRef<number>(initialRegion.zoom ?? 15);
  const currentCenterRef = useRef<[number, number]>([initialRegion.longitude, initialRegion.latitude]);
  const hadSelectedPlaceRef = useRef<boolean>(false);
  const lastSourcePressAtRef = useRef<number>(0);
  const tapSeqRef = useRef<number>(0);

  const extractBearing = (event: any): number => {
    const raw =
      event?.nativeEvent?.bearing ??
      event?.bearing ??
      event?.nativeEvent?.properties?.bearing ??
      event?.properties?.bearing ??
      event?.nativeEvent?.properties?.heading ??
      event?.properties?.heading ??
      event?.heading ??
      0;
    let b = Number(raw);
    if (isNaN(b)) return 0;
    while (b > 180) b -= 360;
    while (b <= -180) b += 360;
    return Math.round(b);
  };

  const updateViewportRefs = (event: any) => {
    const zoomRaw =
      event?.nativeEvent?.zoom ??
      event?.zoom ??
      event?.nativeEvent?.properties?.zoomLevel ??
      event?.properties?.zoomLevel;
    const zoomNum = Number(zoomRaw);
    if (Number.isFinite(zoomNum) && zoomNum > 0) {
      currentZoomRef.current = zoomNum;
    }
    const centerRaw =
      event?.nativeEvent?.center ??
      event?.center ??
      event?.nativeEvent?.geometry?.coordinates ??
      event?.geometry?.coordinates;
    if (
      Array.isArray(centerRaw) &&
      centerRaw.length >= 2 &&
      Number.isFinite(Number(centerRaw[0])) &&
      Number.isFinite(Number(centerRaw[1]))
    ) {
      currentCenterRef.current = [Number(centerRaw[0]), Number(centerRaw[1])];
    }
  };

  const handleRegionIsChanging = useCallback(
    (event: any) => {
      isMapReadyRef.current = true;
      updateViewportRefs(event);
      const b = extractBearing(event);
      if (Math.abs(b - lastBearingRef.current) >= 2) {
        lastBearingRef.current = b;
        onHeadingChange?.(b);
      }
    },
    [onHeadingChange]
  );

  const handleRegionDidChange = useCallback(
    (event: any) => {
      isMapReadyRef.current = true;
      updateViewportRefs(event);
      const b = extractBearing(event);
      if (Math.abs(b - lastBearingRef.current) >= 1) {
        lastBearingRef.current = b;
        onHeadingChange?.(b);
      }
      onRegionDidChange?.(event);
    },
    [onHeadingChange, onRegionDidChange]
  );

  const flyToPlace = useCallback(async (lng: number, lat: number, minZoom = 16) => {
    let currentZoom = currentZoomRef.current;
    if (isMapReadyRef.current && mapRef.current?.getZoom) {
      try {
        const z = await mapRef.current.getZoom();
        if (typeof z === 'number' && !isNaN(z)) {
          currentZoom = z;
          currentZoomRef.current = z;
        }
      } catch {}
    }

    const targetZoom = Math.max(currentZoom, minZoom);
    // Offset south scaled by zoom so marker centers above LocationDetailSheet without zoom-out bounce
    const latOffset = 0.0011 * Math.pow(2, 16 - targetZoom);
    const center: [number, number] = [lng, lat - latOffset];

    if (cameraRef.current?.easeTo) {
      cameraRef.current.easeTo({ center, zoom: targetZoom, duration: 460 });
    } else {
      cameraRef.current?.flyTo({ center, zoom: targetZoom, duration: 550 });
    }
  }, []);

  const handleClusterPress = useCallback((lng: number, lat: number) => {
    if (cameraRef.current?.easeTo) {
      cameraRef.current.easeTo({ center: [lng, lat], zoom: 16, duration: 420 });
    } else {
      cameraRef.current?.flyTo({ center: [lng, lat], zoom: 16, duration: 550 });
    }
  }, []);

  useImperativeHandle(ref, () => ({
    recenter: () => {
      if (userLatitude == null || userLongitude == null) return;
      if (cameraRef.current?.easeTo) {
        cameraRef.current.easeTo({ center: [userLongitude, userLatitude], zoom: 16, duration: 550 });
      } else {
        cameraRef.current?.flyTo({ center: [userLongitude, userLatitude], zoom: 16, duration: 650 });
      }
    },
    flyTo: (lng: number, lat: number, zoom: number = 16) => {
      void flyToPlace(lng, lat, zoom);
    },
    zoomIn: async () => {
      try {
        let zoom = currentZoomRef.current;
        if (isMapReadyRef.current && mapRef.current?.getZoom) {
          const z = await mapRef.current.getZoom();
          if (typeof z === 'number' && !isNaN(z)) zoom = z;
        }
        const nextZoom = Math.min(zoom + 1, 20);
        currentZoomRef.current = nextZoom;
        cameraRef.current?.zoomTo(nextZoom, { duration: 300 });
      } catch {}
    },
    zoomOut: async () => {
      try {
        let zoom = currentZoomRef.current;
        if (isMapReadyRef.current && mapRef.current?.getZoom) {
          const z = await mapRef.current.getZoom();
          if (typeof z === 'number' && !isNaN(z)) zoom = z;
        }
        const nextZoom = Math.max(zoom - 1, 3);
        currentZoomRef.current = nextZoom;
        cameraRef.current?.zoomTo(nextZoom, { duration: 300 });
      } catch {}
    },
    resetNorth: async () => {
      try {
        if (cameraRef.current?.setStop) {
          await cameraRef.current.setStop({
            bearing: 0,
            duration: 450,
            easing: 'ease',
          });
        } else {
          const center =
            isMapReadyRef.current && mapRef.current?.getCenter
              ? await mapRef.current.getCenter()
              : currentCenterRef.current;
          if (center && cameraRef.current?.easeTo) {
            cameraRef.current.easeTo({
              center,
              bearing: 0,
              duration: 450,
            });
          }
        }
      } catch {
        try {
          const center =
            isMapReadyRef.current && mapRef.current?.getCenter
              ? await mapRef.current.getCenter()
              : currentCenterRef.current;
          if (center && cameraRef.current?.easeTo) {
            cameraRef.current.easeTo({
              center,
              bearing: 0,
              duration: 450,
            });
          }
        } catch {}
      } finally {
        lastBearingRef.current = 0;
        onHeadingChange?.(0);
      }
    },
  }), [flyToPlace, userLatitude, userLongitude, onHeadingChange]);

  const currentResolvingId = useRef<string | null>(null);

  useEffect(() => {
    const hasSelection = Boolean(selectedPlaceId || selectedPlace);
    if (hasSelection) {
      hadSelectedPlaceRef.current = true;
      return;
    }
    currentResolvingId.current = null;
    if (hadSelectedPlaceRef.current) {
      hadSelectedPlaceRef.current = false;
      setActiveTapPoint(null);
    }
  }, [selectedPlaceId, selectedPlace]);

  const handleSelectAppPlace = useCallback(async (placeId: string, immediateAddr?: string | null) => {
    if (currentResolvingId.current === placeId) return;
    const matched = places.find((p) => p.id === placeId);
    if (!matched) return;

    void flyToPlace(matched.lng, matched.lat);
    currentResolvingId.current = placeId;
    setActiveTapPoint(null);

    const initialAddress = matched.address || immediateAddr || null;
    const needsGeocode = !isFullAddress(initialAddress);

    // Optimistic UI: Open place callout immediately (0ms)
    onSelectPlace?.(placeId, {
      ...matched,
      address: initialAddress,
      isAddressLoading: needsGeocode,
    });

    if (!needsGeocode) {
      currentResolvingId.current = null;
      return;
    }

    try {
      const addr = await reverseGeocode(matched.lat, matched.lng);
      if (currentResolvingId.current !== placeId) return;
      const finalAddress = addr || initialAddress;
      onSelectPlace?.(placeId, {
        ...matched,
        address: finalAddress,
        isAddressLoading: false,
      });
    } catch {
      if (currentResolvingId.current === placeId) {
        onSelectPlace?.(placeId, {
          ...matched,
          address: initialAddress,
          isAddressLoading: false,
        });
      }
    } finally {
      if (currentResolvingId.current === placeId) {
        currentResolvingId.current = null;
      }
    }
  }, [flyToPlace, onSelectPlace, places]);

  const handleLayerSelectPlace = useCallback(
    (placeId: string) => {
      lastSourcePressAtRef.current = Date.now();
      tapSeqRef.current += 1;
      void handleSelectAppPlace(placeId);
    },
    [handleSelectAppPlace]
  );

  const handleMapPress = async (event: any) => {
    if (Date.now() - lastSourcePressAtRef.current < 250) return;
    const nativeEvent = event?.nativeEvent;
    if (!nativeEvent?.point || !mapRef.current) return;

    const tapSeq = ++tapSeqRef.current;

    try {
      const point = nativeEvent.point;
      const px = Array.isArray(point) ? point[0] : (point as any)?.x;
      const py = Array.isArray(point) ? point[1] : (point as any)?.y;

      let features: any[] = [];
      if (typeof px === 'number' && typeof py === 'number' && !isNaN(px) && !isNaN(py)) {
        try {
          features = await mapRef.current.queryRenderedFeatures([
            [px - 22, py - 22],
            [px + 22, py + 22],
          ]);
        } catch {
          features = [];
        }
      }

      if (!features || features.length === 0) {
        try {
          features = (await mapRef.current.queryRenderedFeatures(point)) ?? [];
        } catch {
          features = [];
        }
      }

      if (tapSeq !== tapSeqRef.current || Date.now() - lastSourcePressAtRef.current < 250) {
        return;
      }

      if (!features || features.length === 0) {
        // If nativeEvent already has bubbled features, use them
        features = nativeEvent?.features ?? [];
      }

      const tapCoords: [number, number] | null =
        event?.geometry?.coordinates ||
        nativeEvent?.lngLat ||
        (nativeEvent?.coordinate ? [nativeEvent.coordinate.longitude, nativeEvent.coordinate.latitude] : null);

      const safeFeatures = features ?? [];
      const immediateAddress = extractImmediateAddress(safeFeatures);

      // Priority 1: Pick the AccessMapVN place marker closest to tapCoords (not arbitrary draw order)
      const seenMatchedIds = new Set<string>();
      const matchedPlaces: PlaceDto[] = [];
      for (const f of safeFeatures) {
        const fid = f?.properties?.id;
        if (!fid || seenMatchedIds.has(fid)) continue;
        const found = places.find((p) => p.id === fid);
        if (found) {
          seenMatchedIds.add(fid);
          matchedPlaces.push(found);
        }
      }
      if (matchedPlaces.length > 0) {
        let closestMatched = matchedPlaces[0];
        if (tapCoords) {
          let bestDist = Infinity;
          for (const p of matchedPlaces) {
            const d = getDistanceMeters(p.lat, p.lng, tapCoords[1], tapCoords[0]);
            if (d < bestDist) {
              bestDist = d;
              closestMatched = p;
            }
          }
        }
        await handleSelectAppPlace(closestMatched.id, immediateAddress);
        return;
      }

      // Priority 2: Spatial Proximity Snapping - If tapped near any known app place (<= 40m), select it directly
      if (tapCoords) {
        let closestAppPlace: PlaceDto | null = null;
        let closestDistance = Infinity;
        for (const p of places) {
          const d = getDistanceMeters(p.lat, p.lng, tapCoords[1], tapCoords[0]);
          if (d <= 40 && d < closestDistance) {
            closestDistance = d;
            closestAppPlace = p;
          }
        }
        if (closestAppPlace) {
          await handleSelectAppPlace(closestAppPlace.id, immediateAddress);
          return;
        }
      }

      const namedFeatures = safeFeatures.filter(
        (f: any) =>
          f?.properties?.name ||
          f?.properties?.name_en ||
          f?.properties?.name_vi ||
          f?.properties?.['name:vi']
      );
      let namedFeature: any = namedFeatures[0];
      if (namedFeatures.length > 1 && tapCoords) {
        let bestNamedDist = Infinity;
        for (const f of namedFeatures) {
          const coords = f?.geometry?.type === 'Point' ? f?.geometry?.coordinates : null;
          if (Array.isArray(coords) && coords.length >= 2) {
            const d = getDistanceMeters(Number(coords[1]), Number(coords[0]), tapCoords[1], tapCoords[0]);
            if (d < bestNamedDist) {
              bestNamedDist = d;
              namedFeature = f;
            }
          }
        }
      }

      // Priority 3: Check if user specifically tapped on their own location dot (only if NO place was closer)
      const userDistance =
        userLatitude != null && userLongitude != null && tapCoords
          ? getDistanceMeters(userLatitude, userLongitude, tapCoords[1], tapCoords[0])
          : Infinity;

      const isUserLocationTap =
        !namedFeature &&
        userLatitude != null &&
        userLongitude != null &&
        (safeFeatures.some((f: any) => f?.properties?.isUserLocation || (f?.layer?.id && f.layer.id.includes('user-location'))) ||
          userDistance <= 14);

      if (isUserLocationTap && userLatitude != null && userLongitude != null) {
        flyToPlace(userLongitude, userLatitude);
        const myPlaceId = 'my-current-location';
        currentResolvingId.current = myPlaceId;
        setActiveTapPoint(null);
        onSelectPlace?.(null);

        const userPlace: PlaceDto = {
          id: myPlaceId,
          name: 'Vị trí hiện tại của bạn',
          category: 'gps' as any,
          address: immediateAddress || 'Đang tải địa chỉ...',
          phone: null,
          website: null,
          opening_hours: null,
          brand: null,
          operator: null,
          lng: userLongitude,
          lat: userLatitude,
          has_ramp: false,
          has_elevator: false,
          has_tactile_paving: false,
          has_accessible_restroom: false,
          door_width_ok: false,
          accessibility_score: -1,
          accessibility_note: null,
          isAddressLoading: !isFullAddress(immediateAddress),
        };

        onSelectOsmPlace?.(userPlace);

        if (!isFullAddress(immediateAddress)) {
          try {
            const addr = await reverseGeocode(userLatitude, userLongitude);
            if (currentResolvingId.current !== myPlaceId) return;
            onSelectOsmPlace?.({
              ...userPlace,
              address: addr || 'Vị trí hiện tại',
              isAddressLoading: false,
            });
          } catch {
            if (currentResolvingId.current === myPlaceId) {
              onSelectOsmPlace?.({
                ...userPlace,
                address: 'Vị trí hiện tại',
                isAddressLoading: false,
              });
            }
          } finally {
            if (currentResolvingId.current === myPlaceId) {
              currentResolvingId.current = null;
            }
          }
        } else {
          currentResolvingId.current = null;
        }
        return;
      }

      if (safeFeatures.length === 0) {
        setActiveTapPoint(null);
        onSelectPlace?.(null);
        onSelectOsmPlace?.(null);
        return;
      }
      if (namedFeature) {
        const props = namedFeature.properties;
        const rawName = props.name || props['name:vi'] || props.name_vi || props.name_en;
        const name = cleanPlaceName(rawName);

        if (!name) {
          setActiveTapPoint(null);
          onSelectPlace?.(null);
          onSelectOsmPlace?.(null);
          return;
        }

        const matchedExisting = places.find(
          (p) => p.name.trim().toLowerCase() === name.trim().toLowerCase()
        );
        if (matchedExisting) {
          await handleSelectAppPlace(matchedExisting.id, immediateAddress);
          return;
        }

        // Priority 3: Truly unrated base map feature
        const coords = tapCoords ?? nativeEvent.lngLat ?? [initialRegion.longitude, initialRegion.latitude];
        const placeId = `osm-${namedFeature.id ?? Math.round(coords[0] * 10000)}`;
        const baseCategory = (props.category || props.class || props.subclass || props.amenity || 'other') as any;

        // Show immediate selection pin on map while address resolves
        void flyToPlace(coords[0], coords[1]);
        setActiveTapPoint({ lng: coords[0], lat: coords[1], name });

        const phone = props.phone || props['contact:phone'] || null;
        const website = props.website || props['contact:website'] || null;
        const openingHours = props.opening_hours || props.openingHours || null;
        const brand = props.brand || null;
        const operator = props.operator || null;
        const quickAddr = props['addr:street']
          ? `${props['addr:housenumber'] ? props['addr:housenumber'] + ' ' : ''}${props['addr:street']}`
          : null;

        const initialAddress = isFullAddress(quickAddr)
          ? quickAddr
          : isFullAddress(immediateAddress)
          ? immediateAddress
          : quickAddr || immediateAddress || null;

        const needsGeocode = !isFullAddress(initialAddress) && Boolean(coords[1] && coords[0]);

        const baseOsmPlace: PlaceDto = {
          id: placeId,
          name,
          category: baseCategory,
          address: initialAddress,
          phone,
          website,
          opening_hours: openingHours,
          brand,
          operator,
          lng: coords[0],
          lat: coords[1],
          has_ramp: false,
          has_elevator: false,
          has_tactile_paving: false,
          has_accessible_restroom: false,
          door_width_ok: false,
          accessibility_score: -1,
          accessibility_note: null,
          isAddressLoading: needsGeocode,
        };

        currentResolvingId.current = placeId;
        setActiveTapPoint(null);
        onSelectPlace?.(null);
        onSelectOsmPlace?.(baseOsmPlace);

        if (!needsGeocode) {
          currentResolvingId.current = null;
          return;
        }

        try {
          const addr = await reverseGeocode(coords[1], coords[0]);
          if (currentResolvingId.current !== placeId) return;
          const finalAddress = addr || initialAddress;
          onSelectOsmPlace?.({
            ...baseOsmPlace,
            address: finalAddress,
            isAddressLoading: false,
          });
        } catch {
          if (currentResolvingId.current === placeId) {
            onSelectOsmPlace?.({
              ...baseOsmPlace,
              address: initialAddress,
              isAddressLoading: false,
            });
          }
        } finally {
          if (currentResolvingId.current === placeId) {
            currentResolvingId.current = null;
          }
        }
      } else {
        currentResolvingId.current = null;
        setActiveTapPoint(null);
        onSelectPlace?.(null);
        onSelectOsmPlace?.(null);
      }
    } catch {
      currentResolvingId.current = null;
      setActiveTapPoint(null);
      onSelectPlace?.(null);
      onSelectOsmPlace?.(null);
    }
  };

  // Convert real lat/lng places into SVG LocationPoi coordinates for Expo Go / Web fallback
  const fallbackLocations = useMemo<LocationPoi[]>(() => {
    if (places.length === 0) return [];

    let minLng = Math.min(...places.map((p) => p.lng));
    let maxLng = Math.max(...places.map((p) => p.lng));
    let minLat = Math.min(...places.map((p) => p.lat));
    let maxLat = Math.max(...places.map((p) => p.lat));

    if (maxLng - minLng < 0.005) {
      minLng -= 0.005;
      maxLng += 0.005;
    }
    if (maxLat - minLat < 0.005) {
      minLat -= 0.005;
      maxLat += 0.005;
    }

    const lngSpan = maxLng - minLng;
    const latSpan = maxLat - minLat;

    return places.map((p, idx) => {
      const x = Math.max(15, Math.min(85, ((p.lng - minLng) / lngSpan) * 70 + 15));
      const y = Math.max(20, Math.min(80, (1 - (p.lat - minLat) / latSpan) * 60 + 20));

      return {
        id: p.id,
        name: p.name,
        category: p.category,
        xPercent: Number.isFinite(x) ? x : 30 + idx * 15,
        yPercent: Number.isFinite(y) ? y : 40 + idx * 10,
        isSelected: p.id === selectedPlaceId,
        accessibility: {
          hasRamp: p.has_ramp ?? undefined,
          hasElevator: p.has_elevator ?? undefined,
          hasTactilePaving: p.has_tactile_paving ?? undefined,
          hasAccessibleRestroom: p.has_accessible_restroom ?? undefined,
          doorWidthOk: p.door_width_ok ?? undefined,
          note: p.accessibility_note ?? undefined,
        },
      };
    });
  }, [places, selectedPlaceId]);

  const selectedPinData = useMemo(() => {
    if (selectedPlace) {
      return {
        type: 'FeatureCollection' as const,
        features: [
          {
            type: 'Feature' as const,
            geometry: {
              type: 'Point' as const,
              coordinates: [selectedPlace.lng, selectedPlace.lat],
            },
            properties: {
              name: selectedPlace.name || '',
            },
          },
        ],
      };
    }
    if (activeTapPoint) {
      return {
        type: 'FeatureCollection' as const,
        features: [
          {
            type: 'Feature' as const,
            geometry: {
              type: 'Point' as const,
              coordinates: [activeTapPoint.lng, activeTapPoint.lat],
            },
            properties: {
              name: activeTapPoint.name || '',
            },
          },
        ],
      };
    }
    return EMPTY_PIN_COLLECTION;
  }, [selectedPlace, activeTapPoint]);

  // When running in Expo Go or Web, render interactive SVG map fallback
  if (!MapLibreGL) {
    return (
      <View style={styles.container}>
        <View style={styles.fallbackNotice}>
          <Text style={styles.fallbackNoticeText}>
            {isWeb ? '🌐 Chế độ Web — Bản đồ Prototype SVG' : '📱 Chế độ Expo Go — Bản đồ Prototype SVG'}
          </Text>
        </View>
        <MapCanvas
          locations={fallbackLocations}
          onSelectLocation={(id) => onSelectPlace?.(id)}
          zoomLevel={1}
        />
      </View>
    );
  }

  const selectedScore = selectedPlace ? Number(selectedPlace.accessibility_score) : -1;
  const selectedAccessLevel = selectedPlace?.access_level;
  let selectedAccentColor = '#006874';
  if (typeof selectedAccessLevel === 'number') {
    if (selectedAccessLevel === 1) selectedAccentColor = '#10b981';
    else if (selectedAccessLevel === 2) selectedAccentColor = '#f59e0b';
    else if (selectedAccessLevel === 3) selectedAccentColor = '#ef4444';
    else selectedAccentColor = '#94a3b8';
  } else if (!isNaN(selectedScore) && selectedScore >= 0) {
    const norm = selectedScore > 5 ? selectedScore / 100 : selectedScore > 1 ? selectedScore / 5 : selectedScore;
    if (norm >= 0.7) selectedAccentColor = '#10b981';
    else if (norm >= 0.4) selectedAccentColor = '#f59e0b';
    else selectedAccentColor = '#ef4444';
  }

  if (!resolvedMapStyle) {
    return <View style={styles.container} />;
  }

  return (
    <View style={styles.container}>
      <MapLibreGL.Map
        ref={mapRef}
        style={styles.map}
        mapStyle={resolvedMapStyle as any}
        androidView="texture"
        logo={false}
        attribution={false}
        compass={false}
        touchRotate={true}
        onRegionDidChange={handleRegionDidChange}
        onRegionIsChanging={handleRegionIsChanging}
        onDidFinishLoadingMap={() => {
          isMapReadyRef.current = true;
        }}
        onPress={handleMapPress}
      >
        <MapLibreGL.Camera
          ref={cameraRef}
          initialViewState={initialViewState}
        />

        {userLatitude != null && userLongitude != null && (
          <UserLocationMarker
            MapLibreGL={MapLibreGL}
            latitude={userLatitude}
            longitude={userLongitude}
          />
        )}

        {showAccessibilityLayer && (
          <AccessibilityLayer
            MapLibreGL={MapLibreGL}
            places={places}
            onSelectPlace={handleLayerSelectPlace}
            onClusterPress={handleClusterPress}
            selectedPlaceId={selectedPlaceId}
          />
        )}

        <MapLibreGL.GeoJSONSource
          id="selected-place-pin"
          data={selectedPinData}
        >
          <MapLibreGL.Layer
            type="circle"
            id="selected-place-pulse"
            paint={{
              circleRadius: 22,
              circleColor: selectedAccentColor,
              circleOpacity: 0.25,
              circleStrokeWidth: 0,
            }}
          />
          <MapLibreGL.Layer
            type="circle"
            id="selected-place-dot"
            paint={{
              circleRadius: 9,
              circleColor: selectedAccentColor,
              circleStrokeWidth: 3,
              circleStrokeColor: '#ffffff',
            }}
          />
          <MapLibreGL.Layer
            type="symbol"
            id="selected-place-label"
            layout={{
              textField: ['get', 'name'],
              textSize: 12,
              textFont: ['Noto Sans Bold'],
              textOffset: [0, 1.8],
              textAnchor: 'top',
              textMaxWidth: 10,
              textAllowOverlap: true,
              textIgnorePlacement: true,
            }}
            paint={{
              textColor: '#0f172a',
              textHaloColor: '#ffffff',
              textHaloWidth: 2,
            }}
          />
        </MapLibreGL.GeoJSONSource>
      </MapLibreGL.Map>
    </View>
  );
}));

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  map: {
    flex: 1,
  },
  fallbackNotice: {
    position: 'absolute',
    top: 54,
    alignSelf: 'center',
    zIndex: 20,
    backgroundColor: 'rgba(32, 138, 239, 0.9)',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
  },
  fallbackNoticeText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '600',
  },
});
