import type { DiscoveryCriteriaPayload, DiscoveryFeatureCondition } from '@/entities/place/api/placesApi';
import { AccessibilityFeatureType, type PlaceDto } from '@/entities/place/model/types';

export type CriterionLevel = 'none' | 'preferred' | 'required';
export type AccessibilityPresetId =
  | 'none'
  | 'wheelchair'
  | 'limited_mobility'
  | 'elderly'
  | 'stroller'
  | 'custom';
export type CompanionMode = 'alone' | 'assisted';

export interface AccessibilityFilterState {
  // Legacy boolean fields kept for backwards compatibility
  wheelchair: boolean;
  elevator: boolean;
  restroom: boolean;
  tactilePaving: boolean;
  highVerified: boolean;
  // Advanced Figma filter model
  preset?: AccessibilityPresetId;
  stepFree?: CriterionLevel;
  wideEntrance?: CriterionLevel;
  ramp?: CriterionLevel;
  elevatorMode?: CriterionLevel;
  restroomMode?: CriterionLevel;
  parking?: CriterionLevel;
  tactile?: CriterionLevel;
  companion?: CompanionMode;
  targetFloor?: string;
}

export const DEFAULT_ACCESSIBILITY_FILTERS: AccessibilityFilterState = {
  wheelchair: false,
  elevator: false,
  restroom: false,
  tactilePaving: false,
  highVerified: false,
  preset: 'none',
  stepFree: 'none',
  wideEntrance: 'none',
  ramp: 'none',
  elevatorMode: 'none',
  restroomMode: 'none',
  parking: 'none',
  tactile: 'none',
  companion: 'alone',
  targetFloor: '',
};

export type CriterionKey =
  | 'stepFree'
  | 'wideEntrance'
  | 'ramp'
  | 'elevatorMode'
  | 'restroomMode'
  | 'parking'
  | 'tactile';

export const CRITERION_LABELS: Record<CriterionKey, string> = {
  stepFree: 'Lối đi không bậc',
  wideEntrance: 'Lối vào rộng (>= 90 cm)',
  ramp: 'Ram dốc',
  elevatorMode: 'Thang máy',
  restroomMode: 'Nhà vệ sinh tiếp cận',
  parking: 'Chỗ đỗ xe tiếp cận',
  tactile: 'Chỉ dẫn xúc giác',
};

/**
 * Mapping from filter criterion to canonical backend AccessibilityFeatureType:
 * Ramp = 1, Elevator = 2, AccessibleRestroom = 3, EntranceDoor = 5.
 */
export const CRITERION_CANONICAL_FEATURE_TYPE: Partial<Record<CriterionKey, AccessibilityFeatureType>> = {
  ramp: AccessibilityFeatureType.Ramp,
  elevatorMode: AccessibilityFeatureType.Elevator,
  restroomMode: AccessibilityFeatureType.AccessibleRestroom,
  wideEntrance: AccessibilityFeatureType.EntranceDoor,
};

export const PRESET_CONFIGS: Record<
  Exclude<AccessibilityPresetId, 'custom'>,
  {
    label: string;
    criteria: Record<CriterionKey, CriterionLevel>;
  }
> = {
  none: {
    label: 'Không dùng hồ sơ',
    criteria: {
      stepFree: 'none',
      wideEntrance: 'none',
      ramp: 'none',
      elevatorMode: 'none',
      restroomMode: 'none',
      parking: 'none',
      tactile: 'none',
    },
  },
  wheelchair: {
    label: 'Xe lăn',
    criteria: {
      stepFree: 'none',
      wideEntrance: 'required',
      ramp: 'required',
      elevatorMode: 'required',
      restroomMode: 'preferred',
      parking: 'none',
      tactile: 'none',
    },
  },
  limited_mobility: {
    label: 'Hạn chế vận động',
    criteria: {
      stepFree: 'none',
      wideEntrance: 'preferred',
      ramp: 'required',
      elevatorMode: 'preferred',
      restroomMode: 'preferred',
      parking: 'none',
      tactile: 'none',
    },
  },
  elderly: {
    label: 'Người cao tuổi',
    criteria: {
      stepFree: 'none',
      wideEntrance: 'none',
      ramp: 'preferred',
      elevatorMode: 'required',
      restroomMode: 'required',
      parking: 'none',
      tactile: 'none',
    },
  },
  stroller: {
    label: 'Xe đẩy em bé',
    criteria: {
      stepFree: 'none',
      wideEntrance: 'required',
      ramp: 'required',
      elevatorMode: 'preferred',
      restroomMode: 'preferred',
      parking: 'none',
      tactile: 'none',
    },
  },
};

export function syncLegacyFlags(state: AccessibilityFilterState): AccessibilityFilterState {
  const wideEntrance = state.wideEntrance ?? 'none';
  const ramp = state.ramp ?? 'none';
  const elevatorMode = state.elevatorMode ?? 'none';
  const restroomMode = state.restroomMode ?? 'none';

  return {
    ...state,
    wheelchair: ramp === 'required' || wideEntrance === 'required',
    elevator: elevatorMode === 'required',
    restroom: restroomMode === 'required',
    tactilePaving: false,
  };
}

export function normalizeAccessibilityFilters(
  raw?: Partial<AccessibilityFilterState> | null
): AccessibilityFilterState {
  if (!raw) return DEFAULT_ACCESSIBILITY_FILTERS;
  const merged: AccessibilityFilterState = {
    ...DEFAULT_ACCESSIBILITY_FILTERS,
    ...raw,
    stepFree: 'none',
    parking: 'none',
    tactile: 'none',
    tactilePaving: false,
    companion: 'alone',
    targetFloor: '',
  };

  // Migrate legacy boolean-only saved filters if canonical fields were not set
  if (
    merged.wideEntrance === 'none' &&
    merged.ramp === 'none' &&
    merged.elevatorMode === 'none' &&
    merged.restroomMode === 'none'
  ) {
    if (raw.wheelchair) {
      merged.ramp = 'required';
      merged.wideEntrance = 'preferred';
    }
    if (raw.elevator) merged.elevatorMode = 'required';
    if (raw.restroom) merged.restroomMode = 'required';
  }

  return syncLegacyFlags(merged);
}

export function getSelectedCriteriaList(
  filters: AccessibilityFilterState
): { key: CriterionKey; label: string; level: CriterionLevel }[] {
  const normalized = normalizeAccessibilityFilters(filters);
  const keys: CriterionKey[] = ['wideEntrance', 'ramp', 'elevatorMode', 'restroomMode'];
  const result: { key: CriterionKey; label: string; level: CriterionLevel }[] = [];
  for (const key of keys) {
    const level = normalized[key] ?? 'none';
    if (level !== 'none') {
      result.push({ key, label: CRITERION_LABELS[key], level });
    }
  }
  return result;
}

export function countActiveAccessibilityFilters(filters: AccessibilityFilterState): number {
  return getSelectedCriteriaList(filters).length;
}

function checkPlaceCriterion(place: PlaceDto, key: CriterionKey): boolean {
  switch (key) {
    case 'stepFree':
      return Boolean(place.has_step_free ?? (place.has_ramp || place.door_width_ok));
    case 'wideEntrance':
      return Boolean(place.door_width_ok);
    case 'ramp':
      return Boolean(place.has_ramp);
    case 'elevatorMode':
      return Boolean(place.has_elevator || place.has_accessible_elevator);
    case 'restroomMode':
      return Boolean(place.has_accessible_restroom);
    case 'parking':
      return Boolean(
        place.has_accessible_parking ??
          (place.accessibility_score >= 0.85 ||
            place.category === 'mall' ||
            place.category === 'supermarket' ||
            place.category === 'hospital' ||
            place.category === 'clinic')
      );
    case 'tactile':
      return Boolean(place.has_tactile_paving);
  }
}

const BACKEND_DISCOVERY_FEATURE_MAP: Partial<
  Record<keyof AccessibilityFilterState, DiscoveryFeatureCondition['featureType']>
> = {
  ramp: 'Ramp',
  wideEntrance: 'EntranceDoor',
  elevatorMode: 'Elevator',
  restroomMode: 'AccessibleRestroom',
};

/**
 * Converts client AccessibilityFilterState into the Backend WF-03 DiscoveryCriteriaPayload,
 * forwarding only the four feature types supported by POST /api/v1/locations/discover/search
 * without duplicate feature types across requiredFeatures and preferredFeatures.
 */
export function toBackendDiscoveryCriteria(
  filters: AccessibilityFilterState
): DiscoveryCriteriaPayload {
  const normalized = normalizeAccessibilityFilters(filters);
  const selected = getSelectedCriteriaList(normalized);
  const requiredSet = new Set<DiscoveryFeatureCondition['featureType']>();
  const preferredSet = new Set<DiscoveryFeatureCondition['featureType']>();

  for (const item of selected) {
    const backendType = BACKEND_DISCOVERY_FEATURE_MAP[item.key];
    if (!backendType) continue;
    if (item.level === 'required') {
      requiredSet.add(backendType);
      preferredSet.delete(backendType);
    } else if (item.level === 'preferred' && !requiredSet.has(backendType)) {
      preferredSet.add(backendType);
    }
  }

  return {
    requiredFeatures: Array.from(requiredSet).map((featureType) => ({
      featureType,
      desiredStatus: 'Available',
    })),
    preferredFeatures: Array.from(preferredSet).map((featureType) => ({
      featureType,
      desiredStatus: 'Available',
    })),
    travelingAlone: true,
    requestedFloor: null,
  };
}

export function filterAndSortPlacesByAccessibility(
  places: PlaceDto[],
  filters: AccessibilityFilterState
): PlaceDto[] {
  const normalized = normalizeAccessibilityFilters(filters);
  const selected = getSelectedCriteriaList(normalized);
  const requiredCriteria = selected.filter((c) => c.level === 'required');
  const preferredCriteria = selected.filter((c) => c.level === 'preferred');

  const filtered = places.filter((place) => {
    const hasBackendDecision =
      requiredCriteria.length > 0 &&
      place.matching_label != null &&
      !place.matching_degraded;

    if (hasBackendDecision) {
      if (place.matching_label !== 'IndependentAccess') {
        return false;
      }
    } else {
      for (const req of requiredCriteria) {
        if (!checkPlaceCriterion(place, req.key)) {
          return false;
        }
      }
    }

    if (normalized.highVerified && place.accessibility_score < 0.8) {
      return false;
    }

    return true;
  });

  if (preferredCriteria.length === 0) {
    return filtered;
  }

  return [...filtered].sort((a, b) => {
    const scoreA = preferredCriteria.reduce(
      (acc, pref) => acc + (checkPlaceCriterion(a, pref.key) ? 1 : 0),
      0
    );
    const scoreB = preferredCriteria.reduce(
      (acc, pref) => acc + (checkPlaceCriterion(b, pref.key) ? 1 : 0),
      0
    );
    if (scoreB !== scoreA) return scoreB - scoreA;
    return (b.accessibility_score ?? 0) - (a.accessibility_score ?? 0);
  });
}
