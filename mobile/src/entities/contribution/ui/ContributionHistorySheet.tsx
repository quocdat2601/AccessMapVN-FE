import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '@/shared/ui/AppText';
import { Image } from 'expo-image';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { apiClient, createUuidV4 } from '@/shared/api/client';
import { useAuth } from '@/features/auth';
import { getOwnerReputation, reputationFeedback, withReputationOwner } from '@/features/auth/model/reputation';
import { useReputationRead } from '@/features/auth/model/useReputationRead';
import {
  fetchSubmissionStatus,
  loadContributionRecords,
  normalizeBackendSubmissionStatus,
  updateContributionRecordStatus,
} from '../model/store';
import type { ContributionSubmissionRecord } from '../model/types';

interface ContributionHistorySheetProps {
  visible: boolean;
  onClose: () => void;
}

const FEATURE_LABEL_MAP: Record<string, string> = {
  EntranceDoor: 'Cửa ra vào',
  Ramp: 'Ram dốc',
  Elevator: 'Thang máy',
  AccessibleRestroom: 'Nhà vệ sinh tiếp cận',
  door_width_ok: 'Cửa ra vào',
  door_threshold_flat: 'Ngạch cửa phẳng',
  door_lever_handle: 'Cửa tự động / tay gạt',
  exterior_ramp_present: 'Ram dốc',
  ramp_slope_comfortable: 'Độ dốc thoải',
  steps_present: 'Bậc tam cấp / Cầu thang',
  elevator_accessible: 'Thang máy',
  elevator_present: 'Thang máy',
  restroom_accessible_stall: 'Nhà vệ sinh tiếp cận',
  accessible_restroom_sign: 'Nhà vệ sinh tiếp cận',
  restroom_grab_bars: 'Tay vịn bồn cầu',
  restroom_sink_clearance: 'Khoảng trống gầm bồn rửa',
  tactile_paving_guiding: 'Gạch dẫn hướng',
  tactile_paving_warning: 'Gạch cảnh báo',
  tactile_paving_blocked: 'Lối xúc giác bị chặn',
  overhead_clearance_ok: 'Lối đi thông thoáng',
  braille_signage_present: 'Chữ nổi Braille',
  audible_signal_present: 'Âm thanh thông báo',
  parking_accessible_space: 'Đỗ xe ưu tiên NKT',
  counter_lowered_section: 'Quầy phục vụ hạ thấp',
};

function formatFeatureTag(tag: string): string {
  return FEATURE_LABEL_MAP[tag] ?? tag;
}

export function ContributionHistorySheet(props: ContributionHistorySheetProps) {
  const { user } = useAuth();
  return <ContributionHistory key={user?.id ?? 'guest'} {...props} />;
}

function ContributionHistory({ visible, onClose }: ContributionHistorySheetProps) {
  const { state: reputation, reload: reloadReputation, userId } = useReputationRead(getOwnerReputation, visible);
  const ownerRep = reputation.data;
  const [items, setItems] = useState<ContributionSubmissionRecord[]>([]);
  const [failedThumbs, setFailedThumbs] = useState<Record<string, boolean>>({});
  const [isLoading, setIsLoading] = useState(false);
  const [actionInProgressId, setActionInProgressId] = useState<string | null>(null);

  const [historyError, setHistoryError] = useState(false);
  const request = useRef<AbortController | null>(null);
  const fetchRecords = useCallback(async () => {
    if (!visible || !userId) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setIsLoading(true);
    setHistoryError(false);
    setItems([]);

    try {
      const { records, failed } = await withReputationOwner(userId, signal, async () => {
        const local = await loadContributionRecords(false, userId);
        const localMap = new Map(local.map((r) => [r.id, r]));
        const res = await apiClient.get<any>('/api/v1/submissions/mine', { auth: 'required', signal }).catch(() => null);
        if (res === null) return { records: local, failed: true };
        const rows: any[] = Array.isArray(res)
          ? res
          : Array.isArray(res?.items)
            ? res.items
            : [];
        const mapped: ContributionSubmissionRecord[] = rows.map((r) => {
          const id = String(r.submissionId || r.id || r.submission_code || '');
          const localItem = localMap.get(id);
          const status = normalizeBackendSubmissionStatus(r.status);
          const submissionCode =
            r.submission_code || r.submissionCode
              ? String(r.submission_code || r.submissionCode)
              : localItem?.submissionCode;
          const localSafeMediaUri =
            localItem?.mediaUri &&
            (localItem.mediaUri.startsWith('file://') ||
              localItem.mediaUri.startsWith('data:') ||
              localItem.mediaUri.includes('X-Amz-Signature'))
              ? localItem.mediaUri
              : '';
          const mediaUri =
            r.previewMediaUrl ||
            (r.media_urls && r.media_urls[0]) ||
            (r.mediaUrls && r.mediaUrls[0]) ||
            localSafeMediaUri;
          const mediaType: 'photo' | 'video' =
            r.previewMediaType === 'video' || localItem?.mediaType === 'video' ? 'video' : 'photo';

          return {
            id,
            submissionCode,
            locationId: String(r.locationId || r.place_id || r.placeId || localItem?.locationId || ''),
            locationName: String(
              r.location_name || r.locationName || localItem?.locationName || submissionCode || 'Địa điểm khảo sát'
            ),
            mediaUri,
            mediaType,
            featureTags:
              (Array.isArray(r.feature_tags) && r.feature_tags) ||
              (Array.isArray(r.featureTags) && r.featureTags) ||
              localItem?.featureTags ||
              [],
            textDescription: r.text_description || r.textDescription || localItem?.textDescription,
            status,
            confidenceScore: Number(r.confidence_score ?? r.confidenceScore ?? localItem?.confidenceScore ?? 0),
            pointsAwarded: 0,
            createdAt: r.createdAt
              ? new Date(r.createdAt).getTime()
              : r.created_at
                ? new Date(r.created_at).getTime()
                : localItem?.createdAt ?? Date.now(),
            revision: r.revision ?? localItem?.revision ?? 1,
            resubmissionCount: r.resubmission_count ?? r.resubmissionCount ?? localItem?.resubmissionCount ?? 0,
            moderatorNote: r.moderator_note || r.moderatorNote || localItem?.moderatorNote,
          };
        });

        const records = await Promise.all(
          mapped.map(async (item) => {
            if (item.status === 'AwaitingMoreInfo' && !item.moderatorNote) {
              const detail = await fetchSubmissionStatus(item.id);
              if (detail?.informationRequestReason) {
                return { ...item, moderatorNote: detail.informationRequestReason };
              }
            }
            return item;
          })
        );
        return { records: records.length ? records : local, failed: false };
      });
      if (signal.aborted) return;
      for (const item of records) {
        updateContributionRecordStatus(item.id, {
          status: item.status,
          submissionCode: item.submissionCode,
          revision: item.revision,
          resubmissionCount: item.resubmissionCount,
          moderatorNote: item.moderatorNote,
        });
      }

      setFailedThumbs({});
      setItems(records);
      setHistoryError(failed);
    } catch {
      if (!signal.aborted) setHistoryError(true);
    } finally {
      if (!signal.aborted) setIsLoading(false);
    }
  }, [userId, visible]);

  useEffect(() => {
    const timer = setTimeout(() => void fetchRecords(), 0);
    return () => { clearTimeout(timer); request.current?.abort(); };
  }, [fetchRecords]);

  const handleCancelSubmission = (item: ContributionSubmissionRecord) => {
    Alert.alert(
      'Hủy hồ sơ đóng góp',
      `Bạn có chắc chắn muốn hủy hồ sơ tại "${item.locationName}" không? Thao tác này không thể hoàn tác.`,
      [
        { text: 'Không', style: 'cancel' },
        {
          text: 'Hủy hồ sơ',
          style: 'destructive',
          onPress: async () => {
            setActionInProgressId(item.id);
            try {
              const opKey = createUuidV4();
              await apiClient.post(
                `/api/v1/submissions/${encodeURIComponent(item.id)}/cancel`,
                { reason: 'Người đóng góp hủy hồ sơ.' },
                { auth: 'required', idempotencyKey: opKey }
              );
              setItems((prev) =>
                prev.map((sub) =>
                  sub.id === item.id ? { ...sub, status: 'Cancelled' as const } : sub
                )
              );
              Alert.alert('Thành công', 'Đã hủy hồ sơ đóng góp.');
            } catch (err) {
              Alert.alert(
                'Không thể hủy hồ sơ',
                err instanceof Error ? err.message : 'Vui lòng thử lại sau.'
              );
            } finally {
              setActionInProgressId(null);
            }
          },
        },
      ]
    );
  };

  const handleResubmit = (item: ContributionSubmissionRecord) => {
    Alert.prompt
      ? Alert.prompt(
          'Nộp lại minh chứng bổ sung',
          `Hồ sơ: ${item.locationName}\nNhập ghi chú bổ sung minh chứng (tối đa 3 lần nộp lại, hiện tại: ${item.resubmissionCount || 0}/3):`,
          async (text) => {
            if (!text) return;
            await submitResubmission(item, text);
          },
          'plain-text',
          'Đã chụp lại góc chính diện lối vào theo yêu cầu.'
        )
      : Alert.alert(
          'Nộp lại minh chứng',
          `Hồ sơ "${item.locationName}" sẽ được gửi lại kiểm duyệt kèm minh chứng bổ sung (lần ${(item.resubmissionCount || 0) + 1}/3).`,
          [
            { text: 'Hủy', style: 'cancel' },
            {
              text: 'Gửi lại ngay',
              onPress: async () => {
                await submitResubmission(item, 'Đã cập nhật minh chứng bổ sung.');
              },
            },
          ]
        );
  };

  const submitResubmission = async (item: ContributionSubmissionRecord, note: string) => {
    setActionInProgressId(item.id);
    try {
      const opKey = createUuidV4();
      const statusDetail = await apiClient
        .get<{ submission?: { version?: number; revision?: number } }>(
          `/api/v1/submissions/${encodeURIComponent(item.id)}/status`,
          { auth: 'required' }
        )
        .catch(() => null);
      const expectedVersion = statusDetail?.submission?.version;
      await apiClient.post(
        `/api/v1/submissions/${encodeURIComponent(item.id)}/resubmit`,
        {
          expectedRevision: statusDetail?.submission?.revision ?? item.revision ?? 1,
          mediaIds: [],
          accessibilityClaims: [
            { featureType: 'Ramp', claimedStatus: 'Unknown', description: note },
          ],
          textDescription: `${item.textDescription || ''} [Bổ sung]: ${note}`,
          contributorNote: note,
        },
        {
          auth: 'required',
          idempotencyKey: opKey,
          ...(expectedVersion ? { headers: { 'If-Match': `"${expectedVersion}"` } } : {}),
        }
      );
      setItems((prev) =>
        prev.map((sub) =>
          sub.id === item.id
            ? {
                ...sub,
                status: 'Submitted' as const,
                revision: (sub.revision || 1) + 1,
                resubmissionCount: (sub.resubmissionCount || 0) + 1,
                moderatorNote: undefined,
              }
            : sub
        )
      );
      Alert.alert('Thành công', 'Hồ sơ đã được gửi lại và đang chờ duyệt!');
    } catch (err) {
      Alert.alert(
        'Không thể nộp lại hồ sơ',
        err instanceof Error ? err.message : 'Vui lòng kiểm tra kết nối và thử lại.'
      );
    } finally {
      setActionInProgressId(null);
    }
  };

  const renderStatusBadge = (status: string) => {
    switch (status) {
      case 'Published':
      case 'Auto-Verified':
        return (
          <View style={[styles.statusBadge, { backgroundColor: '#ECFDF5' }]}>
            <Ionicons name="checkmark-circle" size={13} color="#059669" />
            <Text style={[styles.statusText, { color: '#059669' }]}>
              Đã xuất bản
            </Text>
          </View>
        );
      case 'AwaitingMoreInfo':
      case 'NeedsSupplement':
        return (
          <View style={[styles.statusBadge, { backgroundColor: '#FEF3C7' }]}>
            <Ionicons name="alert-circle" size={13} color="#D97706" />
            <Text style={[styles.statusText, { color: '#D97706', fontWeight: '800' }]}>
              Cần bổ sung ảnh / minh chứng
            </Text>
          </View>
        );
      case 'AIProcessing':
        return (
          <View style={[styles.statusBadge, { backgroundColor: '#EFF6FF' }]}>
            <Ionicons name="sparkles-outline" size={13} color="#2563EB" />
            <Text style={[styles.statusText, { color: '#2563EB' }]}>
              AI đang kiểm định
            </Text>
          </View>
        );
      case 'PendingModeration':
      case 'Pending Moderation':
      case 'Submitted':
        return (
          <View style={[styles.statusBadge, { backgroundColor: '#EFF6FF' }]}>
            <Ionicons name="time-outline" size={13} color="#2563EB" />
            <Text style={[styles.statusText, { color: '#2563EB' }]}>
              Đang chờ kiểm duyệt
            </Text>
          </View>
        );
      case 'Cancelled':
        return (
          <View style={[styles.statusBadge, { backgroundColor: '#F1F5F9' }]}>
            <Ionicons name="close-circle-outline" size={13} color="#64748B" />
            <Text style={[styles.statusText, { color: '#64748B' }]}>
              Đã hủy
            </Text>
          </View>
        );
      case 'Rejected':
        return (
          <View style={[styles.statusBadge, { backgroundColor: '#FEE2E2' }]}>
            <Ionicons name="close-circle" size={13} color="#DC2626" />
            <Text style={[styles.statusText, { color: '#DC2626' }]}>
              Không duyệt
            </Text>
          </View>
        );
      default:
        return (
          <View style={styles.statusBadge}>
            <Text style={styles.statusText}>{status}</Text>
          </View>
        );
    }
  };

  const displayPoints = ownerRep?.reputationPoints ?? '—';
  const summaryTitle = ownerRep
    ? ownerRep.rankLabel && ownerRep.rankLabel !== 'Unranked'
      ? `Xếp hạng ${ownerRep.rankLabel} · Uy tín ${ownerRep.accountStandingScore}/100`
      : `Uy tín ${ownerRep.accountStandingScore}/100`
    : reputationFeedback[reputation.status];

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={styles.scrim} onPress={onClose} />
        <View style={styles.sheet}>
          {/* Handle bar */}
          <View style={styles.handleBar} />

          {/* Header */}
          <View style={styles.headerRow}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.title}>Đóng góp của tôi</Text>
              <Text style={styles.subtitle}>Theo dõi tiến độ duyệt và bổ sung minh chứng</Text>
            </View>
            <View style={styles.headerActions}>
              <Pressable
                style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
                onPress={() => {
                  void fetchRecords();
                  void reloadReputation();
                }}
                disabled={isLoading}
                accessibilityRole="button"
                accessibilityLabel="Làm mới danh sách hồ sơ"
                hitSlop={6}
              >
                {isLoading ? (
                  <ActivityIndicator size="small" color="#004F58" />
                ) : (
                  <MaterialCommunityIcons name="refresh" size={20} color="#475569" />
                )}
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel="Đóng lịch sử đóng góp"
                hitSlop={6}
              >
                <MaterialCommunityIcons name="close" size={20} color="#475569" />
              </Pressable>
            </View>
          </View>

          {/* Summary Card */}
          <View style={styles.summaryCard}>
            <View style={styles.summaryLeft}>
              <MaterialCommunityIcons name="shield-star" size={30} color="#f59e0b" />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.summaryTier}>{summaryTitle}</Text>
                <Text style={styles.summarySub}>
                  {items.length} lượt đóng góp · Dữ liệu đối chiếu QCVN 10:2024/BXD
                </Text>
              </View>
            </View>
            <View style={styles.expBadge}>
              <Text style={styles.expVal}>{displayPoints}</Text>
              <Text style={styles.expUnit}>ĐIỂM</Text>
            </View>
          </View>

          {/* Content List */}
          <ScrollView
            style={styles.list}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
          >
            {historyError && <Text style={styles.summaryTier} accessibilityLiveRegion="polite">Không thể tải hồ sơ. Vui lòng thử lại.</Text>}
            {isLoading ? (
              <View style={styles.loadingBox}>
                <ActivityIndicator size="small" color="#004F58" />
                <Text style={styles.loadingText}>Đang tải lịch sử hồ sơ...</Text>
              </View>
            ) : items.length === 0 ? (
              <View style={styles.emptyState}>
                <MaterialCommunityIcons name="camera-plus-outline" size={48} color="#94a3b8" />
                <Text style={styles.emptyTitle}>Chưa có đóng góp nào</Text>
                <Text style={styles.emptyDesc}>
                  Hãy chụp ảnh ram dốc, lối vào hoặc thang máy tiếp cận trên bản đồ để đóng góp dữ liệu chính xác cho cộng đồng!
                </Text>
              </View>
            ) : (
              items.map((item) => {
                const isNeedsSupplement = item.status === 'AwaitingMoreInfo';
                const isOperating = actionInProgressId === item.id;
                const displayCode =
                  item.submissionCode || (item.id.startsWith('AMV-') ? item.id : null);

                return (
                  <View key={item.id} style={styles.card}>
                    <View style={styles.cardHeader}>
                      {item.mediaType === 'photo' && item.mediaUri && !failedThumbs[item.id] ? (
                        <Image
                          source={{ uri: item.mediaUri }}
                          style={styles.thumbnail}
                          contentFit="cover"
                          onError={() =>
                            setFailedThumbs((prev) => (prev[item.id] ? prev : { ...prev, [item.id]: true }))
                          }
                        />
                      ) : item.mediaType === 'video' ? (
                        <View style={styles.thumbnailFallback}>
                          <MaterialCommunityIcons name="video" size={24} color="#38bdf8" />
                        </View>
                      ) : (
                        <View style={[styles.thumbnailFallback, styles.thumbnailPhotoFallback]}>
                          <MaterialCommunityIcons name="image-outline" size={24} color="#64748b" />
                        </View>
                      )}
                      <View style={styles.cardMeta}>
                        <View style={styles.locationTitleRow}>
                          <Text style={styles.locationName} numberOfLines={1}>
                            {item.locationName}
                          </Text>
                          {displayCode ? (
                            <View style={styles.codePill}>
                              <Text style={styles.codePillText}>{displayCode}</Text>
                            </View>
                          ) : null}
                          {item.revision && item.revision > 1 && (
                            <View style={styles.revisionPill}>
                              <Text style={styles.revisionText}>Rev {item.revision}</Text>
                            </View>
                          )}
                        </View>

                        <Text style={styles.timestamp}>
                          {new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · {new Date(item.createdAt).toLocaleDateString('vi-VN')}
                        </Text>

                        <View style={styles.statusRow}>
                          {renderStatusBadge(item.status)}
                        </View>
                      </View>
                    </View>

                    {/* Needs Supplement (AwaitingMoreInfo) Notice & Actions */}
                    {isNeedsSupplement && (
                      <View style={styles.supplementBox}>
                        <View style={styles.supplementHeader}>
                          <Ionicons name="chatbubble-ellipses-outline" size={16} color="#D97706" />
                          <Text style={styles.supplementTitle}>Yêu cầu từ Kiểm duyệt viên:</Text>
                        </View>
                        <Text style={styles.supplementNote}>
                          "{item.moderatorNote || 'Ảnh chụp chưa thấy rõ độ dốc lối đi. Vui lòng gửi lại ảnh chụp toàn cảnh chính diện.'}"
                        </Text>

                        <View style={styles.supplementActionRow}>
                          <Pressable
                            style={({ pressed }) => [
                              styles.resubmitBtn,
                              isOperating && { opacity: 0.6 },
                              pressed && styles.pressed,
                            ]}
                            onPress={() => handleResubmit(item)}
                            disabled={isOperating}
                            accessibilityRole="button"
                            accessibilityLabel={`Nộp lại minh chứng cho ${item.locationName}`}
                          >
                            <Ionicons name="camera" size={15} color="#FFFFFF" />
                            <Text style={styles.resubmitBtnText}>
                              Nộp lại minh chứng (Rev {(item.revision || 1) + 1})
                            </Text>
                          </Pressable>

                          <Pressable
                            style={({ pressed }) => [
                              styles.cancelBtn,
                              isOperating && { opacity: 0.6 },
                              pressed && styles.pressed,
                            ]}
                            onPress={() => handleCancelSubmission(item)}
                            disabled={isOperating}
                            accessibilityRole="button"
                            accessibilityLabel={`Hủy hồ sơ ${item.locationName}`}
                          >
                            <Ionicons name="close" size={15} color="#EF4444" />
                            <Text style={styles.cancelBtnText}>Hủy</Text>
                          </Pressable>
                        </View>
                      </View>
                    )}
                    {/* Confirmed Feature Tags */}
                    {item.featureTags && item.featureTags.length > 0 ? (
                      <View style={styles.tagsRow}>
                        {item.featureTags.map((t) => (
                          <View key={t} style={styles.tagChip}>
                            <Text style={styles.tagText}>{formatFeatureTag(t)}</Text>
                          </View>
                        ))}
                      </View>
                    ) : null}

                    {/* Notes / Description */}
                    {item.textDescription && !isNeedsSupplement ? (
                      <Text style={styles.noteQuote} numberOfLines={2}>
                        "{item.textDescription}"
                      </Text>
                    ) : null}
                  </View>
                );
              })
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.6)',
    justifyContent: 'flex-end',
  },
  scrim: {
    flex: 1,
  },
  sheet: {
    maxHeight: '85%',
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 10,
    paddingHorizontal: 18,
    paddingBottom: 32,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 20,
  },
  handleBar: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#cbd5e1',
    alignSelf: 'center',
    marginBottom: 12,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0f172a',
  },
  subtitle: {
    fontSize: 11.5,
    color: '#64748b',
    marginTop: 2,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.78,
  },
  summaryCard: {
    backgroundColor: '#f8fafc',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 14,
  },
  summaryLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  summaryTier: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
  },
  summarySub: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
  },
  expBadge: {
    backgroundColor: '#004f58',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    alignItems: 'center',
  },
  expVal: {
    color: '#facc15',
    fontSize: 14,
    fontWeight: '800',
  },
  expUnit: {
    color: '#8ee9dc',
    fontSize: 9.5,
    fontWeight: '700',
  },
  list: {
    maxHeight: 440,
  },
  listContent: {
    paddingBottom: 24,
    gap: 12,
  },
  loadingBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 24,
  },
  loadingText: {
    fontSize: 13,
    color: '#64748b',
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 36,
    paddingHorizontal: 16,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#334155',
  },
  emptyDesc: {
    fontSize: 12.5,
    color: '#64748b',
    textAlign: 'center',
    lineHeight: 18,
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 12,
    gap: 10,
  },
  cardHeader: {
    flexDirection: 'row',
    gap: 12,
  },
  thumbnail: {
    width: 60,
    height: 60,
    borderRadius: 10,
    backgroundColor: '#f1f5f9',
  },
  thumbnailFallback: {
    width: 60,
    height: 60,
    borderRadius: 10,
    backgroundColor: '#e0f2fe',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbnailPhotoFallback: {
    backgroundColor: '#f1f5f9',
  },
  cardMeta: {
    flex: 1,
    justifyContent: 'center',
  },
  locationTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  locationName: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    color: '#0f172a',
  },
  codePill: {
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 6,
  },
  codePillText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#334155',
  },
  revisionPill: {
    backgroundColor: '#E6F8F5',
    borderWidth: 1,
    borderColor: '#99F6E4',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
  },
  revisionText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#004F58',
  },
  timestamp: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
  },
  statusRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 6,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ecfdf5',
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 6,
  },
  statusText: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#059669',
  },
  itemExp: {
    fontSize: 12,
    fontWeight: '800',
    color: '#d97706',
  },
  supplementBox: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 10,
    padding: 10,
    gap: 6,
  },
  supplementHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  supplementTitle: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#92400E',
  },
  supplementNote: {
    fontSize: 11.5,
    fontStyle: 'italic',
    color: '#78350F',
    lineHeight: 16,
  },
  supplementActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  resubmitBtn: {
    flex: 1,
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#004F58',
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  resubmitBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  cancelBtn: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#FECACA',
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  cancelBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#DC2626',
  },
  tagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
  },
  tagChip: {
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  tagText: {
    fontSize: 11,
    color: '#475569',
    fontWeight: '500',
  },
  noteQuote: {
    fontSize: 11.5,
    fontStyle: 'italic',
    color: '#64748b',
    backgroundColor: '#f8fafc',
    padding: 6,
    borderRadius: 6,
  },
});
