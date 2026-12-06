import { ContributionHistorySheet } from '@/entities/contribution/ui/ContributionHistorySheet';
import { fetchPlaceById, fetchPublicPlaceById, unifiedSearch, type GeocodeResult, type PlaceDto } from '@/entities/place';
import { getValidMapCoordinates } from '@/entities/place/lib/mapCoordinates';
import { S901_CENTER } from '@/entities/place/model/mockS901Places';
import { useAccessibility, type MobilityPreset } from '@/features/accessibility';
import { useAuth } from '@/features/auth';
import {
  fetchUserAccessibilityPreferences,
  saveUserAccessibilityPreferences,
} from '@/features/auth/model/AuthProvider';
import {
  clearSessionAccessibilityFilters,
  consumePendingFavoriteMapFocus,
  getSessionAccessibilityFilters,
  loadSavedFavorites,
  setSessionAccessibilityFilters,
  subscribeFavoriteMapFocus,
  subscribeFavorites,
  subscribeSessionAccessibilityFilters,
  toggleSavedFavorite,
  type SavedFavoritePlace,
} from '@/features/auth/model/favoritesStorage';
import { apiClient, ApiError } from '@/shared/api/client';
import { subscribeLiveSync } from '@/features/notifications';
import { Colors } from '@/shared/theme';
import { BottomNavBar } from '@/shared/ui/BottomNavBar';
import { LoginRequiredModal } from '@/shared/ui/LoginRequiredModal';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  BackHandler,
  Keyboard,
  Platform,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from '@/shared/ui/AppText';
import { toBackendDiscoveryCriteria } from '../model/accessibilityFilter';
import { useMapRegion } from '../model/hooks/useMapRegion';
import { useNearbyPlaces } from '../model/hooks/useNearbyPlaces';
import { useUserLocation } from '../model/hooks/useUserLocation';
import {
  clearRecentPlaces,
  getRecentPlaces,
  recordRecentPlace,
  type RecentPlaceItem,
} from '../model/recentPlacesStorage';
import {
  AccessibilityFilterModal,
  DEFAULT_ACCESSIBILITY_FILTERS,
  FILTER_CATEGORIES,
  FilterChipBar,
  PRESET_CONFIGS,
  countActiveAccessibilityFilters,
  filterAndSortPlacesByAccessibility,
  normalizeAccessibilityFilters,
  syncLegacyFlags,
  type AccessibilityFilterState,
  type AccessibilityPresetId,
} from './components';
import { HeaderBar } from './components/HeaderBar';
import { LocationDetailSheet } from './components/location-detail';
import { MapControls } from './components/MapControls';
import { MapView, type MapViewHandle } from './components/MapView';
import { SearchBar } from './components/SearchBar';

interface DiscoveryScreenProps {
  onNavigateToContribute?: (place: { id: string; name: string; latitude?: number; longitude?: number }) => void;
  hideBottomNav?: boolean;
  onActivePlaceChange?: (hasActivePlace: boolean) => void;
}

function mapMobilityPresetToFilterPreset(
  preset: MobilityPreset
): Exclude<AccessibilityPresetId, 'custom'> {
  if (preset === 'motor_impaired') return 'limited_mobility';
  if (preset === 'wheelchair' || preset === 'elderly' || preset === 'stroller') return preset;
  return 'none';
}

const QUICK_SEARCH_SUGGESTIONS = [
  { id: 's901-demo', icon: 'business', label: 'Khu vực Tòa S9.01 - The Origami (10 địa điểm)', query: 'S9.01', isS901Anchor: true },
  { id: 'community-demo', icon: 'shield-checkmark', label: 'Trung tâm Phục vụ Cộng đồng (Q.1)', query: 'Trung tâm Phục vụ Cộng đồng' },
  { id: 'hosp', icon: 'medical', label: 'Bệnh viện & Cơ sở y tế', query: 'Bệnh viện' },
  { id: 'cafe', icon: 'cafe', label: 'Quán Cà phê tiếp cận', query: 'Cà phê' },
  { id: 'mall', icon: 'cart', label: 'TTTM & Siêu thị', query: 'Siêu thị' },
  { id: 'pharm', icon: 'fitness', label: 'Nhà thuốc tiếp cận tốt', query: 'Nhà thuốc' },
  { id: 'transit', icon: 'bus', label: 'Bến xe & Giao thông', query: 'Bến xe' },
];

export function DiscoveryScreen({
  onNavigateToContribute,
  hideBottomNav = false,
  onActivePlaceChange,
}: DiscoveryScreenProps = {}) {
  const insets = useSafeAreaInsets();
  const bottomNavClearance = Math.max(insets.bottom, Platform.OS === 'ios' ? 12 : 8) + 64;
  const mapViewRef = useRef<MapViewHandle>(null);
  const mapFocusRequest = useRef(0);
  const lifecycleRequests = useRef(new Map<string, number>());
  const activePlaceId = useRef<string | null>(null);
  useEffect(() => {
    const requests = lifecycleRequests.current;
    return () => requests.clear();
  }, []);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<GeocodeResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [showResults, setShowResults] = useState(false);
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [showAccessibilityLayer, setShowAccessibilityLayer] = useState(true);
  const [osmPlace, setOsmPlace] = useState<PlaceDto | null>(null);
  const [visibilityError, setVisibilityError] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [recentPlaces, setRecentPlaces] = useState<RecentPlaceItem[]>([]);
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const { location } = useUserLocation();
  const { bbox, isZoomedOut, onRegionDidChange, initialRegion, focusCoords } = useMapRegion(location);

  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [accessibilityFilters, setAccessibilityFilters] =
    useState<AccessibilityFilterState>(() => {
      const cached = getSessionAccessibilityFilters<AccessibilityFilterState>(userId);
      return cached ?? DEFAULT_ACCESSIBILITY_FILTERS;
    });
  const [isPrefsHydrated, setIsPrefsHydrated] = useState<boolean>(
    () => !userId || Boolean(getSessionAccessibilityFilters(userId))
  );
  const discoveryCriteria = useMemo(() => {
    const base = toBackendDiscoveryCriteria(accessibilityFilters);
    if (selectedCategory === 'all') {
      return base;
    }
    const catConfig = FILTER_CATEGORIES.find((c) => c.id === selectedCategory);
    return catConfig && catConfig.categoryKeys.length > 0
      ? { ...base, categories: catConfig.categoryKeys }
      : base;
  }, [accessibilityFilters, selectedCategory]);

  const {
    places,
    loading: isLoadingPlaces,
    error: placesError,
    selectedPlace,
    selectedId,
    selectPlace,
    refresh,
    upsertPlace,
    removePlace,
  } = useNearbyPlaces(isPrefsHydrated ? bbox : null, discoveryCriteria);

  const handlePlaceUnavailable = useCallback((id: string) => {
    if (activePlaceId.current === id) {
      activePlaceId.current = null;
      mapFocusRequest.current++;
      Alert.alert('Địa điểm không còn hiển thị', 'Địa điểm này hiện không khả dụng trên bản đồ.');
    }
    removePlace(id);
    setOsmPlace((current) => current?.id === id ? null : current);
    refresh();
  }, [refresh, removePlace]);

  const handlePlaceRefreshed = useCallback(
    (fresh: PlaceDto) => {
      upsertPlace(fresh);
      setOsmPlace((prev) =>
        prev && prev.id === fresh.id
          ? {
              ...prev,
              ...fresh,
              matching_label: fresh.matching_label ?? prev.matching_label,
              matching_degraded: fresh.matching_degraded ?? prev.matching_degraded,
              matched_scope_ids: fresh.matched_scope_ids ?? prev.matched_scope_ids,
              scope_matching_reasons: fresh.scope_matching_reasons ?? prev.scope_matching_reasons,
            }
          : prev
      );
    },
    [upsertPlace]
  );

  useEffect(() => {
    const unsubSync = subscribeLiveSync((event) => {
      if (event.scope === 'location' && event.sourceId && event.eventType === 'LifecycleUpdated') {
        const id = event.sourceId;
        const request = (lifecycleRequests.current.get(id) ?? 0) + 1;
        lifecycleRequests.current.set(id, request);
        void fetchPublicPlaceById(id).then((place) => {
          if (lifecycleRequests.current.get(id) !== request) return;
          setVisibilityError(false);
          if (!place) handlePlaceUnavailable(id);
          else refresh();
        }).catch((error) => {
          if (lifecycleRequests.current.get(id) !== request) return;
          console.warn('[Map] Cannot verify location visibility', error);
          setVisibilityError(true);
          refresh(true);
        });
      } else if (event.scope === 'map' || event.scope === 'all') {
        setVisibilityError(false);
        refresh(true);
      } else if (event.scope === 'location') {
        refresh();
      }
    });
    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        refresh(true);
      }
    });
    return () => {
      unsubSync();
      appStateSub.remove();
    };
  }, [handlePlaceUnavailable, refresh]);
  const [showAccessibilityModal, setShowAccessibilityModal] = useState<boolean>(false);
  const [showLegend, setShowLegend] = useState<boolean>(false);
  const [mapHeading, setMapHeading] = useState<number>(0);
  const [isSavingPrefs, setIsSavingPrefs] = useState<boolean>(false);
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);

  const { settings: a11ySettings, mobilityRevision } = useAccessibility();
  const lastAppliedMobilityRevRef = useRef(mobilityRevision);

  const applySessionAccessibilityFilters = useCallback(
    (next: AccessibilityFilterState) => {
      setAccessibilityFilters(next);
      if (userId) {
        setSessionAccessibilityFilters(userId, next);
      }
    },
    [userId]
  );

  useEffect(() => {
    if (mobilityRevision === lastAppliedMobilityRevRef.current) return;
    lastAppliedMobilityRevRef.current = mobilityRevision;

    const mappedPreset = a11ySettings.autoEnforceRampAndElevator
      ? mapMobilityPresetToFilterPreset(a11ySettings.defaultMobilityProfile)
      : 'none';
    const nextFilters = syncLegacyFlags({
      ...DEFAULT_ACCESSIBILITY_FILTERS,
      preset: mappedPreset,
      ...PRESET_CONFIGS[mappedPreset].criteria,
    });
    applySessionAccessibilityFilters(nextFilters);
    if (userId) {
      const prefKey = `@accessmap_saved_preferences_v2_${userId}`;
      void AsyncStorage.setItem(prefKey, JSON.stringify(nextFilters)).catch(() => {});
      void saveUserAccessibilityPreferences(nextFilters as unknown as Record<string, unknown>).catch(() => {});
    }
  }, [
    mobilityRevision,
    a11ySettings.autoEnforceRampAndElevator,
    a11ySettings.defaultMobilityProfile,
    applySessionAccessibilityFilters,
    userId,
  ]);

  useEffect(() => {
    let active = true;
    async function loadSavedPreferencesAndFavorites() {
      if (!userId) {
        clearSessionAccessibilityFilters();
        if (active) {
          setAccessibilityFilters(DEFAULT_ACCESSIBILITY_FILTERS);
          setFavoriteIds([]);
          setIsPrefsHydrated(true);
        }
        return;
      }

      try {
        const favList = await loadSavedFavorites(true);
        if (active) {
          setFavoriteIds(favList.map((f) => f.id));
        }
      } catch { }

      // Preserve user's in-session filter toggle/reset across tab switches & remounts
      const sessionCached = getSessionAccessibilityFilters<AccessibilityFilterState>(userId);
      if (sessionCached) {
        if (active) {
          setAccessibilityFilters(sessionCached);
          setIsPrefsHydrated(true);
        }
        return;
      }

      if (active) {
        setIsPrefsHydrated(false);
      }

      const setFiltersIfChanged = (next: AccessibilityFilterState) => {
        setAccessibilityFilters((prev) =>
          JSON.stringify(prev) === JSON.stringify(next) ? prev : next
        );
      };

      const prefKey = `@accessmap_saved_preferences_v2_${userId}`;
      let resolvedPrefs: AccessibilityFilterState = DEFAULT_ACCESSIBILITY_FILTERS;
      try {
        const localRaw = await AsyncStorage.getItem(prefKey);
        if (localRaw && active) {
          const parsed = JSON.parse(localRaw) as Partial<AccessibilityFilterState>;
          resolvedPrefs = normalizeAccessibilityFilters(parsed);
          setFiltersIfChanged(resolvedPrefs);
        } else if (active) {
          setFiltersIfChanged(DEFAULT_ACCESSIBILITY_FILTERS);
        }
      } catch {
        if (active) {
          setFiltersIfChanged(DEFAULT_ACCESSIBILITY_FILTERS);
        }
      } finally {
        if (active) {
          setIsPrefsHydrated(true);
        }
      }

      try {
        const serverPrefs = await fetchUserAccessibilityPreferences();
        if (active && serverPrefs && Object.keys(serverPrefs).length > 0) {
          resolvedPrefs = normalizeAccessibilityFilters(serverPrefs as Partial<AccessibilityFilterState>);
          setFiltersIfChanged(resolvedPrefs);
          void AsyncStorage.setItem(prefKey, JSON.stringify(resolvedPrefs));
        }
      } catch { }

      if (active) {
        setSessionAccessibilityFilters(userId, resolvedPrefs);
      }
    }

    void loadSavedPreferencesAndFavorites();
    return () => {
      active = false;
    };
  }, [userId]);

  useEffect(() => {
    return subscribeFavorites((items) => {
      setFavoriteIds(items.map((item) => item.id));
    });
  }, []);

  useEffect(() => {
    if (!userId) return;
    return subscribeSessionAccessibilityFilters((changedUserId, nextFilters) => {
      if (changedUserId !== userId) return;
      const normalized = normalizeAccessibilityFilters(
        nextFilters as Partial<AccessibilityFilterState>
      );
      setAccessibilityFilters((prev) =>
        JSON.stringify(prev) === JSON.stringify(normalized) ? prev : normalized
      );
    });
  }, [userId]);

  const handleToggleFavorite = useCallback(
    async (place: PlaceDto) => {
      if (!user) {
        Alert.alert('Yêu cầu đăng nhập', 'Vui lòng đăng nhập để lưu địa điểm yêu thích.');
        return;
      }
      try {
        const { items } = await toggleSavedFavorite(place, true);
        setFavoriteIds(items.map((item) => item.id));
      } catch {
        Alert.alert('Lỗi', 'Không thể cập nhật địa điểm yêu thích lúc này.');
      }
    },
    [user]
  );

  const handleSaveDefaultPreferences = useCallback(
    async (filters: AccessibilityFilterState) => {
      if (!user) {
        Alert.alert('Yêu cầu đăng nhập', 'Vui lòng đăng nhập để lưu hồ sơ tiếp cận cá nhân.');
        return;
      }
      setIsSavingPrefs(true);
      try {
        const normalized = normalizeAccessibilityFilters(filters);
        const prefKey = `@accessmap_saved_preferences_v2_${user.id}`;
        await AsyncStorage.setItem(prefKey, JSON.stringify(normalized));
        applySessionAccessibilityFilters(normalized);
        await saveUserAccessibilityPreferences(normalized as unknown as Record<string, unknown>);
        Alert.alert(
          'Đã lưu hồ sơ tiếp cận',
          'Bộ tiêu chí của bạn đã được lưu làm mặc định cho các lần tìm kiếm tiếp theo.'
        );
      } catch {
        Alert.alert('Lỗi', 'Không thể lưu cấu hình mặc định.');
      } finally {
        setIsSavingPrefs(false);
      }
    },
    [user]
  );

  const activeAccessibilityCount = useMemo(() => {
    return countActiveAccessibilityFilters(accessibilityFilters);
  }, [accessibilityFilters]);

  const activePlace = osmPlace ?? selectedPlace;
  activePlaceId.current = activePlace?.id ?? null;

  const baseFilteredPlaces = useMemo(() => {
    const categoryFiltered = places.filter((p) => {
      if (selectedCategory !== 'all') {
        const catConfig = FILTER_CATEGORIES.find((c) => c.id === selectedCategory);
        if (catConfig && catConfig.categoryKeys.length > 0) {
          const pCat = p.category?.toLowerCase() || '';
          const matches = catConfig.categoryKeys.some((k) => pCat.includes(k));
          if (!matches) return false;
        }
      }
      return true;
    });

    return filterAndSortPlacesByAccessibility(categoryFiltered, accessibilityFilters);
  }, [places, selectedCategory, accessibilityFilters]);

  const filteredPlaces = useMemo(() => {
    if (
      activePlace &&
      !activePlace.id.startsWith('search-') &&
      !activePlace.id.startsWith('osm-') &&
      !baseFilteredPlaces.some((p) => p.id === activePlace.id)
    ) {
      return [activePlace, ...baseFilteredPlaces];
    }
    return baseFilteredPlaces;
  }, [baseFilteredPlaces, activePlace]);

  const handleMapHeadingChange = useCallback((b: number) => {
    setMapHeading((prev) => (prev === b ? prev : b));
  }, []);

  const handleMapSelectPlace = useCallback(
    (id: string | null, place?: PlaceDto | null) => {
      mapFocusRequest.current++;
      setOsmPlace(place ?? null);
      selectPlace(id);
    },
    [selectPlace]
  );

  const handleMapSelectOsmPlace = useCallback(
    (p: PlaceDto | null) => {
      mapFocusRequest.current++;
      if (p) {
        selectPlace(null);
        setOsmPlace(p);
      } else {
        setOsmPlace(null);
        selectPlace(null);
      }
    },
    [selectPlace]
  );

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh])
  );

  useEffect(() => {
    onActivePlaceChange?.(Boolean(activePlace));
    if (
      activePlace &&
      activePlace.id &&
      !activePlace.id.startsWith('search-') &&
      !activePlace.id.startsWith('osm-')
    ) {
      void recordRecentPlace(activePlace).then(setRecentPlaces);
    }
  }, [activePlace, onActivePlaceChange]);

  useEffect(() => {
    void getRecentPlaces().then(setRecentPlaces);
  }, []);

  const hasCenteredUser = useRef(false);
  const handleSelectRecentPlace = useCallback(
    async (recent: RecentPlaceItem) => {
      mapFocusRequest.current++;
      hasCenteredUser.current = true;
      setShowResults(false);
      setIsSearchFocused(false);
      Keyboard.dismiss();

      const existing = places.find((p) => p.id === recent.id);
      const fallbackPlace: PlaceDto = existing ?? {
        id: recent.id,
        name: recent.name,
        category: recent.category || 'other',
        address: recent.address ?? null,
        lng: recent.lng,
        lat: recent.lat,
        has_ramp: false,
        has_elevator: false,
        has_tactile_paving: false,
        has_accessible_restroom: false,
        door_width_ok: false,
        accessibility_score: -1,
        accessibility_note: null,
      };

      setOsmPlace(fallbackPlace);
      selectPlace(recent.id);
      mapViewRef.current?.flyTo(recent.lng, recent.lat, 17);

      try {
        const hydrated = await fetchPlaceById(recent.id);
        if (hydrated) {
          setOsmPlace(hydrated);
          selectPlace(hydrated.id);
        }
      } catch {}
    },
    [places, selectPlace]
  );
  const focusFavoriteOnMap = useCallback(
    async (fav: SavedFavoritePlace) => {
      const request = ++mapFocusRequest.current;
      // Prevent initial GPS auto-recenter from overriding the selected favorite place
      hasCenteredUser.current = true;
      setShowResults(false);
      setIsSearchFocused(false);
      Keyboard.dismiss();

      const existing = places.find((p) => p.id === fav.id);
      const baseDto = (latitude: number, longitude: number): PlaceDto => ({
        ...existing,
        id: fav.id,
        name: fav.customName?.trim() || existing?.name || fav.name || 'Địa điểm yêu thích',
        category: existing?.category || fav.category || 'other',
        address: existing?.address ?? fav.address ?? null,
        lng: longitude,
        lat: latitude,
        has_ramp: existing?.has_ramp ?? Boolean(fav.hasRamp),
        has_elevator: existing?.has_elevator ?? Boolean(fav.hasAccessibleElevator),
        has_accessible_elevator: existing?.has_accessible_elevator ?? Boolean(fav.hasAccessibleElevator),
        has_tactile_paving: existing?.has_tactile_paving ?? Boolean(fav.hasTactilePaving),
        has_accessible_restroom: existing?.has_accessible_restroom ?? Boolean(fav.hasAccessibleRestroom),
        door_width_ok: existing?.door_width_ok ?? Boolean(fav.doorWidthOk),
        accessibility_score: existing?.accessibility_score ?? (typeof fav.accessibilityScore === 'number' ? fav.accessibilityScore : -1),
        accessibility_note: existing?.accessibility_note ?? null,
      });
      let initialCoords = getValidMapCoordinates(fav.lat, fav.lng)
        ?? getValidMapCoordinates(existing?.lat, existing?.lng);
      if (!initialCoords) {
        const saved = (await loadSavedFavorites(false)).find((place) => place.id === fav.id);
        if (mapFocusRequest.current !== request) return;
        initialCoords = getValidMapCoordinates(saved?.lat, saved?.lng);
      }

      if (initialCoords) {
        const coordinates = initialCoords;
        setOsmPlace(baseDto(coordinates.latitude, coordinates.longitude));
        selectPlace(fav.id);
        mapViewRef.current?.flyTo(coordinates.longitude, coordinates.latitude, 17);
        setTimeout(() => {
          if (mapFocusRequest.current === request) {
            mapViewRef.current?.flyTo(coordinates.longitude, coordinates.latitude, 17);
          }
        }, 160);
      } else {
        setOsmPlace(null);
        selectPlace(null);
      }

      // Hydrate latest coordinates & published accessibility features from server if available
      try {
        const detail = await apiClient.get<any>(`/api/v1/locations/${encodeURIComponent(fav.id)}`, {
          auth: 'optional',
        });
        if (mapFocusRequest.current !== request) return;
        const coordinates = getValidMapCoordinates(detail?.latitude, detail?.longitude);
        if (coordinates) {
          const feats = Array.isArray(detail.features) ? detail.features : [];
          const hasAvail = (type: string) =>
            feats.some((f: any) => f?.featureType === type && f?.currentStatus === 'Available');
          const base = baseDto(coordinates.latitude, coordinates.longitude);
          const hydratedDto: PlaceDto = {
            ...base,
            id: typeof detail.locationId === 'string' && detail.locationId ? detail.locationId : fav.id,
            name: fav.customName?.trim() || detail.name || base.name,
            address: detail.formattedAddress ?? detail.address ?? base.address,
            has_ramp: feats.length > 0 ? hasAvail('Ramp') : base.has_ramp,
            has_elevator: feats.length > 0 ? hasAvail('Elevator') : base.has_elevator,
            has_accessible_elevator: feats.length > 0 ? hasAvail('Elevator') : base.has_accessible_elevator,
            has_accessible_restroom: feats.length > 0 ? hasAvail('AccessibleRestroom') : base.has_accessible_restroom,
            has_tactile_paving: feats.length > 0 ? hasAvail('TactilePaving') : base.has_tactile_paving,
            door_width_ok: feats.length > 0 ? hasAvail('EntranceDoor') : base.door_width_ok,
            accessibility_score:
              detail.hasAccessibilityData && base.accessibility_score < 0 ? 80 : base.accessibility_score,
          };
          setOsmPlace(hydratedDto);
          selectPlace(hydratedDto.id);
          mapViewRef.current?.flyTo(coordinates.longitude, coordinates.latitude, 17);
        } else {
          throw new Error('Invalid location coordinates');
        }
      } catch (error) {
        if (mapFocusRequest.current !== request) return;
        console.warn('[MapFocus] Location refresh failed', error instanceof ApiError
          ? { status: error.status, code: error.code, correlationId: error.correlationId }
          : { type: error instanceof Error ? error.name : 'UnknownError' });
        if (!initialCoords) {
          const message = error instanceof ApiError && error.status === 429
            ? 'Máy chủ đang giới hạn số yêu cầu. Vui lòng đợi một lát rồi thử lại.'
            : error instanceof ApiError && error.status === 404
              ? 'Địa điểm này không còn hiển thị trên bản đồ.'
              : 'Không thể lấy tọa độ địa điểm. Vui lòng kiểm tra kết nối và thử lại.';
          Alert.alert('Không thể mở địa điểm', message);
        }
      }
    },
    [places, selectPlace]
  );

  useEffect(() => {
    const initialPending = consumePendingFavoriteMapFocus();
    if (initialPending) {
      void focusFavoriteOnMap(initialPending);
    }
    return subscribeFavoriteMapFocus((place) => {
      consumePendingFavoriteMapFocus();
      void focusFavoriteOnMap(place);
    });
  }, [focusFavoriteOnMap]);

  // Android Back Handler / Return Gesture
  useEffect(() => {
    const onBackPress = () => {
      // 2. If location detail sheet is open, close sheet and return to map
      if (activePlace || selectedId) {
        mapFocusRequest.current++;
        selectPlace(null);
        setOsmPlace(null);
        return true;
      }
      // 3. Otherwise let OS perform default back
      return false;
    };

    const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
    return () => sub.remove();
  }, [activePlace, selectedId, showResults, isSearchFocused, searchQuery, selectPlace]);

  useEffect(() => {
    if (location && !hasCenteredUser.current) {
      hasCenteredUser.current = true;
      const alreadyNearInitial =
        Math.abs(location.latitude - initialRegion.latitude) < 0.0015 &&
        Math.abs(location.longitude - initialRegion.longitude) < 0.0015;
      if (alreadyNearInitial) return;
      focusCoords(location.latitude, location.longitude, 16);
      mapViewRef.current?.flyTo(location.longitude, location.latitude, 16);
    }
  }, [focusCoords, initialRegion.latitude, initialRegion.longitude, location]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      setShowResults(false);
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    const timer = setTimeout(async () => {
      try {
        const results = await unifiedSearch(q, {
          lat: location?.latitude,
          lng: location?.longitude,
          limit: 6,
        });
        setSearchResults(results);
        setShowResults(true);
      } catch {
        setSearchResults([]);
      } finally {
        setIsSearching(false);
      }
    }, 400);

    return () => clearTimeout(timer);
  }, [searchQuery, location?.latitude, location?.longitude]);

  const handleSelectSearchResult = (result: GeocodeResult) => {
    mapFocusRequest.current++;
    hasCenteredUser.current = true;
    setShowResults(false);
    setIsSearchFocused(false);
    Keyboard.dismiss();
    setSearchQuery(result.name);
    mapViewRef.current?.flyTo(result.lng, result.lat, 16);
    selectPlace(null);

    // If result is already an AccessMap place, preserve its ID and feature data
    if (result.placeDto) {
      setOsmPlace(result.placeDto);
      selectPlace(result.placeDto.id);
      return;
    }

    setOsmPlace({
      id: `search-${result.id}`,
      name: result.name,
      category: 'other',
      address: result.displayName,
      lng: result.lng,
      lat: result.lat,
      has_ramp: false,
      has_elevator: false,
      has_tactile_paving: false,
      has_accessible_restroom: false,
      door_width_ok: false,
      accessibility_score: -1,
      accessibility_note: null,
    });
  };

  return (
    <View style={styles.container}>
      <MapView
        ref={mapViewRef}
        places={filteredPlaces}
        userLatitude={location?.latitude ?? null}
        userLongitude={location?.longitude ?? null}
        initialRegion={initialRegion}
        onRegionDidChange={onRegionDidChange}
        onHeadingChange={handleMapHeadingChange}
        onSelectPlace={handleMapSelectPlace}
        onSelectOsmPlace={handleMapSelectOsmPlace}
        selectedPlaceId={selectedId}
        selectedPlace={activePlace}
        showAccessibilityLayer={showAccessibilityLayer}
      />

      {/* UI Overlays */}
      <View style={styles.overlayTop}>
        <HeaderBar />
        {(placesError || visibilityError) && (
          <TouchableOpacity
            accessibilityRole="alert"
            activeOpacity={0.8}
            onPress={() => {
              setVisibilityError(false);
              refresh(true);
            }}
            style={{ backgroundColor: '#FEF2F2', borderBottomWidth: 1, borderBottomColor: '#FECACA', paddingHorizontal: 12, paddingVertical: 8 }}
          >
            <Text style={{ color: '#B91C1C', fontSize: 12.5, fontWeight: '600' }}>
              Không thể cập nhật bản đồ. Dữ liệu cũ có thể chưa được cập nhật. Nhấn để thử lại.
            </Text>
          </TouchableOpacity>
        )}
        <View style={styles.searchWrapper}>
          <SearchBar
            value={searchQuery}
            onChangeText={(text) => {
              setSearchQuery(text);
              if (text.length >= 2) {
                setShowResults(true);
              }
            }}
            onFocus={() => {
              setIsSearchFocused(true);
              if (activePlace) {
                selectPlace(null);
                setOsmPlace(null);
              }
            }}
            onClear={() => {
              setSearchQuery('');
              setSearchResults([]);
              setShowResults(false);
              setIsSearchFocused(false);
              Keyboard.dismiss();
            }}
            onFilterPress={() => {
              Keyboard.dismiss();
              setIsSearchFocused(false);
              setShowAccessibilityModal(true);
            }}
            activeFilterCount={activeAccessibilityCount}
            isSearching={isSearching}
          />

          {/* Recent places & Quick suggestions when search is focused and query is empty */}
          {isSearchFocused && searchQuery.trim().length === 0 && (
            <ScrollView
              style={styles.resultsDropdown}
              contentContainerStyle={styles.resultsDropdownContent}
              keyboardShouldPersistTaps="handled"
              nestedScrollEnabled
              showsVerticalScrollIndicator={true}
            >
              {recentPlaces.length > 0 && (
                <>
                  <View style={styles.suggestionsHeader}>
                    <Text style={styles.suggestionsHeaderText}>ĐỊA ĐIỂM XEM GẦN ĐÂY</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                      <TouchableOpacity
                        onPress={() => {
                          void clearRecentPlaces().then(() => setRecentPlaces([]));
                        }}
                        hitSlop={10}
                      >
                        <Text style={styles.suggestionsCloseText}>Xóa</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => {
                          setIsSearchFocused(false);
                          Keyboard.dismiss();
                        }}
                        hitSlop={10}
                      >
                        <Text style={styles.suggestionsCloseText}>Đóng</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                  {recentPlaces.slice(0, 6).map((item) => (
                    <TouchableOpacity
                      key={`recent-${item.id}`}
                      style={styles.resultItem}
                      onPress={() => void handleSelectRecentPlace(item)}
                      activeOpacity={0.7}
                    >
                      <Ionicons name="time-outline" size={18} color={Colors.primary} style={styles.resultIcon} />
                      <View style={styles.resultTextContainer}>
                        <Text style={styles.resultName} numberOfLines={1}>{item.name}</Text>
                        <Text style={styles.resultAddress} numberOfLines={1}>
                          {item.address || 'Đã xem gần đây'}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                </>
              )}

              <View style={styles.suggestionsHeader}>
                <Text style={styles.suggestionsHeaderText}>GỢI Ý TÌM KIẾM NHANH</Text>
                {recentPlaces.length === 0 ? (
                  <TouchableOpacity
                    onPress={() => {
                      setIsSearchFocused(false);
                      Keyboard.dismiss();
                    }}
                    hitSlop={10}
                  >
                    <Text style={styles.suggestionsCloseText}>Đóng</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
              {QUICK_SEARCH_SUGGESTIONS.map((item) => (
                <TouchableOpacity
                  key={item.id}
                  style={styles.resultItem}
                  onPress={() => {
                    setIsSearchFocused(false);
                    Keyboard.dismiss();
                    if ((item as any).isS901Anchor) {
                      mapViewRef.current?.flyTo(S901_CENTER.longitude, S901_CENTER.latitude, 16.5);
                      return;
                    }
                    setSearchQuery(item.query);
                  }}
                  activeOpacity={0.7}
                >
                  <Ionicons name={item.icon as any} size={18} color={Colors.primary} style={styles.resultIcon} />
                  <View style={styles.resultTextContainer}>
                    <Text style={styles.resultName}>{item.label}</Text>
                    <Text style={styles.resultAddress}>Khảo sát tiêu chuẩn tiếp cận</Text>
                  </View>
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}

          {showResults && searchResults.length > 0 && (
            <ScrollView
              style={styles.resultsDropdown}
              contentContainerStyle={styles.resultsDropdownContent}
              keyboardShouldPersistTaps="handled"
              nestedScrollEnabled
              showsVerticalScrollIndicator={true}
            >
              {searchResults.map((item, idx) => (
                <TouchableOpacity
                  key={`${item.id}-${item.source || 'item'}-${idx}`}
                  style={[styles.resultItem, item.source === 'accessmap' && styles.resultItemAccessMap]}
                  onPress={() => handleSelectSearchResult(item)}
                  activeOpacity={0.7}
                >
                  <Ionicons
                    name={item.source === 'accessmap' ? 'shield-checkmark' : 'location-sharp'}
                    size={18}
                    color={Colors.primary}
                    style={styles.resultIcon}
                  />
                  <View style={styles.resultTextContainer}>
                    <View style={styles.resultTitleRow}>
                      <Text style={styles.resultName} numberOfLines={1}>{item.name}</Text>
                      {item.source === 'accessmap' && (
                        <View style={styles.accessMapTag}>
                          <Text style={styles.accessMapTagText}>AccessMap</Text>
                        </View>
                      )}
                    </View>
                    <Text style={styles.resultAddress} numberOfLines={1}>{item.displayName}</Text>
                  </View>
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}
        </View>

        {!isSearchFocused && !showResults && (
          <>
            <FilterChipBar
              selectedCategory={selectedCategory}
              onSelectCategory={setSelectedCategory}
              onOpenAccessibilityFilter={() => setShowAccessibilityModal(true)}
              activeAccessibilityCount={activeAccessibilityCount}
            />

            {/* Active filter count / Empty state banner - positioned directly under FilterChipBar without overlap */}
            {(selectedCategory !== 'all' || activeAccessibilityCount > 0) && !isZoomedOut && (
              <View style={styles.filterStatsBadge}>
                <Text style={styles.filterStatsText}>
                  {filteredPlaces.length > 0
                    ? `🎯 ${filteredPlaces.length} địa điểm tiếp cận phù hợp`
                    : isLoadingPlaces
                      ? 'Đang tải địa điểm phù hợp...'
                      : '⚠️ Không có địa điểm nào phù hợp'}
                </Text>
                <TouchableOpacity
                  onPress={() => {
                    setSelectedCategory('all');
                    applySessionAccessibilityFilters(DEFAULT_ACCESSIBILITY_FILTERS);
                  }}
                  style={styles.resetFilterMiniBtn}
                >
                  <Text style={styles.resetFilterMiniText}>
                    {filteredPlaces.length > 0 ? 'Tắt lọc' : 'Đặt lại'}
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {selectedCategory === 'all' &&
              activeAccessibilityCount === 0 &&
              isLoadingPlaces &&
              filteredPlaces.length === 0 && (
                <View style={styles.filterStatsBadge}>
                  <ActivityIndicator size="small" color="#8ee9dc" />
                  <Text style={styles.filterStatsText}>Đang tải địa điểm gần bạn...</Text>
                </View>
              )}
          </>
        )}
      </View>

      <MapControls
        heading={mapHeading}
        onMyLocation={() => mapViewRef.current?.recenter()}
        onResetNorth={() => mapViewRef.current?.resetNorth()}
        onZoomIn={() => mapViewRef.current?.zoomIn()}
        onZoomOut={() => mapViewRef.current?.zoomOut()}
        onToggleLayer={() => setShowAccessibilityLayer((prev) => !prev)}
        isLayerActive={showAccessibilityLayer}
        onToggleLegend={() => setShowLegend((prev) => !prev)}
        isLegendActive={showLegend}
      />

      {/* Map Legend Card */}
      {showLegend && (
        <View style={[styles.legendCard, { top: insets.top + 190 }]}>
          <View style={styles.legendHeader}>
            <View style={styles.legendHeaderTitleRow}>
              <Ionicons name="information-circle" size={16} color={Colors.primary} />
              <Text style={styles.legendTitle}>Mức độ tiếp cận</Text>
            </View>
            <TouchableOpacity onPress={() => setShowLegend(false)} hitSlop={10}>
              <Ionicons name="close" size={16} color="#64748b" />
            </TouchableOpacity>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: '#10b981', borderColor: '#059669' }]} />
            <Text style={styles.legendLabel}>Tiếp cận tốt (đối chiếu QCVN 10)</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: '#f59e0b', borderColor: '#d97706' }]} />
            <Text style={styles.legendLabel}>Tiếp cận một phần (cần hỗ trợ)</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: '#ef4444', borderColor: '#dc2626' }]} />
            <Text style={styles.legendLabel}>Khó tiếp cận / có chướng ngại</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: '#94a3b8', borderColor: '#64748b' }]} />
            <Text style={styles.legendLabel}>Địa điểm chưa khảo sát</Text>
          </View>
        </View>
      )}

      {isZoomedOut && (
        <View
          style={[
            styles.zoomHintBanner,
            { bottom: activePlace ? bottomNavClearance + 14 : bottomNavClearance + 74 },
          ]}
        >
          <Text style={styles.zoomHintText}>🔍 Phóng to khu vực để xem chi tiết tiếp cận</Text>
        </View>
      )}

      {!activePlace && (
        <View style={[styles.fabContainer, { bottom: bottomNavClearance + 14 }]}>
          <TouchableOpacity
            style={styles.historyBtn}
            onPress={() => setShowHistory(true)}
            accessibilityRole="button"
            accessibilityLabel="Xem lịch sử đóng góp tiếp cận"
            activeOpacity={0.85}
          >
            <MaterialCommunityIcons name="history" size={22} color={Colors.primary} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.contributeFab}
            onPress={() => {
              if (!user) {
                setShowLoginModal(true);
                return;
              }
              onNavigateToContribute?.({
                id: 'new-location',
                name: 'Địa điểm mới gần bạn',
                latitude: location?.latitude,
                longitude: location?.longitude,
              });
            }}
            accessibilityRole="button"
            accessibilityLabel="Đóng góp tiện ích tiếp cận mới"
            activeOpacity={0.88}
          >
            <Ionicons name="camera" size={20} color={Colors.surface} />
            <Text style={styles.contributeFabText}>Đóng góp tiếp cận</Text>
            <View style={styles.contributeExpBadge}>
              <Text style={styles.contributeExpText}>+5 điểm</Text>
            </View>
          </TouchableOpacity>
        </View>
      )}

      {activePlace && (
        <LocationDetailSheet
          place={activePlace}
          userLatitude={location?.latitude}
          userLongitude={location?.longitude}
          isFavorite={favoriteIds.includes(activePlace.id)}
          onToggleFavorite={(p) => void handleToggleFavorite(p)}
          onPlaceRefreshed={handlePlaceRefreshed}
          onPlaceUnavailable={handlePlaceUnavailable}
          onClose={() => {
            mapFocusRequest.current++;
            selectPlace(null);
            setOsmPlace(null);
          }}
          onContribute={(p) => {
            onNavigateToContribute?.({ id: p.id, name: p.name, latitude: p.lat, longitude: p.lng });
          }}
        />
      )}

      <ContributionHistorySheet
        visible={showHistory}
        onClose={() => setShowHistory(false)}
        onSelectPlace={(place) => void focusFavoriteOnMap(place)}
      />

      <LoginRequiredModal
        visible={showLoginModal}
        featureName="đóng góp tiếp cận mới"
        onClose={() => setShowLoginModal(false)}
      />

      <AccessibilityFilterModal
        visible={showAccessibilityModal}
        currentFilters={accessibilityFilters}
        onApply={(newFilters) => applySessionAccessibilityFilters(newFilters)}
        onSaveDefault={handleSaveDefaultPreferences}
        isSavingDefault={isSavingPrefs}
        onClose={() => setShowAccessibilityModal(false)}
      />

      {!hideBottomNav && !activePlace && (
        <View style={styles.floatingBottomNav}>
          <BottomNavBar
            activeTab="map"
            onContributePress={() => {
              if (!user) {
                setShowLoginModal(true);
                return;
              }
              onNavigateToContribute?.({
                id: 'new-location',
                name: 'Địa điểm mới gần bạn',
                latitude: location?.latitude,
                longitude: location?.longitude,
              });
            }}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.mapCanvasBg ?? '#e5eeed',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: Colors.textSecondary ?? '#6b7280',
  },
  overlayTop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 10,
  },
  searchWrapper: {
    maxWidth: 680,
    width: '100%',
    alignSelf: 'center',
  },
  zoomHintBanner: {
    position: 'absolute',
    bottom: 148,
    alignSelf: 'center',
    backgroundColor: 'rgba(26, 26, 46, 0.85)',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    zIndex: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
    elevation: 5,
  },
  zoomHintText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '600',
  },
  resultsDropdown: {
    marginHorizontal: 16,
    marginTop: 6,
    backgroundColor: '#ffffff',
    borderRadius: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 8,
    borderWidth: 1,
    borderColor: '#f1f5f9',
    maxHeight: 320,
    overflow: 'hidden',
    maxWidth: 680,
    width: '100%',
    alignSelf: 'center',
  },
  resultsDropdownContent: {
    paddingVertical: 4,
  },
  resultItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#f8fafc',
  },
  resultIcon: {
    marginRight: 10,
  },
  resultTextContainer: {
    flex: 1,
  },
  resultTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 2,
  },
  accessMapTag: {
    backgroundColor: '#E8FAF6',
    borderColor: '#99F6E4',
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
  },
  accessMapTagText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#006874',
  },
  resultItemAccessMap: {
    backgroundColor: '#FAFDFD',
  },
  resultName: {
    fontSize: 14,
    fontWeight: '600',
    color: '#0f172a',
    marginBottom: 2,
  },
  resultAddress: {
    fontSize: 11,
    color: '#64748b',
  },
  suggestionsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  suggestionsHeaderText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748b',
    letterSpacing: 0.4,
  },
  suggestionsCloseText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.primary,
  },
  fabContainer: {
    position: 'absolute',
    bottom: 92,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    zIndex: 15,
  },
  floatingBottomNav: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 20,
  },
  historyBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: Colors.shadowDark,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 6,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  contributeFab: {
    backgroundColor: Colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 28,
    shadowColor: Colors.shadowDark,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 10,
    elevation: 8,
    gap: 8,
  },
  contributeFabText: {
    color: Colors.surface,
    fontSize: 15,
    fontWeight: '700',
  },
  contributeExpBadge: {
    backgroundColor: '#004f58',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
  },
  contributeExpText: {
    color: '#8ee9dc',
    fontSize: 11,
    fontWeight: '800',
  },
  filterStatsBadge: {
    alignSelf: 'center',
    marginTop: 2,
    backgroundColor: 'rgba(15, 23, 42, 0.92)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 4,
  },
  filterStatsText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
  resetFilterMiniBtn: {
    backgroundColor: Colors.primary,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  resetFilterMiniText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  legendCard: {
    position: 'absolute',
    top: 195,
    right: 68,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 12,
    width: 230,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.16,
    shadowRadius: 8,
    elevation: 6,
    zIndex: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  legendHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  legendHeaderTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  legendTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0F172A',
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 3,
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1.5,
  },
  legendLabel: {
    fontSize: 11,
    color: '#334155',
    fontWeight: '500',
    flex: 1,
  },
  favoriteFloatingBtn: {
    position: 'absolute',
    top: 150,
    left: 16,
    zIndex: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FECDD3',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 4,
    elevation: 4,
  },
  favoriteFloatingBtnActive: {
    backgroundColor: '#E11D48',
    borderColor: '#E11D48',
  },
  favoriteFloatingText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#E11D48',
  },
});
