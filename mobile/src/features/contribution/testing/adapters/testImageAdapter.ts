import type { CapturedContributionMedia, GpsSnapshot } from '@/entities/contribution';
import type { GeoCoordinate } from '../mocks/mockPoiAnchor.ts';

export interface PickerImageInput {
  uri: string;
  width?: number;
  height?: number;
  fileName?: string;
  fileSize?: number;
  base64?: string;
  type?: 'photo' | 'video';
  durationSeconds?: number;
}

/**
 * Adapter pattern: Transforms an image/video selected from the local phone gallery into
 * a standardized `CapturedContributionMedia` object using the real device GPS (or null).
 */
export function adaptPickerImageToMediaResult(
  input: PickerImageInput,
  targetPoiId: string = 'saigon-centre',
  targetPoiName: string = 'Saigon Centre (Takashimaya)',
  _targetCoordinates?: GeoCoordinate | null,
  deviceGps?: GpsSnapshot | null
): CapturedContributionMedia {
  const now = Date.now();

  return {
    id: `gallery-${now}-${Math.random().toString(36).slice(2, 7)}`,
    type: input.type ?? 'photo',
    width: input.width ?? 1280,
    height: input.height ?? 720,
    durationSeconds: input.durationSeconds,
    uri: input.uri,
    base64: input.base64,
    capturedAt: now,
    locationId: targetPoiId,
    locationName: targetPoiName,
    gps: deviceGps ?? null,
  };
}
