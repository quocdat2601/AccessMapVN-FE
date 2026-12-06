import assert from 'node:assert';
import { adaptPickerImageToMediaResult, type PickerImageInput } from '../testing/adapters/testImageAdapter.ts';
import {
  calculateHaversineDistanceMeters,
  mapContributionError,
  validateCapturedMedia,
} from '../lib/verificationEngine.ts';

export function runTestImageAdapterTests() {
  console.log('🧪 [TEST SUITE 2] testImageAdapter.test.ts');

  // Test Case 1: Chuyển đổi định dạng ảnh picker sang MediaCaptureResult
  {
    const pickerInput: PickerImageInput = {
      uri: 'file:///data/user/0/host.exp.exponent/cache/ExperienceData/test-gallery-image.jpg',
      width: 1920,
      height: 1080,
      fileName: 'test-gallery-image.jpg',
    };

    const media = adaptPickerImageToMediaResult(pickerInput, 'saigon-centre', 'Saigon Centre (Takashimaya)');

    assert.ok(media.id, 'Media must have unique id');
    assert.strictEqual(media.type, 'photo');
    assert.strictEqual(media.uri, pickerInput.uri);
    assert.strictEqual(media.width, 1920);
    assert.strictEqual(media.height, 1080);
    assert.strictEqual(media.locationId, 'saigon-centre');
    assert.strictEqual(media.locationName, 'Saigon Centre (Takashimaya)');
    assert.ok(media.capturedAt > 0);
    console.log('  ✅ Test Case 1: Convert picker asset to MediaCaptureResult (PASSED)');
  }

  // Test Case 2: Không tự giả lập 0m khi không có GPS thiết bị (deviceGps = null)
  {
    const pickerInput: PickerImageInput = {
      uri: 'file:///cache/sample-ramp.png',
    };

    const targetPoiId = 'saigon-centre';
    const media = adaptPickerImageToMediaResult(pickerInput, targetPoiId, 'Saigon Centre');

    assert.strictEqual(media.gps, null, 'Gallery media without device GPS must remain null instead of faking 0m');
    console.log('  ✅ Test Case 2: Gallery media without device GPS stays null (PASSED)');
  }

  // Test Case 3: Giữ nguyên GPS thật của thiết bị khi đứng xa targetCoordinates (không ép về 0m)
  {
    const pickerInput: PickerImageInput = {
      uri: 'file:///cache/sample-door.png',
    };
    const customCoords = { latitude: 10.845412, longitude: 106.837311 };
    const farDeviceGps = { latitude: 10.776889, longitude: 106.700806, accuracy: 10, timestamp: Date.now() };
    const media = adaptPickerImageToMediaResult(
      pickerInput,
      'custom-osm-12345',
      'Tòa nhà S9.01',
      customCoords,
      farDeviceGps
    );

    if (!media.gps) throw new Error('Device GPS must be preserved');
    assert.strictEqual(media.gps.latitude, farDeviceGps.latitude);
    assert.strictEqual(media.gps.longitude, farDeviceGps.longitude);

    const deviation = calculateHaversineDistanceMeters(
      { latitude: media.gps.latitude, longitude: media.gps.longitude },
      customCoords
    );
    assert.ok(deviation > 1000, `Expected real distance > 1000m, got ${deviation}m`);
    console.log('  ✅ Test Case 3: Preserve real device GPS without faking 0m (PASSED)');
  }

  // Test Case 4: Validate photo/video dimensions, size, and duration thresholds
  {
    const lowRes = validateCapturedMedia({ type: 'photo', width: 600, height: 750 });
    assert.strictEqual(lowRes.valid, false);
    if (!lowRes.valid) {
      assert.strictEqual(lowRes.code, 'INVALID_PHOTO_RESOLUTION');
      assert.ok(lowRes.message.includes('600×750'));
    }

    assert.deepStrictEqual(validateCapturedMedia({ type: 'photo', width: 1280, height: 720 }), { valid: true });
    assert.deepStrictEqual(validateCapturedMedia({ type: 'photo', width: 720, height: 1280 }), { valid: true });
    assert.deepStrictEqual(validateCapturedMedia({ type: 'photo', width: 1440, height: 1920 }), { valid: true });

    const oversized = validateCapturedMedia({
      type: 'photo',
      width: 1920,
      height: 1080,
      fileSize: 11 * 1024 * 1024,
    });
    assert.strictEqual(oversized.valid, false);
    if (!oversized.valid) assert.strictEqual(oversized.code, 'MEDIA_TOO_LARGE');

    const shortVideo = validateCapturedMedia({
      type: 'video',
      width: 1280,
      height: 720,
      durationSeconds: 3,
    });
    assert.strictEqual(shortVideo.valid, false);
    if (!shortVideo.valid) assert.strictEqual(shortVideo.code, 'INVALID_VIDEO_DURATION');
    console.log('  ✅ Test Case 4: Early media resolution, size, and duration validation (PASSED)');
  }

  // Test Case 5: Map Backend validation/conflict error codes to Vietnamese UX messages
  {
    const invalidResErr = mapContributionError({
      status: 422,
      code: 'INVALID_PHOTO_RESOLUTION',
      message: 'INVALID_PHOTO_RESOLUTION',
    });
    assert.strictEqual(invalidResErr.code, 'INVALID_PHOTO_RESOLUTION');
    assert.strictEqual(invalidResErr.needsRetake, true);
    assert.strictEqual(invalidResErr.isConflict, false);
    assert.ok(invalidResErr.message.includes('1280×720'));

    const conflictErr = mapContributionError({ status: 409, message: 'Duplicate' });
    assert.strictEqual(conflictErr.isConflict, true);
    assert.strictEqual(conflictErr.needsRetake, false);

    const largeErr = mapContributionError({ status: 413, data: { code: 'MEDIA_TOO_LARGE' } });
    assert.strictEqual(largeErr.code, 'MEDIA_TOO_LARGE');
    assert.strictEqual(largeErr.needsRetake, true);
    console.log('  ✅ Test Case 5: Map Backend contribution errors to Vietnamese messages (PASSED)');
  }
}

if (process.argv[1]?.endsWith('testImageAdapter.test.ts')) {
  runTestImageAdapterTests();
}
