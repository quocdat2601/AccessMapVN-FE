export type PoiCategory =
  | 'mall'
  | 'supermarket'
  | 'restaurant'
  | 'cafe'
  | 'hotel'
  | 'hospital'
  | 'clinic'
  | 'pharmacy'
  | 'transit'
  | 'market'
  | 'park'
  | 'other'
  | (string & {});

export enum AccessScopeKind {
  BuildingGeneral = 1,
  Entrance = 2,
  Floor = 3,
  Unit = 4,
}

export type DiscoveryMatchingLabel =
  | 'IndependentAccess'
  | 'AssistedAccess'
  | 'Inaccessible'
  | 'InsufficientData'
  | null;

export interface PlaceAdvisoryDto {
  startsAt: string;
  endsAt: string;
  reason: string;
}

export interface ScopeMatchingReasonDto {
  scopeId: string;
  scopeLabel?: string | null;
  outcome: string;
  unmetFeatures?: string[];
}

export interface PlaceSurroundingsObservationDto {
  id?: string;
  category?: string;
  label?: string;
  summary?: string;
  observedAt?: string;
}

export interface PlaceSurroundingsDto {
  locationId: string;
  observations: PlaceSurroundingsObservationDto[];
}

export interface AccessScope {
  id: string;
  kind: AccessScopeKind;
  label: string;
  floorNumber?: number | null;
}

export interface PlaceDto {
  id: string;
  isLocalFallback?: boolean;
  name: string;
  category: PoiCategory;
  address?: string | null;
  phone?: string | null;
  website?: string | null;
  opening_hours?: string | null;
  brand?: string | null;
  operator?: string | null;
  lng: number;
  lat: number;
  published_feature_statuses?: Partial<
    Record<'Ramp' | 'EntranceDoor' | 'Elevator' | 'AccessibleRestroom', 'Available' | 'Limited' | 'NotAvailable' | 'Unknown'>
  >;
  has_ai_confidence?: boolean;
  feature_confidences?: Partial<Record<'Ramp' | 'EntranceDoor' | 'Elevator' | 'AccessibleRestroom', number>>;
  has_ramp?: boolean | null;
  has_elevator?: boolean | null;
  has_tactile_paving?: boolean | null;
  has_accessible_restroom?: boolean | null;
  door_width_ok?: boolean | null;
  accessibility_score: number;
  access_level?: 0 | 1 | 2 | 3;
  access_flags?: number;
  accessibility_note: string | null;
  floor_level?: number | null;
  building_id?: string | null;
  scope?: AccessScope | null;
  has_accessible_elevator?: boolean | null;
  has_accessible_parking?: boolean | null;
  has_step_free?: boolean | null;
  last_verified_at?: string | null;
  review_count?: number;
  report_count?: number;
  isAddressLoading?: boolean;
  matching_label?: DiscoveryMatchingLabel;
  matching_degraded?: boolean;
  matched_scope_ids?: string[];
  scope_matching_reasons?: ScopeMatchingReasonDto[];
  advisories?: PlaceAdvisoryDto[];
  legacy_feature_values?: {
    ramp: boolean | null;
    entranceDoor: boolean | null;
    elevator: boolean | null;
    accessibleRestroom: boolean | null;
    tactilePaving: boolean | null;
  };
}

export interface BoundingBox {
  north: number;
  south: number;
  east: number;
  west: number;
}

/**
 * Canonical AccessibilityFeatureType matching backend domain enum (B.2):
 * Ramp = 1, Elevator = 2, AccessibleRestroom = 3, EntranceDoor = 5.
 * Values 4, 6, 7 are unused per NEW Technical _ Design Specification.docx
 */
export enum AccessibilityFeatureType {
  Ramp = 1,
  Elevator = 2,
  AccessibleRestroom = 3,
  EntranceDoor = 5,
}

export const AccessibilityFeatureTypeMap: Record<AccessibilityFeatureType, string> = {
  [AccessibilityFeatureType.Ramp]: 'Ramp',
  [AccessibilityFeatureType.Elevator]: 'Elevator',
  [AccessibilityFeatureType.AccessibleRestroom]: 'AccessibleRestroom',
  [AccessibilityFeatureType.EntranceDoor]: 'EntranceDoor',
};

export const CanonicalFeatureNameToType: Record<string, AccessibilityFeatureType> = {
  Ramp: AccessibilityFeatureType.Ramp,
  Elevator: AccessibilityFeatureType.Elevator,
  AccessibleRestroom: AccessibilityFeatureType.AccessibleRestroom,
  EntranceDoor: AccessibilityFeatureType.EntranceDoor,
  ramp: AccessibilityFeatureType.Ramp,
  elevator: AccessibilityFeatureType.Elevator,
  accessibleRestroom: AccessibilityFeatureType.AccessibleRestroom,
  entranceDoor: AccessibilityFeatureType.EntranceDoor,
  door: AccessibilityFeatureType.EntranceDoor,
};

export interface MapRegion {
  latitude: number;
  longitude: number;
  zoom: number;
}

export interface GeocodeResult {
  id: string;
  name: string;
  displayName: string;
  lat: number;
  lng: number;
  type?: string;
  source?: 'accessmap' | 'osm';
  placeDto?: PlaceDto;
}
