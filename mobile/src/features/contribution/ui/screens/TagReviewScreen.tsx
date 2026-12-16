import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar as RNStatusBar,
  StyleSheet,
  View,
} from 'react-native';
import { Text, TextInput } from '@/shared/ui/AppText';
import { Image } from 'expo-image';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAccessibility } from '@/features/accessibility';
import { useAuth } from '@/features/auth';
import { ZoomablePhotoView } from '@/shared/ui/ZoomablePhotoView';
import type { CapturedContributionMedia } from '@/entities/contribution';
import type { PreScanFeatureTag } from '../../api/aiPreScanService';
import type { ProposedUploadScope } from '../../api/mediaUploadService';
import { FeatureTagSelector } from '../components/review/FeatureTagSelector';
import {
  initializeObservationsFromKeys,
  observationMapToConfirmedKeys,
  observationMapToConfirmedObservations,
  type ObservationMap,
  type ObservationState,
  setObservationState,
  updateFieldNotes,
} from '../../model/tagReviewModel';

export interface UserMeasurementsInput {
  doorClearWidthCm?: number;
  rampHeightCm?: number;
  rampLengthCm?: number;
}

interface TagReviewScreenProps {
  media: CapturedContributionMedia;
  mediaList?: CapturedContributionMedia[];
  previewFrameUri?: string | null;
  previewFramesById?: Record<string, string>;
  availableTags: PreScanFeatureTag[];
  aiSummary: string | null;
  qualityWarning?: string | null;
  qualityWarningsById?: Record<string, string>;
  isPreScanning: boolean;
  locationName?: string;
  locationAddress?: string | null;
  initialObservations?: ObservationMap;
  initialScope?: ProposedUploadScope;
  onChangeLocation?: () => void;
  onRemoveMedia?: (mediaId: string) => void;
  onAddMoreMedia?: () => void;
  onProceedToVerification: (
    confirmedTagKeys: string[],
    notes: string,
    measurements?: UserMeasurementsInput,
    confirmedObservations?: Record<string, 'present' | 'absent'>,
    scope?: ProposedUploadScope
  ) => void;
  onRetake: () => void;
  onBack: () => void;
}

const AI_TO_QCVN_MAP: Record<string, string[]> = {
  exterior_ramp_present: ['exterior_ramp_present'],
  steps_present: ['steps_present'],
  elevator_present: ['elevator_accessible'],
  accessible_restroom_sign: ['restroom_accessible_stall'],
  tactile_paving_present: ['tactile_paving_guiding'],
  door_detected: ['door_width_ok'],
  door_width_compliant: ['door_width_ok'],
};

function mapDetectedToQcvn(tags: PreScanFeatureTag[]): string[] {
  const result: string[] = [];
  for (const t of tags) {
    if (t.detected) {
      const mapped = AI_TO_QCVN_MAP[t.key];
      if (mapped) {
        result.push(...mapped);
      }
    }
  }
  return result;
}

export function TagReviewScreen({
  media,
  mediaList,
  previewFrameUri,
  previewFramesById,
  availableTags,
  aiSummary,
  qualityWarning,
  qualityWarningsById,
  isPreScanning,
  locationName,
  locationAddress,
  initialObservations,
  initialScope,
  onChangeLocation,
  onRemoveMedia,
  onAddMoreMedia,
  onProceedToVerification,
  onRetake,
  onBack,
}: TagReviewScreenProps) {
  const effectiveMediaList = React.useMemo(
    () => (mediaList && mediaList.length > 0 ? mediaList : [media]),
    [media, mediaList]
  );
  const [activeMediaId, setActiveMediaId] = useState<string>(media.id);

  React.useEffect(() => {
    if (!effectiveMediaList.some((m) => m.id === activeMediaId)) {
      setActiveMediaId(effectiveMediaList[0]?.id ?? media.id);
    }
  }, [activeMediaId, effectiveMediaList, media.id]);

  const activeMediaIndex = Math.max(
    0,
    effectiveMediaList.findIndex((m) => m.id === activeMediaId)
  );
  const activeMedia = effectiveMediaList[activeMediaIndex] ?? media;
  const activeQualityWarning =
    qualityWarningsById?.[activeMedia.id] ?? qualityWarning ?? null;
  const insets = useSafeAreaInsets();
  const { settings } = useAccessibility();
  const { userProfile } = useAuth();
  const [previewRotation, setPreviewRotation] = useState(0);
  const [previewTargetScale, setPreviewTargetScale] = useState<number | undefined>(undefined);
  const [previewScaleNonce, setPreviewScaleNonce] = useState(0);
  const safeTop = Math.max(
    insets.top,
    Platform.OS === 'android' ? (RNStatusBar.currentHeight ?? 28) : 0,
    16
  );
  const safeBottom = Math.max(insets.bottom, 16);
  const scrollViewRef = useRef<ScrollView>(null);
  const scrollToBottomOnFocus = () => {
    setTimeout(() => {
      scrollViewRef.current?.scrollToEnd({ animated: true });
    }, 180);
  };
  // Khởi tạo: nếu có draft thì khôi phục draft; nếu không thì tự động chọn Có cho các tag AI phát hiện được
  const [observations, setObservations] = useState<ObservationMap>(() => {
    if (initialObservations && Object.keys(initialObservations).length > 0) {
      return { ...initialObservations };
    }
    const detectedKeys = mapDetectedToQcvn(availableTags);
    return initializeObservationsFromKeys(detectedKeys);
  });
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showFullPreview, setShowFullPreview] = useState(false);
  const activeVideoPreview =
    previewFramesById?.[activeMedia.id] ??
    (activeMedia.id === media.id ? previewFrameUri ?? null : null);
  const previewImageUri =
    activeMedia.type === 'video' ? activeVideoPreview : activeMedia.uri;

  // Tự động chọn Có cho các tag AI phát hiện được khi scan hoàn tất
  React.useEffect(() => {
    if (!isPreScanning && availableTags.length > 0) {
      const detectedKeys = mapDetectedToQcvn(availableTags);
      if (detectedKeys.length > 0) {
        setObservations((prev) => {
          let updated = { ...prev };
          let changed = false;
          for (const k of detectedKeys) {
            if (updated[k] !== 'absent' && updated[k] !== 'present') {
              updated = setObservationState(updated, k, 'present');
              changed = true;
            }
          }
          return changed ? updated : prev;
        });
      }
    }
  }, [availableTags, isPreScanning]);

  // Derived list of confirmed present keys for scoring, rules, and legacy publication
  const selectedKeys = React.useMemo(
    () => observationMapToConfirmedKeys(observations),
    [observations]
  );

  // Explicit tri-state observations (both present and absent, unknown excluded)
  const confirmedObservations = React.useMemo(
    () => observationMapToConfirmedObservations(observations),
    [observations]
  );

  // Optional technical measurement states (collapsed by default to keep review concise)
  const [showMeasurements, setShowMeasurements] = useState(false);
  const [showScopeSelector, setShowScopeSelector] = useState(false);
  const [doorClearWidthStr, setDoorClearWidthStr] = useState('');
  const [rampHeightStr, setRampHeightStr] = useState('');
  const [rampLengthStr, setRampLengthStr] = useState('');
  const [scopeKind, setScopeKind] = useState<'BuildingGeneral' | 'Entrance' | 'Floor' | 'Unit'>(
    initialScope?.kind ?? 'BuildingGeneral'
  );
  const [floorNumberStr, setFloorNumberStr] = useState(
    initialScope?.floorNumber != null ? String(initialScope.floorNumber) : '1'
  );
  const [scopeLabelStr, setScopeLabelStr] = useState(
    initialScope?.label === 'Whole place' ? 'Toàn địa điểm' : (initialScope?.label ?? '')
  );

  const resolvedScope = React.useMemo<ProposedUploadScope>(() => {
    if (scopeKind === 'BuildingGeneral') {
      return { kind: 'BuildingGeneral', label: scopeLabelStr.trim() || 'Toàn địa điểm' };
    }
    if (scopeKind === 'Entrance') {
      return { kind: 'Entrance', label: scopeLabelStr.trim() || 'Lối vào chính' };
    }
    if (scopeKind === 'Floor') {
      const parsed = parseInt(floorNumberStr, 10);
      const floorNum = Number.isFinite(parsed) ? parsed : 1;
      return {
        kind: 'Floor',
        label: scopeLabelStr.trim() || `Tầng ${floorNum}`,
        floorNumber: floorNum,
      };
    }
    return { kind: 'Unit', label: scopeLabelStr.trim() || 'Khu vực / Phòng' };
  }, [scopeKind, floorNumberStr, scopeLabelStr]);

  // AI suggestions are purely informational badges; they do not overwrite user observations.
  const handleObservationChange = (key: string, state: ObservationState) => {
    setObservations((prev) => setObservationState(prev, key, state));
  };

  const hasRampSelected = selectedKeys.some((k) => k.toLowerCase().includes('ramp'));
  const hasDoorSelected = selectedKeys.some(
    (k) =>
      k.toLowerCase().includes('door') ||
      k.toLowerCase().includes('entrance') ||
      k.toLowerCase().includes('step_free')
  );

  const parsedRampH = parseFloat(rampHeightStr.replace(',', '.'));
  const parsedRampL = parseFloat(rampLengthStr.replace(',', '.'));
  const calculatedSlopePercent =
    !isNaN(parsedRampH) && !isNaN(parsedRampL) && parsedRampL > 0 && parsedRampH >= 0
      ? Math.round((parsedRampH / parsedRampL) * 1000) / 10
      : null;

  const parsedDoorW = parseFloat(doorClearWidthStr.replace(',', '.'));
  const validDoorWidthCm = !isNaN(parsedDoorW) && parsedDoorW > 0 ? parsedDoorW : null;

  const handleProceed = () => {
    if (isSubmitting) return;
    setIsSubmitting(true);

    const measurements: UserMeasurementsInput = {};
    if (validDoorWidthCm) {
      measurements.doorClearWidthCm = validDoorWidthCm;
    }
    if (calculatedSlopePercent !== null && parsedRampH >= 0 && parsedRampL > 0) {
      measurements.rampHeightCm = parsedRampH;
      measurements.rampLengthCm = parsedRampL;
    }

    setTimeout(() => {
      onProceedToVerification(
        selectedKeys,
        updateFieldNotes('', notes),
        Object.keys(measurements).length > 0 ? measurements : undefined,
        confirmedObservations,
        resolvedScope
      );
    }, 600);
  };

  return (
    <View style={[styles.container, { paddingTop: safeTop }]}>
      <StatusBar style="dark" />

      {/* Navigation Header */}
      <View style={styles.header}>
        <Pressable
          style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel="Quay lại"
          hitSlop={6}
        >
          <MaterialCommunityIcons name="arrow-left" size={22} color="#0f172a" />
        </Pressable>
        <View style={styles.headerCenter}>
          <Text style={styles.headerStep}>BƯỚC 2 / 3</Text>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Xác nhận đặc điểm tiếp cận
          </Text>
        </View>
        <Pressable
          style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}
          onPress={onRetake}
          accessibilityRole="button"
          accessibilityLabel="Chụp lại"
          hitSlop={6}
        >
          <MaterialCommunityIcons name="camera-retake-outline" size={20} color="#475569" />
        </Pressable>
      </View>

      <KeyboardAvoidingView
        behavior="padding"
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 12}
        style={{ flex: 1 }}
      >
        <ScrollView
          ref={scrollViewRef}
          style={styles.scroll}
          contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 110 }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Media Preview Card (unified photo & video keyframe preview) */}
          <View style={styles.mediaCard}>
            {!previewImageUri ? (
              <View style={styles.videoPreviewPlaceholder}>
                <MaterialCommunityIcons name="video-check-outline" size={38} color="#004e58" />
                <Text style={styles.videoPreviewTitle}>
                  Video bằng chứng ({activeMedia.durationSeconds ?? 5}s)
                </Text>
                <Text style={styles.videoPreviewSubtitle}>
                  {isPreScanning
                    ? 'Đang trích xuất & phân tích khung hình…'
                    : 'AI đã quét khung hình đại diện'}
                </Text>
              </View>
            ) : (
              <Pressable
                style={({ pressed }) => [styles.mediaPressable, pressed && styles.mediaPressed]}
                onPress={() => setShowFullPreview(true)}
                accessibilityRole="button"
                accessibilityLabel={
                  activeMedia.type === 'video'
                    ? 'Xem toàn màn hình khung hình video'
                    : 'Xem toàn màn hình ảnh chụp'
                }
              >
                <Image
                  source={{ uri: previewImageUri }}
                  style={styles.mediaImage}
                  contentFit="cover"
                />
              </Pressable>
            )}
            <View style={styles.mediaTypePill} pointerEvents="none">
              <MaterialCommunityIcons
                name={activeMedia.type === 'video' ? 'video-outline' : 'camera-outline'}
                size={12}
                color="#ffffff"
              />
              <Text style={styles.mediaTypePillText}>
                {activeMedia.type === 'video'
                  ? `Video · ${activeMedia.durationSeconds ?? 5}s`
                  : 'Ảnh chụp'}
                {effectiveMediaList.length > 1
                  ? ` · ${activeMediaIndex + 1}/${effectiveMediaList.length}`
                  : ''}
              </Text>
            </View>
            {previewImageUri ? (
              <View style={styles.expandHintPill} pointerEvents="none">
                <MaterialCommunityIcons name="fullscreen" size={13} color="#ffffff" />
                <Text style={styles.expandHintPillText}>Phóng to</Text>
              </View>
            ) : null}
            <View style={styles.mediaOverlay} pointerEvents="box-none">
              <Pressable
                style={({ pressed }) => [styles.locationPill, pressed && { opacity: 0.8 }]}
                onPress={onChangeLocation}
                accessibilityRole="button"
                accessibilityLabel="Chạm để đổi địa điểm đóng góp"
              >
                <MaterialCommunityIcons name="map-marker-radius" size={13} color="#004e58" />
                <Text style={styles.locationPillText} numberOfLines={1}>
                  {locationName || activeMedia.locationName}
                </Text>
                {onChangeLocation ? (
                  <MaterialCommunityIcons name="pencil-outline" size={12} color="#004e58" />
                ) : null}
              </Pressable>
              {activeMedia.gps ? (
                <View style={styles.gpsPill}>
                  <MaterialCommunityIcons name="crosshairs-gps" size={12} color="#b45309" />
                  <Text style={styles.gpsPillText}>
                    GPS ±{Math.round(activeMedia.gps.accuracy ?? 5)}m
                  </Text>
                </View>
              ) : null}
            </View>
          </View>

          {(effectiveMediaList.length > 1 || onAddMoreMedia) ? (
            <View style={styles.multiMediaStrip}>
              {effectiveMediaList.map((item, idx) => {
                const isSelected = item.id === activeMedia.id;
                const thumbUri =
                  item.type === 'video' ? (previewFramesById?.[item.id] ?? null) : item.uri;
                const hasWarn = Boolean(qualityWarningsById?.[item.id]);
                return (
                  <View key={item.id} style={styles.multiMediaThumbOuter}>
                    <Pressable
                      style={[
                        styles.multiMediaThumbBtn,
                        isSelected && styles.multiMediaThumbBtnActive,
                      ]}
                      onPress={() => setActiveMediaId(item.id)}
                      accessibilityRole="button"
                      accessibilityLabel={`Xem tệp ${idx + 1} trên ${effectiveMediaList.length}`}
                    >
                      {thumbUri ? (
                        <Image
                          source={{ uri: thumbUri }}
                          style={styles.multiMediaThumbImg}
                          contentFit="cover"
                        />
                      ) : (
                        <View style={styles.multiMediaVideoFallback}>
                          <MaterialCommunityIcons name="video-outline" size={20} color="#004e58" />
                        </View>
                      )}
                      <View style={styles.multiMediaIndexBadge}>
                        <Text style={styles.multiMediaIndexText}>{idx + 1}</Text>
                      </View>
                      {item.type === 'video' ? (
                        <View style={styles.multiMediaTypeBadge}>
                          <MaterialCommunityIcons name="play" size={10} color="#ffffff" />
                        </View>
                      ) : null}
                      {hasWarn ? (
                        <View style={styles.multiMediaWarnDot} />
                      ) : null}
                    </Pressable>
                    {effectiveMediaList.length > 1 && onRemoveMedia ? (
                      <Pressable
                        style={styles.multiMediaRemoveBtn}
                        onPress={() => onRemoveMedia(item.id)}
                        hitSlop={6}
                        accessibilityRole="button"
                        accessibilityLabel={`Xóa tệp ${idx + 1}`}
                      >
                        <MaterialCommunityIcons name="close" size={11} color="#ffffff" />
                      </Pressable>
                    ) : null}
                  </View>
                );
              })}
              {effectiveMediaList.length < 3 && onAddMoreMedia ? (
                <Pressable
                  style={({ pressed }) => [
                    styles.multiMediaAddBtn,
                    pressed && styles.pressed,
                  ]}
                  onPress={onAddMoreMedia}
                  accessibilityRole="button"
                  accessibilityLabel="Thêm ảnh hoặc video minh chứng"
                >
                  <MaterialCommunityIcons name="plus" size={18} color="#004e58" />
                  <Text style={styles.multiMediaAddText}>
                    Thêm ({effectiveMediaList.length}/3)
                  </Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {!isPreScanning && activeQualityWarning ? (
            <View style={styles.qualityWarningBanner}>
              <View style={styles.qualityWarningHeader}>
                <MaterialCommunityIcons name="alert-circle-outline" size={18} color="#b45309" />
                <Text style={styles.qualityWarningTitle}>Cảnh báo chất lượng ảnh (Pre-scan)</Text>
              </View>
              <Text style={styles.qualityWarningBody}>{activeQualityWarning}</Text>
              <Pressable
                style={({ pressed }) => [styles.qualityRetakeBtn, pressed && styles.pressed]}
                onPress={onRetake}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Chụp lại ảnh rõ nét hơn"
              >
                <MaterialCommunityIcons name="camera-retake-outline" size={16} color="#92400e" />
                <Text style={styles.qualityRetakeText}>Chụp lại ảnh</Text>
              </Pressable>
            </View>
          ) : null}

          {/* AI Suggestions Summary */}
          <View style={styles.aiBanner}>
            <View style={styles.aiBannerHeader}>
              <View style={styles.aiIconBadge}>
                <MaterialCommunityIcons name="creation" size={15} color="#004e58" />
              </View>
              <Text style={styles.aiBannerTitle}>
                {effectiveMediaList.length > 1
                  ? `Nhận diện nhanh từ ${effectiveMediaList.length} tệp minh chứng`
                  : activeMedia.type === 'video'
                    ? 'Nhận diện nhanh từ video'
                    : 'Nhận diện nhanh từ ảnh'}
              </Text>
              {isPreScanning ? (
                <ActivityIndicator size="small" color="#004e58" style={{ marginLeft: 'auto' }} />
              ) : null}
            </View>
            <Text style={styles.aiBannerBody}>
              {isPreScanning
                ? effectiveMediaList.length > 1
                  ? `Đang phân tích ${effectiveMediaList.length} tệp minh chứng...`
                  : activeMedia.type === 'video'
                    ? 'Đang trích xuất và phân tích khung hình video...'
                    : 'Đang phân tích hình ảnh...'
                : aiSummary || 'Chưa nhận diện rõ tiện ích trong hình. Bạn hãy tự chọn các mục quan sát được bên dưới.'}
            </Text>
          </View>

          {/* Tag Selector */}
          <View style={styles.card}>
            <FeatureTagSelector
              availableTags={availableTags}
              observations={observations}
              selectedKeys={selectedKeys}
              onChangeObservation={handleObservationChange}
            />
          </View>

          {/* Optional Technical Measurements (collapsible, collapsed by default) */}
          {(hasRampSelected || hasDoorSelected) && (
            <View style={styles.card}>
              <Pressable
                style={({ pressed }) => [styles.collapsibleHeader, pressed && { opacity: 0.78 }]}
                onPress={() => setShowMeasurements((prev) => !prev)}
                accessibilityRole="button"
                accessibilityLabel="Mở hoặc thu gọn số đo kỹ thuật tùy chọn"
              >
                <MaterialCommunityIcons name="ruler-square" size={17} color="#004e58" />
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputTitle}>Kích thước kỹ thuật (Tùy chọn)</Text>
                  <Text style={styles.measurementSubtitle}>
                    {showMeasurements
                      ? 'Nhập số đo thực tế để đối chiếu theo QCVN 10:2024/BXD'
                      : 'Chạm để nhập chiều rộng cửa / độ dốc nếu có thước đo'}
                  </Text>
                </View>
                {(validDoorWidthCm !== null || calculatedSlopePercent !== null) ? (
                  <View style={styles.measuredPill}>
                    <Text style={styles.measuredPillText}>Đã nhập</Text>
                  </View>
                ) : null}
                <MaterialCommunityIcons
                  name={showMeasurements ? 'chevron-up' : 'chevron-down'}
                  size={20}
                  color="#64748b"
                />
              </Pressable>

              {showMeasurements && hasRampSelected && (
                <View style={styles.measurementSection}>
                  <Text style={styles.measurementFieldLabel}>
                    Độ dốc ram (Chiều cao H & Chiều dài mặt dốc L)
                  </Text>
                  <View style={styles.measurementRow}>
                    <View style={styles.measurementInputWrapper}>
                      <TextInput
                        style={styles.measurementTextInput}
                        value={rampHeightStr}
                        onChangeText={setRampHeightStr}
                        placeholder="Cao H (cm)"
                        placeholderTextColor="#94a3b8"
                        keyboardType="numeric"
                        accessibilityLabel="Chiều cao dốc tính bằng cm"
                      />
                    </View>
                    <Text style={styles.measurementDivideText}>/</Text>
                    <View style={styles.measurementInputWrapper}>
                      <TextInput
                        style={styles.measurementTextInput}
                        value={rampLengthStr}
                        onChangeText={setRampLengthStr}
                        placeholder="Dài L (cm)"
                        placeholderTextColor="#94a3b8"
                        keyboardType="numeric"
                        accessibilityLabel="Chiều dài mặt dốc tính bằng cm"
                      />
                    </View>
                  </View>
                  {calculatedSlopePercent !== null && (
                    <View
                      style={[
                        styles.measurementBadge,
                        calculatedSlopePercent <= 8.33
                          ? styles.measurementBadgeSuccess
                          : styles.measurementBadgeWarning,
                      ]}
                    >
                      <MaterialCommunityIcons
                        name={calculatedSlopePercent <= 8.33 ? 'check-decagram' : 'alert-circle-outline'}
                        size={14}
                        color={calculatedSlopePercent <= 8.33 ? '#007D78' : '#B45309'}
                      />
                      <Text
                        style={[
                          styles.measurementBadgeText,
                          calculatedSlopePercent <= 8.33
                            ? styles.measurementBadgeTextSuccess
                            : styles.measurementBadgeTextWarning,
                        ]}
                      >
                        {calculatedSlopePercent <= 8.33
                          ? `Độ dốc ${calculatedSlopePercent}% (≤ 8.33% · Phù hợp QCVN 10:2024)`
                          : `Độ dốc ${calculatedSlopePercent}% (> 8.33% · Vượt quá độ dốc an toàn xe lăn)`}
                      </Text>
                    </View>
                  )}
                </View>
              )}

              {showMeasurements && hasDoorSelected && (
                <View style={[styles.measurementSection, hasRampSelected && { marginTop: 12 }]}>
                  <Text style={styles.measurementFieldLabel}>
                    Độ rộng lọt lòng cửa ra vào (QCVN 10:2024/BXD: ≥ 90 cm)
                  </Text>
                  <TextInput
                    style={styles.measurementTextInput}
                    value={doorClearWidthStr}
                    onChangeText={setDoorClearWidthStr}
                    placeholder="Ví dụ: 95 (cm)"
                    placeholderTextColor="#94a3b8"
                    keyboardType="numeric"
                    accessibilityLabel="Độ rộng lọt lòng cửa tính bằng cm"
                  />
                  {validDoorWidthCm !== null && (
                    <View
                      style={[
                        styles.measurementBadge,
                        validDoorWidthCm >= 90
                          ? styles.measurementBadgeSuccess
                          : styles.measurementBadgeWarning,
                      ]}
                    >
                      <MaterialCommunityIcons
                        name={validDoorWidthCm >= 90 ? 'check-decagram' : 'alert-circle-outline'}
                        size={14}
                        color={validDoorWidthCm >= 90 ? '#007D78' : '#B45309'}
                      />
                      <Text
                        style={[
                          styles.measurementBadgeText,
                          validDoorWidthCm >= 90
                            ? styles.measurementBadgeTextSuccess
                            : styles.measurementBadgeTextWarning,
                        ]}
                      >
                        {validDoorWidthCm >= 90
                          ? `Độ rộng ${validDoorWidthCm} cm (≥ 90 cm · Phù hợp QCVN 10:2024)`
                          : `Độ rộng ${validDoorWidthCm} cm (< 90 cm · Hẹp so với xe lăn tiêu chuẩn)`}
                      </Text>
                    </View>
                  )}
                </View>
              )}
            </View>
          )}

          {/* AccessScope Selector (collapsible, defaults to Toàn địa điểm) */}
          <View style={styles.card}>
            <Pressable
              style={({ pressed }) => [styles.collapsibleHeader, pressed && { opacity: 0.78 }]}
              onPress={() => setShowScopeSelector((prev) => !prev)}
              accessibilityRole="button"
              accessibilityLabel="Mở hoặc thu gọn phạm vi khu vực"
            >
              <MaterialCommunityIcons name="floor-plan" size={17} color="#004e58" />
              <View style={{ flex: 1 }}>
                <Text style={styles.inputTitle}>Phạm vi khu vực (Tùy chọn)</Text>
                <Text style={styles.measurementSubtitle}>
                  {showScopeSelector
                    ? 'Chọn khu vực áp dụng cho địa điểm nhiều lối vào hoặc nhiều tầng'
                    : `Mặc định: ${resolvedScope.label} · Chạm để đổi lối vào / tầng / phòng`}
                </Text>
              </View>
              {(scopeKind !== 'BuildingGeneral' ||
                (scopeLabelStr.trim() !== '' && scopeLabelStr.trim() !== 'Toàn địa điểm')) ? (
                <View style={styles.measuredPill}>
                  <Text style={styles.measuredPillText}>Tùy chỉnh</Text>
                </View>
              ) : null}
              <MaterialCommunityIcons
                name={showScopeSelector ? 'chevron-up' : 'chevron-down'}
                size={20}
                color="#64748b"
              />
            </Pressable>

            {showScopeSelector && (
              <>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
                  {(
                    [
                      { key: 'BuildingGeneral', label: 'Toàn địa điểm' },
                      { key: 'Entrance', label: 'Lối vào' },
                      { key: 'Floor', label: 'Theo tầng' },
                      { key: 'Unit', label: 'Khu / Phòng' },
                    ] as const
                  ).map((opt) => {
                    const active = scopeKind === opt.key;
                    return (
                      <Pressable
                        key={opt.key}
                        onPress={() => setScopeKind(opt.key)}
                        style={({ pressed }) => [
                          {
                            minHeight: 44,
                            paddingHorizontal: 12,
                            justifyContent: 'center',
                            borderRadius: 10,
                            borderWidth: 1,
                            borderColor: active ? '#004e58' : '#cbd5e1',
                            backgroundColor: active ? '#e6f8f5' : '#ffffff',
                          },
                          pressed && styles.pressed,
                        ]}
                        accessibilityRole="button"
                        accessibilityLabel={opt.label}
                      >
                        <Text
                          style={{
                            fontSize: 12.5,
                            fontWeight: active ? '700' : '500',
                            color: active ? '#004e58' : '#334155',
                          }}
                        >
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                {scopeKind === 'Floor' && (
                  <TextInput
                    style={[styles.textInput, { marginTop: 10, minHeight: 44 }]}
                    value={floorNumberStr}
                    onChangeText={setFloorNumberStr}
                    placeholder="Số tầng (VD: 1, 2, -1 cho hầm)"
                    placeholderTextColor="#94a3b8"
                    keyboardType="numbers-and-punctuation"
                    accessibilityLabel="Số tầng"
                  />
                )}
                <TextInput
                  style={[styles.textInput, { marginTop: 8, minHeight: 44 }]}
                  value={scopeLabelStr}
                  onChangeText={setScopeLabelStr}
                  onFocus={scrollToBottomOnFocus}
                  placeholder="Nhãn khu vực (VD: Cổng chính, Tầng trệt...)"
                  placeholderTextColor="#94a3b8"
                  accessibilityLabel="Nhãn phạm vi khu vực"
                />
              </>
            )}
          </View>

          {/* Optional Field Notes */}
          <View style={styles.card}>
            <View style={styles.inputHeader}>
              <MaterialCommunityIcons name="note-edit-outline" size={16} color="#004e58" />
              <Text style={styles.inputTitle}>Ghi chú thêm (không bắt buộc)</Text>
            </View>
            <TextInput
              style={styles.textInput}
              value={notes}
              onChangeText={setNotes}
              onFocus={scrollToBottomOnFocus}
              placeholder="Ví dụ: Dốc ở cửa bên phải, bề mặt chống trượt, cửa tự động..."
              placeholderTextColor="#94a3b8"
              multiline
              numberOfLines={2}
              textAlignVertical="top"
              accessibilityLabel="Ghi chú thêm"
            />
          </View>

          {/* Reputation Reward Info */}
          <View style={styles.expInfoRow}>
            <MaterialCommunityIcons name="star-circle" size={16} color="#d97706" />
            <Text style={styles.expInfoText}>
              +2 đến +5 điểm danh vọng & +2 uy tín sau khi duyệt
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Bottom Action Button */}
      <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 14) + 6 }]}>
        <Pressable
          style={({ pressed }) => [
            styles.proceedBtn,
            isSubmitting && styles.proceedBtnDisabled,
            pressed && !isSubmitting && styles.pressed,
          ]}
          onPress={handleProceed}
          disabled={isSubmitting}
          accessibilityRole="button"
          accessibilityLabel="Xem kết quả đánh giá"
        >
          {isSubmitting ? (
            <View style={styles.proceedBtnInner}>
              <ActivityIndicator size="small" color="#ffffff" />
              <Text style={styles.proceedBtnText}>Đang tổng hợp điểm số...</Text>
            </View>
          ) : (
            <View style={styles.proceedBtnInner}>
              <Text style={styles.proceedBtnText}>Xem kết quả đánh giá</Text>
              <MaterialCommunityIcons name="arrow-right" size={18} color="#ffffff" />
            </View>
          )}
        </Pressable>
      </View>

      {previewImageUri ? (
        <Modal
          visible={showFullPreview}
          transparent={false}
          animationType={settings.reduceMotion ? 'none' : 'fade'}
          statusBarTranslucent
          onRequestClose={() => setShowFullPreview(false)}
        >
          <GestureHandlerRootView style={styles.fullPreviewBackdrop}>
            <StatusBar style="light" />
            <View
              style={[
                styles.fullPreviewHeader,
                { paddingTop: safeTop + 12 },
              ]}
            >
              <View style={styles.fullPreviewTitleWrap}>
                <Text style={styles.fullPreviewTitle} numberOfLines={1}>
                  {activeMedia.type === 'video'
                    ? `Khung hình video · ${activeMedia.durationSeconds ?? 5}s`
                    : 'Ảnh chụp bằng chứng'}
                  {effectiveMediaList.length > 1
                    ? ` (${activeMediaIndex + 1}/${effectiveMediaList.length})`
                    : ''}
                </Text>
                <Text style={styles.fullPreviewSubtitle} numberOfLines={1}>
                  {locationName || activeMedia.locationName}
                </Text>
              </View>
              <View style={styles.fullPreviewToolbar}>
                <Pressable
                  style={({ pressed }) => [styles.fullPreviewToolBtn, pressed && styles.pressed]}
                  onPress={() => {
                    setPreviewTargetScale(1);
                    setPreviewScaleNonce((n) => n + 1);
                  }}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel="Thu nhỏ ảnh"
                >
                  <MaterialCommunityIcons name="magnify-minus-outline" size={20} color="#ffffff" />
                </Pressable>
                <Pressable
                  style={({ pressed }) => [styles.fullPreviewToolBtn, pressed && styles.pressed]}
                  onPress={() => {
                    setPreviewTargetScale(2.5);
                    setPreviewScaleNonce((n) => n + 1);
                  }}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel="Phóng to ảnh"
                >
                  <MaterialCommunityIcons name="magnify-plus-outline" size={20} color="#ffffff" />
                </Pressable>
                <Pressable
                  style={({ pressed }) => [styles.fullPreviewToolBtn, pressed && styles.pressed]}
                  onPress={() => setPreviewRotation((r) => (r + 90) % 360)}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel="Xoay ảnh 90 độ"
                >
                  <MaterialCommunityIcons name="rotate-right" size={20} color="#ffffff" />
                </Pressable>
                <Pressable
                  style={({ pressed }) => [
                    styles.fullPreviewCloseBtn,
                    pressed && styles.pressed,
                  ]}
                  onPress={() => {
                    setPreviewRotation(0);
                    setPreviewTargetScale(undefined);
                    setShowFullPreview(false);
                  }}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Đóng xem toàn màn hình"
                >
                  <MaterialCommunityIcons name="close" size={22} color="#ffffff" />
                </Pressable>
              </View>
            </View>

            <View style={styles.fullPreviewBody}>
              <ZoomablePhotoView
                uri={previewImageUri}
                rotation={previewRotation}
                targetScale={previewTargetScale}
                scaleNonce={previewScaleNonce}
                resetKey={`${activeMedia.id}-${showFullPreview ? 1 : 0}`}
              />

              {/* Non-destructive Watermark Preview Overlay UI */}
              <View style={styles.fullPreviewWatermarkCard} pointerEvents="none">
                <View style={styles.fullPreviewWatermarkAccent} />
                <View style={styles.fullPreviewBadge}>
                  <Text style={styles.fullPreviewBadgeText}>A</Text>
                </View>
                <View style={styles.fullPreviewWatermarkMeta}>
                  <Text style={styles.fullPreviewWatermarkLine1} numberOfLines={1}>
                    AccessMap VN · {userProfile.isGuest ? 'Cộng tác viên' : userProfile.fullName} · {locationName || activeMedia.locationName || 'Địa điểm'}
                  </Text>
                  <Text style={styles.fullPreviewWatermarkLine2} numberOfLines={1}>
                    {new Date(activeMedia.capturedAt).toLocaleString('vi-VN')}
                    {activeMedia.gps
                      ? ` · GPS: ${activeMedia.gps.latitude.toFixed(5)}, ${activeMedia.gps.longitude.toFixed(5)}${activeMedia.gps.accuracy != null ? ` (±${Math.round(activeMedia.gps.accuracy)}m)` : ''}`
                      : ''}
                  </Text>
                  <Text style={styles.fullPreviewWatermarkNote} numberOfLines={1}>
                    Xem trước dấu xác thực — hệ thống sẽ đóng dấu chính thức sau khi gửi
                  </Text>
                </View>
              </View>
            </View>

            <View
              style={[
                styles.fullPreviewFooter,
                { paddingBottom: safeBottom + 8 },
              ]}
            >
              <Text style={styles.fullPreviewHint}>
                Chụm 2 ngón hoặc chạm đúp để phóng to · Xoay ở góc trên
              </Text>
            </View>
          </GestureHandlerRootView>
        </Modal>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8faf9',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCenter: {
    flex: 1,
    marginHorizontal: 12,
  },
  headerStep: {
    fontSize: 10,
    fontWeight: '700',
    color: '#004e58',
    letterSpacing: 0.8,
  },
  headerTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0f172a',
  },
  pressed: {
    opacity: 0.75,
    transform: [{ scale: 0.98 }],
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    gap: 12,
  },
  mediaCard: {
    height: 180,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#e2e8f0',
    position: 'relative',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  mediaPressable: {
    width: '100%',
    height: '100%',
  },
  mediaPressed: {
    opacity: 0.92,
  },
  mediaImage: {
    width: '100%',
    height: '100%',
  },
  videoPreviewPlaceholder: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ecfeff',
    paddingBottom: 32,
    gap: 4,
  },
  videoPreviewTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#004e58',
  },
  videoPreviewSubtitle: {
    fontSize: 12,
    color: '#0f766e',
  },
  mediaTypePill: {
    position: 'absolute',
    top: 8,
    left: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
  },
  mediaTypePillText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#ffffff',
  },
  expandHintPill: {
    position: 'absolute',
    top: 8,
    right: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
  },
  expandHintPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#ffffff',
  },
  mediaOverlay: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    right: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  locationPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 12,
    gap: 4,
    maxWidth: '65%',
  },
  locationPillText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#0f172a',
  },
  gpsPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    gap: 4,
  },
  gpsPillText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#b45309',
  },
  aiBanner: {
    backgroundColor: '#f0fdfa',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#ccfbf1',
    padding: 12,
    gap: 5,
  },
  qualityWarningBanner: {
    backgroundColor: '#fffbeb',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#fde68a',
    padding: 12,
    gap: 6,
  },
  qualityWarningHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  qualityWarningTitle: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#92400e',
  },
  qualityWarningBody: {
    fontSize: 12,
    color: '#78350f',
    lineHeight: 18,
  },
  qualityRetakeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#fef3c7',
    borderWidth: 1,
    borderColor: '#fcd34d',
    marginTop: 2,
  },
  qualityRetakeText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#92400e',
  },
  aiBannerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  aiIconBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#ccfbf1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  aiBannerTitle: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#004e58',
  },
  aiBannerBody: {
    fontSize: 12,
    color: '#334155',
    lineHeight: 18,
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 3,
    elevation: 1,
  },
  inputHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },
  collapsibleHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  measuredPill: {
    backgroundColor: '#ecfdf5',
    borderWidth: 1,
    borderColor: '#a7f3d0',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
  },
  measuredPillText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#007D78',
  },
  inputTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
  },
  measurementSubtitle: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
    lineHeight: 15,
  },
  measurementSection: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  measurementFieldLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
    marginBottom: 6,
  },
  measurementRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  measurementInputWrapper: {
    flex: 1,
  },
  measurementDivideText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#94a3b8',
  },
  measurementTextInput: {
    backgroundColor: '#f8faf9',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    color: '#0f172a',
    fontSize: 13,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  measurementBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  measurementBadgeSuccess: {
    backgroundColor: '#ecfdf5',
    borderWidth: 1,
    borderColor: '#a7f3d0',
  },
  measurementBadgeWarning: {
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
  },
  measurementBadgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  measurementBadgeTextSuccess: {
    color: '#007D78',
  },
  measurementBadgeTextWarning: {
    color: '#b45309',
  },
  textInput: {
    backgroundColor: '#f8faf9',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    color: '#0f172a',
    fontSize: 13,
    padding: 10,
    minHeight: 60,
  },
  expInfoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 6,
    gap: 6,
    marginTop: 2,
  },
  expInfoText: {
    flex: 1,
    flexShrink: 1,
    fontSize: 11.5,
    color: '#d97706',
    fontWeight: '600',
    lineHeight: 17,
  },
  bottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  proceedBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#004e58',
    paddingVertical: 14,
    borderRadius: 14,
    gap: 8,
    shadowColor: '#004e58',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 3,
  },
  proceedBtnDisabled: {
    backgroundColor: '#0d9488',
    opacity: 0.85,
  },
  proceedBtnInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  proceedBtnText: {
    fontSize: 14.5,
    fontWeight: '700',
    color: '#ffffff',
  },
  fullPreviewBackdrop: {
    flex: 1,
    backgroundColor: '#020617',
  },
  fullPreviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    gap: 12,
  },
  fullPreviewTitleWrap: {
    flex: 1,
    minWidth: 0,
  },
  fullPreviewTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#ffffff',
  },
  fullPreviewSubtitle: {
    fontSize: 12,
    color: '#cbd5e1',
    marginTop: 2,
  },
  fullPreviewCloseBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fullPreviewToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  fullPreviewToolBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fullPreviewBody: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    position: 'relative',
  },
  fullPreviewWatermarkCard: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
    paddingLeft: 12,
    borderRadius: 10,
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    overflow: 'hidden',
  },
  fullPreviewWatermarkAccent: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 4,
    backgroundColor: '#f59e0b',
  },
  fullPreviewBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#0d9488',
    borderWidth: 1,
    borderColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fullPreviewBadgeText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '800',
  },
  fullPreviewWatermarkMeta: {
    flex: 1,
    minWidth: 0,
  },
  fullPreviewWatermarkLine1: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '700',
  },
  fullPreviewWatermarkLine2: {
    color: '#99f6e4',
    fontSize: 10,
    fontWeight: '600',
    marginTop: 1,
  },
  fullPreviewWatermarkNote: {
    color: '#94a3b8',
    fontSize: 9.5,
    marginTop: 2,
  },
  fullPreviewImage: {
    width: '100%',
    height: '100%',
  },
  fullPreviewFooter: {
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  fullPreviewHint: {
    fontSize: 12,
    color: '#cbd5e1',
  },
  multiMediaStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 14,
  },
  multiMediaThumbOuter: {
    position: 'relative',
  },
  multiMediaThumbBtn: {
    width: 64,
    height: 64,
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: '#cbd5e1',
    backgroundColor: '#e2e8f0',
  },
  multiMediaThumbBtnActive: {
    borderColor: '#004e58',
  },
  multiMediaThumbImg: {
    width: '100%',
    height: '100%',
  },
  multiMediaVideoFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ecfdf5',
  },
  multiMediaIndexBadge: {
    position: 'absolute',
    bottom: 3,
    left: 3,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: 'rgba(0, 78, 88, 0.9)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  multiMediaIndexText: {
    color: '#ffffff',
    fontSize: 10,
    fontWeight: '700',
  },
  multiMediaTypeBadge: {
    position: 'absolute',
    bottom: 3,
    right: 3,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: 'rgba(15, 23, 42, 0.8)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  multiMediaWarnDot: {
    position: 'absolute',
    top: 4,
    left: 4,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#f59e0b',
    borderWidth: 1,
    borderColor: '#ffffff',
  },
  multiMediaRemoveBtn: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#dc2626',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#ffffff',
  },
  multiMediaAddBtn: {
    height: 64,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#004e58',
    backgroundColor: '#f0fdfa',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  multiMediaAddText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#004e58',
  },
});
