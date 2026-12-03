import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '@/shared/ui/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CameraHeader } from '../components/camera/CameraHeader';
import { CameraStatusOverlay } from '../components/camera/CameraStatusOverlay';
import { CaptureControls } from '../components/camera/CaptureControls';
import { PermissionState } from '../components/camera/PermissionState';
import {
  type CapturedContributionMedia,
  type CaptureMode,
  type GpsSnapshot,
} from '@/entities/contribution';
import { reverseGeocode } from '@/entities/place';

import { styles } from './CameraContributionScreen.styles';
import { TagReviewScreen, type UserMeasurementsInput } from './TagReviewScreen';
import { FinalScorecardScreen } from './FinalScorecardScreen';
import type { ProposedUploadScope } from '../../api/mediaUploadService';
import {
  validateCapturedMedia,
  verifyWithAiOrFallback,
  type VerificationMatrixResult,
  type VerificationMatrixInput,
} from '../../lib/verificationEngine';
import { runAiPreScan, runAiVideoPreScan, type PreScanFeatureTag } from '../../api/aiPreScanService';
import { matchSelectedTagsWithCvDetections } from '../../model/tagReviewModel';
import { getPoiAnchorCoords } from '../../testing/mocks/mockPoiAnchor';
import { TestGalleryPickerButton } from '../../testing/components/TestGalleryPickerButton';
import { fetchPlaceById } from '@/entities/place';
import { setReportEvidence } from '@/features/reports/model/reportDraftStore';
import { LocationSelectionModal, type SelectedLocationData } from '../components/location/LocationSelectionModal';


type CameraType = 'back' | 'front';

let ExpoCamera: any = null;
try {
  ExpoCamera = require('expo-camera');
} catch {
  ExpoCamera = null;
}

function firstParam(value: string | string[] | undefined, fallback: string) {
  return Array.isArray(value) ? value[0] ?? fallback : value ?? fallback;
}

function createMediaId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function ActiveCameraContributionScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{
    locationId?: string | string[];
    locationName?: string | string[];
    latitude?: string | string[];
    longitude?: string | string[];
    flow?: string | string[];
    mode?: string | string[];
  }>();
  const locationId = firstParam(params.locationId, 'saigon-centre');
  const locationName = firstParam(params.locationName, 'Địa điểm mới gần bạn');
  const flow = firstParam(params.flow, 'contribute');
  const initialMode: CaptureMode = firstParam(params.mode, 'photo') === 'video' ? 'video' : 'photo';
  const paramLat = parseFloat(firstParam(params.latitude, ''));
  const paramLng = parseFloat(firstParam(params.longitude, ''));

  const [poiCoordsState, setPoiCoordsState] = useState<{ latitude: number; longitude: number } | null>(() => {
    if (!isNaN(paramLat) && !isNaN(paramLng)) {
      return { latitude: paramLat, longitude: paramLng };
    }
    return null;
  });

  useEffect(() => {
    if (!poiCoordsState && locationId) {
      void fetchPlaceById(locationId).then((place) => {
        if (place && !isNaN(place.lat) && !isNaN(place.lng) && place.lat !== 0 && place.lng !== 0) {
          setPoiCoordsState({ latitude: place.lat, longitude: place.lng });
        }
      });
    }
  }, [locationId, poiCoordsState]);

  const targetPoiCoords = poiCoordsState ?? getPoiAnchorCoords(locationId, locationName);

  const cameraRef = useRef<any>(null);
  const requestedInitialPermissions = useRef(false);
  const recordingStartedAt = useRef<number | null>(null);
  const lastBackPressAtRef = useRef(0);
  const mounted = useRef(true);

  // Target Location State (shared across Camera, TagReview, and FinalScorecard)
  const [targetLocationId, setTargetLocationId] = useState(locationId);
  const [targetLocationName, setTargetLocationName] = useState(locationName);
  const [targetAddress, setTargetAddress] = useState<string | null>(null);
  const [targetCoords, setTargetCoords] = useState<{ latitude: number; longitude: number } | null>(
    !isNaN(paramLat) && !isNaN(paramLng) ? { latitude: paramLat, longitude: paramLng } : null
  );
  const [showLocationModal, setShowLocationModal] = useState(false);

  const [cameraPermission, requestCameraPermission, getCameraPermission] = ExpoCamera.useCameraPermissions();
  const [locationPermission, requestLocationPermission, getLocationPermission] = Location.useForegroundPermissions();

  const [mode, setMode] = useState<CaptureMode>(initialMode);
  const [facing, setFacing] = useState<CameraType>('back');
  const [flashMode, setFlashMode] = useState<'off' | 'on'>('off');
  const [cameraReady, setCameraReady] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [gps, setGps] = useState<GpsSnapshot | null>(null);
  const [currentAddress, setCurrentAddress] = useState<string | null>(null);
  const [gpsState, setGpsState] = useState<'loading' | 'available' | 'denied' | 'unavailable'>('loading');
  const [capturedMedia, setCapturedMedia] = useState<CapturedContributionMedia | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  // Workflow 1 Multi-step Verification State
  const [workflowStep, setWorkflowStep] = useState<'camera' | 'tag_review' | 'final_scorecard'>('camera');
  const [preScanTags, setPreScanTags] = useState<PreScanFeatureTag[]>([]);
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [preScanQualityWarning, setPreScanQualityWarning] = useState<string | null>(null);
  const [isPreScanning, setIsPreScanning] = useState(false);
  const [videoPreviewUri, setVideoPreviewUri] = useState<string | null>(null);
  const [confirmedTagKeys, setConfirmedTagKeys] = useState<string[]>([]);
  const [userObservations, setUserObservations] = useState<Record<string, 'present' | 'absent'>>({});
  const [fieldNotes, setFieldNotes] = useState('');
  const [userMeasurements, setUserMeasurements] = useState<UserMeasurementsInput | null>(null);
  const [proposedScope, setProposedScope] = useState<ProposedUploadScope>({
    kind: 'BuildingGeneral',
    label: 'Whole place',
  });
  const [matrixResult, setMatrixResult] = useState<VerificationMatrixResult | null>(null);

  const locationSubscription = useRef<Location.LocationSubscription | null>(null);

  const startLocationWatching = useCallback(async () => {
    try {
      locationSubscription.current?.remove();
      locationSubscription.current = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.Highest,
          distanceInterval: 1,
          timeInterval: 2000,
          mayShowUserSettingsDialog: true,
        },
        (current) => {
          if (!mounted.current) return;
          setGps({
            latitude: current.coords.latitude,
            longitude: current.coords.longitude,
            accuracy: current.coords.accuracy,
            timestamp: current.timestamp,
          });
          setGpsState('available');
        }
      );
    } catch {
      // background watch fallback ignored
    }
  }, []);

  const loadCurrentLocation = useCallback(async () => {
    setGpsState('loading');
    try {
      if (Platform.OS === 'android') {
        try {
          await Location.enableNetworkProviderAsync();
        } catch {
          // ignore if already active or dismissed
        }
      }
      const current = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Highest,
        mayShowUserSettingsDialog: true,
      });
      if (!mounted.current) return;
      setGps({
        latitude: current.coords.latitude,
        longitude: current.coords.longitude,
        accuracy: current.coords.accuracy,
        timestamp: current.timestamp,
      });
      setGpsState('available');

      void (async () => {
        try {
          const [geo] = await Location.reverseGeocodeAsync({
            latitude: current.coords.latitude,
            longitude: current.coords.longitude,
          });
          if (geo && mounted.current) {
            const parts = [
              geo.street || geo.name,
              geo.subregion || geo.district,
              geo.city || geo.region,
            ].filter(Boolean);
            if (parts.length > 0) {
              const fullAddr = parts.join(', ');
              setCurrentAddress(fullAddr);
              setTargetAddress((prev) => prev || fullAddr);
              setTargetLocationName((prev) =>
                !prev || prev === 'Địa điểm mới gần bạn' || prev === 'S9.01' ? parts[0] || 'Vị trí hiện tại' : prev
              );
              return;
            }
          }
        } catch {
          // ignore native geocode error
        }
        try {
          const fallback = await reverseGeocode(current.coords.latitude, current.coords.longitude);
          if (fallback && mounted.current) {
            setCurrentAddress(fallback);
            setTargetAddress((prev) => prev || fallback);
            setTargetLocationName((prev) =>
              !prev || prev === 'Địa điểm mới gần bạn' || prev === 'S9.01' ? fallback.split(',')[0]?.trim() || 'Vị trí hiện tại' : prev
            );
          }
        } catch {
          // ignore fallback error
        }
      })();

      await startLocationWatching();
    } catch {
      if (!mounted.current) return;
      setGps(null);
      setGpsState('unavailable');
      setMessage('Không thể lấy vị trí hiện tại. Hãy kiểm tra GPS và thử lại.');
    }
  }, [startLocationWatching]);

  useEffect(() => {
    mounted.current = true;
    if (!requestedInitialPermissions.current) {
      requestedInitialPermissions.current = true;
      void (async () => {
        try {
          await requestCameraPermission();
          const permission = await requestLocationPermission();
          if (permission.granted) await loadCurrentLocation();
          else if (mounted.current) setGpsState('denied');
        } catch {
          if (mounted.current) setMessage('Không thể yêu cầu quyền thiết bị. Vui lòng thử lại.');
        }
      })();
    }
    return () => {
      mounted.current = false;
      locationSubscription.current?.remove();
      cameraRef.current?.stopRecording();
    };
  }, [loadCurrentLocation, requestCameraPermission, requestLocationPermission]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      void (async () => {
        const [cameraResult, locationResult] = await Promise.all([
          getCameraPermission(),
          getLocationPermission(),
        ]);
        if (locationResult.granted) {
          if (!gps) await loadCurrentLocation();
          else if (!locationSubscription.current) await startLocationWatching();
        }
        if (!cameraResult.granted) setCameraReady(false);
      })();
    });
    return () => subscription.remove();
  }, [getCameraPermission, getLocationPermission, gps, loadCurrentLocation, startLocationWatching]);

  useEffect(() => {
    if (!isRecording) return;
    let stopTriggered = false;
    const interval = setInterval(() => {
      if (recordingStartedAt.current == null) return;
      const elapsedSeconds = Math.floor((Date.now() - recordingStartedAt.current) / 1000);
      if (elapsedSeconds >= 10) {
        setRecordingSeconds(10);
        if (!stopTriggered) {
          stopTriggered = true;
          cameraRef.current?.stopRecording();
        }
        return;
      }
      setRecordingSeconds(elapsedSeconds);
    }, 250);
    return () => clearInterval(interval);
  }, [isRecording]);

  const handleBack = useCallback(() => {
    const now = Date.now();
    if (now - lastBackPressAtRef.current < 400) return;
    lastBackPressAtRef.current = now;
    if (isRecording) cameraRef.current?.stopRecording();
    try {
      if (router.canGoBack()) {
        router.back();
      } else {
        router.replace('/map');
      }
    } catch {
      router.replace('/map');
    }
  }, [isRecording, router]);

  const handleGpsPress = useCallback(async () => {
    setMessage(null);
    let permission = locationPermission;
    if (!permission?.granted) {
      if (permission && !permission.canAskAgain) {
        await Linking.openSettings();
        return;
      }
      permission = await requestLocationPermission();
    }
    if (permission.granted) await loadCurrentLocation();
    else setGpsState('denied');
  }, [loadCurrentLocation, locationPermission, requestLocationPermission]);

  const handleModeChange = useCallback((nextMode: CaptureMode) => {
    if (isRecording || nextMode === mode) return;
    setMessage(null);
    setCameraReady(false);
    setMode(nextMode);
  }, [isRecording, mode]);

  const handleSelectLocation = useCallback(
    (data: SelectedLocationData) => {
      setTargetLocationId(data.id);
      setTargetLocationName(data.name);
      setTargetAddress(data.address || null);
      setTargetCoords({ latitude: data.latitude, longitude: data.longitude });
      setGps({
        latitude: data.latitude,
        longitude: data.longitude,
        accuracy: 5.0,
        timestamp: Date.now(),
      });
      if (capturedMedia) {
        setCapturedMedia((prev) =>
          prev
            ? {
                ...prev,
                locationId: data.id,
                locationName: data.name,
                gps: {
                  latitude: data.latitude,
                  longitude: data.longitude,
                  accuracy: 5.0,
                  timestamp: Date.now(),
                },
              }
            : null
        );
      }
    },
    [capturedMedia]
  );

  const startPreScanForMedia = useCallback((media: CapturedContributionMedia) => {
    const validation = validateCapturedMedia({
      type: media.type,
      width: media.width,
      height: media.height,
      durationSeconds: media.durationSeconds,
    });
    if (!validation.valid) {
      setMessage(validation.message);
      return;
    }

    if (flow === 'report') {
      setMessage(null);
      setReportEvidence({
        uri: media.uri,
        base64: media.base64,
        mediaType: media.type === 'video' ? 'video' : 'photo',
        durationSeconds: media.durationSeconds,
        featureTags: [],
        aiSummary:
          media.type === 'video'
            ? 'Video bằng chứng quay từ camera'
            : 'Ảnh bằng chứng chụp từ camera',
        isUploading: false,
      });
      handleBack();
      return;
    }

    setMessage(null);
    setCapturedMedia(media);
    setWorkflowStep('tag_review');
    setIsPreScanning(true);
    setPreScanTags([]);
    setAiSummary(null);
    setPreScanQualityWarning(null);
    setVideoPreviewUri(null);

    const request = media.type === 'video' ? runAiVideoPreScan(media.uri) : runAiPreScan(media.uri);
    void request.then((result) => {
      if (!mounted.current) return;
      if (media.type === 'photo' && result.mediaWidth && result.mediaHeight) {
        const decodedCheck = validateCapturedMedia({
          type: 'photo',
          width: result.mediaWidth,
          height: result.mediaHeight,
        });
        if (!decodedCheck.valid) {
          setIsPreScanning(false);
          setCapturedMedia(null);
          setWorkflowStep('camera');
          setMessage(decodedCheck.message);
          return;
        }
      }
      setPreScanTags(result.features);
      setAiSummary(result.summary);
      setPreScanQualityWarning(result.qualityWarning ?? null);
      setVideoPreviewUri(result.previewFrameUri ?? null);
      setIsPreScanning(false);
    });
  }, [flow, handleBack]);

  const capturePhoto = useCallback(async () => {
    if (!cameraRef.current || !cameraReady || isCapturing) return;
    setIsCapturing(true);
    setMessage(null);
    try {
      const photo = await cameraRef.current.takePictureAsync({ quality: 0.9, skipProcessing: false, base64: true });
      if (!mounted.current) return;
      const media: CapturedContributionMedia = {
        id: createMediaId(),
        type: 'photo',
        uri: photo.uri,
        width: photo.width,
        height: photo.height,
        base64: photo.base64,
        capturedAt: Date.now(),
        locationId: targetLocationId,
        locationName: targetLocationName,
        gps: targetCoords ? { latitude: targetCoords.latitude, longitude: targetCoords.longitude, accuracy: 5.0, timestamp: Date.now() } : gps,
      };
      startPreScanForMedia(media);
    } catch {
      setMessage('Không thể chụp ảnh. Hãy giữ thiết bị ổn định và thử lại.');
    } finally {
      if (mounted.current) setIsCapturing(false);
    }
  }, [cameraReady, gps, isCapturing, startPreScanForMedia, targetCoords, targetLocationId, targetLocationName]);

  const startVideoRecording = useCallback(async () => {
    if (!cameraRef.current || !cameraReady || isCapturing) return;
    setMessage(null);
    setIsRecording(true);
    setRecordingSeconds(0);
    recordingStartedAt.current = Date.now();

    try {
      const recordOptions = Platform.OS === 'ios' ? { maxDuration: 10, codec: 'avc1' as const } : { maxDuration: 10 };
      const result = await cameraRef.current.recordAsync(recordOptions);
      const elapsedMs = recordingStartedAt.current == null ? 0 : Date.now() - recordingStartedAt.current;
      const durationSeconds = Math.min(10, Math.floor(elapsedMs / 1000));

      if (durationSeconds < 5) {
        if (mounted.current) {
          setMessage('Video quá ngắn (dưới 5 giây). Vui lòng quay từ 5–10 giây để ghi rõ lối đi.');
        }
        return;
      }

      if (result?.uri && mounted.current) {
        startPreScanForMedia({
          id: createMediaId(),
          type: 'video',
          uri: result.uri,
          durationSeconds,
          capturedAt: Date.now(),
          locationId: targetLocationId,
          locationName: targetLocationName,
          gps: targetCoords ? { latitude: targetCoords.latitude, longitude: targetCoords.longitude, accuracy: 5.0, timestamp: Date.now() } : gps,
        });
      }
    } catch (error) {
      console.warn('[startVideoRecording] failed:', error);
      if (mounted.current) setMessage('Không thể hoàn tất video. Vui lòng thử quay lại.');
    } finally {
      recordingStartedAt.current = null;
      if (mounted.current) {
        setIsRecording(false);
        setRecordingSeconds(0);
      }
    }
  }, [cameraReady, gps, isCapturing, startPreScanForMedia, targetCoords, targetLocationId, targetLocationName]);

  const handleCapture = useCallback(() => {
    if (isRecording) {
      cameraRef.current?.stopRecording();
      return;
    }
    if (mode === 'photo') void capturePhoto();
    else void startVideoRecording();
  }, [capturePhoto, isRecording, mode, startVideoRecording]);

  const handleRetake = useCallback(() => {
    setCapturedMedia(null);
    setCameraReady(false);
    setMessage(null);
    setPreScanQualityWarning(null);
    setWorkflowStep('camera');
    setMatrixResult(null);
    setUserObservations({});
    setProposedScope({ kind: 'BuildingGeneral', label: 'Whole place' });
    setVideoPreviewUri(null);
  }, []);

  const handleProceedToVerification = useCallback(
    async (
      selectedKeys: string[],
      notes: string,
      measurements?: UserMeasurementsInput,
      confirmedObservations?: Record<string, 'present' | 'absent'>,
      scope?: ProposedUploadScope
    ) => {
      if (!capturedMedia) return;
      setConfirmedTagKeys(selectedKeys);
      setFieldNotes(notes);
      setUserMeasurements(measurements ?? null);
      if (scope) {
        setProposedScope(scope);
      }
      if (confirmedObservations) {
        setUserObservations(confirmedObservations);
      }

      const detectedPreScan = preScanTags.filter((t) => t.detected && t.confidence > 0);
      const detectedMap = new Map(detectedPreScan.map((t) => [t.key, t.confidence]));
      const { matchedCount, cvConfidence } = matchSelectedTagsWithCvDetections(
        selectedKeys,
        detectedMap
      );

      const verifiedTagCount = matchedCount;
      const unverifiedTagCount = Math.max(0, selectedKeys.length - matchedCount);

      const contributorCoords = capturedMedia.gps
        ? {
            latitude: capturedMedia.gps.latitude,
            longitude: capturedMedia.gps.longitude,
            accuracy: capturedMedia.gps.accuracy,
          }
        : null;

      const poiCoords =
        targetCoords ?? targetPoiCoords ?? getPoiAnchorCoords(targetLocationId, targetLocationName, contributorCoords);

      const evalInput: VerificationMatrixInput = {
        cvConfidence,
        textDescription: notes,
        contributorCoords,
        poiCoords,
        selectedTags: selectedKeys,
        verifiedTagCount,
        unverifiedTagCount,
      };

      const result = await verifyWithAiOrFallback(capturedMedia.uri, evalInput);
      if (!mounted.current) return;
      setMatrixResult(result);
      setWorkflowStep('final_scorecard');
    },
    [capturedMedia, paramLat, paramLng, preScanTags, targetCoords, targetLocationId, targetLocationName, targetPoiCoords]

  );

  // Workflow 1: Final Scorecard Screen
  if (workflowStep === 'final_scorecard' && capturedMedia && matrixResult) {
    return (
      <>
        <FinalScorecardScreen
          media={capturedMedia}
          matrixResult={matrixResult}
          selectedTagKeys={confirmedTagKeys}
          confirmedObservations={userObservations}
          notes={fieldNotes}
          userMeasurements={userMeasurements}
          proposedScope={proposedScope}
          qualityWarning={preScanQualityWarning}
          locationName={targetLocationName}
          locationAddress={targetAddress}
          onChangeLocation={() => setShowLocationModal(true)}
          onRetakeOrReset={handleRetake}
          onEditTags={() => setWorkflowStep('tag_review')}
          flow={flow}
          onFinish={handleBack}
        />
        <LocationSelectionModal
          visible={showLocationModal}
          currentLocationName={targetLocationName}
          currentLatitude={targetCoords?.latitude ?? gps?.latitude ?? null}
          currentLongitude={targetCoords?.longitude ?? gps?.longitude ?? null}
          currentAddress={targetAddress ?? currentAddress}
          onSelectLocation={handleSelectLocation}
          onClose={() => setShowLocationModal(false)}
        />
      </>
    );
  }

  // Workflow 1: Step 2.5 Human-in-the-Loop Review Screen
  if (workflowStep === 'tag_review' && capturedMedia) {
    return (
      <>
        <TagReviewScreen
          media={capturedMedia}
          previewFrameUri={videoPreviewUri}
          availableTags={preScanTags}
          aiSummary={aiSummary}
          qualityWarning={preScanQualityWarning}
          isPreScanning={isPreScanning}
          locationName={targetLocationName}
          locationAddress={targetAddress}
          initialObservations={userObservations as any}
          initialScope={proposedScope}
          onChangeLocation={() => setShowLocationModal(true)}
          onProceedToVerification={handleProceedToVerification}
          onRetake={handleRetake}
          onBack={handleRetake}
        />
        <LocationSelectionModal
          visible={showLocationModal}
          currentLocationName={targetLocationName}
          currentLatitude={targetCoords?.latitude ?? gps?.latitude ?? null}
          currentLongitude={targetCoords?.longitude ?? gps?.longitude ?? null}
          currentAddress={targetAddress ?? currentAddress}
          onSelectLocation={handleSelectLocation}
          onClose={() => setShowLocationModal(false)}
        />
      </>
    );
  }

  if (!cameraPermission) {
    return (
      <View style={styles.loading}>
        <StatusBar style="light" />
        <ActivityIndicator size="large" color="#8ee9dc" />
        <Text style={styles.loadingText}>Đang chuẩn bị camera…</Text>
      </View>
    );
  }

  if (!cameraPermission.granted) {
    return (
      <>
        <StatusBar style="light" />
        <PermissionState
          locationName={targetLocationName}
          title="Cần quyền truy cập camera"
          message="AccessMapVN chỉ dùng camera trong ứng dụng để ghi nhận bằng chứng tiếp cận. Không có ảnh nào được tải lên ở bước này."
          canAskAgain={cameraPermission.canAskAgain}
          onBack={handleBack}
          onRetry={() => void requestCameraPermission()}
          onOpenSettings={() => void Linking.openSettings()}
        />
      </>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar style="light" />
      <ExpoCamera.CameraView
        ref={cameraRef}
        style={StyleSheet.absoluteFill}
        facing={facing}
        mode={mode === 'photo' ? 'picture' : 'video'}
        flash="off"
        enableTorch={flashMode === 'on' && facing === 'back'}
        mute={true}
        videoQuality="720p"
        onCameraReady={() => setCameraReady(true)}
        onMountError={(error: any) => setMessage(`Không thể mở camera: ${error?.message ?? error}`)}
      />
      <View style={styles.previewScrim} pointerEvents="none" />
      <View style={[styles.hud, { paddingTop: insets.top + 8, paddingBottom: insets.bottom }]} pointerEvents="box-none">
        <CameraHeader
          locationName={targetLocationName}
          onBack={handleBack}
          disabled={isCapturing}
          gpsAccuracy={gps?.accuracy ?? null}
          gpsState={gpsState}
          onGpsPress={() => void handleGpsPress()}
          onLocationPress={() => setShowLocationModal(true)}
          flashMode={flashMode}
          onToggleFlash={() => setFlashMode((prev) => (prev === 'off' ? 'on' : 'off'))}
        />
        <CameraStatusOverlay
          currentAddress={currentAddress}
          gps={gps}
        />
        <View style={styles.flexSpace} />
        {message ? (
          <Pressable
            style={styles.message}
            onPress={() => {
              if (message.includes('Mở cài đặt')) void Linking.openSettings();
              else setMessage(null);
            }}
            accessibilityRole="button"
          >
            <MaterialCommunityIcons name="alert-circle-outline" size={18} color="#f5ce4a" />
            <Text style={styles.messageText}>{message}</Text>
          </Pressable>
        ) : null}
        <CaptureControls
          mode={mode}
          isRecording={isRecording}
          recordingSeconds={recordingSeconds}
          disabled={!cameraReady || isCapturing}
          onModeChange={(nextMode) => void handleModeChange(nextMode)}
          onCapture={handleCapture}
          onFlip={() => {
            setCameraReady(false);
            setFacing((current: CameraType) => {
              const next = current === 'back' ? 'front' : 'back';
              if (next === 'front') setFlashMode('off');
              return next;
            });
          }}
          leftAction={
            __DEV__ ? (
              <TestGalleryPickerButton
                locationId={targetLocationId}
                locationName={targetLocationName}
                targetCoordinates={targetCoords ?? targetPoiCoords}
                mode={mode}
                disabled={isRecording || isCapturing}
                onMediaPicked={(media) => {
                  startPreScanForMedia(media);
                }}
              />
            ) : null
          }
        />

      </View>
      <LocationSelectionModal
        visible={showLocationModal}
        currentLocationName={targetLocationName}
        currentLatitude={targetCoords?.latitude ?? gps?.latitude ?? null}
        currentLongitude={targetCoords?.longitude ?? gps?.longitude ?? null}
        currentAddress={targetAddress ?? currentAddress}
        onSelectLocation={handleSelectLocation}
        onClose={() => setShowLocationModal(false)}
      />
    </View>
  );
}

function CameraFallbackScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.container, styles.fallbackContainer, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}>
      <StatusBar style="light" />
      <MaterialCommunityIcons name="camera-off" size={64} color="#64748b" />
      <Text style={styles.fallbackTitle}>Cần cập nhật Development Build</Text>
      <Text style={styles.fallbackDesc}>
        Tính năng camera yêu cầu module native 'expo-camera'. Bản build trên thiết bị của bạn hiện tại chưa có module này. Hãy kết nối USB/ADB và chạy lệnh:
      </Text>
      <View style={styles.codeBox}>
        <Text style={styles.codeText}>npx expo run:android</Text>
      </View>
      <Pressable
        style={styles.backBtn}
        onPress={() => {
          try {
            if (router.canGoBack()) {
              router.back();
            } else {
              router.replace('/map');
            }
          } catch {
            router.replace('/map');
          }
        }}
      >
        <Text style={styles.backBtnText}>Quay lại Bản đồ</Text>
      </Pressable>
    </View>
  );
}

export function CameraContributionScreen() {
  if (!ExpoCamera) {
    return <CameraFallbackScreen />;
  }
  return <ActiveCameraContributionScreen />;
}

export default CameraContributionScreen;
