import assert from 'node:assert/strict';
import { toContributionMapTarget } from '../src/entities/contribution/model/mapTarget.ts';
import { getValidMapCoordinates } from '../src/entities/place/lib/mapCoordinates.ts';

export function runContributionMapTests() {
  const place = {
    locationId: 'location-id',
    locationName: 'Địa điểm',
  };
  const target = toContributionMapTarget(place);
  assert.equal(target?.id, place.locationId);
  assert.equal(target?.name, place.locationName);
  assert.equal(target?.lat, undefined);
  assert.equal(target?.lng, undefined);
  assert.equal(toContributionMapTarget({ ...place, locationId: ' ' }), null);
  assert.equal(toContributionMapTarget({ ...place, locationName: '' })?.name, 'Địa điểm đóng góp');
  assert.deepEqual(getValidMapCoordinates(10.8, 106.7), { latitude: 10.8, longitude: 106.7 });
  assert.equal(getValidMapCoordinates(null, 106.7), null);
  assert.equal(getValidMapCoordinates(10.8, 181), null);
  assert.equal(getValidMapCoordinates(10.8, Number.NaN), null);
  console.log('  Contribution map target fixtures passed.');
}
