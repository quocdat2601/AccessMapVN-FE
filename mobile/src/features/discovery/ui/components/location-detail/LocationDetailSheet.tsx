/* eslint-disable react-hooks/immutability -- Reanimated SharedValues are intentionally mutated in gesture worklets. */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  BackHandler,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { Text } from '@/shared/ui/AppText';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Colors } from '@/shared/theme';
import {
  fetchPublicPlaceById,
  fetchPlaceEvidence,
  fetchPlaceSurroundings,
  type DiscoveryMatchingLabel,
  type PlaceSurroundingsDto,
} from '@/entities/place';
import { apiClient, ApiError, resolveServiceUrl } from '@/shared/api/client';
import { useAuth } from '@/features/auth';
import { subscribeLiveSync } from '@/features/notifications';
import { LoginRequiredModal } from '@/shared/ui/LoginRequiredModal';

const reviewsCacheByPlaceId = new Map<string, CommunityReview[]>();
const evidenceCacheByPlaceId = new Map<string, EvidenceItem[]>();
const featureCacheByPlaceId = new Map<
  string,
  Partial<Record<AccessibilityFeatureType, CommunityFeatureState>>
>();
import {
  castCommunityVote,
  fetchCommunityState,
  FeatureVerificationModal,
  fetchCommunityCommentFeed,
  type AccessibilityFeatureType,
  type CommunityFeatureInput,
  type CommunityFeatureState,
  type FeatureCommunityLabel,
  type PublishedFeatureStatus,
  type SubmittedObservation,
} from '@/features/community';
import {
  ReportFormModal,
  type ReportFormData,
  type ReportSummary,
  getReportDraft,
  subscribeReportDraft,
} from '@/features/reports';
import type { PlaceDto } from '../../../model';
import { AccessibilitySummary } from './AccessibilitySummary';
import { CommunityCommentsView } from './CommunityCommentsView';
import { CommunityReviewsSection } from './CommunityReviewsSection';
import { ContributionCTA } from './ContributionCTA';
import { EvidenceGallerySection } from './EvidenceGallerySection';
import { LocationHeader } from './LocationHeader';
import type {
  AccessibilityDetailFeature,
  CommunityReview,
  EvidenceItem,
  FeatureVerificationLevel,
} from './types';
import { mergePendingCommentPreview, toCommunityReview } from './types';

interface LocationDetailSheetProps {
  place: PlaceDto;
  userLatitude?: number | null;
  userLongitude?: number | null;
  isFavorite?: boolean;
  onToggleFavorite?: (place: PlaceDto) => void;
  onPlaceRefreshed?: (fresh: PlaceDto) => void;
  onPlaceUnavailable?: (id: string) => void;
  onClose: () => void;
  onContribute?: (place: PlaceDto) => void;
  onReportIssue?: (place: PlaceDto) => void;
}

type SheetSnap = 'expanded' | 'collapsed' | 'peek';
type DetailSubview = 'overview' | 'comments';

const SPRING_CONFIG = {
  damping: 24,
  stiffness: 220,
  mass: 0.85,
};

function formatCategory(category?: string | null): string {
  const key = String(category ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');

  const map: Record<string, string> = {
    // Ẩm thực & Giải khát
    cafe: 'Quán Cà phê',
    coffee: 'Quán Cà phê',
    restaurant: 'Nhà hàng / Quán ăn',
    food: 'Nhà hàng / Quán ăn',
    food_court: 'Khu ẩm thực',
    fast_food: 'Đồ ăn nhanh',
    bakery: 'Tiệm bánh',
    bar: 'Quán bar / Đồ uống',
    pub: 'Quán pub / Đồ uống',

    // Mua sắm & Thương mại
    mall: 'Trung tâm thương mại',
    department_store: 'Cửa hàng bách hóa',
    market: 'Chợ / Siêu thị',
    marketplace: 'Chợ truyền thống',
    supermarket: 'Siêu thị',
    convenience: 'Cửa hàng tiện lợi',
    shop: 'Cửa hàng',
    store: 'Cửa hàng',
    retail: 'Cửa hàng bán lẻ',

    // Y tế & Sức khỏe
    hospital: 'Bệnh viện / Y tế',
    clinic: 'Phòng khám / Trạm y tế',
    doctors: 'Phòng khám bác sĩ',
    dentist: 'Nha khoa',
    pharmacy: 'Nhà thuốc',

    // Công viên, Giải trí & Thể thao
    park: 'Công viên',
    garden: 'Công viên / Vườn hoa',
    playground: 'Sân chơi',
    picnic_site: 'Khu dã ngoại',
    pitch: 'Sân thể thao',
    sports_centre: 'Trung tâm thể thao',
    stadium: 'Sân vận động',
    swimming_pool: 'Hồ bơi',
    fitness_centre: 'Phòng tập thể hình',
    attraction: 'Điểm tham quan',
    museum: 'Bảo tàng',
    cinema: 'Rạp chiếu phim',
    theatre: 'Nhà hát',
    arts_centre: 'Trung tâm nghệ thuật',
    viewpoint: 'Điểm ngắm cảnh',
    monument: 'Di tích / Tượng đài',
    memorial: 'Khu tưởng niệm',

    // Giao thông & Tiện ích
    parking: 'Bãi đỗ xe',
    gps: 'Vị trí hiện tại',
    transit: 'Giao thông công cộng',
    bus_stop: 'Trạm xe buýt',
    bus_station: 'Bến xe buýt',
    station: 'Nhà ga / Trạm trung chuyển',
    subway: 'Ga Metro / Tàu điện',
    subway_entrance: 'Lối vào ga Metro',
    train_station: 'Ga tàu hỏa',
    ferry_terminal: 'Bến phà / Bến tàu',
    fuel: 'Trạm xăng',
    toilets: 'Nhà vệ sinh công cộng',

    // Hành chính, Giáo dục & Lưu trú
    town_hall: 'Ủy ban / Hành chính',
    government: 'Cơ quan nhà nước',
    post_office: 'Bưu điện',
    police: 'Công an / Cảnh sát',
    courthouse: 'Tòa án',
    embassy: 'Đại sứ quán / Lãnh sự quán',
    school: 'Giáo dục / Trường học',
    university: 'Trường đại học',
    college: 'Trường cao đẳng',
    kindergarten: 'Trường mầm non',
    library: 'Thư viện',
    bank: 'Ngân hàng / ATM',
    atm: 'Máy ATM',
    hotel: 'Khách sạn / Lưu trú',
    motel: 'Nhà nghỉ',
    hostel: 'Nhà trọ / Hostel',
    guest_house: 'Nhà khách',
    place_of_worship: 'Cơ sở tôn giáo',
    church: 'Nhà thờ',
    temple: 'Đền / Miếu',
    pagoda: 'Chùa',

    // Tòa nhà & Khu vực / Đường phố (OSM / Nominatim)
    building: 'Tòa nhà',
    apartment: 'Chung cư / Căn hộ',
    apartments: 'Chung cư / Căn hộ',
    residential: 'Khu dân cư',
    commercial: 'Khu thương mại',
    office: 'Văn phòng',
    industrial: 'Khu công nghiệp',
    house: 'Nhà ở',
    yes: 'Địa điểm công cộng',
    tertiary: 'Đường nhánh / Tuyến phố',
    secondary: 'Đường trục chính',
    primary: 'Quốc lộ / Đại lộ',
    trunk: 'Đường cao tốc / Trục lớn',
    motorway: 'Đường cao tốc',
    unclassified: 'Đường nội khu',
    service: 'Đường dịch vụ / Nội bộ',
    living_street: 'Đường dân sinh',
    pedestrian: 'Phố đi bộ',
    footway: 'Lối đi bộ',
    path: 'Lối đi',
    cycleway: 'Làn xe đạp',
    road: 'Tuyến đường',
    street: 'Đường phố',
    alley: 'Hẻm / Ngõ',
    quarter: 'Khu phố / Phân khu',
    suburb: 'Phường / Quận',
    neighbourhood: 'Khu dân cư',
    city: 'Thành phố',
    town: 'Thị xã / Thị trấn',
    village: 'Xã / Làng',
    hamlet: 'Ấp / Xóm',
    administrative: 'Đơn vị hành chính',

    other: 'Địa điểm công cộng',
  };

  return map[key] ?? 'Địa điểm công cộng';
}

function calculateDistance(
  lat1?: number | null,
  lon1?: number | null,
  lat2?: number | null,
  lon2?: number | null
): string | null {
  if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return null;
  const R = 6371; // km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
    Math.cos((lat2 * Math.PI) / 180) *
    Math.sin(dLon / 2) *
    Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const d = R * c;
  if (d < 1) return `Cách ${Math.round(d * 1000)} m`;
  return `Cách ${d.toFixed(1)} km`;
}

function isVideoMediaUrl(url?: string | null): boolean {
  if (!url) return false;
  const clean = url.split('?')[0].toLowerCase();
  return clean.endsWith('.mp4') || clean.endsWith('.mov') || clean.endsWith('.webm');
}

function resolveEvidenceImageUrl(rawUrl?: string | null): string {
  if (!rawUrl) return '';
  if (rawUrl.startsWith('data:') || rawUrl.startsWith('file://')) return rawUrl;
  const baseUrl = resolveServiceUrl(5267, process.env.EXPO_PUBLIC_API_URL);
  if (rawUrl.startsWith('/')) {
    return `${baseUrl}${rawUrl}`;
  }
  if (rawUrl.startsWith('http://localhost:5267/') || rawUrl.startsWith('http://localhost:5256/')) {
    return rawUrl.replace(/^http:\/\/localhost:(5267|5256)/, baseUrl);
  }
  if (rawUrl.startsWith('http://127.0.0.1:5267/') || rawUrl.startsWith('http://127.0.0.1:5256/')) {
    return rawUrl.replace(/^http:\/\/127\.0\.0\.1:(5267|5256)/, baseUrl);
  }
  return rawUrl;
}

function buildVideoMediaUrls(_rawUrl?: string | null, resolvedUrl?: string): {
  thumbnailUrl?: string;
  videoUrl?: string;
} {
  if (!resolvedUrl) return {};
  return { videoUrl: resolvedUrl };
}

const TIMELINE_ENTRY_TYPE_LABELS: Record<string, string> = {
  PublishedFeature: 'Công bố tiện ích',
  LocationMetadata: 'Cập nhật địa điểm',
  LocationMerge: 'Hợp nhất địa điểm',
  DisputeResolved: 'Phân xử tranh chấp',
  ReportResolved: 'Xử lý báo cáo',
};

function formatTimelineEntryType(entryType: string): string {
  return TIMELINE_ENTRY_TYPE_LABELS[entryType] ?? entryType;
}

function localizeTimelineSummary(summary: string): string {
  return summary
    .replace(/\bEntranceDoor\b/g, 'Cửa ra vào')
    .replace(/\bAccessibleRestroom\b/g, 'WC tiếp cận')
    .replace(/\bTactilePaving\b/g, 'Lối đi xúc giác')
    .replace(/\bElevator\b/g, 'Thang máy')
    .replace(/\bRamp\b/g, 'Ram dốc');
}

export function LocationDetailSheet({
  place,
  userLatitude,
  userLongitude,
  isFavorite = false,
  onToggleFavorite,
  onPlaceRefreshed,
  onPlaceUnavailable,
  onClose,
  onContribute,
  onReportIssue,
}: LocationDetailSheetProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const commentsCacheKey = `${user?.id ?? 'guest'}:${place.id}`;
  const currentCommentsKey = useRef(commentsCacheKey);
  currentCommentsKey.current = commentsCacheKey;
  const commentsRequest = useRef(0);
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const isTablet = windowWidth >= 768;
  const sheetWidth = isTablet ? Math.min(windowWidth - 48, 580) : windowWidth;
  const sheetHeight = Math.min(Math.max(windowHeight * 0.78, 520), windowHeight * 0.9);
  const collapsedOffset = Math.round(sheetHeight * 0.38);
  const peekOffset = Math.max(sheetHeight - 88, collapsedOffset);

  const translateY = useSharedValue(sheetHeight);
  const dragStartY = useSharedValue(collapsedOffset);
  const subviewProgress = useSharedValue(0);

  const [snap, setSnap] = useState<SheetSnap>('collapsed');
  const [activeSubview, setActiveSubview] = useState<DetailSubview>('overview');
  const [showReportForm, setShowReportForm] = useState(false);
  const [showVerificationModal, setShowVerificationModal] = useState(false);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [loginModalFeature, setLoginModalFeature] = useState('đóng góp dữ liệu tiếp cận');
  const [reportInitialFeature, setReportInitialFeature] = useState<AccessibilityFeatureType | undefined>(undefined);
  const [reportInitialData, setReportInitialData] = useState<ReportFormData | undefined>(undefined);
  const [reportOpenedFromVerification, setReportOpenedFromVerification] = useState(false);
  const [verificationRefreshKey, setVerificationRefreshKey] = useState(0);
  const [liveFeatureStates, setLiveFeatureStates] = useState<
    Partial<Record<AccessibilityFeatureType, CommunityFeatureState>>
  >({});
  const [surroundings, setSurroundings] = useState<PlaceSurroundingsDto | null>(null);
  const [reasonsExpanded, setReasonsExpanded] = useState(false);
  const [livePlace, setLivePlace] = useState<PlaceDto>(place);
  const [placeRefreshError, setPlaceRefreshError] = useState(false);
  const [liveRefreshTick, setLiveRefreshTick] = useState(0);
  const onPlaceRefreshedRef = useRef(onPlaceRefreshed);
  onPlaceRefreshedRef.current = onPlaceRefreshed;
  const onPlaceUnavailableRef = useRef(onPlaceUnavailable);
  onPlaceUnavailableRef.current = onPlaceUnavailable;

  useEffect(() => {
    setLivePlace(place);
  }, [place]);

  useEffect(() => {
    setReasonsExpanded(false);
  }, [place.id]);

  useEffect(() => {
    const bumpRefresh = () => setLiveRefreshTick((tick) => tick + 1);
    const unsubSync = subscribeLiveSync((event) => {
      if (
        event.scope === 'all' ||
        ((event.scope === 'location' || event.scope === 'map') &&
          (!event.sourceId || event.sourceId === place.id))
      ) {
        bumpRefresh();
      }
    });
    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        bumpRefresh();
      }
    });

    return () => {
      unsubSync();
      appStateSub.remove();
    };
  }, [place.id]);

  const resolvedPlace = livePlace.id === place.id ? livePlace : place;

  const myCommentsStorageKey = `@accessmap_my_comments_${place.id}`;

  useEffect(() => {
    return subscribeReportDraft(() => {
      const draft = getReportDraft();
      if (draft && draft.isOpen && (draft.locationId === place.id || !draft.locationId)) {
        setShowReportForm(true);
      }
    });
  }, [place.id]);

  const isUnrated =
    resolvedPlace.accessibility_score == null ||
    Number(resolvedPlace.accessibility_score) < 0 ||
    isNaN(Number(resolvedPlace.accessibility_score));

  const [currentTimestamp] = useState(() => Date.now());
  const isRecentVerified = useMemo(() => {
    if (!resolvedPlace.last_verified_at) return false;
    const verifiedTime = new Date(resolvedPlace.last_verified_at).getTime();
    if (isNaN(verifiedTime)) return false;
    const diffDays = (currentTimestamp - verifiedTime) / (1000 * 60 * 60 * 24);
    // Tolerate negative diff due to server UTC timestamp vs local time
    return diffDays >= -2 && diffDays <= 180;
  }, [resolvedPlace.last_verified_at, currentTimestamp]);

  const rawScore = Number(resolvedPlace.accessibility_score);
  const isDemo2 = resolvedPlace.id === '70000000-0000-0000-0000-000000000002';
  const isDemo1 = resolvedPlace.id === '70000000-0000-0000-0000-000000000001';
  // A location is only fully verified (WF-02) if explicitly audited/certified compliant.
  // Community submissions (WF-01) represent preliminary surveys without physical dimension audits.
  const isFullyVerified = isDemo2 || Boolean(
    (resolvedPlace as any).audit_status === 'verified_compliant' ||
    (resolvedPlace as any).is_fully_verified === true
  );

  const normalizedScore = Math.round(
    rawScore <= 1
      ? rawScore * 100
      : rawScore <= 10
        ? rawScore * 10
        : Math.min(rawScore, 100)
  );

  const hasAiConfidence =
    resolvedPlace.has_ai_confidence !== undefined
      ? resolvedPlace.has_ai_confidence
      : rawScore > 0;
  const trustPercent = !hasAiConfidence || isUnrated || rawScore <= 0 ? 0 : normalizedScore;

  const distanceStr = useMemo(
    () => calculateDistance(userLatitude, userLongitude, resolvedPlace.lat, resolvedPlace.lng),
    [userLatitude, userLongitude, resolvedPlace.lat, resolvedPlace.lng]
  );

  const localizedCategory = useMemo(() => formatCategory(resolvedPlace.category), [resolvedPlace.category]);

  const features = useMemo<AccessibilityDetailFeature[]>(() => {
    const values = resolvedPlace.legacy_feature_values;
    if (!values) return [];

    const definitions: (Omit<AccessibilityDetailFeature, 'publishedStatus' | 'status'> & {
      value: boolean | null;
    })[] = [
        { id: 'ramp', featureType: 'Ramp', icon: 'slope-uphill', label: 'Ram dốc lối vào', description: 'Tiếp cận lối vào bằng ram dốc', value: values.ramp ?? (resolvedPlace.has_ramp ? true : null) },
        { id: 'door', featureType: 'EntranceDoor', icon: 'door', label: 'Cửa ra vào tiếp cận', description: 'Độ rộng và ngưỡng cửa phù hợp', value: values.entranceDoor },
        { id: 'elevator', featureType: 'Elevator', icon: 'elevator-passenger', label: 'Thang máy tiếp cận', description: 'Thang máy dành cho lộ trình tiếp cận', value: values.elevator ?? (resolvedPlace.has_accessible_elevator ? true : null) },
        { id: 'toilet', featureType: 'AccessibleRestroom', icon: 'toilet', label: 'Nhà vệ sinh tiếp cận', description: 'Không gian và tay vịn hỗ trợ', value: values.accessibleRestroom ?? (resolvedPlace.has_accessible_restroom ? true : null) },
      ];

    // WF-02 reads its truth from published LocationFeature rows.
    // Differentiate features that have verified compliant specs from presence-only reports.
    return definitions.map(({ value, ...definition }): AccessibilityDetailFeature => {
      let verificationLevel: FeatureVerificationLevel = 'unknown';
      let status = 'Chưa rõ';
      let specLabel: string | undefined;

      const directStatus =
        resolvedPlace.published_feature_statuses?.[
          definition.featureType as 'Ramp' | 'EntranceDoor' | 'Elevator' | 'AccessibleRestroom'
        ];
      if (directStatus) {
        if (directStatus === 'Available') {
          verificationLevel = isFullyVerified ? 'verified_compliant' : 'unverified_presence';
          status = isFullyVerified
            ? 'Đạt chuẩn'
            : definition.id === 'door'
              ? 'Có cửa vào'
              : definition.id === 'ramp'
                ? 'Có ram dốc'
                : 'Có tiện ích';
          specLabel = isFullyVerified ? 'Đạt chuẩn QCVN' : 'Khảo sát cộng đồng';
        } else if (directStatus === 'Limited') {
          verificationLevel = 'limited';
          status = 'Hạn chế';
          specLabel = 'Hỗ trợ hạn chế';
        } else if (directStatus === 'NotAvailable') {
          verificationLevel = 'not_available';
          status = 'Không có';
          specLabel = 'Không có tiện ích';
        } else {
          verificationLevel = 'unknown';
          status = 'Chưa rõ';
        }
      } else if (definition.id === 'door') {
        if (value === true || resolvedPlace.door_width_ok === true) {
          verificationLevel = isFullyVerified ? 'verified_compliant' : 'unverified_presence';
          status = isFullyVerified ? 'Đạt chuẩn' : 'Có cửa vào';
          specLabel = isFullyVerified ? 'Thông thủy ≥ 90cm' : 'Khảo sát cộng đồng';
        } else if (isFullyVerified && (value === false || resolvedPlace.door_width_ok === false)) {
          verificationLevel = 'not_available';
          status = 'Không có';
          specLabel = 'Không có cửa riêng';
        } else {
          verificationLevel = 'unknown';
          status = 'Chưa rõ';
        }
      } else if (value === true || (definition.id === 'ramp' && resolvedPlace.has_ramp)) {
        verificationLevel = isFullyVerified ? 'verified_compliant' : 'unverified_presence';
        status = isFullyVerified ? 'Đạt chuẩn' : 'Có ram dốc';
        specLabel = isFullyVerified
          ? (definition.id === 'ramp'
            ? 'Độ dốc ≤ 1:12'
            : definition.id === 'elevator'
              ? 'Bảng nút thấp & chữ nổi'
              : 'Có tay vịn & quay xe')
          : 'Khảo sát cộng đồng';
      } else if (isFullyVerified && value === false) {
        verificationLevel = 'not_available';
        status = 'Không có';
        specLabel = 'Không có tiện ích';
      } else {
        // In community surveys, un-surveyed items are unknown, not affirmatively absent
        verificationLevel = 'unknown';
        status = 'Chưa rõ';
      }

      const publishedStatus: PublishedFeatureStatus =
        verificationLevel === 'verified_compliant' || verificationLevel === 'unverified_presence'
          ? 'Available'
          : verificationLevel === 'limited'
            ? 'Limited'
            : verificationLevel === 'not_available'
              ? 'NotAvailable'
              : 'Unknown';

      return {
        ...definition,
        publishedStatus,
        verificationLevel,
        status,
        specLabel,
        confidencePercent:
          resolvedPlace.feature_confidences?.[
            definition.featureType as 'Ramp' | 'EntranceDoor' | 'Elevator' | 'AccessibleRestroom'
          ],
      };
    }).map((item): AccessibilityDetailFeature => {
      const liveState = liveFeatureStates[item.featureType];
      if (!liveState) return item;

      let nextVerificationLevel: FeatureVerificationLevel = item.verificationLevel ?? 'unknown';
      let nextStatus = item.status;
      if (liveState.publishedStatus === 'Limited') {
        nextVerificationLevel = 'limited';
        nextStatus = 'Hạn chế';
      } else if (liveState.publishedStatus === 'NotAvailable') {
        nextVerificationLevel = 'not_available';
        nextStatus = 'Không có';
      } else if (liveState.publishedStatus === 'Available') {
        nextVerificationLevel = isFullyVerified ? 'verified_compliant' : 'unverified_presence';
        nextStatus = isFullyVerified ? 'Đạt chuẩn' : (item.status === 'Chưa rõ' ? 'Có tiện ích' : item.status);
      }

      return {
        ...item,
        publishedStatus: liveState.publishedStatus,
        verificationLevel: nextVerificationLevel,
        status: nextStatus,
        communityLabel: liveState.label as FeatureCommunityLabel,
        eligibleVoterCount: liveState.eligibleVoterCount,
        contradictingVoterCount: liveState.contradictingVoterCount,
        freshnessPercent: Math.round((liveState.freshnessFactor ?? 1) * 100),
        advisory: liveState.advisory
          ? { reason: liveState.advisory.reason, endsAt: liveState.advisory.endsAt }
          : null,
        featureVersion: liveState.featureVersion,
      };
    });
  }, [resolvedPlace, isFullyVerified, liveFeatureStates]);

  const mergedAdvisories = useMemo(() => {
    const entries: Array<{ key: string; title?: string; reason: string; endsAt?: string | null }> = [];
    const seen = new Set<string>();

    for (const feature of features) {
      const reason = feature.advisory?.reason?.trim();
      if (!reason) continue;
      const dedupeKey = `${reason}|${feature.advisory?.endsAt ?? ''}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      entries.push({
        key: `feat-${feature.featureType}`,
        title: feature.label,
        reason,
        endsAt: feature.advisory?.endsAt ?? null,
      });
    }

    for (let i = 0; i < (resolvedPlace.advisories ?? []).length; i++) {
      const adv = resolvedPlace.advisories![i];
      const reason = adv?.reason?.trim();
      if (!reason) continue;
      const dedupeKey = `${reason}|${adv.endsAt ?? ''}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      entries.push({
        key: `place-adv-${i}`,
        reason,
        endsAt: adv.endsAt ?? null,
      });
    }

    return entries;
  }, [features, resolvedPlace.advisories]);

  const matchingBadgeMeta = useMemo(() => {
    const map: Record<
      Exclude<DiscoveryMatchingLabel, null>,
      { label: string; color: string; bg: string; border: string; icon: any }
    > = {
      IndependentAccess: {
        label: 'Tiếp cận độc lập',
        color: '#0f766e',
        bg: '#f0fdfa',
        border: '#99f6e4',
        icon: 'check-circle-outline',
      },
      AssistedAccess: {
        label: 'Tiếp cận có hỗ trợ / Một phần',
        color: '#b45309',
        bg: '#fffbeb',
        border: '#fde68a',
        icon: 'account-supervisor-outline',
      },
      Inaccessible: {
        label: 'Không đáp ứng tiêu chí lọc',
        color: '#be123c',
        bg: '#fff1f2',
        border: '#fecdd3',
        icon: 'alert-octagon-outline',
      },
      InsufficientData: {
        label: 'Chưa đủ dữ liệu thẩm định',
        color: '#475569',
        bg: '#f8fafc',
        border: '#cbd5e1',
        icon: 'help-circle-outline',
      },
    };
    return resolvedPlace.matching_label ? map[resolvedPlace.matching_label] ?? null : null;
  }, [resolvedPlace.matching_label]);

  const hasPublishedAccessibilityInfo =
    !isUnrated && features.some((feature) => feature.publishedStatus !== 'Unknown');
  const hasDemoCommunityContent = isDemo1 || isDemo2;
  const verifiableFeatures = useMemo(() => {
    if (hasDemoCommunityContent) return features;
    const known = features.filter((feature) => feature.publishedStatus !== 'Unknown');
    return known.length > 0 ? known : features;
  }, [hasDemoCommunityContent, features]);
  const publishedFeaturesCount = useMemo(() => {
    if (hasDemoCommunityContent) return features.length;
    return verifiableFeatures.filter((feature) => feature.publishedStatus === 'Available' || feature.publishedStatus === 'Limited').length;
  }, [hasDemoCommunityContent, features.length, verifiableFeatures]);

  const displayAccessibilityNote = useMemo(() => {
    if (resolvedPlace.accessibility_note && resolvedPlace.accessibility_note !== 'Chưa có dữ liệu khảo sát tiếp cận') {
      return resolvedPlace.accessibility_note;
    }
    if (isFullyVerified && publishedFeaturesCount > 0) {
      return `Đã xác minh đặc tính kỹ thuật đối chiếu QCVN 10:2024/BXD.`;
    }
    if (publishedFeaturesCount > 0) {
      return `Khảo sát sơ bộ: Chưa đo đạc độ dốc ram & chiều rộng cửa. Người dùng xe lăn nên có người trợ giúp.`;
    }
    return resolvedPlace.accessibility_note;
  }, [resolvedPlace.accessibility_note, isFullyVerified, publishedFeaturesCount]);

  const handleRequestReportFromFeature = useCallback(
    (feature: CommunityFeatureInput, editingData?: SubmittedObservation['reportData']) => {
      if (!user) {
        Alert.alert('Cần đăng nhập', 'Bạn cần đăng nhập để gửi báo cáo.', [
          { text: 'Để sau', style: 'cancel' },
          { text: 'Đăng nhập', onPress: () => router.push('/login') },
        ]);
        return;
      }
      setReportOpenedFromVerification(true);
      setShowVerificationModal(false);
      setReportInitialFeature(feature.featureType);
      setReportInitialData(
        editingData
          ? {
            reason: (editingData.reason as any) ?? 'Changed',
            description: editingData.description ?? '',
            featureIds: editingData.featureIds ?? [],
            imageUri: editingData.imageUri,
          }
          : undefined
      );
      setShowReportForm(true);
    },
    [router, user]
  );

  const handleReportCreated = useCallback(
    async (
      report: ReportSummary,
      primaryFeatureType?: AccessibilityFeatureType,
      formData?: ReportFormData
    ) => {
      if (primaryFeatureType && formData) {
        const derivedStatus: PublishedFeatureStatus =
          formData.proposedStatus ??
          (formData.reason === 'Blocked' || formData.reason === 'Incorrect' ? 'NotAvailable' : 'Limited');
        const currentVersion = liveFeatureStates[primaryFeatureType]?.featureVersion || 1;

        try {
          await castCommunityVote(
            place.id,
            primaryFeatureType,
            {
              voteType: 'Changed',
              observedFeatureVersion: currentVersion,
              proposedStatus: derivedStatus,
              comment: formData.description,
              ...(formData.linkedSubmissionId
                ? { evidenceSubmissionId: formData.linkedSubmissionId }
                : {}),
            } as any,
            user?.id ?? 'anon'
          );
        } catch { }

        const storageKey = `@accessmap_vote_${user?.id ?? 'anon'}_${place.id}_${primaryFeatureType}`;
        const observation: SubmittedObservation = {
          voteType: 'Changed',
          featureVersion: currentVersion,
          proposedStatus: derivedStatus,
          comment: formData.description,
          reportId: report.id,
          reportData: formData,
          submittedAt: Date.now(),
        };
        try {
          await AsyncStorage.setItem(storageKey, JSON.stringify(observation));
        } catch { }

        // Optimistically show "Có phản ánh thay đổi" immediately before background evaluation completes
        setLiveFeatureStates((prev) => {
          const existing = prev[primaryFeatureType];
          const updated: CommunityFeatureState = existing
            ? {
                ...existing,
                label: 'ConflictReported',
                contradictingVoterCount: Math.max(1, existing.contradictingVoterCount ?? 0),
              }
            : {
                locationId: place.id,
                featureType: primaryFeatureType,
                publishedStatus:
                  resolvedPlace.published_feature_statuses?.[
                    primaryFeatureType as 'Ramp' | 'EntranceDoor' | 'Elevator' | 'AccessibleRestroom'
                  ] ?? 'Unknown',
                featureVersion: currentVersion,
                label: 'ConflictReported',
                eligibleVoterCount: 0,
                contradictingVoterCount: 1,
                lastTrustedReconfirmedAt: null,
                freshnessFactor: 1,
                advisory: null,
              };
          const nextMap = { ...prev, [primaryFeatureType]: updated };
          featureCacheByPlaceId.set(place.id, nextMap);
          return nextMap;
        });
      }

      setVerificationRefreshKey((k) => k + 1);
      if (reportOpenedFromVerification) {
        setShowVerificationModal(true);
      }
      setReportOpenedFromVerification(false);
    },
    [liveFeatureStates, place.id, reportOpenedFromVerification, user]
  );

  useEffect(() => {
    let isMounted = true;
    const cachedFeatures = featureCacheByPlaceId.get(place.id);
    if (cachedFeatures) {
      setLiveFeatureStates(cachedFeatures);
    }
    const coreTypes: AccessibilityFeatureType[] = ['Ramp', 'EntranceDoor', 'Elevator', 'AccessibleRestroom'];
    void Promise.all(
      coreTypes.map(async (featureType) => {
        try {
          return await fetchCommunityState(place.id, featureType);
        } catch {
          return null;
        }
      })
    ).then((results) => {
      if (!isMounted) return;
      const next: Partial<Record<AccessibilityFeatureType, CommunityFeatureState>> = {};
      results.forEach((item) => {
        if (item) next[item.featureType] = item;
      });
      featureCacheByPlaceId.set(place.id, next);
      setLiveFeatureStates(next);
    });
    return () => {
      isMounted = false;
    };
  }, [place.id, verificationRefreshKey, liveRefreshTick]);

  const [evidenceList, setEvidenceList] = useState<EvidenceItem[]>(
    () => evidenceCacheByPlaceId.get(place.id) ?? []
  );
  const [communityReviews, setCommunityReviews] = useState<CommunityReview[]>(
    () => reviewsCacheByPlaceId.get(commentsCacheKey) ?? []
  );
  const [loadedEvidencePlaceId, setLoadedEvidencePlaceId] = useState<string | null>(
    () => (evidenceCacheByPlaceId.has(place.id) ? place.id : null)
  );
  const [loadedCommentsPlaceId, setLoadedCommentsPlaceId] = useState<string | null>(
    () => (reviewsCacheByPlaceId.has(commentsCacheKey) ? commentsCacheKey : null)
  );
  const [isLoadingEvidence, setIsLoadingEvidence] = useState(
    () => !evidenceCacheByPlaceId.has(place.id)
  );
  const [isLoadingComments, setIsLoadingComments] = useState(
    () => !reviewsCacheByPlaceId.has(commentsCacheKey)
  );
  const [commentsLoadError, setCommentsLoadError] = useState(false);
  const [evidenceLoadError, setEvidenceLoadError] = useState(false);
  const evidenceRequest = useRef(0);

  useEffect(() => {
    setEvidenceLoadError(false);
  }, [place.id]);

  useEffect(() => {
    setCommentsLoadError(false);
  }, [commentsCacheKey]);

  const activeReviews =
    loadedCommentsPlaceId === commentsCacheKey
      ? communityReviews
      : (reviewsCacheByPlaceId.get(commentsCacheKey) ?? []);
  const activeEvidence =
    loadedEvidencePlaceId === place.id
      ? evidenceList
      : (evidenceCacheByPlaceId.get(place.id) ?? []);
  const effectiveCommentsLoading =
    (loadedCommentsPlaceId !== commentsCacheKey && !reviewsCacheByPlaceId.has(commentsCacheKey)) ||
    (isLoadingComments && activeReviews.length === 0);
  const effectiveEvidenceLoading =
    (loadedEvidencePlaceId !== place.id && !evidenceCacheByPlaceId.has(place.id)) ||
    (isLoadingEvidence && activeEvidence.length === 0);

  useEffect(() => {
    let isMounted = true;
    function getEvidenceTitle(featureTags?: string[]): string {
      if (!featureTags || featureTags.length === 0) return 'Ảnh khảo sát';
      if (
        featureTags.includes('exterior_ramp_present') ||
        featureTags.includes('ramp_slope_comfortable') ||
        featureTags.includes('Ramp')
      ) return 'Ram dốc';
      if (
        featureTags.includes('door_width_ok') ||
        featureTags.includes('door_threshold_flat') ||
        featureTags.includes('EntranceDoor')
      ) return 'Cửa vào';
      if (
        featureTags.includes('elevator_present') ||
        featureTags.includes('elevator_accessible') ||
        featureTags.includes('Elevator')
      ) return 'Thang máy';
      if (
        featureTags.includes('accessible_restroom') ||
        featureTags.includes('restroom_accessible_stall') ||
        featureTags.includes('AccessibleRestroom')
      ) return 'Nhà vệ sinh';
      if (featureTags.includes('tactile_paving_guiding') || featureTags.includes('tactile_paving_warning')) return 'Lối xúc giác';
      return 'Ảnh khảo sát';
    }

    function getEvidenceSpec(featureTags?: string[]): { tag: string; icon: string } {
      if (!featureTags || featureTags.length === 0) return { tag: 'Minh chứng tiếp cận', icon: 'check-circle-outline' };
      if (
        featureTags.includes('exterior_ramp_present') ||
        featureTags.includes('ramp_slope_comfortable') ||
        featureTags.includes('Ramp')
      ) {
        return { tag: 'Ram dốc', icon: 'slope-uphill' };
      }
      if (featureTags.includes('door_width_ok') || featureTags.includes('EntranceDoor')) {
        return { tag: 'Cửa ra vào', icon: 'door-open' };
      }
      if (featureTags.includes('door_threshold_flat')) {
        return { tag: 'Ngạch cửa phẳng', icon: 'ray-start-end' };
      }
      if (
        featureTags.includes('elevator_present') ||
        featureTags.includes('elevator_accessible') ||
        featureTags.includes('Elevator')
      ) {
        return { tag: 'Thang máy', icon: 'elevator-passenger-outline' };
      }
      if (
        featureTags.includes('accessible_restroom') ||
        featureTags.includes('restroom_accessible_stall') ||
        featureTags.includes('AccessibleRestroom')
      ) {
        return { tag: 'WC cho xe lăn', icon: 'wheelchair-accessibility' };
      }
      if (featureTags.includes('tactile_paving_guiding') || featureTags.includes('tactile_paving_warning')) {
        return { tag: 'Lối đi xúc giác', icon: 'dots-grid' };
      }
      return { tag: 'Minh chứng tiếp cận', icon: 'check-circle-outline' };
    }

    function buildEvidenceItems(remoteEvidence: Awaited<ReturnType<typeof fetchPlaceEvidence>>): EvidenceItem[] {
      const items: EvidenceItem[] = [];
      const seenUrls = new Set<string>();
      remoteEvidence.forEach((r) => {
        const resolved = resolveEvidenceImageUrl(r.imageUrl);
        if (resolved && !seenUrls.has(resolved)) {
          seenUrls.add(resolved);
          const spec = getEvidenceSpec(r.featureTags);
          const isVideo = isVideoMediaUrl(resolved);
          const videoUrls = isVideo ? buildVideoMediaUrls(r.imageUrl, resolved) : {};
          items.push({
            id: r.id,
            title: r.title || getEvidenceTitle(r.featureTags),
            subtitle: r.createdAt ? new Date(r.createdAt).toLocaleDateString('vi-VN') : (r.subtitle ?? 'Đã công bố'),
            contributorName: r.contributorName,
            badge: r.badge || 'Đã xác thực',
            imageUrl: resolved,
            mediaType: isVideo ? 'video' : 'image',
            thumbnailUrl: isVideo ? videoUrls.thumbnailUrl : resolved,
            videoUrl: videoUrls.videoUrl,
            specTag: spec.tag,
            specIcon: spec.icon,
          });
        }
      });

      // Fake demo evidence for the 2 demo venues only
      if (items.length === 0) {
        if (isDemo1) {
          items.push({
            id: 'demo-1-ramp',
            title: 'Ram dốc lối Pasteur',
            subtitle: '96 ngày trước • Bởi Mai Anh',
            badge: 'Đã xác thực',
            imageUrl: 'https://images.unsplash.com/photo-1584824486509-112e4181ff6b?auto=format&fit=crop&w=800&q=80',
          });
        } else if (isDemo2) {
          items.push({
            id: 'demo-2-ramp',
            title: 'Ram dốc & Lối vào tiếp cận chuẩn',
            subtitle: 'Vừa xác thực • Bởi Chuyên viên Thẩm định',
            badge: 'Đã thẩm định',
            imageUrl: 'https://images.unsplash.com/photo-1513694203232-719a280e022f?auto=format&fit=crop&w=800&q=80',
          });
        }
      }
      return items;
    }

    async function withTransientRetry<T>(fn: () => Promise<T>, isCancelled: () => boolean): Promise<T> {
      try {
        return await fn();
      } catch (firstError) {
        if (isCancelled() || (firstError instanceof ApiError && firstError.status === 429)) {
          throw firstError;
        }
        await new Promise((resolve) => setTimeout(resolve, 350));
        if (isCancelled()) throw firstError;
        return await fn();
      }
    }

    async function loadEvidence() {
      const request = ++evidenceRequest.current;
      const cached = evidenceCacheByPlaceId.get(place.id);
      if (isMounted) {
        if (cached) {
          setEvidenceList(cached);
          setLoadedEvidencePlaceId(place.id);
          setIsLoadingEvidence(false);
        } else {
          setIsLoadingEvidence(true);
        }
      }

      let items: EvidenceItem[] = [];
      let fetchedOk = false;
      try {
        const remoteEvidence = await withTransientRetry(
          () => fetchPlaceEvidence(place.id),
          () => !isMounted || request !== evidenceRequest.current
        );
        items = buildEvidenceItems(remoteEvidence);
        fetchedOk = true;
      } catch {
        if (isMounted && request === evidenceRequest.current) {
          setEvidenceLoadError(true);
        }
      } finally {
        if (isMounted && request === evidenceRequest.current) {
          if (fetchedOk) {
            setEvidenceLoadError(false);
            evidenceCacheByPlaceId.set(place.id, items);
            setEvidenceList(items);
          } else if (!cached) {
            setEvidenceList([]);
          }
          setLoadedEvidencePlaceId(place.id);
          setIsLoadingEvidence(false);
        }
      }
    }

    async function loadComments() {
      const request = ++commentsRequest.current;
      const cached = reviewsCacheByPlaceId.get(commentsCacheKey);
      if (isMounted) {
        if (cached) {
          setCommunityReviews(cached);
          setLoadedCommentsPlaceId(commentsCacheKey);
          setIsLoadingComments(false);
        } else {
          setIsLoadingComments(true);
        }
      }
      let remoteMapped: CommunityReview[] = [];
      let fetchedOk = false;
      try {
        const { items } = await withTransientRetry(
          () => fetchCommunityCommentFeed(place.id, 'helpful'),
          () => !isMounted || request !== commentsRequest.current
        );
        if (items && items.length > 0) {
          remoteMapped = items.map(toCommunityReview);
        }
        fetchedOk = true;
      } catch (error) {
        if (isMounted && request === commentsRequest.current) {
          console.warn('[CommunityComments] Preview refresh failed', error instanceof ApiError
            ? { status: error.status, code: error.code, correlationId: error.correlationId }
            : { type: error instanceof Error ? error.name : 'UnknownError' });
          setCommentsLoadError(true);
        }
      } finally {
        if (isMounted && request === commentsRequest.current) {
          if (fetchedOk) {
            setCommentsLoadError(false);
            reviewsCacheByPlaceId.set(commentsCacheKey, remoteMapped);
            setCommunityReviews(remoteMapped);
          } else if (!cached) {
            setCommunityReviews([]);
          }
          setLoadedCommentsPlaceId(commentsCacheKey);
          setIsLoadingComments(false);
        }
      }
    }

    void loadEvidence();
    void loadComments();

    return () => {
      isMounted = false;
    };
  }, [isDemo1, isDemo2, liveRefreshTick, myCommentsStorageKey, place.id, commentsCacheKey]);

  const [timelineItems, setTimelineItems] = useState<
    Array<{ entryId: string; entryType: string; summary: string; effectiveAt: string }>
  >([]);
  const [timelineExpanded, setTimelineExpanded] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadTimeline() {
      try {
        const res = await apiClient.get<{
          items?: Array<{ entryId: string; entryType: string; summary: string; effectiveAt: string }>;
        }>(`/api/v1/locations/${encodeURIComponent(place.id)}/timeline?pageSize=10`, { auth: 'none' });
        if (active && Array.isArray(res?.items)) {
          setTimelineItems(res.items);
        } else if (active) {
          setTimelineItems([]);
        }
      } catch {
        if (active && liveRefreshTick === 0) setTimelineItems([]);
      }
    }
    void loadTimeline();

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(place.id);
    if (isUuid && !place.isLocalFallback) {
      void fetchPublicPlaceById(place.id)
        .then((fresh) => {
          if (!active) return;
          if (!fresh) {
            onPlaceUnavailableRef.current?.(place.id);
            return;
          }
          setPlaceRefreshError(false);
          setLivePlace((prev) => ({
            ...prev,
            ...fresh,
            matching_label: fresh.matching_label ?? prev.matching_label,
            matching_degraded: fresh.matching_degraded ?? prev.matching_degraded,
            matched_scope_ids: fresh.matched_scope_ids ?? prev.matched_scope_ids,
            scope_matching_reasons: fresh.scope_matching_reasons ?? prev.scope_matching_reasons,
          }));
          onPlaceRefreshedRef.current?.(fresh);
        })
        .catch((error) => {
          if (active) {
            console.warn('[LocationDetail] Cannot refresh location', error);
            setPlaceRefreshError(true);
          }
        });

      void fetchPlaceSurroundings(place.id)
        .then((res) => {
          if (active) setSurroundings(res);
        })
        .catch(() => {
          if (active && liveRefreshTick === 0) setSurroundings(null);
        });
    } else {
      setSurroundings(null);
    }

    return () => {
      active = false;
    };
  }, [liveRefreshTick, place.id, place.isLocalFallback]);

  // Slide up from bottom and reset subview when place changes
  useEffect(() => {
    translateY.value = sheetHeight;
    translateY.value = withTiming(collapsedOffset, { duration: 380 });
    setSnap('collapsed');
    subviewProgress.value = 0;
    setActiveSubview('overview');
  }, [place.id, collapsedOffset, sheetHeight, subviewProgress, translateY]);

  const setSnapFromAnimation = useCallback((nextSnap: SheetSnap) => {
    setSnap(nextSnap);
  }, []);

  const snapTo = useCallback(
    (nextSnap: SheetSnap) => {
      const target =
        nextSnap === 'expanded' ? 0 : nextSnap === 'peek' ? peekOffset : collapsedOffset;
      translateY.value = withSpring(target, SPRING_CONFIG);
      setSnap(nextSnap);
    },
    [collapsedOffset, peekOffset, translateY]
  );

  const openCommentsSection = useCallback(() => {
    snapTo('expanded');
    setActiveSubview('comments');
    subviewProgress.value = withSpring(1, SPRING_CONFIG);
  }, [snapTo, subviewProgress]);

  const closeCommentsSection = useCallback(() => {
    subviewProgress.value = withTiming(0, { duration: 240 }, (finished) => {
      if (finished) runOnJS(setActiveSubview)('overview');
    });
  }, [subviewProgress]);

  const refreshEvidence = useCallback(async () => {
    const request = ++evidenceRequest.current;
    setIsLoadingEvidence(true);
    setEvidenceLoadError(false);
    try {
      const remoteEvidence = await fetchPlaceEvidence(place.id);
      if (request !== evidenceRequest.current) return;
      const items: EvidenceItem[] = [];
      const seenUrls = new Set<string>();
      remoteEvidence.forEach((r) => {
        const resolved = resolveEvidenceImageUrl(r.imageUrl);
        if (resolved && !seenUrls.has(resolved)) {
          seenUrls.add(resolved);
          const isVideo = isVideoMediaUrl(resolved);
          const videoUrls = isVideo ? buildVideoMediaUrls(r.imageUrl, resolved) : {};
          items.push({
            id: r.id,
            title: r.title || 'Ảnh khảo sát',
            subtitle: r.createdAt ? new Date(r.createdAt).toLocaleDateString('vi-VN') : (r.subtitle ?? 'Đã công bố'),
            badge: r.badge || 'Đã xác thực',
            imageUrl: resolved,
            mediaType: isVideo ? 'video' : 'image',
            thumbnailUrl: isVideo ? videoUrls.thumbnailUrl : resolved,
            videoUrl: videoUrls.videoUrl,
          });
        }
      });
      evidenceCacheByPlaceId.set(place.id, items);
      setEvidenceList(items);
      setLoadedEvidencePlaceId(place.id);
      setEvidenceLoadError(false);
    } catch (error) {
      if (request === evidenceRequest.current) {
        setEvidenceLoadError(true);
      }
      throw error;
    } finally {
      if (request === evidenceRequest.current) {
        setIsLoadingEvidence(false);
      }
    }
  }, [place.id]);

  const refreshComments = useCallback(async () => {
    const request = ++commentsRequest.current;
    try {
      const { items } = await fetchCommunityCommentFeed(place.id, 'helpful');
      const remoteMapped = items.map(toCommunityReview);
      if (request !== commentsRequest.current || currentCommentsKey.current !== commentsCacheKey) return;
      reviewsCacheByPlaceId.set(commentsCacheKey, remoteMapped);
      setCommunityReviews(remoteMapped);
      setLoadedCommentsPlaceId(commentsCacheKey);
      setCommentsLoadError(false);
    } catch (error) {
      if (request === commentsRequest.current && currentCommentsKey.current === commentsCacheKey) {
        console.warn('[CommunityComments] Preview refresh failed', error instanceof ApiError
          ? { status: error.status, code: error.code, correlationId: error.correlationId }
          : { type: error instanceof Error ? error.name : 'UnknownError' });
        setCommentsLoadError(true);
      }
      throw error;
    }
  }, [place.id, commentsCacheKey]);

  const handleHelpfulFeedLoaded = useCallback((items: CommunityReview[]) => {
    if (currentCommentsKey.current !== commentsCacheKey) return;
    commentsRequest.current++;
    const next = mergePendingCommentPreview(reviewsCacheByPlaceId.get(commentsCacheKey) ?? [], items);
    reviewsCacheByPlaceId.set(commentsCacheKey, next);
    setCommunityReviews(next);
    setLoadedCommentsPlaceId(commentsCacheKey);
    setIsLoadingComments(false);
    setCommentsLoadError(false);
  }, [commentsCacheKey]);

  const handleCommentAdded = useCallback(
    (newReview: CommunityReview) => {
      if (currentCommentsKey.current !== commentsCacheKey) return;
      commentsRequest.current++;
      const previous = reviewsCacheByPlaceId.get(commentsCacheKey) ?? [];
      const next = [newReview, ...previous.filter((r) => r.id !== newReview.id)];
      reviewsCacheByPlaceId.set(commentsCacheKey, next);
      setCommunityReviews(next);
      setLoadedCommentsPlaceId(commentsCacheKey);
      setIsLoadingComments(false);
    },
    [commentsCacheKey]
  );

  const handleCommentUpdated = useCallback(
    (updated: CommunityReview) => {
      if (currentCommentsKey.current !== commentsCacheKey) return;
      const previous = reviewsCacheByPlaceId.get(commentsCacheKey) ?? [];
      if (!previous.some((review) => review.id === updated.id)) return;
      commentsRequest.current++;
      const next = previous.map((r) => (r.id === updated.id ? { ...r, ...updated } : r));
      reviewsCacheByPlaceId.set(commentsCacheKey, next);
      setCommunityReviews(next);
      setLoadedCommentsPlaceId(commentsCacheKey);
      setIsLoadingComments(false);
    },
    [commentsCacheKey]
  );

  const handleCommentDeleted = useCallback(
    (commentId: string) => {
      if (currentCommentsKey.current !== commentsCacheKey) return;
      commentsRequest.current++;
      const previous = reviewsCacheByPlaceId.get(commentsCacheKey) ?? [];
      const next = previous.filter((r) => r.id !== commentId && r.parentCommentId !== commentId);
      reviewsCacheByPlaceId.set(commentsCacheKey, next);
      setCommunityReviews(next);
      setLoadedCommentsPlaceId(commentsCacheKey);
      setIsLoadingComments(false);
    },
    [commentsCacheKey]
  );

  const handleOpenDirections = useCallback(async () => {
    if (resolvedPlace.lat == null || resolvedPlace.lng == null) {
      Alert.alert('Không có tọa độ', 'Địa điểm này chưa có thông tin tọa độ để chỉ đường.');
      return;
    }
    const lat = resolvedPlace.lat;
    const lng = resolvedPlace.lng;
    const label = encodeURIComponent(resolvedPlace.name || 'Địa điểm');

    const scheme = Platform.select({
      ios: `maps:0,0?q=${label}@${lat},${lng}`,
      android: `geo:0,0?q=${lat},${lng}(${label})`,
    });
    const fallbackUrl = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;

    try {
      if (scheme) {
        const supported = await Linking.canOpenURL(scheme);
        if (supported) {
          await Linking.openURL(scheme);
          return;
        }
      }
      await Linking.openURL(fallbackUrl);
    } catch {
      await Linking.openURL(fallbackUrl).catch(() => {
        Alert.alert('Lỗi', 'Không thể mở ứng dụng bản đồ chỉ đường.');
      });
    }
  }, [resolvedPlace.lat, resolvedPlace.lng, resolvedPlace.name]);

  const dismissSheet = useCallback(() => {
    translateY.value = withTiming(sheetHeight, { duration: 220 }, (finished) => {
      if (finished) runOnJS(onClose)();
    });
  }, [onClose, sheetHeight, translateY]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (showReportForm || showVerificationModal || showLoginModal) {
        return false;
      }
      if (activeSubview === 'comments') {
        closeCommentsSection();
        return true;
      }
      dismissSheet();
      return true;
    });
    return () => subscription.remove();
  }, [
    activeSubview,
    closeCommentsSection,
    dismissSheet,
    showLoginModal,
    showReportForm,
    showVerificationModal,
  ]);

  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .onBegin(() => {
          dragStartY.value = translateY.value;
        })
        .onUpdate((event) => {
          translateY.value = Math.min(
            peekOffset,
            Math.max(0, dragStartY.value + event.translationY)
          );
        })
        .onEnd((event) => {
          const projected = translateY.value + event.velocityY * 0.12;
          const shouldDismiss =
            projected > peekOffset + 60 ||
            (event.velocityY > 1100 && translateY.value > collapsedOffset);

          if (shouldDismiss) {
            translateY.value = withTiming(sheetHeight, { duration: 220 }, (finished) => {
              if (finished) runOnJS(onClose)();
            });
            return;
          }

          const candidates: { snap: SheetSnap; value: number }[] = [
            { snap: 'expanded', value: 0 },
            { snap: 'collapsed', value: collapsedOffset },
            { snap: 'peek', value: peekOffset },
          ];
          let nearest = candidates[0];
          for (const candidate of candidates) {
            if (Math.abs(candidate.value - projected) < Math.abs(nearest.value - projected)) {
              nearest = candidate;
            }
          }
          translateY.value = withSpring(nearest.value, SPRING_CONFIG);
          runOnJS(setSnapFromAnimation)(nearest.snap);
        }),
    [collapsedOffset, dragStartY, onClose, peekOffset, setSnapFromAnimation, sheetHeight, translateY]
  );

  const animatedSheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
    width: sheetWidth,
  }));

  const overviewSlideStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -sheetWidth * subviewProgress.value }],
    opacity: 1 - subviewProgress.value * 0.35,
  }));

  const commentsSlideStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: sheetWidth * (1 - subviewProgress.value) }],
  }));

  const stickyFooterStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -Math.min(Math.max(translateY.value, 0), collapsedOffset) }],
  }));

  return (
    <Animated.View style={[styles.sheet, { height: sheetHeight }, animatedSheetStyle]}>
      <GestureDetector gesture={panGesture}>
        <View style={styles.dragArea}>
          <TouchableOpacity
            style={styles.handleButton}
            onPress={() => snapTo(snap === 'expanded' ? 'collapsed' : 'expanded')}
            accessibilityRole="adjustable"
            accessibilityLabel="Kéo để thay đổi chiều cao chi tiết địa điểm"
            activeOpacity={0.8}
          >
            <View style={styles.dragHandle} />
          </TouchableOpacity>
        </View>
      </GestureDetector>

      <View style={styles.subviewViewport}>
        {/* Main Overview Page */}
        <Animated.View
          style={[styles.subviewPage, overviewSlideStyle]}
          pointerEvents={activeSubview === 'overview' ? 'auto' : 'none'}
        >
          <ScrollView
            style={styles.scrollView}
            contentContainerStyle={[
              styles.scrollContent,
              snap === 'collapsed' && { paddingBottom: collapsedOffset + 110 },
            ]}
            scrollEnabled={snap !== 'peek'}
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
            automaticallyAdjustKeyboardInsets
            showsVerticalScrollIndicator={false}
          >
            <LocationHeader
              name={resolvedPlace.name}
              category={localizedCategory}
              brand={resolvedPlace.brand}
              distanceStr={distanceStr}
              standardLabel={undefined}
              address={resolvedPlace.address}
              isAddressLoading={resolvedPlace.isAddressLoading}
              openingHours={resolvedPlace.opening_hours}
              phone={resolvedPlace.phone}
              website={resolvedPlace.website}
              isFavorite={isFavorite}
              onToggleFavorite={onToggleFavorite ? () => onToggleFavorite(resolvedPlace) : undefined}
              onOpenDirections={handleOpenDirections}
              onClose={dismissSheet}
            />
            {placeRefreshError && (
              <Text accessibilityRole="alert" style={{ color: '#b91c1c', marginHorizontal: 20, marginTop: 8 }}>
                Không thể cập nhật địa điểm. Thông tin hiển thị có thể đã cũ.
              </Text>
            )}

            {matchingBadgeMeta ? (
              <View
                style={{
                  marginHorizontal: 20,
                  marginTop: 10,
                  marginBottom: 2,
                  borderRadius: 14,
                  borderWidth: 1,
                  borderColor: matchingBadgeMeta.border,
                  backgroundColor: matchingBadgeMeta.bg,
                  padding: 12,
                  gap: 6,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                    <MaterialCommunityIcons
                      name={matchingBadgeMeta.icon}
                      size={18}
                      color={matchingBadgeMeta.color}
                    />
                    <Text style={{ fontSize: 13.5, fontWeight: '800', color: matchingBadgeMeta.color }}>
                      {matchingBadgeMeta.label}
                    </Text>
                  </View>
                  {Array.isArray(resolvedPlace.scope_matching_reasons) && resolvedPlace.scope_matching_reasons.length > 0 ? (
                    <TouchableOpacity
                      onPress={() => setReasonsExpanded((v) => !v)}
                      activeOpacity={0.75}
                      hitSlop={8}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '700', color: matchingBadgeMeta.color }}>
                        {reasonsExpanded ? 'Thu gọn' : 'Chi tiết'}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>

                {resolvedPlace.matching_degraded ? (
                  <Text style={{ fontSize: 11.5, color: '#92400E', lineHeight: 16 }}>
                    Dữ liệu phạm vi chưa đầy đủ, kết quả có thể cần kiểm chứng thêm tại chỗ.
                  </Text>
                ) : null}

                {reasonsExpanded && Array.isArray(resolvedPlace.scope_matching_reasons) ? (
                  <View style={{ marginTop: 4, gap: 6, borderTopWidth: 1, borderTopColor: matchingBadgeMeta.border, paddingTop: 8 }}>
                    {resolvedPlace.scope_matching_reasons.map((scopeItem, idx) => (
                      <View key={`${scopeItem.scopeId}-${idx}`} style={{ gap: 2 }}>
                        <Text style={{ fontSize: 12, fontWeight: '700', color: '#0f172a' }}>
                          {(scopeItem.scopeLabel || 'Khu vực chung')} · {scopeItem.outcome}
                        </Text>
                        {Array.isArray(scopeItem.unmetFeatures) && scopeItem.unmetFeatures.length > 0 ? (
                          <Text style={{ fontSize: 11.5, color: '#475569', lineHeight: 16 }}>
                            Chưa đáp ứng: {scopeItem.unmetFeatures.join(', ')}
                          </Text>
                        ) : null}
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
            ) : null}

            {mergedAdvisories.length > 0 ? (
              <View
                accessibilityRole="summary"
                accessibilityLabel="Cảnh báo tạm thời tại địa điểm"
                style={{
                  marginHorizontal: 20,
                  marginTop: 10,
                  marginBottom: 4,
                  borderRadius: 14,
                  borderWidth: 1,
                  borderColor: '#FDE68A',
                  backgroundColor: '#FFFBEB',
                  padding: 12,
                  gap: 6,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <MaterialCommunityIcons name="alert-circle-outline" size={17} color="#B45309" />
                  <Text style={{ fontSize: 13, fontWeight: '800', color: '#92400E' }}>
                    Cảnh báo tạm thời tại địa điểm
                  </Text>
                </View>
                {mergedAdvisories.map((item) => {
                  const endDate = item.endsAt ? new Date(item.endsAt) : null;
                  const endLabel =
                    endDate && !Number.isNaN(endDate.getTime())
                      ? `Hiệu lực đến ${endDate.toLocaleDateString('vi-VN')}`
                      : null;
                  return (
                    <View key={item.key} style={{ gap: 2 }}>
                      <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#78350F' }}>
                        {item.title ? `${item.title}: ` : ''}
                        <Text style={{ fontWeight: '500' }}>{item.reason}</Text>
                      </Text>
                      {endLabel ? (
                        <Text style={{ fontSize: 11, color: '#B45309' }}>{endLabel}</Text>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            ) : null}

            <AccessibilitySummary
              isUnrated={isUnrated}
              trustPercent={trustPercent}
              hasAiConfidence={hasAiConfidence}
              features={features}
              note={displayAccessibilityNote}
              hasRamp={Boolean(resolvedPlace.has_ramp)}
              doorWidthOk={Boolean(resolvedPlace.door_width_ok)}
              hasTactile={Boolean(resolvedPlace.has_tactile_paving)}
              lastVerifiedAt={resolvedPlace.last_verified_at}
              isFullyVerified={isFullyVerified}
              onHelpConfirmPress={() => {
                if (!user) {
                  setLoginModalFeature('xác nhận tiện ích tiếp cận');
                  setShowLoginModal(true);
                  return;
                }
                setShowVerificationModal(true);
              }}
            />

            <View style={styles.sectionInset}>
              <CommunityReviewsSection
                reviews={activeReviews}
                isLoading={effectiveCommentsLoading}
                loadError={commentsLoadError && loadedCommentsPlaceId === commentsCacheKey}
                onViewAll={openCommentsSection}
                onRetry={() => void refreshComments().catch(() => { })}
                showDemoContent={false}
                isVerified={isFullyVerified}
              />

              <EvidenceGallerySection
                evidence={activeEvidence}
                isLoading={effectiveEvidenceLoading}
                loadError={evidenceLoadError && loadedEvidencePlaceId === place.id}
                onRetry={() => void refreshEvidence().catch(() => { })}
                onAddEvidence={() => {
                  if (!user) {
                    setLoginModalFeature('đóng góp ảnh minh chứng');
                    setShowLoginModal(true);
                    return;
                  }
                  onContribute?.(place);
                }}
                showDemoContent={hasDemoCommunityContent}
                isVerified={isFullyVerified}
              />

              {surroundings && surroundings.observations.length > 0 ? (
                <View
                  style={{
                    marginTop: 12,
                    borderRadius: 14,
                    borderWidth: 1,
                    borderColor: '#e2e8f0',
                    backgroundColor: '#f8fafc',
                    padding: 12,
                    gap: 8,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <MaterialCommunityIcons name="map-marker-radius-outline" size={18} color="#004e58" />
                    <Text style={{ fontSize: 13.5, fontWeight: '700', color: '#0f172a' }}>
                      Thông tin xung quanh ({surroundings.observations.length})
                    </Text>
                  </View>
                  {surroundings.observations.map((obs, idx) => (
                    <View
                      key={`${obs.id || 'obs'}-${idx}`}
                      style={{
                        borderLeftWidth: 2,
                        borderLeftColor: '#0284c7',
                        paddingLeft: 10,
                        paddingVertical: 2,
                        gap: 2,
                      }}
                    >
                      <Text style={{ fontSize: 12.5, fontWeight: '600', color: '#0f172a' }}>
                        {obs.summary || obs.label || obs.category || 'Ghi nhận khu vực'}
                      </Text>
                      <Text style={{ fontSize: 11, color: '#64748b' }}>
                        {[
                          obs.category,
                          obs.observedAt && !Number.isNaN(new Date(obs.observedAt).getTime())
                            ? new Date(obs.observedAt).toLocaleDateString('vi-VN')
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : null}

              {timelineItems.length > 0 ? (
                <View
                  style={{
                    marginTop: 12,
                    borderRadius: 14,
                    borderWidth: 1,
                    borderColor: '#e2e8f0',
                    backgroundColor: '#f8fafc',
                    padding: 12,
                  }}
                >
                  <TouchableOpacity
                    onPress={() => setTimelineExpanded((v) => !v)}
                    activeOpacity={0.75}
                    style={{
                      minHeight: 44,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Lịch sử cập nhật địa điểm"
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <MaterialCommunityIcons name="history" size={18} color="#004e58" />
                      <Text style={{ fontSize: 13.5, fontWeight: '700', color: '#0f172a' }}>
                        Lịch sử cập nhật &amp; Thẩm định ({timelineItems.length})
                      </Text>
                    </View>
                    <MaterialCommunityIcons
                      name={timelineExpanded ? 'chevron-up' : 'chevron-down'}
                      size={20}
                      color="#64748b"
                    />
                  </TouchableOpacity>
                  {timelineExpanded ? (
                    <View style={{ marginTop: 8, gap: 8 }}>
                      {timelineItems.map((entry, idx) => (
                        <View
                          key={`${entry.entryId || 'timeline'}-${idx}`}
                          style={{
                            borderLeftWidth: 2,
                            borderLeftColor: '#0d9488',
                            paddingLeft: 10,
                            paddingVertical: 2,
                          }}
                        >
                          <Text style={{ fontSize: 12.5, fontWeight: '600', color: '#0f172a' }}>
                            {localizeTimelineSummary(entry.summary)}
                          </Text>
                          <Text style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
                            {formatTimelineEntryType(entry.entryType)} · {new Date(entry.effectiveAt).toLocaleString('vi-VN')}
                          </Text>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>
          </ScrollView>

          {snap !== 'peek' ? (
            <Animated.View
              style={[
                styles.stickyFooter,
                { paddingBottom: Math.max(insets.bottom, 12) },
                stickyFooterStyle,
              ]}
            >
              <ContributionCTA
                locationId={resolvedPlace.id}
                locationName={resolvedPlace.name}
                onPress={() => {
                  if (!user) {
                    setLoginModalFeature('đóng góp dữ liệu tiếp cận');
                    setShowLoginModal(true);
                    return;
                  }
                  onContribute?.(resolvedPlace);
                }}
                showReportIssue={!isUnrated}
                onReportIssue={() => {
                  if (!user) {
                    setLoginModalFeature('báo thay đổi thông tin tiếp cận');
                    setShowLoginModal(true);
                    return;
                  }
                  onReportIssue?.(resolvedPlace);
                  setReportOpenedFromVerification(false);
                  setReportInitialFeature(undefined);
                  setReportInitialData(undefined);
                  setShowReportForm(true);
                }}
              />
            </Animated.View>
          ) : null}
        </Animated.View>

        {/* Right-to-Left Community Comments Subview Page */}
        <Animated.View
          style={[styles.subviewPage, styles.commentsOverlayPage, commentsSlideStyle]}
          pointerEvents={activeSubview === 'comments' ? 'auto' : 'none'}
        >
          <CommunityCommentsView
            active={activeSubview === 'comments'}
            locationId={resolvedPlace.id}
            locationName={resolvedPlace.name}
            locationCategory={localizedCategory}
            reviews={activeReviews}
            isLoading={effectiveCommentsLoading}
            loadError={commentsLoadError}
            showDemoContent={false}
            isVerified={isFullyVerified}
            onBack={closeCommentsSection}
            onCommentAdded={handleCommentAdded}
            onCommentUpdated={handleCommentUpdated}
            onCommentDeleted={handleCommentDeleted}
            onHelpfulFeedLoaded={handleHelpfulFeedLoaded}
            onRefreshComments={refreshComments}
            onRequireLogin={(featureLabel) => {
              setLoginModalFeature(featureLabel);
              setShowLoginModal(true);
            }}
          />
        </Animated.View>
      </View>

      <ReportFormModal
        features={features}
        locationId={resolvedPlace.id}
        locationName={resolvedPlace.name}
        locationLatitude={resolvedPlace.lat}
        locationLongitude={resolvedPlace.lng}
        initialFeatureType={reportInitialFeature}
        initialFormData={reportInitialData}
        onClose={() => {
          setShowReportForm(false);
          setReportOpenedFromVerification(false);
          setReportInitialFeature(undefined);
          setReportInitialData(undefined);
        }}
        onCreated={handleReportCreated}
        visible={showReportForm}
      />
      <FeatureVerificationModal
        visible={showVerificationModal}
        locationId={resolvedPlace.id}
        locationName={resolvedPlace.name}
        features={verifiableFeatures}
        isFullyVerified={isFullyVerified}
        onRequestReport={handleRequestReportFromFeature}
        onVoteConfirmed={() => setVerificationRefreshKey((k) => k + 1)}
        refreshTrigger={verificationRefreshKey}
        onClose={() => setShowVerificationModal(false)}
      />
      <LoginRequiredModal
        visible={showLoginModal}
        featureName={loginModalFeature}
        onClose={() => setShowLoginModal(false)}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    position: 'absolute',
    bottom: 0,
    alignSelf: 'center',
    zIndex: 25,
    overflow: 'hidden',
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    backgroundColor: '#ffffff',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.16,
    shadowRadius: 18,
    elevation: 20,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  dragArea: {
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  handleButton: {
    width: 100,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dragHandle: {
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#cbd5e1',
  },
  subviewViewport: {
    flex: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  subviewPage: {
    flex: 1,
  },
  commentsOverlayPage: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#FFFFFF',
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 24,
  },
  sectionInset: {
    paddingHorizontal: 20,
  },
  stickyFooter: {
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 20,
    paddingTop: 10,
    elevation: 8,
  },
});
