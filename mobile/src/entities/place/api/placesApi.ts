import * as Location from 'expo-location';
import { Platform } from 'react-native';
import { ApiError, apiClient } from '@/shared/api/client';
import type {
  BoundingBox,
  DiscoveryMatchingLabel,
  GeocodeResult,
  PlaceAdvisoryDto,
  PlaceDto,
  PlaceSurroundingsDto,
  PoiCategory,
  ScopeMatchingReasonDto,
} from '../model/types';

export interface DiscoveryFeatureCondition {
  featureType: string;
  desiredStatus: 'Available';
}

export interface DiscoveryCriteriaPayload {
  requiredFeatures: DiscoveryFeatureCondition[];
  preferredFeatures: DiscoveryFeatureCondition[];
  travelingAlone?: boolean;
  requestedFloor?: number | null;
  categories?: string[];
}

const ENABLE_MOCK_ACCESSIBILITY = process.env.EXPO_PUBLIC_ENABLE_MOCK_ACCESSIBILITY === 'true';

function nullableBoolean(...values: unknown[]): boolean | null {
  const value = values.find((candidate) => candidate !== undefined && candidate !== null);
  return value == null ? null : Boolean(value);
}

function isVideoUrl(rawUrl?: string | null): boolean {
  if (!rawUrl) return false;
  return /\.(mp4|mov|webm|mkv|avi|m4v)(\?|$)/i.test(rawUrl);
}

const FEATURE_CONFIDENCE_WEIGHTS: Record<'EntranceDoor' | 'Ramp' | 'AccessibleRestroom' | 'Elevator', number> = {
  EntranceDoor: 0.3,
  Ramp: 0.3,
  AccessibleRestroom: 0.2,
  Elevator: 0.2,
};

type CoreFeatureStatus = 'Available' | 'Limited' | 'NotAvailable' | 'Unknown';

function normalizeCoreStatus(rawStatus: unknown, rawConfidence?: unknown): CoreFeatureStatus {
  const s = String(rawStatus ?? '');
  if (s !== 'Available' && s !== 'Limited' && s !== 'NotAvailable') return 'Unknown';
  const conf = rawConfidence == null ? null : Number(rawConfidence);
  if (conf !== null && Number.isFinite(conf)) {
    const normConf = conf > 1 ? conf / 100 : conf;
    if (normConf < 0.5) return 'Unknown';
  }
  return s;
}

function moreRestrictiveStatus(a: CoreFeatureStatus, b: CoreFeatureStatus): CoreFeatureStatus {
  if (b === 'Unknown') return a;
  if (a === 'Unknown') return b;
  if (a === 'NotAvailable' || b === 'NotAvailable') return 'NotAvailable';
  if (a === 'Limited' || b === 'Limited') return 'Limited';
  return 'Available';
}

export function computeAccessibilityMetrics(
  featuresList: any[],
  nowMs: number = Date.now()
): { accessLevel: 0 | 1 | 2 | 3; accessFlags: number; dataConfidence: number } {
  const byType: Record<
    keyof typeof FEATURE_CONFIDENCE_WEIGHTS,
    { status: CoreFeatureStatus; trust: number; hasConflict: boolean }
  > = {
    EntranceDoor: { status: 'Unknown', trust: 0, hasConflict: false },
    Ramp: { status: 'Unknown', trust: 0, hasConflict: false },
    AccessibleRestroom: { status: 'Unknown', trust: 0, hasConflict: false },
    Elevator: { status: 'Unknown', trust: 0, hasConflict: false },
  };

  let anyConflict = false;
  for (const f of featuresList) {
    const rawType = String(f?.featureType ?? '');
    if (
      rawType !== 'EntranceDoor' &&
      rawType !== 'Ramp' &&
      rawType !== 'AccessibleRestroom' &&
      rawType !== 'Elevator'
    ) {
      continue;
    }

    const label = String(f?.community?.communityLabel ?? f?.communityLabel ?? '');
    const conflict = label === 'ConflictReported' || label === 'CommunityUnderReview';
    if (conflict) anyConflict = true;

    let effectiveStatus = normalizeCoreStatus(f?.currentStatus, f?.confidence);
    if (conflict && effectiveStatus === 'Available') {
      effectiveStatus = 'Limited';
    }

    let trust = 0;
    if (String(f?.currentStatus ?? '') !== 'Unknown' && String(f?.currentStatus ?? '') !== '') {
      const rawConf = f?.confidence == null ? 0.75 : Number(f.confidence);
      const normConf = Number.isFinite(rawConf)
        ? Math.max(0, Math.min(1, rawConf > 1 ? rawConf / 100 : rawConf))
        : 0.75;
      const c = normConf > 0 ? normConf : 0.75;

      const isStale = label === 'Stale' || label === 'NeedsRecheck' || Boolean(f?.community?.recheckRecommended);
      let freshness = 0.7;
      if (isStale) {
        freshness = 0.65;
      } else if (f?.verifiedAt) {
        const verifiedMs = Date.parse(String(f.verifiedAt));
        if (Number.isFinite(verifiedMs)) {
          const ageDays = Math.max(0, (nowMs - verifiedMs) / (1000 * 60 * 60 * 24));
          freshness = ageDays <= 180 ? 1.0 : ageDays <= 365 ? 0.85 : 0.65;
        }
      }

      const communityFactor =
        label === 'Reinforced'
          ? 1.1
          : label === 'ConflictReported'
          ? 0.5
          : label === 'CommunityUnderReview'
          ? 0.7
          : 1.0;

      trust = Math.min(1, c * freshness * communityFactor);
    }

    const slot = byType[rawType];
    slot.status = moreRestrictiveStatus(slot.status, effectiveStatus);
    slot.trust = Math.max(slot.trust, trust);
    slot.hasConflict = slot.hasConflict || conflict;
  }

  const door = byType.EntranceDoor.status;
  const ramp = byType.Ramp.status;
  const elevator = byType.Elevator.status;
  const restroom = byType.AccessibleRestroom.status;

  let accessLevel: 0 | 1 | 2 | 3 = 1;
  let accessFlags = anyConflict ? 1 : 0;

  if (door === 'Unknown' && ramp === 'Unknown' && elevator === 'Unknown' && restroom === 'Unknown') {
    accessLevel = 0;
    accessFlags |= 2;
  } else if (door === 'NotAvailable' || ramp === 'NotAvailable') {
    accessLevel = 3;
  } else if (door === 'Limited' || ramp === 'Limited') {
    accessLevel = 2;
  } else if (door !== 'Available' || ramp !== 'Available') {
    accessLevel = 2;
    accessFlags |= 2;
  } else if (
    elevator === 'Limited' ||
    elevator === 'NotAvailable' ||
    restroom === 'Limited' ||
    restroom === 'NotAvailable'
  ) {
    accessLevel = 2;
  } else {
    accessLevel = 1;
  }

  let weightedTrust = 0;
  let activeWeightSum = 0;
  for (const key of Object.keys(FEATURE_CONFIDENCE_WEIGHTS) as Array<keyof typeof FEATURE_CONFIDENCE_WEIGHTS>) {
    const slotTrust = byType[key].trust;
    if (slotTrust > 0) {
      weightedTrust += FEATURE_CONFIDENCE_WEIGHTS[key] * slotTrust;
      activeWeightSum += FEATURE_CONFIDENCE_WEIGHTS[key];
    }
  }

  return {
    accessLevel,
    accessFlags,
    dataConfidence: activeWeightSum > 0 ? Math.round((weightedTrust / activeWeightSum) * 100) : 0,
  };
}

function mapPlaceDto(p: any, _defaultScoreOnHasData = 80): PlaceDto {
  const featuresList = Array.isArray(p.features) ? p.features : [];
  const hasRealAccessibility = Boolean(p.hasAccessibilityData || featuresList.length > 0);
  const useMockAccessibility = !hasRealAccessibility && ENABLE_MOCK_ACCESSIBILITY;

  // Fallback: Mock feature tiếp cận cho địa điểm thật (từ OSM/Search) chưa có khảo sát
  // Dùng id hash để các thuộc tính cố định theo từng quán, phục vụ test filter khi bật env flag
  const charSum = String(p.locationId ?? p.id ?? '0')
    .split('')
    .reduce((acc, c) => acc + c.charCodeAt(0), 0);
  const mockRamp = charSum % 2 === 0;
  const mockDoor = charSum % 3 === 0;
  const mockElevator = charSum % 4 === 0;
  const mockRestroom = charSum % 5 === 0;
  const mockScore = 55 + (charSum % 40);

  const publishedFeatureStatuses: PlaceDto['published_feature_statuses'] = {};
  const featureConfidencesMap: PlaceDto['feature_confidences'] = {};
  for (const f of featuresList) {
    const typeKey = String(f.featureType ?? '');
    const rawStatus = String(f.currentStatus ?? '');
    if (
      (typeKey === 'Ramp' || typeKey === 'EntranceDoor' || typeKey === 'Elevator' || typeKey === 'AccessibleRestroom')
    ) {
      if (rawStatus === 'Available' || rawStatus === 'Limited' || rawStatus === 'NotAvailable' || rawStatus === 'Unknown') {
        publishedFeatureStatuses[typeKey] = rawStatus;
      }
      if (typeof f?.confidence === 'number' && Number.isFinite(f.confidence)) {
        featureConfidencesMap[typeKey] = Math.round(f.confidence <= 1 ? f.confidence * 100 : f.confidence);
      }
    }
  }

  const computedMetrics = featuresList.length > 0 ? computeAccessibilityMetrics(featuresList) : null;
  const accessLevel: 0 | 1 | 2 | 3 | undefined =
    computedMetrics != null
      ? computedMetrics.accessLevel
      : typeof p.accessLevel === 'number'
      ? (p.accessLevel as 0 | 1 | 2 | 3)
      : undefined;
  const accessFlags =
    computedMetrics != null
      ? computedMetrics.accessFlags
      : typeof p.accessFlags === 'number'
      ? p.accessFlags
      : undefined;

  const hasFeature = (typeStr: string) =>
    featuresList.some(
      (f: any) =>
        String(f.featureType ?? '').toLowerCase() === typeStr.toLowerCase() &&
        String(f.currentStatus ?? '').toLowerCase() === 'available'
    );

  const hasRamp = useMockAccessibility
    ? mockRamp
    : hasFeature('Ramp') || Boolean(p.hasRamp ?? p.has_ramp);
  const hasElevator = useMockAccessibility
    ? mockElevator
    : hasFeature('Elevator') || Boolean(p.hasAccessibleElevator ?? p.has_accessible_elevator ?? p.has_elevator);
  const hasRestroom = useMockAccessibility
    ? mockRestroom
    : hasFeature('AccessibleRestroom') || Boolean(p.hasAccessibleRestroom ?? p.has_accessible_restroom);
  const hasDoor = useMockAccessibility
    ? mockDoor
    : hasFeature('EntranceDoor') || nullableBoolean(p.doorWidthOk, p.door_width_ok);

  const featureConfidences = featuresList
    .map((f: any) =>
      typeof f?.confidence === 'number' && Number.isFinite(f.confidence) ? f.confidence : null
    )
    .filter((v: number | null): v is number => v !== null);
  const hasAiConfidence = featureConfidences.length > 0;
  const computedFeatureScore = hasAiConfidence
    ? Math.round(
        featureConfidences.reduce((sum: number, c: number) => sum + (c <= 1 ? c * 100 : c), 0) /
          featureConfidences.length
      )
    : null;

  // Derive map pin readiness score from published statuses when AI confidence is null (manual admin approvals)
  let statusDerivedScore: number | null = null;
  if (computedFeatureScore === null && hasRealAccessibility) {
    const knownStatusScores = featuresList
      .map((f: any) => {
        const s = String(f?.currentStatus ?? '');
        if (s === 'Available') return 80;
        if (s === 'Limited') return 55;
        if (s === 'NotAvailable') return 25;
        return null;
      })
      .filter((v: number | null): v is number => v !== null);
    statusDerivedScore =
      knownStatusScores.length > 0
        ? Math.round(knownStatusScores.reduce((a: number, b: number) => a + b, 0) / knownStatusScores.length)
        : 75;
  }

  const rawScore =
    computedMetrics != null
      ? computedMetrics.dataConfidence
      : typeof p.accessibilityScore === 'number'
      ? p.accessibilityScore
      : typeof p.accessibility_score === 'number'
      ? p.accessibility_score
      : hasRealAccessibility
      ? 0
      : useMockAccessibility
      ? mockScore
      : -1;

  return {
    id: String(p.locationId ?? p.id ?? ''),
    name: String(p.name ?? ''),
    category: (p.category ?? 'other') as PoiCategory,
    address: p.address ?? null,
    phone: p.phone ?? null,
    website: p.website ?? null,
    opening_hours: p.openingHours ?? p.opening_hours ?? null,
    brand: p.brand ?? null,
    operator: p.operator ?? null,
    lng: Number(p.longitude ?? p.lng ?? 0),
    lat: Number(p.latitude ?? p.lat ?? 0),
    published_feature_statuses: Object.keys(publishedFeatureStatuses).length > 0 ? publishedFeatureStatuses : undefined,
    has_ai_confidence: hasAiConfidence,
    feature_confidences: Object.keys(featureConfidencesMap).length > 0 ? featureConfidencesMap : undefined,
    has_ramp: hasRamp,
    has_elevator: hasElevator,
    has_tactile_paving: Boolean(p.hasTactilePaving ?? p.has_tactile_paving),
    has_accessible_restroom: hasRestroom,
    door_width_ok: hasDoor,
    accessibility_score: rawScore,
    access_level: accessLevel,
    access_flags: accessFlags,
    accessibility_note: p.accessibilityNote ?? p.accessibility_note ?? featuresList[0]?.qcvnSummaryText ?? null,
    floor_level: p.floorLevel ?? p.floor_level ?? null,
    building_id: p.buildingId ?? p.building_id ?? null,
    scope: p.scope ?? null,
    has_accessible_elevator: hasElevator,
    has_accessible_parking: Boolean(p.hasAccessibleParking ?? p.has_accessible_parking),
    has_step_free: Boolean(
      p.hasStepFree ?? p.has_step_free ?? (hasRamp || hasDoor || Boolean(p.has_ramp ?? p.doorWidthOk ?? p.door_width_ok))
    ),
    last_verified_at: featuresList[0]?.verifiedAt ?? p.lastVerifiedAt ?? p.last_verified_at ?? null,
    review_count: Number(
      p.reviewCount ?? p.review_count ?? p.confirmationsCount ?? p.evidenceCount ?? (featuresList.length > 0 ? featuresList.length : 0)
    ),
    report_count: Math.max(
      Number(p.reportCount ?? p.report_count ?? p.activeDisputeCount ?? p.disputeCount ?? 0),
      accessFlags != null && (accessFlags & 1) !== 0 ? 1 : 0
    ),
    matching_label: (p.label ?? null) as DiscoveryMatchingLabel,
    matching_degraded: Boolean(p.degraded),
    matched_scope_ids: Array.isArray(p.matchedScopeIds) ? p.matchedScopeIds.map(String) : undefined,
    scope_matching_reasons: Array.isArray(p.reasons)
      ? (p.reasons as ScopeMatchingReasonDto[])
      : undefined,
    advisories: Array.isArray(p.advisories)
      ? (p.advisories as PlaceAdvisoryDto[])
      : undefined,
    legacy_feature_values: {
      ramp: featuresList.length > 0 ? hasRamp : nullableBoolean(p.hasRamp, p.has_ramp),
      entranceDoor: hasDoor,
      elevator:
        featuresList.length > 0
          ? hasElevator
          : nullableBoolean(p.hasAccessibleElevator, p.has_accessible_elevator, p.has_elevator),
      accessibleRestroom:
        featuresList.length > 0 ? hasRestroom : nullableBoolean(p.hasAccessibleRestroom, p.has_accessible_restroom),
      tactilePaving: nullableBoolean(p.hasTactilePaving, p.has_tactile_paving),
    },
  };
}

async function fetchDiscoveryPage(
  lat: number,
  lng: number,
  radiusMeters: number,
  pageSize: number,
  cursor?: string,
  criteria?: DiscoveryCriteriaPayload,
  signal?: AbortSignal
): Promise<{ items: any[]; nextCursor?: string } | null> {
  const clampedRadius = Math.min(20000, Math.max(100, Math.round(radiusMeters)));
  const clampedPageSize = Math.min(50, Math.max(1, Math.round(pageSize)));
  const raw = await apiClient.post<any>(
    '/api/v1/locations/discover/search',
    {
      area: {
        latitude: lat,
        longitude: lng,
        radiusMeters: clampedRadius,
      },
      requiredFeatures: criteria?.requiredFeatures ?? [],
      preferredFeatures: criteria?.preferredFeatures ?? [],
      travelingAlone: Boolean(criteria?.travelingAlone),
      requestedFloor: criteria?.requestedFloor ?? null,
      pageSize: clampedPageSize,
      cursor: cursor ?? null,
      categories: criteria?.categories?.length ? criteria.categories : null,
    },
    { auth: 'none', signal }
  );
  const items = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : null;
  if (!items) return null;
  const nextCursor =
    typeof raw?.nextCursor === 'string' && raw.nextCursor.trim() ? raw.nextCursor : undefined;
  return { items, nextCursor };
}

async function fetchSearchPage(
  lat: number,
  lng: number,
  radiusMeters: number,
  limit: number,
  cursor?: string,
  signal?: AbortSignal
): Promise<{ items: any[]; nextCursor?: string } | null> {
  const clampedLimit = Math.min(20, Math.max(1, Math.round(limit)));
  const raw = await apiClient.get<any>('/api/v1/locations/search', {
    params: {
      lat,
      lng,
      radiusMeters,
      limit: clampedLimit,
      source: 'accessmap',
      ...(cursor ? { cursor } : {}),
    },
    auth: 'none',
    signal,
  });
  const items = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : null;
  if (!items) return null;
  const nextCursor =
    typeof raw?.nextCursor === 'string' && raw.nextCursor.trim() ? raw.nextCursor : undefined;
  return { items, nextCursor };
}

async function collectBBoxItems(
  bbox: BoundingBox,
  pageLimit: number,
  fetchPage: (
    lat: number,
    lng: number,
    radiusMeters: number,
    limit: number,
    cursor?: string,
    signal?: AbortSignal
  ) => Promise<{ items: any[]; nextCursor?: string } | null>,
  maxPages: number = 1,
  onPageItems?: (items: any[]) => void,
  signal?: AbortSignal
): Promise<any[] | null> {
  const centerLat = (bbox.north + bbox.south) / 2;
  const centerLng = (bbox.east + bbox.west) / 2;
  const latSpan = Math.abs(bbox.north - bbox.south);
  const lngSpan = Math.abs(bbox.east - bbox.west);
  const radiusMeters = Math.min(
    20000,
    Math.max(800, Math.round((Math.hypot(latSpan, lngSpan) * 111320) / 2))
  );
  const collected: any[] = [];
  let hasValidPage = false;
  let cursor: string | undefined;

  for (let page = 0; page < maxPages; page += 1) {
    if (signal?.aborted) break;
    let pageResult: { items: any[]; nextCursor?: string } | null;
    try {
      pageResult = await fetchPage(centerLat, centerLng, radiusMeters, pageLimit, cursor, signal);
    } catch (err) {
      if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) throw err;
      if (page === 0) throw err;
      break;
    }

    if (!pageResult) {
      break;
    }

    hasValidPage = true;
    collected.push(...pageResult.items);
    if (pageResult.items.length > 0) {
      onPageItems?.(pageResult.items);
    }

    if (!pageResult.nextCursor || pageResult.items.length < pageLimit) break;
    cursor = pageResult.nextCursor;
  }

  return hasValidPage ? collected : null;
}

async function fetchMapFeaturesBBox(
  bbox: BoundingBox,
  limit = 200,
  onItems?: (items: any[]) => void,
  signal?: AbortSignal
): Promise<any[] | null> {
  const raw = await apiClient.get<any>('/api/v1/map/features', {
    params: {
      minLng: bbox.west,
      minLat: bbox.south,
      maxLng: bbox.east,
      maxLat: bbox.north,
      zoom: 18,
      limit,
    },
    auth: 'none',
    signal,
  });
  const items = Array.isArray(raw?.items)
    ? raw.items.filter((item: any) => item?.subtype !== 'Cluster')
    : null;
  if (!items) return null;
  if (items.length > 0) {
    onItems?.(items);
  }
  return items;
}

export function mergePlaceMetadata(existing: PlaceDto | undefined, updated: PlaceDto): PlaceDto {
  if (!existing) return updated;
  return {
    ...existing,
    ...updated,
    category: updated.category && updated.category !== 'other' ? updated.category : existing.category,
    address: updated.address ?? existing.address,
    phone: updated.phone ?? existing.phone,
    website: updated.website ?? existing.website,
    opening_hours: updated.opening_hours ?? existing.opening_hours,
    accessibility_score:
      updated.published_feature_statuses != null
        ? updated.accessibility_score
        : existing.accessibility_score > 0
        ? existing.accessibility_score
        : updated.accessibility_score,
    access_level: updated.access_level !== undefined ? updated.access_level : existing.access_level,
    access_flags: updated.access_flags !== undefined ? updated.access_flags : existing.access_flags,
    accessibility_note: updated.accessibility_note ?? existing.accessibility_note,
    has_ramp: existing.has_ramp || updated.has_ramp,
    has_elevator: existing.has_elevator || updated.has_elevator,
    has_accessible_elevator: existing.has_accessible_elevator || updated.has_accessible_elevator,
    has_tactile_paving: existing.has_tactile_paving || updated.has_tactile_paving,
    has_accessible_restroom: existing.has_accessible_restroom || updated.has_accessible_restroom,
    has_accessible_parking: existing.has_accessible_parking || updated.has_accessible_parking,
    has_step_free: existing.has_step_free || updated.has_step_free,
    door_width_ok: updated.door_width_ok ?? existing.door_width_ok,
    matching_label: updated.matching_label ?? existing.matching_label,
    matching_degraded: updated.matching_degraded ?? existing.matching_degraded,
    matched_scope_ids: updated.matched_scope_ids ?? existing.matched_scope_ids,
    scope_matching_reasons: updated.scope_matching_reasons ?? existing.scope_matching_reasons,
    published_feature_statuses: updated.published_feature_statuses ?? existing.published_feature_statuses,
    last_verified_at: updated.last_verified_at ?? existing.last_verified_at,
    review_count: Math.max(existing.review_count ?? 0, updated.review_count ?? 0),
    report_count: Math.max(existing.report_count ?? 0, updated.report_count ?? 0),
  };
}

export async function fetchPlacesInBBox(
  bbox: BoundingBox,
  zoomLevel: number = 14,
  categories?: string[],
  discoveryCriteria?: DiscoveryCriteriaPayload,
  onBatch?: (places: PlaceDto[]) => void,
  options?: { signal?: AbortSignal; mapFeaturesBBox?: BoundingBox | null; skipMapFeatures?: boolean }
): Promise<PlaceDto[]> {
  const DISCOVERY_PAGE_LIMIT = 50;
  const SEARCH_PAGE_LIMIT = 50;
  const hasFilterCriteria = Boolean(
    (discoveryCriteria?.requiredFeatures?.length ?? 0) > 0 ||
      (discoveryCriteria?.preferredFeatures?.length ?? 0) > 0 ||
      (discoveryCriteria?.categories?.length ?? 0) > 0 ||
      discoveryCriteria?.travelingAlone ||
      discoveryCriteria?.requestedFloor != null
  );
  const includeUnratedSearch = !(
    discoveryCriteria?.requiredFeatures && discoveryCriteria.requiredFeatures.length > 0
  );

  const emitPageBatch = onBatch
    ? (rawItems: any[]) => {
        const batchMap = new Map<string, PlaceDto>();
        for (const rawItem of rawItems) {
          const mapped = mapPlaceDto(rawItem);
          if (mapped.id) {
            batchMap.set(mapped.id, mergePlaceMetadata(batchMap.get(mapped.id), mapped));
          }
        }
        if (batchMap.size > 0) {
          onBatch(Array.from(batchMap.values()));
        }
      }
    : undefined;

  const emitUnratedSearchBatch = onBatch
    ? (rawItems: any[]) => {
        const batchMap = new Map<string, PlaceDto>();
        for (const rawItem of rawItems) {
          if (rawItem?.hasAccessibilityData) continue;
          const mapped = mapPlaceDto(rawItem);
          if (mapped.id) {
            batchMap.set(mapped.id, mergePlaceMetadata(batchMap.get(mapped.id), mapped));
          }
        }
        if (batchMap.size > 0) {
          onBatch(Array.from(batchMap.values()));
        }
      }
    : undefined;

  let items: any[] | null = null;
  try {
    const requests: Array<Promise<any[] | null>> = [];
    if (hasFilterCriteria) {
      requests.push(
        collectBBoxItems(
          bbox,
          DISCOVERY_PAGE_LIMIT,
          (lat, lng, radiusMeters, limit, cursor, signal) =>
            fetchDiscoveryPage(lat, lng, radiusMeters, limit, cursor, discoveryCriteria, signal),
          1,
          emitPageBatch,
          options?.signal
        )
      );
    } else if (!options?.skipMapFeatures) {
      requests.push(
        fetchMapFeaturesBBox(
          options?.mapFeaturesBBox ?? bbox,
          200,
          emitPageBatch,
          options?.signal
        )
      );
    }
    if (includeUnratedSearch) {
      requests.push(
        collectBBoxItems(bbox, SEARCH_PAGE_LIMIT, fetchSearchPage, 2, emitUnratedSearchBatch, options?.signal)
      );
    }

    const settled = await Promise.allSettled(requests);
    const fulfilled = settled.filter(
      (res): res is PromiseFulfilledResult<any[] | null> => res.status === 'fulfilled'
    );
    if (fulfilled.length === 0) {
      const firstRejected = settled.find((res) => res.status === 'rejected') as
        | PromiseRejectedResult
        | undefined;
      throw firstRejected?.reason ?? new Error('ALL_REGION_SEARCHES_FAILED');
    }

    const collected: any[] = [];
    let hasValidArray = false;
    for (const res of fulfilled) {
      if (res.value) {
        hasValidArray = true;
        collected.push(...res.value);
      }
    }
    if (!hasValidArray) {
      throw new Error('NO_VALID_SEARCH_ITEMS');
    }
    items = collected;
  } catch (err) {
    if (
      options?.signal?.aborted ||
      (err instanceof Error && err.name === 'AbortError') ||
      (err instanceof ApiError && (err.status === 429 || err.status === 408 || err.status === 0))
    ) {
      throw err;
    }
    const legacyRaw = await apiClient.get<any[]>('/api/v1/places', {
      params: {
        minLng: bbox.west,
        minLat: bbox.south,
        maxLng: bbox.east,
        maxLat: bbox.north,
        zoomLevel,
        categories: categories?.join(','),
      },
      signal: options?.signal,
    });
    items = Array.isArray(legacyRaw) ? legacyRaw : null;
  }

  if (!items) return [];

  const deduped = new Map<string, PlaceDto>();
  for (const rawItem of items) {
    const mapped = mapPlaceDto(rawItem);
    if (!mapped.id) continue;
    if (
      rawItem?.hasAccessibilityData &&
      !Array.isArray(rawItem?.features) &&
      deduped.has(mapped.id)
    ) {
      continue;
    }
    deduped.set(mapped.id, mergePlaceMetadata(deduped.get(mapped.id), mapped));
  }
  return Array.from(deduped.values());
}

const LOCATION_DETAIL_CACHE_TTL_MS = 25_000;
const inFlightDetailRequests = new Map<string, Promise<any>>();
const locationDetailCache = new Map<string, { data: any; expiresAt: number }>();

export function invalidateLocationDetailCache(id?: string): void {
  if (!id) {
    locationDetailCache.clear();
    return;
  }
  locationDetailCache.delete(id);
}

export async function fetchPublicPlaceById(
  id: string,
  options?: { useCache?: boolean },
): Promise<PlaceDto | null> {
  try {
    const raw = await fetchRawLocationDetail(id, options);
    if (!raw || !(raw.locationId ?? raw.id)) throw new Error('Invalid location detail response');
    return mapPlaceDto(raw);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export function getCachedLocationDetail(id: string): any | null {
  const cached = locationDetailCache.get(id);
  if (!cached) return null;
  if (cached.expiresAt <= Date.now()) {
    locationDetailCache.delete(id);
    return null;
  }
  return cached.data;
}

export function fetchRawLocationDetail(
  id: string,
  options?: { useCache?: boolean },
): Promise<any> {
  if (options?.useCache) {
    const cached = getCachedLocationDetail(id);
    if (cached) return Promise.resolve(cached);
  }

  const existing = inFlightDetailRequests.get(id);
  if (existing) return existing;

  const pending = apiClient
    .get<any>(`/api/v1/locations/${encodeURIComponent(id)}`, { auth: 'none' })
    .then((data) => {
      if (data && (data.locationId ?? data.id)) {
        locationDetailCache.set(id, {
          data,
          expiresAt: Date.now() + LOCATION_DETAIL_CACHE_TTL_MS,
        });
      }
      return data;
    })
    .catch((err) => {
      if (err instanceof ApiError && err.status === 404) {
        locationDetailCache.delete(id);
      }
      throw err;
    })
    .finally(() => {
      if (inFlightDetailRequests.get(id) === pending) {
        inFlightDetailRequests.delete(id);
      }
    });

  inFlightDetailRequests.set(id, pending);
  return pending;
}

export async function fetchPlaceById(id: string): Promise<PlaceDto | null> {
  try {
    let p: any = null;
    try {
      p = await fetchRawLocationDetail(id, { useCache: true });
    } catch (err) {
      if (err instanceof ApiError && (err.status === 429 || err.status === 408 || err.status === 0)) {
        return null;
      }
      p = await apiClient.get<any>(`/api/v1/places/${encodeURIComponent(id)}`);
    }
    if (!p || !(p.locationId ?? p.id)) return null;
    return mapPlaceDto(p);
  } catch {
    return null;
  }
}

export async function fetchPlaceSurroundings(placeId: string): Promise<PlaceSurroundingsDto | null> {
  try {
    const raw = await apiClient.get<any>(
      `/api/v1/locations/${encodeURIComponent(placeId)}/surroundings`,
      { auth: 'none' }
    );
    if (!raw || typeof raw !== 'object') return null;
    return {
      locationId: String(raw.locationId ?? placeId),
      observations: Array.isArray(raw.observations) ? raw.observations : [],
    };
  } catch {
    return null;
  }
}

const geocodeCache = new Map<string, string>();
const geocodeInFlight = new Map<string, Promise<string | null>>();

const LEADING_PLUS_CODE_RE = /^[23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]{2,3},?\s*/i;
const EXACT_PLUS_CODE_RE = /^[23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]{2,3}$/i;

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<Response> {
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

function cleanDisplayName(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/,\s*\d{5,6}/g, '')
    .replace(/,\s*Việt Nam$/i, '')
    .trim();
}

function formatNativeGeocode(geo: Location.LocationGeocodedAddress): string | null {
  if (geo.formattedAddress) {
    const cleanedFormatted = cleanDisplayName(geo.formattedAddress.replace(LEADING_PLUS_CODE_RE, ''));
    if (cleanedFormatted.includes(',')) {
      return cleanedFormatted;
    }
  }

  const streetNumber = geo.streetNumber?.trim() ?? '';
  const street = geo.street?.trim() ?? '';
  const combinedStreet = [streetNumber, street].filter(Boolean).join(' ').trim();
  const safeName = geo.name?.trim() ?? '';
  const fallbackName = safeName && !EXACT_PLUS_CODE_RE.test(safeName) ? safeName : '';
  const streetPart = combinedStreet || fallbackName;

  const candidates = [streetPart, geo.district, geo.subregion, geo.city || geo.region];
  const parts: string[] = [];
  for (const candidate of candidates) {
    const trimmed = candidate?.trim();
    if (trimmed && !parts.some((existing) => existing.toLowerCase() === trimmed.toLowerCase())) {
      parts.push(trimmed);
    }
  }

  return parts.length > 0 ? parts.join(', ') : null;
}

function raceFirstNonEmpty(tasks: Array<Promise<string | null>>): Promise<string | null> {
  if (tasks.length === 0) return Promise.resolve(null);
  return new Promise((resolve) => {
    let settledCount = 0;
    let done = false;

    for (const task of tasks) {
      task
        .then((value) => {
          const trimmed = typeof value === 'string' ? value.trim() : '';
          if (!done && trimmed) {
            done = true;
            resolve(trimmed);
          }
        })
        .catch(() => {})
        .finally(() => {
          settledCount += 1;
          if (!done && settledCount === tasks.length) {
            done = true;
            resolve(null);
          }
        });
    }
  });
}

function formatNominatim(data: any): string {
  const addr = data?.address;
  const displayName = data?.display_name as string;
  if (!addr) return cleanDisplayName(displayName) || displayName;

  const num = addr.house_number ? `${addr.house_number} ` : '';
  const road = addr.road || addr.pedestrian || addr.footway || '';
  const streetPart = `${num}${road}`.trim();

  const locality = addr.residential || '';
  const ward = addr.suburb || addr.quarter || addr.neighbourhood || addr.ward || addr.hamlet || '';
  const district = addr.city_district || addr.district || addr.county || '';
  const city = addr.city || addr.town || addr.province || addr.state || '';

  const parts = [streetPart, locality, ward, district, city].filter(Boolean);
  if (parts.length >= 2) {
    return parts.join(', ');
  }
  return cleanDisplayName(displayName) || parts.join(', ');
}

export async function reverseGeocode(lat: number, lng: number): Promise<string | null> {
  const cacheKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  const cached = geocodeCache.get(cacheKey);
  if (cached) return cached;

  const existing = geocodeInFlight.get(cacheKey);
  if (existing) return existing;

  const pending = (async () => {
    const httpAbort = new AbortController();
    try {
      const tasks: Array<Promise<string | null>> = [];

      if (Platform?.OS === 'android' || Platform?.OS === 'ios') {
        tasks.push(
          Location.reverseGeocodeAsync({ latitude: lat, longitude: lng })
            .then((list) => (list?.[0] ? formatNativeGeocode(list[0]) : null))
            .catch(() => null)
        );
      }

      tasks.push(
        fetchWithTimeout(
          `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json&addressdetails=1`,
          {
            headers: {
              'User-Agent': 'AccessMapVN/1.0 (https://accessmap.vn)',
              'Accept-Language': 'vi,en;q=0.9',
            },
          },
          2500,
          httpAbort.signal
        )
          .then(async (res) => {
            if (!res.ok) return null;
            const data = await res.json();
            return formatNominatim(data) || null;
          })
          .catch(() => null)
      );

      tasks.push(
        fetchWithTimeout(
          `https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}`,
          { headers: { 'User-Agent': 'AccessMapVN/1.0' } },
          2500,
          httpAbort.signal
        )
          .then(async (res) => {
            if (!res.ok) return null;
            const data = await res.json();
            const p = data?.features?.[0]?.properties;
            if (!p) return null;
            const num = p.housenumber ? `${p.housenumber} ` : '';
            const street = p.street || p.name || '';
            const streetPart = `${num}${street}`.trim();
            const locality = p.locality || '';
            const district = p.district && p.district !== locality ? p.district : '';
            const city = p.city || p.state || '';
            const parts = [streetPart, locality, district, city].filter(Boolean);
            return parts.length >= 2 ? parts.join(', ') : null;
          })
          .catch(() => null)
      );

      const formatted = await raceFirstNonEmpty(tasks);
      if (formatted) {
        if (geocodeCache.size > 200) {
          const firstKey = geocodeCache.keys().next().value;
          if (firstKey) geocodeCache.delete(firstKey);
        }
        geocodeCache.set(cacheKey, formatted);
      }
      return formatted;
    } finally {
      httpAbort.abort();
      geocodeInFlight.delete(cacheKey);
    }
  })();

  geocodeInFlight.set(cacheKey, pending);
  return pending;
}

const forwardGeocodeCache = new Map<string, GeocodeResult[]>();

export async function forwardGeocode(
  query: string,
  options?: { lat?: number; lng?: number; limit?: number }
): Promise<GeocodeResult[]> {
  const trimmed = query.trim();
  if (!trimmed || trimmed.length < 2) return [];

  const limit = options?.limit ?? 5;
  const cacheKey = `${trimmed.toLowerCase()}_${limit}_${options?.lat?.toFixed(2) ?? ''}_${options?.lng?.toFixed(2) ?? ''}`;
  if (forwardGeocodeCache.has(cacheKey)) {
    return forwardGeocodeCache.get(cacheKey)!;
  }

  try {
    let url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(trimmed)}&format=json&countrycodes=vn&limit=${limit}&addressdetails=1`;
    if (options?.lat != null && options?.lng != null) {
      const d = 0.2;
      url += `&viewbox=${options.lng - d},${options.lat + d},${options.lng + d},${options.lat - d}`;
    }

    const res = await fetchWithTimeout(
      url,
      {
        headers: {
          'User-Agent': 'AccessMapVN/1.0 (https://accessmap.vn)',
          'Accept-Language': 'vi,en;q=0.9',
        },
      },
      2500
    );

    if (!res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data)) return [];

    const results: GeocodeResult[] = data.map((item: any) => ({
      id: String(item.place_id ?? `${item.lat},${item.lon}`),
      name: item.name || item.display_name?.split(',')[0] || trimmed,
      displayName: item.display_name || '',
      lat: parseFloat(item.lat),
      lng: parseFloat(item.lon),
      type: item.type || item.class,
    }));

    if (results.length === 0) {
      return [];
    }

    if (forwardGeocodeCache.size > 100) {
      const firstKey = forwardGeocodeCache.keys().next().value;
      if (firstKey) forwardGeocodeCache.delete(firstKey);
    }
    forwardGeocodeCache.set(cacheKey, results);

    return results;
  } catch {
    return [];
  }
}

export async function searchAccessMapPlaces(
  query: string,
  options?: { lat?: number; lng?: number; limit?: number }
): Promise<PlaceDto[]> {
  const trimmed = query.trim();
  if (!trimmed || trimmed.length < 2) return [];

  try {
    let items: any[] | null = null;
    try {
      const raw = await apiClient.get<any>('/api/v1/locations/search', {
        params: {
          q: trimmed,
          lat: options?.lat,
          lng: options?.lng,
          limit: options?.limit ?? 10,
          source: 'accessmap',
        },
        auth: 'none',
      });
      items = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : null;
    } catch {
      const legacyRaw = await apiClient.get<any[]>('/api/v1/places/search', {
        params: {
          q: trimmed,
          lat: options?.lat,
          lng: options?.lng,
          limit: options?.limit ?? 6,
        },
        auth: 'none',
      });
      items = Array.isArray(legacyRaw) ? legacyRaw : null;
    }

    if (!items) return [];

    return items.map((p) => mapPlaceDto(p)).filter((p) => Boolean(p.id));
  } catch {
    return [];
  }
}

export async function unifiedSearch(
  query: string,
  options?: { lat?: number; lng?: number; limit?: number }
): Promise<GeocodeResult[]> {
  const trimmed = query.trim();
  if (!trimmed || trimmed.length < 2) return [];

  const [accessMapResults, osmResults] = await Promise.all([
    searchAccessMapPlaces(trimmed, options),
    forwardGeocode(trimmed, options),
  ]);

  const accessMapFormatted: GeocodeResult[] = accessMapResults.map((p) => ({
    id: p.id,
    name: p.name,
    displayName: p.address || 'Địa điểm trong AccessMap',
    lat: p.lat,
    lng: p.lng,
    type: p.category,
    source: 'accessmap',
    placeDto: p,
  }));

  const osmFormatted: GeocodeResult[] = osmResults.map((item) => ({
    ...item,
    source: 'osm',
  }));

  return [...accessMapFormatted, ...osmFormatted];
}

export interface PlaceEvidenceDto {
  id: string;
  title: string;
  subtitle?: string;
  badge: string;
  imageUrl: string;
  mediaType?: 'photo' | 'video';
  videoUrl?: string | null;
  featureTags?: string[];
  createdAt?: string;
  contributorName?: string | null;
}

function formatApprovedFeatureTitle(featureType?: string): string {
  switch (featureType) {
    case 'EntranceDoor':
      return 'Cửa vào';
    case 'Ramp':
      return 'Ram dốc';
    case 'Elevator':
      return 'Thang máy';
    case 'AccessibleRestroom':
      return 'Nhà vệ sinh';
    default:
      return featureType || 'Tiện ích tiếp cận';
  }
}

export async function fetchPlaceEvidence(placeId: string): Promise<PlaceEvidenceDto[]> {
  let detailError: unknown = null;
  try {
    const detail = await fetchRawLocationDetail(placeId, { useCache: true });
    if (detail && Array.isArray(detail.features)) {
      const evidenceList: PlaceEvidenceDto[] = [];
      for (const feat of detail.features) {
        if (Array.isArray(feat.approvedMedia)) {
          for (const m of feat.approvedMedia) {
            const url = String(m.url ?? '');
            const isVideo =
              m.mediaType === 'video' ||
              String(m.contentType ?? '').startsWith('video/') ||
              isVideoUrl(url);
            evidenceList.push({
              id: String(m.mediaId ?? ''),
              title: formatApprovedFeatureTitle(feat.featureType),
              subtitle: feat.qcvnSummaryText ?? 'Đối chiếu QCVN 10:2024/BXD',
              badge: feat.currentStatus === 'Available' ? 'Đã xác minh' : 'Đang xử lý',
              imageUrl: url,
              mediaType: isVideo ? 'video' : 'photo',
              videoUrl: isVideo ? url : undefined,
              featureTags: [feat.featureType].filter(Boolean),
              createdAt: m.observedAt ?? feat.verifiedAt,
              contributorName: m.contributorName,
            });
          }
        }
      }
      if (Array.isArray(detail.generalApprovedMedia)) {
        for (const m of detail.generalApprovedMedia) {
          const url = String(m.url ?? '');
          const isVideo =
            m.mediaType === 'video' ||
            String(m.contentType ?? '').startsWith('video/') ||
            isVideoUrl(url);
          evidenceList.push({
            id: String(m.mediaId ?? ''),
            title: 'Minh chứng tiếp cận',
            subtitle: 'Ảnh thực địa đã kiểm duyệt',
            badge: 'Đã xác minh',
            imageUrl: url,
            mediaType: isVideo ? 'video' : 'photo',
            videoUrl: isVideo ? url : undefined,
            featureTags: [],
            createdAt: m.observedAt,
            contributorName: m.contributorName,
          });
        }
      }
      return evidenceList;
    }
  } catch (err) {
    if (err instanceof ApiError && (err.status === 429 || err.status === 408 || err.status === 0)) {
      throw err;
    }
    // Fallback to legacy endpoint when running against monorepo backend
    detailError = err;
  }

  try {
    const raw = await apiClient.get<PlaceEvidenceDto[]>(`/api/v1/locations/${encodeURIComponent(placeId)}/evidence`, {
      auth: 'none',
    });
    return Array.isArray(raw) ? raw : [];
  } catch (legacyErr) {
    throw detailError ?? legacyErr;
  }
}
