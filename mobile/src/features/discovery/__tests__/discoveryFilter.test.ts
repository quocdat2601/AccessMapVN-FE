import assert from 'node:assert';
import {
  approxDistanceMeters,
  fallbackGeocodeFromMocks,
  fallbackReverseGeocodeFromMocks,
} from '@/entities/place/lib/geocodeFallback.ts';
import { MOCK_S901_PLACES } from '@/entities/place/model/mockS901Places.ts';
import type { PlaceDto } from '@/entities/place/model/types.ts';
import {
  DEFAULT_ACCESSIBILITY_FILTERS,
  PRESET_CONFIGS,
  countActiveAccessibilityFilters,
  filterAndSortPlacesByAccessibility,
  normalizeAccessibilityFilters,
  toBackendDiscoveryCriteria,
} from '../model/accessibilityFilter.ts';
import {
  RECENT_PLACES_MAX_ITEMS,
  RECENT_PLACES_TTL_MS,
  pruneRecentPlaces,
  type RecentPlaceItem,
} from '../model/recentPlacesHelpers.ts';

function makePlace(overrides: Partial<PlaceDto>): PlaceDto {
  return {
    id: 'place-default',
    name: 'Test Place',
    category: 'cafe',
    lng: 106.7,
    lat: 10.78,
    accessibility_score: 0.7,
    accessibility_note: null,
    has_ramp: false,
    door_width_ok: false,
    has_elevator: false,
    has_accessible_elevator: false,
    has_accessible_restroom: false,
    has_accessible_parking: false,
    has_step_free: false,
    has_tactile_paving: false,
    floor_level: 1,
    ...overrides,
  };
}

export function runDiscoveryFilterTests() {
  console.log('🧪 [TEST SUITE 4] discoveryFilter.test.ts');

  // Test Case 1: Legacy boolean filter normalization migrates to canonical QCVN criteria and clears unsupported fields
  {
    const normalized = normalizeAccessibilityFilters({
      wheelchair: true,
      restroom: true,
      parking: 'required',
      targetFloor: '3',
    });
    assert.strictEqual(normalized.ramp, 'required');
    assert.strictEqual(normalized.wideEntrance, 'preferred');
    assert.strictEqual(normalized.restroomMode, 'required');
    assert.strictEqual(normalized.stepFree, 'none');
    assert.strictEqual(normalized.parking, 'none');
    assert.strictEqual(normalized.targetFloor, '');
    assert.strictEqual(normalized.wheelchair, true);
    assert.strictEqual(normalized.restroom, true);
    console.log('  ✅ Test Case 1: normalizeAccessibilityFilters legacy migration (PASSED)');
  }

  // Test Case 2: Active filter count reflects the 4 canonical criteria and ignores legacy targetFloor
  {
    const presetFilters = normalizeAccessibilityFilters({
      ...DEFAULT_ACCESSIBILITY_FILTERS,
      preset: 'wheelchair',
      ...PRESET_CONFIGS.wheelchair.criteria,
      targetFloor: '3',
    });
    assert.strictEqual(countActiveAccessibilityFilters(presetFilters), 4);
    assert.strictEqual(countActiveAccessibilityFilters(DEFAULT_ACCESSIBILITY_FILTERS), 0);
    console.log('  ✅ Test Case 2: PRESET_CONFIGS & countActiveAccessibilityFilters (PASSED)');
  }

  // Test Case 3: Filter & sort applies wheelchair canonical requirements and preferred ranking
  {
    const idealAllPreferred = makePlace({
      id: 'p-best',
      door_width_ok: true,
      has_ramp: true,
      has_elevator: true,
      has_accessible_restroom: true,
      accessibility_score: 0.7,
      floor_level: 1,
    });
    const requiredOnly = makePlace({
      id: 'p-ok',
      door_width_ok: true,
      has_ramp: true,
      has_elevator: true,
      has_accessible_restroom: false,
      accessibility_score: 0.95,
      floor_level: 3,
    });
    const missingElevator = makePlace({
      id: 'p-no-elevator',
      door_width_ok: true,
      has_ramp: true,
      has_elevator: false,
      floor_level: 2,
    });
    const missingDoor = makePlace({
      id: 'p-no-door',
      door_width_ok: false,
      has_ramp: true,
      has_elevator: true,
    });

    const filtered = filterAndSortPlacesByAccessibility(
      [requiredOnly, missingDoor, missingElevator, idealAllPreferred],
      {
        ...DEFAULT_ACCESSIBILITY_FILTERS,
        preset: 'wheelchair',
        ...PRESET_CONFIGS.wheelchair.criteria,
      }
    );

    assert.deepStrictEqual(
      filtered.map((p) => p.id),
      ['p-best', 'p-ok']
    );
    console.log('  ✅ Test Case 3: filterAndSortPlacesByAccessibility filtering & sorting (PASSED)');
  }

  // Test Case 4: Reverse & forward geocode offline fallbacks resolve nearest mock / query matches
  {
    assert.strictEqual(approxDistanceMeters(10.77, 106.7, 10.77, 106.7), 0);

    const sampleMock = MOCK_S901_PLACES[0];
    assert.ok(sampleMock, 'Expected MOCK_S901_PLACES seed data');

    const nearbyReverse = fallbackReverseGeocodeFromMocks(
      sampleMock.lat + 0.00001,
      sampleMock.lng
    );
    assert.ok(nearbyReverse && nearbyReverse.includes(sampleMock.name));

    const farReverse = fallbackReverseGeocodeFromMocks(21.0285, 105.8542);
    assert.strictEqual(farReverse, '21.0285, 105.8542');

    const queryKeyword = sampleMock.name.slice(0, Math.min(6, sampleMock.name.length));
    const forwardMatches = fallbackGeocodeFromMocks(queryKeyword, 2);
    assert.ok(forwardMatches.length >= 1 && forwardMatches.length <= 2);
    assert.strictEqual(forwardMatches[0].source, 'accessmap');
    assert.deepStrictEqual(fallbackGeocodeFromMocks('a', 5), []);
    console.log('  ✅ Test Case 4: Offline geocode fallback helpers (PASSED)');
  }

  // Test Case 5: toBackendDiscoveryCriteria maps supported features without duplicates
  {
    const criteria = toBackendDiscoveryCriteria({
      ...DEFAULT_ACCESSIBILITY_FILTERS,
      preset: 'wheelchair',
      ...PRESET_CONFIGS.wheelchair.criteria,
      companion: 'assisted',
      targetFloor: '3',
    });
    assert.deepStrictEqual(
      criteria.requiredFeatures.map((f) => f.featureType).sort(),
      ['Elevator', 'EntranceDoor', 'Ramp']
    );
    assert.deepStrictEqual(
      criteria.preferredFeatures.map((f) => f.featureType).sort(),
      ['AccessibleRestroom']
    );
    assert.strictEqual(criteria.travelingAlone, true);
    assert.strictEqual(criteria.requestedFloor, null);

    const emptyCriteria = toBackendDiscoveryCriteria(DEFAULT_ACCESSIBILITY_FILTERS);
    assert.deepStrictEqual(emptyCriteria.requiredFeatures, []);
    assert.deepStrictEqual(emptyCriteria.preferredFeatures, []);
    assert.strictEqual(emptyCriteria.requestedFloor, null);
    assert.strictEqual(emptyCriteria.travelingAlone, true);
    console.log('  ✅ Test Case 5: toBackendDiscoveryCriteria payload mapping (PASSED)');
  }

  // Test Case 6: Backend matching_label drives filtering unless degraded or null
  {
    const filters = {
      ...DEFAULT_ACCESSIBILITY_FILTERS,
      ramp: 'required' as const,
      stepFree: 'none' as const,
      wideEntrance: 'none' as const,
      elevatorMode: 'none' as const,
      restroomMode: 'none' as const,
    };
    const backendApproved = makePlace({
      id: 'p-backend-ok',
      has_ramp: false,
      matching_label: 'IndependentAccess',
      matching_degraded: false,
    });
    const backendRejected = makePlace({
      id: 'p-backend-no',
      has_ramp: true,
      matching_label: 'Inaccessible',
      matching_degraded: false,
    });
    const degradedFallback = makePlace({
      id: 'p-degraded-ok',
      has_ramp: true,
      matching_label: 'InsufficientData',
      matching_degraded: true,
    });

    const filtered = filterAndSortPlacesByAccessibility(
      [backendRejected, degradedFallback, backendApproved],
      filters
    );
    assert.deepStrictEqual(
      filtered.map((p) => p.id).sort(),
      ['p-backend-ok', 'p-degraded-ok']
    );
    console.log('  ✅ Test Case 6: Backend matching_label & degraded fallback (PASSED)');
  }

  // Test Case 7: pruneRecentPlaces enforces 30-day TTL, deduplication, and 20-item cap
  {
    const now = 1_700_000_000_000;
    const expiredItem: RecentPlaceItem = {
      id: 'expired-1',
      name: 'Expired',
      category: 'cafe',
      lat: 10.7,
      lng: 106.7,
      viewedAt: now - RECENT_PLACES_TTL_MS - 1000,
    };
    const duplicateOlder: RecentPlaceItem = {
      id: 'place-1',
      name: 'Old Name',
      category: 'cafe',
      lat: 10.7,
      lng: 106.7,
      viewedAt: now - 5000,
    };
    const duplicateNewer: RecentPlaceItem = {
      id: 'place-1',
      name: 'New Name',
      category: 'cafe',
      lat: 10.7,
      lng: 106.7,
      viewedAt: now - 1000,
    };
    const manyValid: RecentPlaceItem[] = Array.from({ length: 25 }, (_, i) => ({
      id: `bulk-${i}`,
      name: `Bulk ${i}`,
      category: 'restaurant',
      lat: 10.7,
      lng: 106.7,
      viewedAt: now - 10_000 - i * 100,
    }));

    const pruned = pruneRecentPlaces([expiredItem, duplicateOlder, ...manyValid, duplicateNewer], now);
    assert.strictEqual(pruned.length, RECENT_PLACES_MAX_ITEMS);
    assert.strictEqual(pruned[0].id, 'place-1');
    assert.strictEqual(pruned[0].name, 'New Name');
    assert.ok(!pruned.some((x) => x.id === 'expired-1'));
    console.log('  ✅ Test Case 7: pruneRecentPlaces TTL, dedupe, and 20-item cap (PASSED)');
  }
}
