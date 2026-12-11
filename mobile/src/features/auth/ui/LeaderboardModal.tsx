import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Text } from '@/shared/ui/AppText';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '@/shared/theme';
import {
  appendScoreHistory,
  DEFAULT_REPUTATION_POLICY_SUMMARY,
  formatAccuracy,
  getLeaderboard,
  getOwnerReputation,
  getPublicLeaderboard,
  getReputationPolicySummary,
  reputationError,
  reputationFeedback,
  scoreSourceLabel,
  type LeaderboardEntry,
  type OwnerReputation,
  type ReputationPolicySummary,
} from '../model/reputation';
import { useReputationRead } from '../model/useReputationRead';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 0) return 'TV';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  const first = parts[0][0];
  const last = parts[parts.length - 1][0];
  return `${first}${last}`.toUpperCase();
}

/**
 * Animated Skeleton Shimmer Placeholder
 */
function LeaderboardSkeleton() {
  const pulseAnim = useRef(new Animated.Value(0.35)).current;

  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 0.85,
          duration: 750,
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 0.35,
          duration: 750,
          useNativeDriver: true,
        }),
      ])
    );
    animation.start();
    return () => animation.stop();
  }, [pulseAnim]);

  return (
    <View style={styles.skeletonContainer}>
      {/* Policy Card Skeleton */}
      <Animated.View style={[styles.skeletonPolicyCard, { opacity: pulseAnim }]} />

      {/* Podium Skeleton */}
      <View style={styles.skeletonPodiumWrapper}>
        <Animated.View style={[styles.skeletonPodiumCol, { height: 160, opacity: pulseAnim }]} />
        <Animated.View style={[styles.skeletonPodiumCol, { height: 190, opacity: pulseAnim }]} />
        <Animated.View style={[styles.skeletonPodiumCol, { height: 145, opacity: pulseAnim }]} />
      </View>

      {/* List Row Skeletons */}
      {[1, 2, 3, 4].map((key) => (
        <Animated.View key={key} style={[styles.skeletonRow, { opacity: pulseAnim }]} />
      ))}
    </View>
  );
}

/**
 * Empty State Component with Call-To-Action
 */
interface LeaderboardEmptyStateProps {
  isGuest?: boolean;
  onStartContribution?: () => void;
  onLoginPress?: () => void;
}

function LeaderboardEmptyState({
  isGuest = false,
  onStartContribution,
  onLoginPress,
}: LeaderboardEmptyStateProps) {
  return (
    <View style={styles.emptyContainer}>
      <View style={styles.emptyIconCircle}>
        <MaterialCommunityIcons
          name={isGuest ? 'account-lock-outline' : 'trophy-outline'}
          size={48}
          color="#006874"
        />
      </View>
      <Text style={styles.emptyTitle}>
        {isGuest ? 'Đăng nhập để xem Bảng xếp hạng' : 'Chưa có dữ liệu bảng xếp hạng'}
      </Text>
      <Text style={styles.emptySubtitle}>
        {isGuest
          ? 'Bảng xếp hạng uy tín cộng đồng yêu cầu phiên đăng nhập xác thực. Hãy đăng nhập để theo dõi Top thành viên và tích lũy điểm danh vọng!'
          : 'Hãy là người tiên phong khảo sát tiếp cận và đóng góp vị trí để vinh danh trên bục vàng uy tín cộng đồng!'}
      </Text>
      {isGuest && onLoginPress ? (
        <TouchableOpacity
          style={styles.emptyActionBtn}
          onPress={onLoginPress}
          activeOpacity={0.85}
        >
          <Ionicons name="log-in-outline" size={18} color="#FFFFFF" />
          <Text style={styles.emptyActionBtnText}>Đăng nhập ngay</Text>
        </TouchableOpacity>
      ) : (
        onStartContribution && (
          <TouchableOpacity
            style={styles.emptyActionBtn}
            onPress={onStartContribution}
            activeOpacity={0.85}
          >
            <Ionicons name="add-circle" size={18} color="#FFFFFF" />
            <Text style={styles.emptyActionBtnText}>Bắt đầu đóng góp ngay</Text>
          </TouchableOpacity>
        )
      )}
    </View>
  );
}

/**
 * Top 3 Podium Component
 */
interface LeaderboardPodiumProps {
  top3: LeaderboardEntry[];
}

function LeaderboardPodium({ top3 }: LeaderboardPodiumProps) {
  if (top3.length === 0) return null;

  const rank1 = top3.find((item) => item.rank === 1);
  const rank2 = top3.find((item) => item.rank === 2);
  const rank3 = top3.find((item) => item.rank === 3);

  return (
    <View style={styles.podiumContainer}>
      <View style={styles.podiumHeaderBadge}>
        <MaterialCommunityIcons name="crown" size={16} color="#D97706" />
        <Text style={styles.podiumHeaderText}>VINH DANH TOP 3 XUẤT SẮC</Text>
      </View>

      <View style={styles.podiumRow}>
        {/* RANK 2 - SILVER (LEFT) */}
        {rank2 ? (
          <View style={styles.podiumColumn}>
            <View style={styles.avatarWrapper}>
              <View style={[styles.avatarCircle, styles.silverAvatar]}>
                <Text style={styles.avatarInitials}>{getInitials(rank2.displayName)}</Text>
              </View>
              <View style={[styles.podiumMedalBadge, styles.silverMedal]}>
                <MaterialCommunityIcons name="medal" size={12} color="#475569" />
                <Text style={styles.silverMedalText}>2</Text>
              </View>
            </View>
            <Text style={styles.podiumName} numberOfLines={2}>{rank2.displayName}</Text>
            <View style={[styles.podiumScorePill, styles.silverScorePill]}>
              <Text style={styles.silverScoreText}>{rank2.reputationPoints}</Text>
              <Text style={styles.podiumScoreLabel}>danh vọng</Text>
            </View>
            <Text style={styles.podiumSubText}>
              {rank2.rankBadge}
            </Text>
            {/* Step Base */}
            <View style={[styles.stepBase, styles.silverStep]}>
              <Text style={styles.silverStepNum}>2</Text>
              <Text style={styles.stepTitle}>Á Quân 1</Text>
            </View>
          </View>
        ) : (
          <View style={[styles.podiumColumn, { opacity: 0.3 }]} />
        )}

        {/* RANK 1 - GOLD (CENTER, ELEVATED) */}
        {rank1 && (
          <View style={[styles.podiumColumn, styles.goldColumn]}>
            <View style={styles.crownFloating}>
              <MaterialCommunityIcons name="crown" size={24} color="#D97706" />
            </View>
            <View style={[styles.avatarWrapper, styles.avatarWrapperFirst]}>
              <View style={[styles.avatarCircle, styles.goldAvatar]}>
                <Text style={[styles.avatarInitials, styles.goldInitials]}>
                  {getInitials(rank1.displayName)}
                </Text>
              </View>
              <View style={[styles.podiumMedalBadge, styles.goldMedal]}>
                <MaterialCommunityIcons name="trophy" size={13} color="#B45309" />
                <Text style={styles.goldMedalText}>1</Text>
              </View>
            </View>
            <Text style={[styles.podiumName, styles.goldName]} numberOfLines={2}>
              {rank1.displayName}
            </Text>
            <View style={[styles.podiumScorePill, styles.goldScorePill]}>
              <Text style={styles.goldScoreText}>{rank1.reputationPoints}</Text>
              <Text style={styles.goldScoreLabel}>danh vọng</Text>
            </View>
            <Text style={[styles.podiumSubText, styles.goldSubText]}>
              {rank1.rankBadge}
            </Text>
            {/* Step Base */}
            <View style={[styles.stepBase, styles.goldStep]}>
              <Text style={styles.goldStepNum}>1</Text>
              <Text style={styles.goldStepTitle}>Quán Quân</Text>
            </View>
          </View>
        )}

        {/* RANK 3 - BRONZE (RIGHT) */}
        {rank3 ? (
          <View style={styles.podiumColumn}>
            <View style={styles.avatarWrapper}>
              <View style={[styles.avatarCircle, styles.bronzeAvatar]}>
                <Text style={styles.avatarInitials}>{getInitials(rank3.displayName)}</Text>
              </View>
              <View style={[styles.podiumMedalBadge, styles.bronzeMedal]}>
                <MaterialCommunityIcons name="medal" size={12} color="#C2410C" />
                <Text style={styles.bronzeMedalText}>3</Text>
              </View>
            </View>
            <Text style={styles.podiumName} numberOfLines={2}>{rank3.displayName}</Text>
            <View style={[styles.podiumScorePill, styles.bronzeScorePill]}>
              <Text style={styles.bronzeScoreText}>{rank3.reputationPoints}</Text>
              <Text style={styles.podiumScoreLabel}>danh vọng</Text>
            </View>
            <Text style={styles.podiumSubText}>
              {rank3.rankBadge}
            </Text>
            {/* Step Base */}
            <View style={[styles.stepBase, styles.bronzeStep]}>
              <Text style={styles.bronzeStepNum}>3</Text>
              <Text style={styles.stepTitle}>Á Quân 2</Text>
            </View>
          </View>
        ) : (
          <View style={[styles.podiumColumn, { opacity: 0.3 }]} />
        )}
      </View>
    </View>
  );
}

export interface LeaderboardContentProps {
  isGuest: boolean;
  active?: boolean;
  onStartContribution?: () => void;
}

export function LeaderboardContent({ isGuest, active = true, onStartContribution }: LeaderboardContentProps) {
  const router = useRouter();
  const { state: board, reload: reloadBoard } = useReputationRead(getLeaderboard, active, {
    publicRead: getPublicLeaderboard,
  });
  const { state: owner, reload: reloadOwner, userId } = useReputationRead(getOwnerReputation, active && !isGuest);
  const effectiveGuest = isGuest || owner.status === 'unauthorized';
  const myRep = effectiveGuest ? undefined : owner.data;
  const leaderboard = board.data?.entries ?? [];
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isPolicyExpanded, setIsPolicyExpanded] = useState(false);
  const [policySummary, setPolicySummary] = useState<ReputationPolicySummary>(DEFAULT_REPUTATION_POLICY_SUMMARY);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    void getReputationPolicySummary(controller.signal).then(setPolicySummary);
    return () => controller.abort();
  }, [active]);

  const handleStartContribution = useCallback(() => {
    if (onStartContribution) {
      onStartContribution();
    } else {
      try {
        router.push('/' as any);
      } catch {
        // Safe fallback
      }
    }
  }, [onStartContribution, router]);

  const reload = async () => {
    setIsRefreshing(true);
    try {
      await Promise.all([
        reloadBoard(),
        ...(effectiveGuest ? [] : [reloadOwner()]),
      ]);
    } finally {
      setIsRefreshing(false);
    }
  };

  const top3 = leaderboard.slice(0, 3);
  const remainingRanks = leaderboard.slice(3);

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={isRefreshing}
          onRefresh={() => void reload()}
          colors={[Colors.primary]}
          tintColor={Colors.primary}
        />
      }
    >
      {/* Policy Card Banner (Collapsible) */}
      <View style={styles.policyCard}>
        <TouchableOpacity
          style={styles.policyHeaderRow}
          onPress={() => setIsPolicyExpanded((prev) => !prev)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Quy tắc cộng điểm uy tín & Kiểm định"
          accessibilityState={{ expanded: isPolicyExpanded }}
        >
          <View style={styles.policyHeaderLeft}>
            <MaterialCommunityIcons name="shield-star-outline" size={18} color="#006874" />
            <Text style={styles.policyTitle} numberOfLines={2}>
              Quy tắc cộng điểm uy tín &amp; Kiểm định
            </Text>
          </View>
          <Ionicons
            name={isPolicyExpanded ? 'chevron-up' : 'chevron-down'}
            size={18}
            color="#006874"
          />
        </TouchableOpacity>

        {isPolicyExpanded && (
          <View style={styles.policyBody}>
            <Text style={styles.policyLine}>
              • Công bố địa điểm mới đủ điều kiện: +{policySummary.newLocationReputationPoints} danh vọng · +{policySummary.publicationStandingDelta} uy tín.
            </Text>
            <Text style={styles.policyLine}>
              • Công bố thông tin bổ sung đủ điều kiện: +{policySummary.enrichmentReputationPoints} danh vọng · +{policySummary.publicationStandingDelta} uy tín.
            </Text>
            <Text style={styles.policyLine}>
              • Báo cáo đủ điều kiện: +{policySummary.validNovelFactualReportReputationPoints} danh vọng · +{policySummary.validNovelFactualReportStandingDelta} uy tín sau khi xử lý.
            </Text>
            <Text style={styles.policyLine}>
              • Độ tin cậy đóng góp = số nhận định đúng / tổng số nhận định đã đánh giá.
            </Text>
            <View style={styles.standingBandsBox}>
              <Text style={styles.standingBandsTitle}>Khung Điểm uy tín &amp; Quyền hạn/ngày</Text>
              {[
                {
                  key: 'Normal',
                  label: `Bình thường (≥ ${policySummary.normalStandingMin}/100)`,
                  limit: `${policySummary.normalSubmissionLimit} đóng góp · ${policySummary.normalReportLimit} báo cáo/ngày`,
                  color: '#047857',
                },
                {
                  key: 'Limited',
                  label: `Hạn chế nhẹ (${policySummary.limitedStandingMin}–${Math.max(policySummary.limitedStandingMin, policySummary.normalStandingMin - 1)}/100)`,
                  limit: `${policySummary.limitedSubmissionLimit} đóng góp · ${policySummary.limitedReportLimit} báo cáo/ngày`,
                  color: '#B45309',
                },
                {
                  key: 'Restricted',
                  label: `Bị hạn chế (< ${policySummary.limitedStandingMin}/100)`,
                  limit: `${policySummary.restrictedSubmissionLimit} đóng góp · ${policySummary.restrictedReportLimit} báo cáo/ngày`,
                  color: '#B91C1C',
                },
              ].map((band) => {
                const isCurrent =
                  myRep != null &&
                  ((band.key === 'Normal' && myRep.accountStandingScore >= policySummary.normalStandingMin) ||
                    (band.key === 'Limited' &&
                      myRep.accountStandingScore >= policySummary.limitedStandingMin &&
                      myRep.accountStandingScore < policySummary.normalStandingMin) ||
                    (band.key === 'Restricted' && myRep.accountStandingScore < policySummary.limitedStandingMin));
                return (
                  <View key={band.key} style={[styles.standingBandRow, isCurrent && styles.standingBandRowActive]}>
                    <Text style={[styles.standingBandLabel, { color: band.color }]}>
                      {isCurrent ? '★ ' : ''}
                      {band.label}
                    </Text>
                    <Text style={styles.standingBandLimit}>{band.limit}</Text>
                  </View>
                );
              })}
            </View>
          </View>
        )}
      </View>

      {/* Guest Prompt Banner (keep leaderboard visible below, hide personal rank/history) */}
      {effectiveGuest && (
        <View style={styles.policyCard}>
          <View style={styles.policyHeaderRow}>
            <View style={styles.policyHeaderLeft}>
              <Ionicons name="log-in-outline" size={18} color="#006874" />
              <Text style={styles.policyTitle} numberOfLines={2}>
                Đăng nhập để tích điểm và theo dõi thứ hạng cá nhân
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => router.push('/login' as any)}
              activeOpacity={0.8}
              style={{
                backgroundColor: '#006874',
                paddingHorizontal: 12,
                paddingVertical: 6,
                borderRadius: 999,
              }}
            >
              <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>Đăng nhập</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Personal Rank Card */}
      {!effectiveGuest && myRep && (
        <View style={styles.mySummaryCard}>
          <View style={styles.mySummaryHeaderRow}>
            <Text style={styles.mySummaryLabel}>THỨ HẠNG CÁ NHÂN CỦA BẠN</Text>
            {myRep.rankBadge && <View style={styles.tierPill}>
              <Ionicons name="sparkles" size={11} color="#006874" />
              <Text style={styles.tierPillText}>{myRep.rankBadge}</Text>
            </View>}
          </View>
          <View style={styles.myStatsGrid}>
            <View style={styles.myStatsRow}>
              <View style={styles.myStatTile}>
                <Text style={styles.myStatValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                  {myRep.rankLabel === 'Unranked' ? 'Chưa xếp hạng' : myRep.rankLabel}
                </Text>
                <Text style={styles.myStatSub}>Xếp hạng</Text>
              </View>
              <View style={styles.myStatTile}>
                <Text style={[styles.myStatValue, { color: '#006874' }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                  {myRep.reputationPoints}
                </Text>
                <Text style={styles.myStatSub}>Điểm danh vọng</Text>
              </View>
            </View>
            <View style={styles.myStatsRow}>
              <View style={styles.myStatTile}>
                <Text style={styles.myStatValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                  {myRep.accountStandingScore}/100
                </Text>
                <Text style={styles.myStatSub}>Điểm uy tín</Text>
              </View>
              <View style={styles.myStatTile}>
                <Text style={styles.myStatValueCompact} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                  {formatAccuracy(myRep.contributionAccuracyRate)}
                </Text>
                <Text style={styles.myStatSub}>Độ tin cậy đóng góp</Text>
              </View>
            </View>
          </View>
        </View>
      )}

      {/* Loading Skeleton State */}
      {board.status === 'loading' ? (
        <LeaderboardSkeleton />
      ) : board.status !== 'loaded' ? (
        <ReadFeedback status={board.status} onRetry={reloadBoard} />
      ) : leaderboard.length === 0 ? (
        /* Empty State */
        <LeaderboardEmptyState
          isGuest={false}
          onStartContribution={handleStartContribution}
          onLoginPress={() => router.push('/login' as any)}
        />
      ) : (
        /* Podium & List */
        <View style={styles.leaderboardSection}>
          {/* Top 3 Honoring Podium */}
          <LeaderboardPodium top3={top3} />

          {/* Ranks 4+ List */}
          {board.data && (
            <View style={styles.remainingSection}>
              <View style={styles.listHeaderRow}>
                <Text style={styles.listSectionTitle}>BẢNG XẾP HẠNG TỔNG HỢP</Text>
                <View style={styles.listCountBadge}>
                  <Text style={styles.listCountText}>Top {board.data?.displayLimit}</Text>
                </View>
              </View>

              {remainingRanks.length > 0 && <View style={styles.list}>
                {remainingRanks.map((item) => (
                  <View key={item.rank} style={styles.row}>
                    <View style={styles.rankCircle}>
                      <Text style={styles.rankText}>{item.rank}</Text>
                    </View>

                    <View style={styles.itemAvatar}>
                      <Text style={styles.itemAvatarText}>{getInitials(item.displayName)}</Text>
                    </View>

                    <View style={styles.itemInfo}>
                      <View style={styles.nameRow}>
                        <Text style={styles.nameText} numberOfLines={1}>{item.displayName}</Text>
                        {item.rankBadge && (
                          <View style={styles.badge}>
                            <Text style={styles.badgeText}>{item.rankBadge}</Text>
                          </View>
                        )}
                      </View>
                    </View>

                    <View style={styles.scoreCol}>
                      <Text style={styles.scoreVal}>{item.reputationPoints}</Text>
                      <Text style={styles.scoreUnit}>Danh vọng</Text>
                    </View>
                  </View>
                ))}
              </View>}
            </View>
          )}
        </View>
      )}
      {!effectiveGuest && owner.status !== 'loaded' && <ReadFeedback status={owner.status} onRetry={reloadOwner} />}
      {!effectiveGuest && userId && myRep && <ScoreHistory key={userId} userId={userId} initial={myRep} />}
    </ScrollView>
  );
}

function ReadFeedback({ status, onRetry }: {
  status: keyof typeof reputationFeedback;
  onRetry: () => Promise<void>;
}) {
  return (
    <View style={styles.list}>
      <Text style={styles.subText} accessibilityLiveRegion="polite">{reputationFeedback[status]}</Text>
      {status !== 'loading' && (
        <TouchableOpacity accessibilityRole="button" onPress={() => void onRetry()}>
          <Text style={styles.scoreVal}>Thử lại</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

function ScoreHistory({ userId, initial }: { userId: string; initial: OwnerReputation }) {
  const [rows, setRows] = useState(() => appendScoreHistory([], initial.history));
  const [cursor, setCursor] = useState(initial.nextCursor);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const loadMore = async () => {
    if (!cursor || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError(undefined);
    try {
      const page = await getOwnerReputation(userId, controller.signal, cursor);
      if (controller.signal.aborted) return;
      setRows((previous) => appendScoreHistory(previous, page.history));
      setCursor(page.nextCursor === cursor ? null : page.nextCursor);
    } catch (cause) {
      if (!controller.signal.aborted) setError(reputationFeedback[reputationError(cause)]);
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  return (
    <View style={styles.remainingSection}>
      <Text style={styles.listSectionTitle}>LỊCH SỬ ĐIỂM</Text>
      <View style={styles.list}>
        {rows.map((entry) => (
          <View key={entry.id} style={styles.row}>
            <View style={styles.itemInfo}>
              <Text style={styles.nameText}>{scoreSourceLabel(entry.sourceType)}</Text>
              <Text style={styles.subText}>
                {entry.scoreType === 'AccountStanding' ? 'Điểm uy tín' : entry.scoreType === 'ReputationPoints' ? 'Điểm danh vọng' : 'Điểm'}
                {' · '}{entry.balanceBefore} → {entry.balanceAfter}
              </Text>
              {entry.requestedDelta !== entry.appliedDelta && <Text style={styles.subText}>Thay đổi yêu cầu: {entry.requestedDelta}</Text>}
              <Text style={styles.subText}>
                {entry.sourceOutcome === 'Credited' ? 'Đã ghi nhận' : entry.sourceOutcome}
                {' · '}{new Date(entry.appliedAt).toLocaleString('vi-VN')}
              </Text>
            </View>
            <Text style={styles.scoreVal}>{entry.appliedDelta > 0 ? '+' : ''}{entry.appliedDelta}</Text>
          </View>
        ))}
        <View style={styles.row}>
          {cursor ? (
            <TouchableOpacity accessibilityRole="button" disabled={loading} onPress={() => void loadMore()}>
              <Text style={styles.scoreVal}>{loading ? 'Đang tải…' : error ? 'Thử lại' : 'Tải thêm'}</Text>
            </TouchableOpacity>
          ) : <Text style={styles.subText}>{rows.length ? 'Đã xem hết lịch sử điểm.' : 'Chưa có lịch sử điểm.'}</Text>}
        </View>
        {error && <Text style={styles.subText} accessibilityLiveRegion="polite">{error}</Text>}
      </View>
    </View>
  );
}

export interface LeaderboardModalProps {
  visible: boolean;
  isGuest: boolean;
  onClose: () => void;
  onStartContribution?: () => void;
}

export function LeaderboardModal({
  visible,
  isGuest,
  onClose,
  onStartContribution,
}: LeaderboardModalProps) {
  const insets = useSafeAreaInsets();
  const safeTop = Math.max(
    insets.top,
    Platform.OS === 'android' ? (StatusBar.currentHeight ?? 24) : 0,
    12
  );

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={styles.container}>
        <View style={[styles.header, { paddingTop: Platform.OS === 'ios' ? 16 : safeTop }]}>
          <View style={styles.headerLeft}>
            <View style={styles.headerIconBadge}>
              <MaterialCommunityIcons name="trophy-award" size={20} color="#004F58" />
            </View>
            <Text style={styles.headerTitle}>Bảng xếp hạng & Uy tín</Text>
          </View>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn} accessibilityLabel="Đóng">
            <Ionicons name="close" size={22} color="#475569" />
          </TouchableOpacity>
        </View>

        <LeaderboardContent isGuest={isGuest} active={visible} onStartContribution={onStartContribution} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8FAF9' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 14,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  headerIconBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#99F6E4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: 17, fontWeight: '800', color: '#0F172A' },
  closeBtn: { padding: 6, borderRadius: 16, backgroundColor: '#F1F5F9' },
  content: { padding: 16, gap: 16, paddingBottom: 36 },

  /* Policy Card (Collapsible) */
  policyCard: {
    backgroundColor: '#F0FDFA',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#99F6E4',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  policyHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  policyHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flex: 1,
    minWidth: 0,
  },
  policyTitle: {
    flex: 1,
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '800',
    color: '#004F58',
  },
  policyBody: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#CCFBF1',
    gap: 4,
  },
  policyLine: { fontSize: 12.5, color: '#134E4A', lineHeight: 18 },
  standingBandsBox: {
    marginTop: 6,
    padding: 8,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CCFBF1',
    gap: 6,
  },
  standingBandsTitle: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#004F58',
    textTransform: 'uppercase',
  },
  standingBandRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 4,
    paddingHorizontal: 6,
    borderRadius: 8,
  },
  standingBandRowActive: {
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#99F6E4',
  },
  standingBandLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    flexShrink: 1,
  },
  standingBandLimit: {
    fontSize: 11,
    color: '#475569',
    fontWeight: '600',
  },

  /* Personal Rank Card */
  mySummaryCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#99F6E4',
    padding: 16,
    shadowColor: '#004F58',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  mySummaryHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  mySummaryLabel: { fontSize: 11, fontWeight: '800', color: '#006874', letterSpacing: 0.4 },
  tierPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#E6F8F5',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  tierPillText: { fontSize: 10.5, fontWeight: '700', color: '#006874' },
  myStatsGrid: { gap: 8 },
  myStatsRow: { flexDirection: 'row', gap: 8 },
  myStatTile: {
    flex: 1,
    minWidth: 0,
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#EEF2F6',
    paddingVertical: 10,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  myStatValue: { fontSize: 17, fontWeight: '800', color: '#0F172A' },
  myStatValueCompact: { fontSize: 14, fontWeight: '800', color: '#0F172A' },
  myStatSub: { fontSize: 11, color: '#64748B', marginTop: 2 },

  /* Skeleton Shimmer */
  skeletonContainer: { gap: 16, paddingVertical: 8 },
  skeletonPolicyCard: {
    height: 46,
    backgroundColor: '#E2E8F0',
    borderRadius: 16,
  },
  skeletonPodiumWrapper: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 16,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    gap: 12,
  },
  skeletonPodiumCol: {
    flex: 1,
    backgroundColor: '#E2E8F0',
    borderRadius: 14,
  },
  skeletonRow: {
    height: 64,
    backgroundColor: '#E2E8F0',
    borderRadius: 16,
  },

  /* Empty State */
  emptyContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 32,
    alignItems: 'center',
    marginVertical: 12,
    gap: 12,
  },
  emptyIconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#F0FDFA',
    borderWidth: 1.5,
    borderColor: '#99F6E4',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 19,
    paddingHorizontal: 10,
  },
  emptyActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#006874',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 14,
    marginTop: 6,
  },
  emptyActionBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },

  /* Leaderboard Podium */
  leaderboardSection: { gap: 16 },
  podiumContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingTop: 16,
    paddingHorizontal: 10,
    paddingBottom: 14,
    shadowColor: '#004F58',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 3,
  },
  podiumHeaderBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: 6,
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 12,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  podiumHeaderText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#92400E',
    letterSpacing: 0.6,
  },
  podiumRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'center',
    gap: 8,
  },
  podiumColumn: {
    flex: 1,
    alignItems: 'center',
  },
  goldColumn: {
    transform: [{ translateY: -10 }],
    zIndex: 2,
  },
  crownFloating: {
    marginBottom: -4,
    zIndex: 3,
  },
  avatarWrapper: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  avatarWrapperFirst: {
    marginBottom: 12,
  },
  avatarCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 4,
    borderWidth: 2,
  },
  goldAvatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    paddingBottom: 4,
    backgroundColor: '#FEF08A',
    borderColor: '#F59E0B',
    borderWidth: 3,
    shadowColor: '#F59E0B',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 4,
  },
  silverAvatar: {
    backgroundColor: '#F1F5F9',
    borderColor: '#94A3B8',
  },
  bronzeAvatar: {
    backgroundColor: '#FFEDD5',
    borderColor: '#FB923C',
  },
  avatarInitials: {
    fontSize: 15,
    fontWeight: '800',
    color: '#334155',
  },
  goldInitials: {
    fontSize: 18,
    color: '#92400E',
  },
  podiumMedalBadge: {
    position: 'absolute',
    bottom: -10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 7,
    paddingVertical: 1.5,
    borderRadius: 10,
    borderWidth: 1,
  },
  goldMedal: {
    backgroundColor: '#FEF3C7',
    borderColor: '#F59E0B',
  },
  silverMedal: {
    backgroundColor: '#F8FAFC',
    borderColor: '#CBD5E1',
  },
  bronzeMedal: {
    backgroundColor: '#FFF7ED',
    borderColor: '#FDBA74',
  },
  goldMedalText: { fontSize: 10, fontWeight: '800', color: '#B45309' },
  silverMedalText: { fontSize: 10, fontWeight: '800', color: '#475569' },
  bronzeMedalText: { fontSize: 10, fontWeight: '800', color: '#C2410C' },

  podiumName: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#1E293B',
    marginTop: 8,
    textAlign: 'center',
    maxWidth: '92%',
  },
  goldName: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0F172A',
  },
  podiumScorePill: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    marginTop: 4,
  },
  goldScorePill: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  silverScorePill: {
    backgroundColor: '#F1F5F9',
  },
  bronzeScorePill: {
    backgroundColor: '#FFF7ED',
  },
  goldScoreText: { fontSize: 13, fontWeight: '800', color: '#B45309' },
  silverScoreText: { fontSize: 12, fontWeight: '800', color: '#334155' },
  bronzeScoreText: { fontSize: 12, fontWeight: '800', color: '#C2410C' },
  goldScoreLabel: { fontSize: 9.5, fontWeight: '700', color: '#92400E' },
  podiumScoreLabel: { fontSize: 9, color: '#64748B' },
  podiumSubText: {
    fontSize: 10,
    color: '#64748B',
    marginTop: 2,
    textAlign: 'center',
  },
  goldSubText: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#78350F',
  },

  /* Pedestal Steps */
  stepBase: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    borderRadius: 12,
    marginTop: 10,
  },
  goldStep: {
    height: 92,
    backgroundColor: '#FEF9C3',
    borderWidth: 1.5,
    borderColor: '#FDE047',
  },
  silverStep: {
    height: 72,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  bronzeStep: {
    height: 58,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
  goldStepNum: { fontSize: 24, fontWeight: '900', color: '#B45309', lineHeight: 28 },
  silverStepNum: { fontSize: 20, fontWeight: '900', color: '#64748B', lineHeight: 24 },
  bronzeStepNum: { fontSize: 18, fontWeight: '900', color: '#C2410C', lineHeight: 22 },
  goldStepTitle: { fontSize: 10, fontWeight: '800', color: '#92400E' },
  stepTitle: { fontSize: 9.5, fontWeight: '700', color: '#64748B' },

  /* Remaining Section (Ranks 4+) */
  remainingSection: { gap: 10 },
  listHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    marginTop: 4,
  },
  listSectionTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#475569',
    letterSpacing: 0.5,
  },
  listCountBadge: {
    backgroundColor: '#E2E8F0',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  listCountText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#475569',
  },
  list: { gap: 9 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFFFFF',
    padding: 13,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 3,
    elevation: 1,
  },
  rankCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rankText: { fontSize: 13, fontWeight: '800', color: '#475569' },
  itemAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#E6F8F5',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#99F6E4',
  },
  itemAvatarText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#004F58',
  },
  itemInfo: { flex: 1 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  nameText: { fontSize: 14, fontWeight: '700', color: '#0F172A', flexShrink: 1 },
  badge: { backgroundColor: '#F1F5F9', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  badgeText: { fontSize: 10, fontWeight: '700', color: '#475569' },
  subText: { fontSize: 11.5, color: '#64748B', marginTop: 2 },
  scoreCol: { alignItems: 'flex-end' },
  scoreVal: { fontSize: 16, fontWeight: '800', color: '#006874' },
  scoreUnit: { fontSize: 10, color: '#64748B', fontWeight: '600' },
});
