import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Text, TextInput } from '@/shared/ui/AppText';

import { useAuth } from '@/features/auth';
import type {
  AccessibilityFeatureType,
  CommunityFeatureInput,
  CommunityFeatureState,
  PublishedFeatureStatus,
} from '@/features/community';
import { fetchCommunityState } from '@/features/community';
import { runAiPreScan } from '@/features/contribution/api/aiPreScanService';
import { ApiError } from '@/shared/api/client';
import { createReport, createReportEvidenceSubmission, fetchMyReports } from '../api/reportsApi';
import {
  clearReportDraft,
  getReportDraft,
  setActiveUploadPromise,
  setReportDraft,
  type ReportEvidenceDraft,
} from '../model/reportDraftStore';
import type { ReportReason, ReportSummary } from '../model/types';

type FormReasonType = 'Changed' | 'Blocked' | 'Incorrect' | 'Other';

interface ReasonOption {
  type: FormReasonType;
  title: string;
  sub: string;
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  apiReason: ReportReason;
}

const REASON_OPTIONS: ReasonOption[] = [
  {
    type: 'Changed',
    title: 'Đã thay đổi',
    sub: 'Khác biệt so với hiện tại',
    icon: 'refresh',
    apiReason: 'OutdatedInformation',
  },
  {
    type: 'Blocked',
    title: 'Bị cản trở',
    sub: 'Rào chắn, thi công',
    icon: 'cancel',
    apiReason: 'IncorrectFeature',
  },
  {
    type: 'Incorrect',
    title: 'Sai lệch',
    sub: 'Thông tin không đúng',
    icon: 'alert-outline',
    apiReason: 'IncorrectFeature',
  },
  {
    type: 'Other',
    title: 'Khác',
    sub: 'Góp ý bổ sung khác',
    icon: 'dots-horizontal',
    apiReason: 'Other',
  },
];

interface FeatureItemOption {
  id: string;
  label: string;
  backendFeatureType?: AccessibilityFeatureType;
}

const FEATURE_OPTIONS: FeatureItemOption[] = [
  { id: 'ramp', label: 'Ram dốc', backendFeatureType: 'Ramp' },
  { id: 'elevator', label: 'Thang máy', backendFeatureType: 'Elevator' },
  { id: 'auto_door', label: 'Cửa ra vào', backendFeatureType: 'EntranceDoor' },
  { id: 'flat_entrance', label: 'Lối vào phẳng', backendFeatureType: 'EntranceDoor' },
  { id: 'accessible_toilet', label: 'WC tiếp cận', backendFeatureType: 'AccessibleRestroom' },
  { id: 'priority_parking', label: 'Bãi đỗ xe ưu tiên' },
];

export interface ReportFormData {
  reason: FormReasonType;
  description: string;
  featureIds: string[];
  imageUri?: string;
  proposedStatus?: PublishedFeatureStatus;
  linkedSubmissionId?: string;
}

interface ReportFormModalProps {
  visible: boolean;
  locationId: string;
  locationName: string;
  locationLatitude?: number;
  locationLongitude?: number;
  features: CommunityFeatureInput[];
  initialFeatureType?: AccessibilityFeatureType;
  initialFormData?: Partial<ReportFormData>;
  onClose(): void;
  onCreated?(
    report: ReportSummary,
    primaryFeatureType?: AccessibilityFeatureType,
    formData?: ReportFormData
  ): void;
}

function resolveFeatureIds(type?: AccessibilityFeatureType): string[] {
  switch (type) {
    case 'Ramp':
      return ['ramp'];
    case 'Elevator':
      return ['elevator'];
    case 'EntranceDoor':
      return ['auto_door'];
    case 'AccessibleRestroom':
      return ['accessible_toilet'];
    case 'TactilePaving':
      return ['tactile_paving'];
    default:
      return ['ramp'];
  }
}

function getDefaultFeatureIds(
  features: CommunityFeatureInput[],
  initialFeatureType?: AccessibilityFeatureType
): string[] {
  if (initialFeatureType) {
    return resolveFeatureIds(initialFeatureType);
  }
  const firstPublished = features.find((f) => f.publishedStatus !== 'Unknown');
  return resolveFeatureIds(firstPublished?.featureType);
}

export function ReportFormModal({
  visible,
  locationId,
  locationName,
  locationLatitude,
  locationLongitude,
  features,
  initialFeatureType,
  initialFormData,
  onClose,
  onCreated,
}: ReportFormModalProps) {
  const router = useRouter();
  const { user } = useAuth();
  const [selectedReason, setSelectedReason] = useState<FormReasonType>('Changed');
  const [selectedFeatureIds, setSelectedFeatureIds] = useState<string[]>(() =>
    getDefaultFeatureIds(features, initialFeatureType)
  );
  const [proposedStatus, setProposedStatus] = useState<PublishedFeatureStatus>('Limited');
  const [description, setDescription] = useState('');
  const [featureStates, setFeatureStates] = useState<Partial<Record<AccessibilityFeatureType, CommunityFeatureState>>>({});
  const [pickedAsset, setPickedAsset] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [evidence, setEvidence] = useState<ReportEvidenceDraft | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [isAnalyzingImage, setIsAnalyzingImage] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [openLocationReports, setOpenLocationReports] = useState<ReportSummary[]>([]);

  useEffect(() => {
    if (!visible || !user || !locationId) {
      setOpenLocationReports([]);
      return;
    }
    let mounted = true;
    const openStatuses = new Set(['Submitted', 'UnderReview', 'AwaitingMoreInfo', 'LinkedToDispute']);
    void fetchMyReports()
      .then((res) => {
        if (!mounted) return;
        setOpenLocationReports(
          res.items.filter((item) => item.locationId === locationId && openStatuses.has(item.status))
        );
      })
      .catch(() => {
        if (mounted) setOpenLocationReports([]);
      });
    return () => {
      mounted = false;
    };
  }, [visible, user, locationId]);

  const initializedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!visible) {
      initializedKeyRef.current = null;
      return;
    }

    const initKey = `${locationId}|${initialFeatureType ?? ''}|${initialFormData?.reason ?? ''}|${initialFormData?.description ?? ''}`;
    if (initializedKeyRef.current === initKey) return;
    initializedKeyRef.current = initKey;

    const draft = getReportDraft();
    if (draft && (draft.locationId === locationId || !draft.locationId)) {
      setSelectedReason(draft.reason ?? 'Changed');
      if (draft.proposedStatus) {
        setProposedStatus(draft.proposedStatus);
      }
      if (draft.featureIds && draft.featureIds.length > 0) {
        setSelectedFeatureIds(draft.featureIds);
      } else {
        setSelectedFeatureIds(getDefaultFeatureIds(features, initialFeatureType));
      }
      setDescription(draft.description ?? '');
      if (draft.evidence) {
        setEvidence(draft.evidence);
      }
    } else {
      if (initialFormData?.reason) {
        setSelectedReason(initialFormData.reason);
      } else {
        setSelectedReason('Changed');
      }

      if (initialFormData?.proposedStatus) {
        setProposedStatus(initialFormData.proposedStatus);
      } else if (initialFormData?.reason === 'Blocked' || initialFormData?.reason === 'Incorrect') {
        setProposedStatus('NotAvailable');
      } else {
        setProposedStatus('Limited');
      }

      if (initialFormData?.featureIds && initialFormData.featureIds.length > 0) {
        setSelectedFeatureIds(initialFormData.featureIds);
      } else {
        setSelectedFeatureIds(getDefaultFeatureIds(features, initialFeatureType));
      }

      setDescription(initialFormData?.description ?? '');
      setPickedAsset(initialFormData?.imageUri ? ({ uri: initialFormData.imageUri } as ImagePicker.ImagePickerAsset) : null);
    }
    setErrorMessage(null);
  }, [visible, locationId, features, initialFeatureType, initialFormData]);

  useEffect(() => {
    if (!visible) return;
    let mounted = true;
    void Promise.all(
      features.map(async (feature) => {
        try {
          return await fetchCommunityState(locationId, feature.featureType);
        } catch {
          return null;
        }
      })
    ).then((states) => {
      if (!mounted) return;
      const next: Partial<Record<AccessibilityFeatureType, CommunityFeatureState>> = {};
      states.forEach((state) => {
        if (state) next[state.featureType] = state;
      });
      setFeatureStates(next);
    });
    return () => {
      mounted = false;
    };
  }, [features, locationId, visible]);

  const toggleFeature = (id: string) => {
    setSelectedFeatureIds((prev) =>
      prev.includes(id) ? (prev.length > 1 ? prev.filter((item) => item !== id) : prev) : [...prev, id]
    );
  };

  const handlePickImage = async () => {
    setErrorMessage(null);
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setErrorMessage('Cần cấp quyền truy cập thư viện ảnh.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'],
      allowsEditing: false,
      quality: 0.7,
      base64: true,
    });
    if (!result.canceled && result.assets && result.assets.length > 0) {
      const asset = result.assets[0];
      const isVideo = asset.type === 'video' || /\.(mp4|mov|m4v|webm)$/i.test(asset.uri);
      if (isVideo) {
        const durationSeconds =
          typeof asset.duration === 'number' ? Math.round(asset.duration / 1000) : undefined;
        setEvidence({
          uri: asset.uri,
          mediaType: 'video',
          durationSeconds,
          featureTags: [],
          aiSummary: 'Video bằng chứng chọn từ thư viện',
          isUploading: false,
        });
        setPickedAsset(null);
        return;
      }

      setIsAnalyzingImage(true);
      try {
        let aiScore: number | undefined;
        let maxConf: number | undefined;
        let featureTags: string[] = [];
        let aiSummary = 'Ảnh bằng chứng chọn từ thư viện';

        try {
          const scanResult = await runAiPreScan(asset.uri);
          const detected = scanResult.features.filter((f) => f.detected && f.confidence > 0);
          maxConf = detected.length > 0 ? Math.max(...detected.map((f) => f.confidence)) : 0;
          aiScore = Math.round(maxConf * 100);
          featureTags = detected.map((f) => f.label);
          aiSummary =
            scanResult.summary && aiScore > 0
              ? `${scanResult.summary}\nAI tham khảo: ${aiScore}/100`
              : scanResult.summary || aiSummary;
        } catch (err) {
          console.warn('Optional AI pre-scan failed for picked image', err);
        }

        setEvidence({
          uri: asset.uri,
          base64: asset.base64 ?? undefined,
          mediaType: 'photo',
          aiScore,
          confidenceScore: maxConf,
          featureTags,
          aiSummary,
          isUploading: false,
        });
        setPickedAsset(null);
      } finally {
        setIsAnalyzingImage(false);
      }
    }
  };

  const handleOpenAppCamera = (targetMode: 'photo' | 'video' = 'photo') => {
    setReportDraft({
      locationId,
      locationName,
      reason: selectedReason,
      proposedStatus,
      description,
      featureIds: selectedFeatureIds,
      evidence,
      isOpen: false,
    });
    onClose();
    router.push({
      pathname: '/contribute/camera',
      params: {
        flow: 'report',
        mode: targetMode,
        locationId,
        locationName,
      },
    } as never);
  };

  const resetAndClose = () => {
    setSelectedReason('Changed');
    setSelectedFeatureIds(getDefaultFeatureIds(features, initialFeatureType));
    setDescription('');
    setPickedAsset(null);
    setEvidence(null);
    clearReportDraft();
    setActiveUploadPromise(null);
    setErrorMessage(null);
    onClose();
  };

  const submit = async () => {
    if (!user) {
      setErrorMessage('Bạn cần đăng nhập để gửi báo cáo.');
      return;
    }
    if (description.trim().length < 10) {
      setErrorMessage('Vui lòng nhập mô tả chi tiết quan sát (tối thiểu 10 ký tự).');
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);

    const activeReasonOpt = REASON_OPTIONS.find((r) => r.type === selectedReason)!;
    const selectedLabels = FEATURE_OPTIONS.filter((f) => selectedFeatureIds.includes(f.id)).map(
      (f) => f.label
    );
    const primaryFeatureOpt = FEATURE_OPTIONS.find(
      (f) => selectedFeatureIds.includes(f.id) && f.backendFeatureType
    );
    const primaryFeatureType = primaryFeatureOpt?.backendFeatureType;

    const fullDescription =
      selectedLabels.length > 0
        ? `[Hạng mục: ${selectedLabels.join(', ')}]\n${description.trim()}`
        : description.trim();

    let uploadedMediaUrl: string | undefined = undefined;
    let linkedSubmissionId: string | undefined = undefined;
    const mediaUri = evidence?.uri || pickedAsset?.uri;
    const mediaBase64 = evidence?.base64 || pickedAsset?.base64 || undefined;

    if (mediaUri) {
      let deviceLat: number | undefined;
      let deviceLng: number | undefined;
      let deviceAccuracy: number | undefined;
      try {
        const perm = await Location.getForegroundPermissionsAsync();
        if (perm.status === 'granted') {
          const pos =
            (await Location.getLastKnownPositionAsync()) ??
            (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
          if (pos?.coords && Number.isFinite(pos.coords.latitude) && Number.isFinite(pos.coords.longitude)) {
            deviceLat = pos.coords.latitude;
            deviceLng = pos.coords.longitude;
            deviceAccuracy = pos.coords.accuracy ?? undefined;
          }
        }
      } catch {
        // Ignore location lookup failure; backend accepts missing capture GPS
      }

      const evidenceResult = await createReportEvidenceSubmission({
        locationId,
        locationName,
        latitude: deviceLat,
        longitude: deviceLng,
        accuracyMeters: deviceAccuracy,
        uri: mediaUri,
        base64: mediaBase64,
        featureType: primaryFeatureType,
        claimedStatus: proposedStatus,
        description: fullDescription,
      });
      linkedSubmissionId = evidenceResult.submissionId;
      uploadedMediaUrl = evidenceResult.uploadedUrl;
    }

    try {
      const state = primaryFeatureType ? featureStates[primaryFeatureType] : undefined;
      const report = await createReport(
        locationId,
        {
          reason: activeReasonOpt.apiReason,
          description: fullDescription,
          featureType: primaryFeatureType,
          observedFeatureVersion: state?.featureVersion,
          linkedSubmissionId,
        },
        user.id
      );

      clearReportDraft();
      onCreated?.(report, primaryFeatureType, {
        reason: selectedReason,
        description: description.trim(),
        featureIds: selectedFeatureIds,
        imageUri: uploadedMediaUrl || evidence?.uri || pickedAsset?.uri,
        proposedStatus,
        linkedSubmissionId,
      });
      resetAndClose();

      const hasMedia = Boolean(mediaUri);
      Alert.alert(
        'Đã gửi báo cáo',
        hasMedia
          ? linkedSubmissionId
            ? 'Báo cáo mâu thuẫn kèm minh chứng ảnh/video đã được ghi nhận và gửi lên hệ thống kiểm duyệt.'
            : 'Báo cáo đã được ghi nhận, tuy nhiên tệp minh chứng chưa đính kèm được lên máy chủ.'
          : 'Báo cáo đã được ghi nhận. Quản trị viên sẽ sớm kiểm tra và xác thực.',
        [{ text: 'Đóng', style: 'default' }]
      );
    } catch (error) {
      if (error instanceof ApiError && error.status === 429) {
        setErrorMessage('Bạn đã đạt giới hạn báo cáo cho địa điểm này hôm nay.');
      } else {
        setErrorMessage(error instanceof Error ? error.message : 'Chưa gửi được báo cáo.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal animationType="slide" onRequestClose={resetAndClose} transparent visible={visible}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.backdrop}>
        <View style={styles.sheet}>
          {/* Sheet Handle */}
          <View style={styles.handleContainer}>
            <View style={styles.handle} />
          </View>

          {/* Location pill + Close button */}
          <View style={styles.topRow}>
            <View style={styles.locationPill}>
              <MaterialCommunityIcons name="map-marker-outline" size={14} color="#006874" />
              <Text numberOfLines={1} style={styles.locationPillText}>
                {locationName}
              </Text>
            </View>
            <TouchableOpacity onPress={resetAndClose} style={styles.closeButton} hitSlop={8}>
              <MaterialCommunityIcons name="close" size={18} color="#64748B" />
            </TouchableOpacity>
          </View>

          {/* Main Title */}
          <Text style={styles.mainTitle}>Báo thay đổi thông tin tiếp cận</Text>
          <Text style={styles.mainSub}>Cho biết điều gì tại địa điểm này không còn chính xác.</Text>

          <ScrollView
            keyboardShouldPersistTaps="handled"
            automaticallyAdjustKeyboardInsets
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
          >
            {(() => {
              const awaitingReport = openLocationReports.find((r) => r.status === 'AwaitingMoreInfo');
              const primarySelectedType = FEATURE_OPTIONS.find(
                (f) => selectedFeatureIds.includes(f.id) && f.backendFeatureType
              )?.backendFeatureType;
              const matchingFeatureReports = primarySelectedType
                ? openLocationReports.filter((r) => r.featureType === primarySelectedType)
                : [];
              const relevantOpenReports =
                matchingFeatureReports.length > 0 ? matchingFeatureReports : openLocationReports;
              if (relevantOpenReports.length === 0 && !awaitingReport) return null;
              const targetId = awaitingReport
                ? awaitingReport.id
                : relevantOpenReports.length === 1
                  ? relevantOpenReports[0].id
                  : null;
              return (
                <View style={styles.existingReportBanner}>
                  <View style={styles.existingReportHeader}>
                    <MaterialCommunityIcons name="information-outline" size={16} color="#B45309" />
                    <Text style={styles.existingReportTitle}>
                      {awaitingReport
                        ? 'Bạn có báo cáo đang chờ bổ sung minh chứng tại địa điểm này'
                        : `Bạn đã gửi ${relevantOpenReports.length} báo cáo đang chờ xử lý${matchingFeatureReports.length > 0 ? ' cho hạng mục này' : ' tại địa điểm này'}`}
                    </Text>
                  </View>
                  <Text style={styles.existingReportHint}>
                    Bạn vẫn có thể gửi thêm nếu phát sinh vấn đề mới, hoặc mở báo cáo cũ để theo dõi / bổ sung minh chứng.
                  </Text>
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel={awaitingReport ? 'Bổ sung minh chứng ngay' : 'Xem báo cáo đã gửi'}
                    activeOpacity={0.8}
                    hitSlop={6}
                    onPress={() => {
                      onClose();
                      router.push((targetId ? `/reports/${targetId}` : '/reports') as never);
                    }}
                    style={styles.existingReportLinkBtn}
                  >
                    <Text style={styles.existingReportLinkText}>
                      {awaitingReport
                        ? 'Bổ sung minh chứng ngay →'
                        : relevantOpenReports.length > 1
                          ? 'Xem danh sách báo cáo →'
                          : 'Xem báo cáo đã gửi →'}
                    </Text>
                  </TouchableOpacity>
                </View>
              );
            })()}

            {/* 1. Bạn muốn báo cáo điều gì? */}
            <View style={styles.stepHeaderRow}>
              <Text style={styles.stepTitle}>1. Bạn muốn báo cáo điều gì?</Text>
              <Text style={styles.stepHint}>Chọn 1 lý do</Text>
            </View>
            <View style={styles.reasonGrid}>
              {REASON_OPTIONS.map((item) => {
                const isSelected = selectedReason === item.type;
                return (
                  <TouchableOpacity
                    key={item.type}
                    style={[styles.reasonCard, isSelected && styles.reasonCardSelected]}
                    onPress={() => {
                      setSelectedReason(item.type);
                      setProposedStatus(item.type === 'Blocked' || item.type === 'Incorrect' ? 'NotAvailable' : 'Limited');
                    }}
                    activeOpacity={0.8}
                  >
                    <View style={styles.reasonCardTop}>
                      <Text style={[styles.reasonCardTitle, isSelected && styles.reasonCardTitleSelected]}>
                        {item.title}
                      </Text>
                      <MaterialCommunityIcons
                        name={item.icon}
                        size={17}
                        color={isSelected ? '#006874' : item.type === 'Blocked' ? '#DC2626' : item.type === 'Incorrect' ? '#F59E0B' : '#64748B'}
                      />
                    </View>
                    <Text style={styles.reasonCardSub}>{item.sub}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* 2. Hạng mục bị ảnh hưởng? */}
            <View style={styles.stepHeaderRow}>
              <Text style={styles.stepTitle}>2. Hạng mục bị ảnh hưởng?</Text>
              <Text style={styles.stepHint}>Chọn nhiều mục</Text>
            </View>
            <View style={styles.featureChipsRow}>
              {FEATURE_OPTIONS.map((f) => {
                const isSelected = selectedFeatureIds.includes(f.id);
                return (
                  <TouchableOpacity
                    key={f.id}
                    style={[styles.featureChip, isSelected && styles.featureChipSelected]}
                    onPress={() => toggleFeature(f.id)}
                    activeOpacity={0.8}
                  >
                    {isSelected && (
                      <MaterialCommunityIcons name="check" size={13} color="#FFFFFF" style={{ marginRight: 3 }} />
                    )}
                    <Text style={[styles.featureChipText, isSelected && styles.featureChipTextSelected]}>
                      {f.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Hiện trạng thực tế của tiện ích */}
            <View style={styles.stepHeaderRow}>
              <Text style={styles.stepTitle}>Hiện trạng thực tế tại chỗ</Text>
              <Text style={styles.stepHint}>Gửi cùng phiếu báo thay đổi</Text>
            </View>
            <View style={styles.featureChipsRow}>
              {(
                [
                  { status: 'Limited' as PublishedFeatureStatus, label: 'Sử dụng hạn chế' },
                  { status: 'NotAvailable' as PublishedFeatureStatus, label: 'Không dùng được / Bị chặn' },
                  { status: 'Available' as PublishedFeatureStatus, label: 'Hoạt động bình thường' },
                ] as const
              ).map((opt) => {
                const isSelected = proposedStatus === opt.status;
                return (
                  <TouchableOpacity
                    key={opt.status}
                    style={[styles.featureChip, isSelected && styles.featureChipSelected]}
                    onPress={() => setProposedStatus(opt.status)}
                    activeOpacity={0.8}
                  >
                    {isSelected && (
                      <MaterialCommunityIcons name="check" size={13} color="#FFFFFF" style={{ marginRight: 3 }} />
                    )}
                    <Text style={[styles.featureChipText, isSelected && styles.featureChipTextSelected]}>
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* 3. Mô tả chi tiết quan sát */}
            <Text style={styles.stepTitle}>3. Mô tả chi tiết quan sát</Text>
            <TextInput
              multiline
              onChangeText={setDescription}
              placeholder="Nhập mô tả điều bạn quan sát thấy..."
              placeholderTextColor="#94A3B8"
              style={styles.descInput}
              textAlignVertical="top"
              value={description}
            />

            {/* 4. Thêm bằng chứng */}
            <View style={styles.stepHeaderRow}>
              <Text style={styles.stepTitle}>4. Thêm bằng chứng</Text>
              <View style={styles.rewardBadge}>
                <MaterialCommunityIcons name="star-circle" size={13} color="#007D78" />
                <Text style={styles.rewardBadgeText}>Ghi điểm khi đủ điều kiện</Text>
              </View>
            </View>
            <View style={styles.evidenceBtnRow}>
              <TouchableOpacity
                style={styles.evidenceActionBtn}
                onPress={() => handleOpenAppCamera('photo')}
                activeOpacity={0.8}
              >
                <MaterialCommunityIcons name="camera-outline" size={16} color="#1E293B" />
                <Text style={styles.evidenceActionText}>Chụp ảnh</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.evidenceActionBtn}
                onPress={() => handleOpenAppCamera('video')}
                activeOpacity={0.8}
              >
                <MaterialCommunityIcons name="video-outline" size={16} color="#1E293B" />
                <Text style={styles.evidenceActionText}>Quay video</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.evidenceActionBtn}
                onPress={handlePickImage}
                activeOpacity={0.8}
              >
                <MaterialCommunityIcons name="image-outline" size={16} color="#1E293B" />
                <Text style={styles.evidenceActionText}>Thư viện</Text>
              </TouchableOpacity>
            </View>
            {isAnalyzingImage && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, backgroundColor: '#f0fdfa', borderRadius: 8, marginBottom: 12 }}>
                <ActivityIndicator size="small" color="#006874" />
                <Text style={{ fontSize: 13, color: '#006874', fontWeight: '500' }}>AI đang phân tích và kiểm tra độ tin cậy ảnh...</Text>
              </View>
            )}

            {/* Attached Evidence Preview */}
            {evidence ? (
              <View style={styles.aiEvidenceCard}>
                <View style={styles.aiEvidenceHeader}>
                  <View style={styles.aiBadgeGroup}>
                    <View style={styles.aiScoreBadge}>
                      <MaterialCommunityIcons
                        name={evidence.mediaType === 'video' ? 'video-outline' : 'image-check-outline'}
                        size={14}
                        color="#0D9488"
                      />
                      <Text style={styles.aiScoreText}>
                        {evidence.mediaType === 'video'
                          ? `Video bằng chứng${evidence.durationSeconds ? ` (${evidence.durationSeconds}s)` : ''}`
                          : evidence.aiScore != null && evidence.aiScore > 0
                            ? `Ảnh bằng chứng · AI ${evidence.aiScore}%`
                            : 'Ảnh bằng chứng'}
                      </Text>
                    </View>
                    {evidence.isUploading ? (
                      <View style={styles.uploadingBadge}>
                        <ActivityIndicator size="small" color="#0284C7" style={{ transform: [{ scale: 0.7 }] }} />
                        <Text style={styles.uploadingText}>Đang tải lên...</Text>
                      </View>
                    ) : (
                      <View style={styles.readyBadge}>
                        <MaterialCommunityIcons name="cloud-check-outline" size={13} color="#059669" />
                        <Text style={styles.readyText}>Sẵn sàng</Text>
                      </View>
                    )}
                  </View>
                  <View style={styles.aiEvidenceHeaderActions}>
                    <TouchableOpacity
                      onPress={() => handleOpenAppCamera(evidence.mediaType === 'video' ? 'video' : 'photo')}
                      style={styles.retakeBtn}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityLabel={evidence.mediaType === 'video' ? 'Quay lại video minh chứng' : 'Chụp lại ảnh minh chứng'}
                    >
                      <MaterialCommunityIcons name="camera-retake-outline" size={13} color="#006874" />
                      <Text style={styles.retakeBtnText}>
                        {evidence.mediaType === 'video' ? 'Quay lại' : 'Chụp lại'}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => setEvidence(null)}
                      style={styles.removeEvidenceBtn}
                      hitSlop={8}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityLabel="Gỡ minh chứng"
                    >
                      <MaterialCommunityIcons name="trash-can-outline" size={16} color="#EF4444" />
                    </TouchableOpacity>
                  </View>
                </View>

                <View style={styles.aiEvidenceBody}>
                  {evidence.mediaType === 'video' ? (
                    <View
                      style={[
                        styles.aiEvidenceThumb,
                        { backgroundColor: '#0F172A', alignItems: 'center', justifyContent: 'center', gap: 4 },
                      ]}
                    >
                      <MaterialCommunityIcons name="video-outline" size={26} color="#FFFFFF" />
                      {evidence.durationSeconds ? (
                        <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#CBD5E1' }}>
                          {evidence.durationSeconds}s
                        </Text>
                      ) : null}
                    </View>
                  ) : (
                    <Image source={{ uri: evidence.uri }} style={styles.aiEvidenceThumb} resizeMode="cover" />
                  )}
                  <View style={styles.aiEvidenceInfo}>
                    <Text style={styles.aiEvidenceTagTitle}>
                      {evidence.mediaType === 'video' ? 'Minh chứng video:' : 'Ghi nhận minh chứng:'}
                    </Text>
                    <View style={styles.aiEvidenceTagsRow}>
                      {evidence.featureTags && evidence.featureTags.length > 0 ? (
                        evidence.featureTags.map((tag) => (
                          <View key={tag} style={styles.aiTagPill}>
                            <Text style={styles.aiTagPillText}>{tag}</Text>
                          </View>
                        ))
                      ) : (
                        <Text style={styles.aiEmptyTagText}>Bằng chứng thực tế</Text>
                      )}
                    </View>
                    {evidence.aiSummary ? (
                      <Text numberOfLines={3} style={styles.aiSummarySnippet}>
                        {evidence.aiSummary}
                      </Text>
                    ) : null}
                  </View>
                </View>
              </View>
            ) : pickedAsset ? (
              <View style={styles.attachmentBox}>
                <View style={styles.attachmentThumbWrapper}>
                  <Image source={{ uri: pickedAsset.uri }} style={styles.attachmentThumb} resizeMode="cover" />
                  <TouchableOpacity
                    style={styles.removeAttachBtn}
                    onPress={() => setPickedAsset(null)}
                    hitSlop={8}
                  >
                    <MaterialCommunityIcons name="close" size={12} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>
                <View style={styles.attachmentCopy}>
                  <View style={styles.attachPill}>
                    <Text style={styles.attachPillText}>1 ảnh đã đính kèm</Text>
                  </View>
                  <Text style={styles.attachHint}>Ảnh thực tế giúp cộng đồng kiểm chứng nhanh hơn.</Text>
                </View>
              </View>
            ) : null}

            {/* Moderator verification note card */}
            <View style={styles.moderatorNoteCard}>
              <MaterialCommunityIcons name="shield-check-outline" size={17} color="#006874" />
              <Text style={styles.moderatorNoteText}>
                Báo cáo sẽ được điều phối viên xác minh trước khi cập nhật bản đồ tiếp cận chung.
              </Text>
            </View>

            {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}
          </ScrollView>

          {/* Bottom Actions: Hủy + Gửi báo cáo */}
          <View style={styles.bottomRow}>
            <TouchableOpacity onPress={resetAndClose} style={styles.cancelBtn} activeOpacity={0.8}>
              <Text style={styles.cancelBtnText}>Hủy</Text>
            </TouchableOpacity>
            <TouchableOpacity
              disabled={submitting || isAnalyzingImage}
              onPress={() => void submit()}
              style={[styles.submitBtn, (submitting || isAnalyzingImage) && styles.disabled]}
              activeOpacity={0.88}
            >
              {submitting ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <>
                  <Text style={styles.submitBtnText}>Gửi báo cáo</Text>
                  <MaterialCommunityIcons name="send-outline" size={16} color="#FFFFFF" />
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    maxHeight: '92%',
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 24,
  },
  handleContainer: {
    alignItems: 'center',
    paddingVertical: 6,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#CBD5E1',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
    marginBottom: 8,
  },
  locationPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#E8FAF6',
    borderWidth: 1,
    borderColor: '#99F6E4',
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 5,
    maxWidth: '85%',
  },
  locationPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#006874',
  },
  closeButton: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mainTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0F172A',
    marginBottom: 2,
  },
  mainSub: {
    fontSize: 12,
    color: '#64748B',
    marginBottom: 14,
  },
  scrollContent: {
    paddingBottom: 16,
  },
  stepHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    marginBottom: 8,
  },
  stepTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#1E293B',
    marginTop: 6,
    marginBottom: 6,
  },
  stepHint: {
    fontSize: 11.5,
    color: '#94A3B8',
  },
  reasonGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  reasonCard: {
    width: '48.5%',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 10,
  },
  reasonCardSelected: {
    borderColor: '#006874',
    backgroundColor: '#F0FDFA',
    borderWidth: 1.5,
  },
  reasonCardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  reasonCardTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1E293B',
  },
  reasonCardTitleSelected: {
    color: '#006874',
    fontWeight: '800',
  },
  reasonCardSub: {
    fontSize: 10.5,
    color: '#94A3B8',
  },
  featureChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 10,
  },
  featureChip: {
    backgroundColor: '#F1F5F9',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 7,
    flexDirection: 'row',
    alignItems: 'center',
  },
  featureChipSelected: {
    backgroundColor: '#006874',
  },
  featureChipText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#475569',
  },
  featureChipTextSelected: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  descInput: {
    backgroundColor: '#FFFFFF',
    borderColor: '#E2E8F0',
    borderWidth: 1,
    borderRadius: 14,
    minHeight: 70,
    padding: 10,
    fontSize: 12.5,
    color: '#1E293B',
    lineHeight: 18,
    marginBottom: 10,
  },
  rewardBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  rewardBadgeText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#006874',
  },
  evidenceBtnRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  evidenceActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  evidenceActionText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#334155',
  },
  attachmentBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#CCFBF1',
    borderRadius: 14,
    padding: 10,
    gap: 10,
    marginBottom: 10,
  },
  attachmentThumbWrapper: {
    width: 46,
    height: 46,
    borderRadius: 8,
    overflow: 'hidden',
    position: 'relative',
  },
  attachmentThumb: {
    width: '100%',
    height: '100%',
  },
  removeAttachBtn: {
    position: 'absolute',
    top: 2,
    right: 2,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#DC2626',
    alignItems: 'center',
    justifyContent: 'center',
  },
  attachmentCopy: {
    flex: 1,
  },
  attachPill: {
    alignSelf: 'flex-start',
    backgroundColor: '#CCFBF1',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginBottom: 3,
  },
  attachPillText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#0F766E',
  },
  attachHint: {
    fontSize: 10.5,
    color: '#64748B',
    lineHeight: 14,
  },
  moderatorNoteCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 10,
    marginBottom: 10,
  },
  moderatorNoteText: {
    flex: 1,
    fontSize: 11,
    color: '#475569',
    lineHeight: 15,
  },
  errorText: {
    color: '#DC2626',
    fontSize: 12,
    marginTop: 4,
  },
  bottomRow: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 10,
  },
  cancelBtn: {
    width: 72,
    height: 44,
    borderRadius: 14,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#475569',
  },
  submitBtn: {
    flex: 1,
    height: 44,
    borderRadius: 14,
    backgroundColor: '#006874',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  submitBtnText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  disabled: {
    opacity: 0.55,
  },
  aiEvidenceCard: {
    backgroundColor: '#F0FDFA',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#99F6E4',
    padding: 12,
    marginBottom: 12,
  },
  aiEvidenceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  aiBadgeGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  uploadingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
    gap: 3,
  },
  uploadingText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#0284C7',
  },
  readyBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
    gap: 3,
  },
  readyText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#059669',
  },
  aiScoreBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#CCFBF1',
    borderWidth: 1,
    borderColor: '#5EEAD4',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    gap: 4,
  },
  aiScoreText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#0F766E',
  },
  aiEvidenceHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  retakeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#E0F2FE',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 8,
  },
  retakeBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0369A1',
  },
  removeEvidenceBtn: {
    padding: 4,
  },
  aiEvidenceBody: {
    flexDirection: 'row',
    gap: 12,
  },
  aiEvidenceThumb: {
    width: 80,
    height: 80,
    borderRadius: 10,
    backgroundColor: '#E2E8F0',
  },
  aiEvidenceInfo: {
    flex: 1,
    justifyContent: 'center',
  },
  aiEvidenceTagTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: '#334155',
    marginBottom: 4,
  },
  aiEvidenceTagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    marginBottom: 4,
  },
  aiTagPill: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CCFBF1',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  aiTagPillText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#0F766E',
  },
  aiEmptyTagText: {
    fontSize: 10,
    color: '#94A3B8',
    fontStyle: 'italic',
  },
  aiSummarySnippet: {
    fontSize: 10.5,
    color: '#475569',
    lineHeight: 14,
    marginTop: 2,
  },
  existingReportBanner: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
    gap: 6,
  },
  existingReportHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  existingReportTitle: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '700',
    color: '#92400E',
  },
  existingReportHint: {
    fontSize: 11.5,
    color: '#78350F',
    lineHeight: 16,
  },
  existingReportLinkBtn: {
    alignSelf: 'flex-start',
    paddingVertical: 4,
  },
  existingReportLinkText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#006874',
  },
});