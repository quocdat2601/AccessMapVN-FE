import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Text, TextInput } from '@/shared/ui/AppText';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ContributionHistorySheet } from '@/entities/contribution';
import {
  AccessibilityFilterModal,
  DEFAULT_ACCESSIBILITY_FILTERS,
  getSelectedCriteriaList,
  normalizeAccessibilityFilters,
  type AccessibilityFilterState,
} from '@/features/discovery/ui/components/AccessibilityFilterModal';
import { BottomNavBar } from '@/shared/ui/BottomNavBar';
import {
  fetchUserAccessibilityPreferences,
  saveUserAccessibilityPreferences,
  useAuth,
  validateNameRule,
} from '../model/AuthProvider';
import {
  loadSavedFavorites,
  setSessionAccessibilityFilters,
  subscribeFavorites,
  subscribeSessionAccessibilityFilters,
  type SavedFavoritePlace,
} from '../model/favoritesStorage';
import { FavoritesModal } from './FavoritesModal';
import { LeaderboardModal } from './LeaderboardModal';
import { PasswordStrengthBox } from './LoginScreen';
import { formatAccuracy, getOwnerReputation, reputationFeedback } from '../model/reputation';
import { useReputationRead } from '../model/useReputationRead';
import { useAccessibility } from '@/features/accessibility';
import { useToast } from '@/shared/ui/ToastProvider';

const DEFAULT_CHIP_LABELS = ['Lối đi không bậc', 'Lối vào rộng >90cm', 'Thang máy'];

interface ProfileScreenProps {
  hideBottomNav?: boolean;
  onSelectFavoritePlace?: (place: SavedFavoritePlace) => void;
}

export default function ProfileScreen({
  hideBottomNav = false,
  onSelectFavoritePlace,
}: ProfileScreenProps = {}) {
  const router = useRouter();
  const params = useLocalSearchParams<{ onboarding?: string }>();
  const isOnboardingFlow = params.onboarding === '1';
  const onboardingOpenedRef = useRef(false);
  const onboardingHandledRef = useRef(false);
  const insets = useSafeAreaInsets();
  const safeTop = Math.max(
    insets.top,
    Platform.OS === 'android' ? (StatusBar.currentHeight ?? 24) : 0,
    12
  );

  const { triggerHaptic } = useAccessibility();
  const { showToast } = useToast();
  const { completePasswordRecovery, isGuest, refreshProfile, sendPasswordReset, signOut, updateProfileName, user, userProfile } = useAuth();
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [isResettingPassword, setIsResettingPassword] = useState(false);
  const [showChangePasswordModal, setShowChangePasswordModal] = useState(false);
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [changePasswordError, setChangePasswordError] = useState<string | null>(null);
  const [isSavingPassword, setIsSavingPassword] = useState(false);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [showFavorites, setShowFavorites] = useState(false);
  const [showContributionHistory, setShowContributionHistory] = useState(false);
  const [showProfileFilterModal, setShowProfileFilterModal] = useState(false);
  const [isSavingPrefs, setIsSavingPrefs] = useState(false);
  const [showEditProfileModal, setShowEditProfileModal] = useState(false);
  const [editName, setEditName] = useState('');
  const [editProfileError, setEditProfileError] = useState<string | null>(null);
  const [isSavingProfileName, setIsSavingProfileName] = useState(false);

  const [savedFilters, setSavedFilters] = useState<AccessibilityFilterState>(
    DEFAULT_ACCESSIBILITY_FILTERS
  );
  const [favoritesCount, setFavoritesCount] = useState<number>(0);

  useEffect(() => {
    let active = true;
    async function loadProfileData() {
      if (isGuest || !userProfile.id || userProfile.id === 'guest') {
        if (active) {
          setSavedFilters(DEFAULT_ACCESSIBILITY_FILTERS);
          setFavoritesCount(0);
        }
        return;
      }

      const prefKey = `@accessmap_saved_preferences_v2_${userProfile.id}`;
      let hasLocal = false;
      try {
        const rawPrefs = await AsyncStorage.getItem(prefKey);
        if (rawPrefs && active) {
          setSavedFilters(normalizeAccessibilityFilters(JSON.parse(rawPrefs)));
          hasLocal = true;
        }
      } catch {}

      if (!hasLocal && active) {
        setSavedFilters(DEFAULT_ACCESSIBILITY_FILTERS);
      }

      try {
        const serverPrefs = await fetchUserAccessibilityPreferences();
        if (active && serverPrefs && Object.keys(serverPrefs).length > 0) {
          const normalized = normalizeAccessibilityFilters(
            serverPrefs as Partial<AccessibilityFilterState>
          );
          setSavedFilters(normalized);
          void AsyncStorage.setItem(prefKey, JSON.stringify(normalized));
        }
      } catch {}

      try {
        const favs = await loadSavedFavorites(true);
        if (active) {
          setFavoritesCount(favs.length);
        }
      } catch {}
    }

    void loadProfileData();
    return () => {
      active = false;
    };
  }, [isGuest, userProfile.id]);

  useEffect(() => {
    if (!isGuest) {
      void refreshProfile();
    }
  }, [isGuest, refreshProfile]);

  useEffect(() => {
    return subscribeFavorites((items) => {
      setFavoritesCount(items.length);
    });
  }, []);

  useEffect(() => {
    const activeUserId = user?.id;
    if (!activeUserId) return;
    return subscribeSessionAccessibilityFilters((changedUserId, nextFilters) => {
      if (changedUserId !== activeUserId) return;
      const normalized = normalizeAccessibilityFilters(
        nextFilters as Partial<AccessibilityFilterState>
      );
      setSavedFilters((prev) =>
        JSON.stringify(prev) === JSON.stringify(normalized) ? prev : normalized
      );
    });
  }, [user?.id]);

  useEffect(() => {
    if (!isOnboardingFlow || isGuest || !user?.id || onboardingOpenedRef.current) return;
    onboardingOpenedRef.current = true;
    onboardingHandledRef.current = false;
    setShowProfileFilterModal(true);
  }, [isOnboardingFlow, isGuest, user?.id]);

  const handleSaveAccessibilityProfile = useCallback(
    async (filters: AccessibilityFilterState) => {
      if (isGuest || !user) {
        router.push('/login' as any);
        return;
      }
      if (isOnboardingFlow) {
        onboardingHandledRef.current = true;
      }
      setIsSavingPrefs(true);
      try {
        const normalized = normalizeAccessibilityFilters(filters);
        const prefKey = `@accessmap_saved_preferences_v2_${userProfile.id}`;
        await AsyncStorage.setItem(prefKey, JSON.stringify(normalized));
        setSavedFilters(normalized);
        setSessionAccessibilityFilters(user.id, normalized);
        await saveUserAccessibilityPreferences(normalized as unknown as Record<string, unknown>);
        if (isOnboardingFlow) {
          showToast({
            message: 'Đã lưu hồ sơ tiếp cận! Bắt đầu khám phá bản đồ.',
            variant: 'success',
          });
          router.replace('/map');
        }
      } finally {
        setIsSavingPrefs(false);
      }
    },
    [isGuest, isOnboardingFlow, router, showToast, user, userProfile.id]
  );

  const selectedCriteria = useMemo(() => getSelectedCriteriaList(savedFilters), [savedFilters]);
  const visibleChipLabels = useMemo(() => {
    if (selectedCriteria.length === 0) return [];
    return selectedCriteria.slice(0, 3).map((c) => c.label);
  }, [selectedCriteria]);
  const extraCriteriaCount = useMemo(() => {
    if (selectedCriteria.length > 3) return selectedCriteria.length - 3;
    return 0;
  }, [selectedCriteria.length]);

  const getInitials = (name: string) => {
    if (!name) return 'TV';
    const parts = name.trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  };

  const openEditProfile = () => {
    if (isGuest) {
      router.push('/login' as any);
      return;
    }
    setEditName(userProfile.fullName || '');
    setEditProfileError(null);
    setShowEditProfileModal(true);
  };

  const handleSaveProfileName = async () => {
    const nameErr = validateNameRule(editName);
    if (nameErr) {
      setEditProfileError(nameErr);
      return;
    }
    setIsSavingProfileName(true);
    setEditProfileError(null);
    try {
      await updateProfileName(editName);
      setShowEditProfileModal(false);
      triggerHaptic(30);
      showToast({ message: 'Đã cập nhật họ và tên tài khoản.', variant: 'success' });
    } catch (error) {
      setEditProfileError(
        error instanceof Error ? error.message : 'Không thể cập nhật họ và tên.'
      );
    } finally {
      setIsSavingProfileName(false);
    }
  };

  const handleSignOut = () => {
    Alert.alert('Đăng xuất tài khoản', 'Bạn có chắc chắn muốn đăng xuất khỏi thiết bị này?', [
      { text: 'Hủy', style: 'cancel' },
      {
        text: 'Đăng xuất',
        style: 'destructive',
        onPress: async () => {
          setIsSigningOut(true);
          try {
            await signOut();
            triggerHaptic(25);
            showToast({ message: 'Đã đăng xuất khỏi tài khoản.', variant: 'info' });
          } catch (error) {
            Alert.alert('Lỗi', error instanceof Error ? error.message : 'Không thể đăng xuất.');
          } finally {
            setIsSigningOut(false);
          }
        },
      },
    ]);
  };

  const openChangePasswordModal = () => {
    setNewPasswordInput('');
    setConfirmPasswordInput('');
    setChangePasswordError(null);
    setShowChangePasswordModal(true);
  };

  const handleSaveNewPassword = async () => {
    if (!newPasswordInput || newPasswordInput.length < 6) {
      setChangePasswordError('Mật khẩu mới phải có ít nhất 6 ký tự.');
      return;
    }
    if (newPasswordInput !== confirmPasswordInput) {
      setChangePasswordError('Mật khẩu xác nhận không khớp.');
      return;
    }
    setIsSavingPassword(true);
    setChangePasswordError(null);
    try {
      await completePasswordRecovery(newPasswordInput);
      setShowChangePasswordModal(false);
      triggerHaptic(30);
      showToast({ message: 'Đã đổi mật khẩu thành công.', variant: 'success' });
    } catch (error) {
      setChangePasswordError(
        error instanceof Error ? error.message : 'Không thể đổi mật khẩu.'
      );
    } finally {
      setIsSavingPassword(false);
    }
  };

  const handleAccountSettings = () => {
    if (isGuest) {
      router.push('/login' as any);
      return;
    }
    Alert.alert(
      'Cài đặt tài khoản & Tiện ích',
      `Tài khoản: ${userProfile.email || userProfile.fullName}`,
      [
        {
          text: 'Đổi họ và tên',
          onPress: openEditProfile,
        },
        {
          text: 'Đổi mật khẩu',
          onPress: openChangePasswordModal,
        },
        { text: 'Đóng', style: 'cancel' },
      ]
    );
  };

  const displayFullName = isGuest
    ? 'Khách tham quan'
    : userProfile.fullName || 'Thành viên AccessMap';
  const displayContact = isGuest
    ? 'Chưa đăng nhập'
    : userProfile.email || userProfile.phoneNumber || 'Chưa cập nhật liên hệ';
  const { state: reputation, reload: reloadReputation } = useReputationRead(getOwnerReputation);
  const metrics = reputation.data;
  const displayExpPoints = metrics?.reputationPoints ?? '—';
  const displayTier = metrics?.rankLabel === 'Unranked' ? 'Chưa xếp hạng' : metrics?.rankLabel ?? '—';
  const participationStatus = metrics?.participationStatus ?? '';
  const participationStatusLabel = ({
    Normal: 'Bình thường',
    Limited: 'Giới hạn',
    Restricted: 'Hạn chế',
    Suspended: 'Tạm khóa',
  } as Record<string, string>)[participationStatus] ?? participationStatus;

  return (
    <View style={styles.container}>
      {/* Top App Bar matching Figma */}
      <View style={[styles.topAppBar, { paddingTop: safeTop }]}>
        <View style={styles.topAppBarRow}>
          <View style={styles.topBarLeft}>
            <View style={styles.wheelchairCircle}>
              <MaterialCommunityIcons name="wheelchair-accessibility" size={19} color="#004F58" />
            </View>
            <Text style={styles.topBarTitle}>Cá Nhân</Text>
          </View>

          <View style={styles.topBarRight}>
            <TouchableOpacity
              style={styles.topIconBtn}
              onPress={handleAccountSettings}
              accessibilityRole="button"
              accessibilityLabel="Cài đặt"
            >
              {isResettingPassword ? (
                <ActivityIndicator size="small" color="#004F58" />
              ) : (
                <Ionicons name="settings-outline" size={20} color="#334155" />
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.topUserCircle}
              onPress={() => {
                if (isGuest) router.push('/login' as any);
              }}
              accessibilityRole="button"
              accessibilityLabel="Tài khoản"
            >
              <Ionicons name="person-outline" size={16} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >

        {/* 1. User Identity Card */}
        <View style={styles.card}>
          <View style={styles.identityRow}>
            <View style={styles.avatarWrapper}>
              {userProfile.avatarUrl ? (
                <Image source={{ uri: userProfile.avatarUrl }} style={styles.avatarImage} />
              ) : (
                <View style={styles.avatarFallback}>
                  <Text style={styles.avatarInitials}>{getInitials(displayFullName)}</Text>
                </View>
              )}
              <View style={styles.verifiedAvatarDot}>
                <Ionicons name="checkmark" size={10} color="#FFFFFF" />
              </View>
            </View>

            <View style={styles.identityInfo}>
              <Text style={styles.identityName} numberOfLines={1}>
                {displayFullName}
              </Text>
              <Text style={styles.identityPhone} numberOfLines={1}>
                {displayContact}
              </Text>
              <View style={styles.verifiedPill}>
                <Ionicons name="checkmark-circle-outline" size={13} color="#004F58" />
                <Text style={styles.verifiedPillText}>
                  {isGuest ? 'Chế độ Khách' : 'Đã xác thực'}
                </Text>
              </View>
            </View>

            {!isGuest && (
              <TouchableOpacity
                style={styles.editCircleBtn}
                onPress={openEditProfile}
                accessibilityRole="button"
                accessibilityLabel="Chỉnh sửa hồ sơ"
                activeOpacity={0.78}
              >
                <MaterialCommunityIcons name="pencil-outline" size={18} color="#004F58" />
              </TouchableOpacity>
            )}
          </View>

          {isGuest && (
            <TouchableOpacity
              style={styles.guestLoginBanner}
              onPress={() => router.push('/login' as any)}
              activeOpacity={0.85}
            >
              <Ionicons name="log-in-outline" size={17} color="#004F58" />
              <Text style={styles.guestLoginBannerText}>
                Đăng nhập để đồng bộ hồ sơ tiếp cận, địa điểm yêu thích, đóng góp & tích lũy uy tín
              </Text>
              <Ionicons name="chevron-forward" size={16} color="#004F58" />
            </TouchableOpacity>
          )}
        </View>

        {!isGuest && (
          <>
            {/* 2. Hồ sơ tiếp cận Card */}
            <View style={styles.card}>
              <View style={styles.cardHeaderRow}>
                <View style={styles.cardHeaderLeft}>
                  <View style={styles.mintCircleIcon}>
                    <MaterialCommunityIcons name="wheelchair-accessibility" size={19} color="#004F58" />
                  </View>
                  <Text style={styles.cardTitle}>Hồ sơ tiếp cận</Text>
                </View>
                <TouchableOpacity
                  style={styles.cardLinkBtn}
                  onPress={() => setShowProfileFilterModal(true)}
                  activeOpacity={0.75}
                >
                  <Text style={styles.cardLinkText}>Quản lý hồ sơ</Text>
                  <Ionicons name="chevron-forward" size={14} color="#006874" />
                </TouchableOpacity>
              </View>

              <View style={styles.profileStatusRow}>
                <Text style={styles.profileStatusDesc}>
                  {visibleChipLabels.length > 0
                    ? 'Đang lưu tiêu chí ưu tiên di chuyển cá nhân'
                    : 'Chưa chọn tiêu chí ưu tiên di chuyển cá nhân'}
                </Text>
                <View style={styles.establishedPill}>
                  <Text style={styles.establishedPillText}>
                    {visibleChipLabels.length > 0 ? 'Đã thiết lập' : 'Chưa thiết lập'}
                  </Text>
                </View>
              </View>

              {visibleChipLabels.length > 0 && (
                <View style={styles.criteriaChipsWrap}>
                  {visibleChipLabels.map((label) => (
                    <View key={label} style={styles.criterionChip}>
                      <Ionicons name="checkmark-circle-outline" size={14} color="#006874" />
                      <Text style={styles.criterionChipText}>{label}</Text>
                    </View>
                  ))}
                </View>
              )}

              <View style={styles.sparkleNoteRow}>
                <Ionicons name="sparkles-outline" size={15} color="#006874" />
                <Text style={styles.sparkleNoteText}>
                  {visibleChipLabels.length === 0
                    ? 'Bấm "Quản lý hồ sơ" để thiết lập bộ lọc mặc định theo nhu cầu của bạn.'
                    : extraCriteriaCount > 0
                    ? `+${extraCriteriaCount} tiêu chí khác được lưu làm mặc định khi tìm kiếm hành trình.`
                    : 'Các tiêu chí trên được áp dụng mặc định khi tìm kiếm hành trình.'}
                </Text>
              </View>
            </View>

            {/* 3. Uy tín & Danh vọng đóng góp Card */}
            <View style={styles.card}>
              <View style={styles.cardHeaderRow}>
                <View style={styles.cardHeaderLeft}>
                  <View style={styles.mintCircleIcon}>
                    <MaterialCommunityIcons name="medal-outline" size={19} color="#004F58" />
                  </View>
                  <Text style={styles.cardTitle}>Uy tín & Danh vọng đóng góp</Text>
                </View>
                <TouchableOpacity
                  style={styles.cardLinkBtn}
                  onPress={() => setShowLeaderboard(true)}
                  activeOpacity={0.75}
                >
                  <Text style={styles.cardLinkText}>Xem chi tiết</Text>
                  <Ionicons name="chevron-forward" size={14} color="#006874" />
                </TouchableOpacity>
              </View>

              {reputation.status !== 'loaded' && (
                <TouchableOpacity
                  style={styles.rewardBoxFootRow}
                  accessibilityRole="button"
                  disabled={reputation.status === 'loading'}
                  onPress={() => void reloadReputation()}
                >
                  <Text style={styles.rewardBoxFootText}>{reputationFeedback[reputation.status]}
                    {reputation.status !== 'loading' ? ' Thử lại' : ''}
                  </Text>
                </TouchableOpacity>
              )}

              {/* Sub-box 1: Danh vọng xếp hạng */}
              <View style={styles.rewardInnerBox}>
                <View style={styles.rewardBoxTopRow}>
                  <Text style={styles.rewardBoxLabelTeal}>Điểm danh vọng</Text>
                  <MaterialCommunityIcons name="star-circle-outline" size={18} color="#006874" />
                </View>
                <View style={styles.pointsHeroRow}>
                  <Text style={styles.pointsBigNumber}>{displayExpPoints}</Text>
                  <Text style={styles.pointsUnit}>điểm</Text>
                </View>
                <View style={styles.rewardBoxFootRow}>
                  <MaterialCommunityIcons name="star-outline" size={14} color="#006874" />
                  <Text style={styles.rewardBoxFootText}>
                    Điểm từ các đóng góp đủ điều kiện đã được xử lý.
                  </Text>
                </View>
              </View>

              {/* Sub-box 2: Thứ hạng cộng đồng */}
              <View style={styles.rewardInnerBox}>
                <View style={styles.rewardBoxTopRow}>
                  <Text style={styles.rewardBoxLabelGray}>Thứ hạng cộng đồng</Text>
                  <MaterialCommunityIcons name="seal-variant" size={18} color="#475569" />
                </View>
                <View style={styles.tierNameRow}>
                  <View style={styles.tierGreenDot} />
                  <Text style={styles.tierNameText}>{displayTier}{metrics?.rankBadge ? ' · ' + metrics.rankBadge : ''}</Text>
                </View>
                <View style={styles.rewardBoxFootRow}>
                  <MaterialCommunityIcons name="check-decagram-outline" size={14} color="#006874" />
                  <Text style={styles.rewardBoxFootText}>
                    Xếp hạng theo điểm danh vọng từ các đóng góp đủ điều kiện.
                  </Text>
                </View>
              </View>

              {/* Sub-box 3: Reputation & Contribution metrics */}
              <View style={[styles.rewardInnerBox, { gap: 8 }]}>
                <Text style={styles.rewardBoxLabelGray}>Chỉ số uy tín &amp; đóng góp</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1, backgroundColor: '#F8FAFC', borderRadius: 10, padding: 8 }}>
                    <Text style={{ fontSize: 10.5, color: '#64748B', fontWeight: '600' }}>Điểm uy tín</Text>
                    <Text style={{ fontSize: 15, fontWeight: '800', color: '#004F58', marginTop: 2 }}>
                      {metrics ? metrics.accountStandingScore + '/100' : '—'}
                    </Text>
                    <Text style={{ fontSize: 10, color: '#475569' }}>{participationStatusLabel}</Text>
                  </View>
                  <View style={{ flex: 1, backgroundColor: '#F8FAFC', borderRadius: 10, padding: 8 }}>
                    <Text style={{ fontSize: 10.5, color: '#64748B', fontWeight: '600' }}>Độ tin cậy đóng góp</Text>
                    <Text
                      style={{
                        fontSize: metrics?.contributionAccuracyRate != null ? 15 : 12.5,
                        fontWeight: '800',
                        color: '#0F172A',
                        marginTop: 2,
                      }}
                    >
                      {metrics ? formatAccuracy(metrics.contributionAccuracyRate) : '—'}
                    </Text>
                    <Text style={{ fontSize: 10, color: '#475569' }}>
                      {metrics ? metrics.correctClaimCount + '/' + (metrics.correctClaimCount + metrics.incorrectClaimCount) + ' nhận định đúng' : ''}
                    </Text>
                  </View>
                  <View style={{ flex: 1, backgroundColor: '#F8FAFC', borderRadius: 10, padding: 8 }}>
                    <Text style={{ fontSize: 10.5, color: '#64748B', fontWeight: '600' }}>Điểm danh vọng</Text>
                    <Text style={{ fontSize: 15, fontWeight: '800', color: '#B45309', marginTop: 2 }}>
                      {displayExpPoints} điểm
                    </Text>
                    <Text style={{ fontSize: 10, color: '#475569' }} numberOfLines={2}>
                      {displayTier}
                    </Text>
                  </View>
                </View>
              </View>

              {/* Mint progress banner */}
              <TouchableOpacity
                style={styles.levelUpBanner}
                onPress={() => setShowLeaderboard(true)}
                activeOpacity={0.82}
              >
                <Ionicons name="flag-outline" size={15} color="#004F58" />
                <Text style={styles.levelUpBannerText}>
                  Xem thứ hạng &amp; quy tắc cộng điểm uy tín.{' '}
                  <Text style={styles.levelUpBannerLink}>Xem chi tiết</Text>
                </Text>
              </TouchableOpacity>
            </View>

            {/* 4. Địa điểm yêu thích Card */}
            <TouchableOpacity
              style={[styles.card, styles.favoriteCardRow]}
              onPress={() => setShowFavorites(true)}
              activeOpacity={0.82}
            >
              <View style={styles.mintSquareIcon}>
                <Ionicons name="bookmark" size={18} color="#004F58" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>Địa điểm yêu thích</Text>
                <Text style={styles.favoriteSubText} numberOfLines={2}>
                  Các địa điểm bạn đã lưu để tra cứu nhanh
                </Text>
              </View>
              <View style={styles.countBadgePill}>
                <Text style={styles.countBadgeText}>{favoritesCount} địa điểm</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color="#64748B" />
            </TouchableOpacity>

            {/* Đóng góp của tôi Card */}
            <Pressable
              style={({ pressed }) => [
                styles.card,
                styles.favoriteCardRow,
                pressed && styles.pressedCard,
              ]}
              onPress={() => setShowContributionHistory(true)}
              accessibilityRole="button"
              accessibilityLabel="Đóng góp của tôi"
            >
              <View style={styles.mintSquareIcon}>
                <MaterialCommunityIcons name="clipboard-text-clock-outline" size={19} color="#004F58" />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.cardTitle}>Đóng góp của tôi</Text>
                <Text style={styles.favoriteSubText} numberOfLines={2}>
                  Xem trạng thái kiểm duyệt &amp; bổ sung minh chứng
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color="#64748B" />
            </Pressable>

            {/* Báo cáo của tôi Card */}
            {!isGuest && (
              <Pressable
                style={({ pressed }) => [
                  styles.card,
                  styles.favoriteCardRow,
                  pressed && styles.pressedCard,
                ]}
                onPress={() => router.push('/reports' as any)}
                accessibilityRole="button"
                accessibilityLabel="Báo cáo của tôi"
              >
                <View style={styles.mintSquareIcon}>
                  <MaterialCommunityIcons name="flag-outline" size={19} color="#004F58" />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.cardTitle}>Báo cáo của tôi</Text>
                  <Text style={styles.favoriteSubText} numberOfLines={2}>
                    Theo dõi tiến trình &amp; bổ sung minh chứng báo cáo
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color="#64748B" />
              </Pressable>
            )}
          </>
        )}

        {/* 5. Menu List Card */}
        <View style={styles.menuCard}>
          {!isGuest && (
            <TouchableOpacity
              style={styles.menuRow}
              onPress={handleAccountSettings}
              activeOpacity={0.75}
            >
              <View style={styles.menuIconCircle}>
                <MaterialCommunityIcons name="account-cog-outline" size={19} color="#334155" />
              </View>
              <Text style={styles.menuRowLabel} numberOfLines={2}>
                Cài đặt tài khoản
              </Text>
              <Ionicons name="chevron-forward" size={17} color="#64748B" />
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={styles.menuRow}
            onPress={() =>
              Alert.alert(
                'Quyền riêng tư & Dữ liệu vị trí',
                'Vị trí GPS chỉ được sử dụng để tìm kiếm địa điểm tiếp cận xung quanh và đối chiếu khoảng cách (≤50m) khi bạn gửi ảnh đóng góp thực địa.'
              )
            }
            activeOpacity={0.75}
          >
            <View style={styles.menuIconCircle}>
              <MaterialCommunityIcons name="shield-check-outline" size={19} color="#334155" />
            </View>
            <Text style={styles.menuRowLabel} numberOfLines={2}>
              Quyền riêng tư &amp; Dữ liệu vị trí
            </Text>
            <Ionicons name="chevron-forward" size={17} color="#64748B" />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.menuRow}
            onPress={() =>
              Alert.alert(
                'Điều khoản & Tiêu chuẩn tiếp cận',
                'Hệ thống đánh giá mức độ tiếp cận dựa trên Quy chuẩn kỹ thuật quốc gia QCVN 10:2024/BXD (Độ dốc ram ≤ 1/12, Cửa thông thủy ≥ 90cm, Thang máy & Gạch dẫn hướng xúc giác).'
              )
            }
            activeOpacity={0.75}
          >
            <View style={styles.menuIconCircle}>
              <Ionicons name="document-text-outline" size={18} color="#334155" />
            </View>
            <Text style={styles.menuRowLabel} numberOfLines={2}>
              Điều khoản &amp; Tiêu chuẩn tiếp cận
            </Text>
            <Ionicons name="chevron-forward" size={17} color="#64748B" />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.menuRow, { borderBottomWidth: 0 }]}
            onPress={() => {
              if (isGuest) {
                router.push('/login' as any);
              } else {
                handleSignOut();
              }
            }}
            disabled={isSigningOut}
            activeOpacity={0.75}
          >
            <View style={styles.menuIconCircleRed}>
              {isSigningOut ? (
                <ActivityIndicator size="small" color="#B91C1C" />
              ) : (
                <Ionicons name="log-out-outline" size={19} color="#B91C1C" />
              )}
            </View>
            <Text style={styles.menuRowLabelRed}>
              {isGuest ? 'Đăng nhập tài khoản' : 'Đăng xuất tài khoản'}
            </Text>
            <Ionicons name="chevron-forward" size={17} color="#B91C1C" />
          </TouchableOpacity>
        </View>

        {/* 6. Dark Teal CTA Banner matching Figma */}
        <View style={styles.ctaDarkCard}>
          <View style={styles.ctaIconCircle}>
            <MaterialCommunityIcons name="hand-heart-outline" size={22} color="#99F6E4" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.ctaTitle}>Cùng mở rộng dữ liệu</Text>
            <Text style={styles.ctaSub} numberOfLines={2}>
              Đánh giá lối dốc và bậc tam cấp giúp 1.200+ người di chuyển an toàn
            </Text>
          </View>
          <TouchableOpacity
            style={styles.ctaMintButton}
            onPress={() => router.replace('/map' as any)}
            accessibilityRole="button"
            activeOpacity={0.85}
          >
            <Text style={styles.ctaMintButtonText}>Mở bản đồ</Text>
          </TouchableOpacity>
        </View>

        {/* Footer */}
        <View style={styles.footerTextWrap}>
          <Text style={styles.footerLine1}>AccessMap VN v1.4.2 • Dữ liệu vì cộng đồng</Text>
          <Text style={styles.footerLine2}>
            Tiêu chuẩn tiếp cận không rào cản Việt Nam QCVN 10:2024/BXD
          </Text>
        </View>
      </ScrollView>

      <Modal
        animationType="fade"
        transparent
        visible={showEditProfileModal}
        onRequestClose={() => {
          if (!isSavingProfileName) setShowEditProfileModal(false);
        }}
      >
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.editModalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => {
              if (!isSavingProfileName) setShowEditProfileModal(false);
            }}
          />
          <View style={styles.editModalCard}>
            <View style={styles.editModalHeader}>
              <Text style={styles.editModalTitle}>Chỉnh sửa hồ sơ</Text>
              <TouchableOpacity
                accessibilityLabel="Đóng"
                accessibilityRole="button"
                disabled={isSavingProfileName}
                onPress={() => setShowEditProfileModal(false)}
                style={styles.editModalClose}
              >
                <Ionicons name="close" size={20} color="#475569" />
              </TouchableOpacity>
            </View>

            <View style={styles.editModalBadges}>
              {userProfile.email ? (
                <View style={styles.verifyTag}>
                  <Ionicons
                    name={userProfile.emailVerified ? 'checkmark-circle' : 'mail-outline'}
                    size={14}
                    color="#006874"
                  />
                  <Text style={styles.verifyTagText} numberOfLines={1}>
                    {userProfile.email}
                  </Text>
                </View>
              ) : null}
              {userProfile.phoneNumber ? (
                <View style={styles.verifyTag}>
                  <Ionicons
                    name={userProfile.phoneVerified ? 'checkmark-circle' : 'call-outline'}
                    size={14}
                    color="#006874"
                  />
                  <Text style={styles.verifyTagText}>{userProfile.phoneNumber}</Text>
                </View>
              ) : null}
            </View>

            <Text style={styles.editFieldLabel}>Họ và tên *</Text>
            <TextInput
              accessibilityLabel="Họ và tên"
              autoCapitalize="words"
              multiline={false}
              numberOfLines={1}
              onChangeText={(text) => {
                setEditName(text);
                if (editProfileError) setEditProfileError(null);
              }}
              placeholder="Nhập họ và tên"
              placeholderTextColor="#94A3B8"
              style={styles.editNameInput}
              value={editName}
            />

            {editProfileError ? (
              <Text accessibilityLiveRegion="polite" style={styles.editErrorText}>
                {editProfileError}
              </Text>
            ) : null}

            <TouchableOpacity
              accessibilityRole="button"
              disabled={isSavingProfileName}
              onPress={() => void handleSaveProfileName()}
              style={[styles.editSaveBtn, isSavingProfileName && { opacity: 0.6 }]}
            >
              {isSavingProfileName ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <Text style={styles.editSaveBtnText}>Lưu thay đổi</Text>
              )}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        animationType="fade"
        transparent
        visible={showChangePasswordModal}
        onRequestClose={() => {
          if (!isSavingPassword) setShowChangePasswordModal(false);
        }}
      >
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.editModalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => {
              if (!isSavingPassword) setShowChangePasswordModal(false);
            }}
          />
          <View style={styles.editModalCard}>
            <View style={styles.editModalHeader}>
              <Text style={styles.editModalTitle}>Đổi mật khẩu</Text>
              <TouchableOpacity
                accessibilityLabel="Đóng"
                accessibilityRole="button"
                disabled={isSavingPassword}
                onPress={() => setShowChangePasswordModal(false)}
                style={styles.editModalClose}
              >
                <Ionicons name="close" size={20} color="#475569" />
              </TouchableOpacity>
            </View>

            <Text style={styles.editFieldLabel}>Mật khẩu mới *</Text>
            <TextInput
              accessibilityLabel="Mật khẩu mới"
              autoCapitalize="none"
              multiline={false}
              numberOfLines={1}
              onChangeText={(text) => {
                setNewPasswordInput(text);
                if (changePasswordError) setChangePasswordError(null);
              }}
              placeholder="Nhập mật khẩu mới"
              placeholderTextColor="#94A3B8"
              secureTextEntry
              style={styles.editNameInput}
              value={newPasswordInput}
            />
            <PasswordStrengthBox password={newPasswordInput} />

            <Text style={[styles.editFieldLabel, { marginTop: 12 }]}>Xác nhận mật khẩu mới *</Text>
            <TextInput
              accessibilityLabel="Xác nhận mật khẩu mới"
              autoCapitalize="none"
              multiline={false}
              numberOfLines={1}
              onChangeText={(text) => {
                setConfirmPasswordInput(text);
                if (changePasswordError) setChangePasswordError(null);
              }}
              placeholder="Nhập lại mật khẩu mới"
              placeholderTextColor="#94A3B8"
              secureTextEntry
              style={styles.editNameInput}
              value={confirmPasswordInput}
            />

            {changePasswordError ? (
              <Text accessibilityLiveRegion="polite" style={styles.editErrorText}>
                {changePasswordError}
              </Text>
            ) : null}

            <TouchableOpacity
              accessibilityRole="button"
              disabled={isSavingPassword}
              onPress={() => void handleSaveNewPassword()}
              style={[styles.editSaveBtn, isSavingPassword && { opacity: 0.6 }]}
            >
              {isSavingPassword ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <Text style={styles.editSaveBtnText}>Cập nhật mật khẩu</Text>
              )}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <LeaderboardModal
        visible={showLeaderboard}
        isGuest={isGuest}
        onClose={() => setShowLeaderboard(false)}
      />

      <FavoritesModal
        visible={showFavorites}
        isGuest={isGuest}
        onClose={() => setShowFavorites(false)}
        onSelectPlace={onSelectFavoritePlace}
      />

      <ContributionHistorySheet
        visible={showContributionHistory}
        onSelectPlace={onSelectFavoritePlace}
        onClose={() => {
          setShowContributionHistory(false);
          if (!isGuest) {
            void refreshProfile();
          }
        }}
      />

      <AccessibilityFilterModal
        visible={showProfileFilterModal}
        mode="profile"
        currentFilters={savedFilters}
        onApply={(next) => void handleSaveAccessibilityProfile(next)}
        isSavingDefault={isSavingPrefs}
        onClose={() => {
          setShowProfileFilterModal(false);
          if (isOnboardingFlow && !onboardingHandledRef.current) {
            onboardingHandledRef.current = true;
            router.replace('/map');
          }
        }}
      />

      {!hideBottomNav && <BottomNavBar activeTab="profile" />}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F2F5F4',
  },
  topAppBar: {
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  topAppBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 42,
  },
  topBarLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  wheelchairCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#99F6E4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBarTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0F172A',
  },
  topBarRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  topIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topUserCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#004F58',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 28,
    gap: 12,
    maxWidth: 640,
    width: '100%',
    alignSelf: 'center',
  },
  pageHeadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  pageOverline: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#006874',
    letterSpacing: 0.5,
  },
  pageMainTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: '#0F172A',
    marginTop: 1,
  },
  pageGearCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 12,
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatarWrapper: {
    position: 'relative',
  },
  avatarImage: {
    width: 60,
    height: 60,
    borderRadius: 30,
  },
  avatarFallback: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#E6F8F5',
    borderWidth: 2,
    borderColor: '#99F6E4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: {
    fontSize: 20,
    fontWeight: '800',
    color: '#004F58',
  },
  verifiedAvatarDot: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#006874',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  identityInfo: {
    flex: 1,
    gap: 3,
  },
  identityName: {
    fontSize: 16.5,
    fontWeight: '800',
    color: '#0F172A',
  },
  identityPhone: {
    fontSize: 12.5,
    color: '#475569',
  },
  verifiedPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#99F6E4',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    marginTop: 2,
  },
  verifiedPillText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#004F58',
  },
  editCircleBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#EFF6F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  guestLoginBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#E6F8F5',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  guestLoginBannerText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: '#004F58',
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  mintCircleIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#99F6E4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mintSquareIcon: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: '#99F6E4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: {
    fontSize: 15.5,
    fontWeight: '800',
    color: '#0F172A',
    flexShrink: 1,
  },
  cardLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  cardLinkText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#006874',
  },
  profileStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  profileStatusDesc: {
    flex: 1,
    fontSize: 12.5,
    color: '#475569',
    lineHeight: 17,
  },
  establishedPill: {
    backgroundColor: '#99F6E4',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  establishedPillText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#004F58',
  },
  criteriaChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  criterionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#F1F5F4',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  criterionChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0F172A',
  },
  sparkleNoteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sparkleNoteText: {
    flex: 1,
    fontSize: 11.5,
    color: '#475569',
    lineHeight: 16,
  },
  favoriteCardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  favoriteSubText: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  countBadgePill: {
    backgroundColor: '#E2E8F0',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  countBadgeText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#1E293B',
  },
  rewardInnerBox: {
    backgroundColor: '#EFF3F2',
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
  rewardBoxTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rewardBoxLabelTeal: {
    fontSize: 12,
    fontWeight: '800',
    color: '#006874',
  },
  rewardBoxLabelGray: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  pointsHeroRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 5,
  },
  pointsBigNumber: {
    fontSize: 28,
    fontWeight: '900',
    color: '#004F58',
  },
  pointsUnit: {
    fontSize: 14,
    fontWeight: '800',
    color: '#004F58',
  },
  rewardBoxFootRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 2,
  },
  rewardBoxFootText: {
    fontSize: 11.5,
    color: '#475569',
  },
  tierNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginVertical: 2,
  },
  tierGreenDot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: '#006874',
  },
  tierNameText: {
    fontSize: 15.5,
    fontWeight: '800',
    color: '#0F172A',
  },
  levelUpBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#E6F8F5',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  levelUpBannerText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: '#004F58',
  },
  levelUpBannerLink: {
    color: '#006874',
    fontWeight: '800',
    textDecorationLine: 'underline',
  },
  menuCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 14,
    paddingVertical: 4,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  menuIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#EFF3F2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuRowLabel: {
    flex: 1,
    flexShrink: 1,
    fontSize: 14,
    fontWeight: '600',
    color: '#1E293B',
  },
  menuRowSubLabel: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  a11yBadge: {
    backgroundColor: '#E6F8F5',
    borderWidth: 1,
    borderColor: '#99F6E4',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 6,
  },
  a11yBadgeText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#004F58',
  },
  menuIconCircleRed: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuRowLabelRed: {
    flex: 1,
    flexShrink: 1,
    fontSize: 14,
    fontWeight: '800',
    color: '#B91C1C',
  },
  ctaDarkCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#005058',
    borderRadius: 18,
    padding: 16,
  },
  ctaIconCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(153, 246, 228, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  ctaSub: {
    fontSize: 11.5,
    color: '#CCFBF1',
    marginTop: 2,
    lineHeight: 16,
  },
  ctaMintButton: {
    backgroundColor: '#99F6E4',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 20,
  },
  ctaMintButtonText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#004F58',
  },
  footerTextWrap: {
    alignItems: 'center',
    paddingVertical: 8,
    gap: 2,
  },
  footerLine1: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#64748B',
  },
  footerLine2: {
    fontSize: 10.5,
    color: '#94A3B8',
  },
  pressedCard: {
    opacity: 0.82,
  },
  editModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.52)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  editModalCard: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 20,
    gap: 10,
  },
  editModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  editModalTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0F172A',
  },
  editModalClose: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  editModalBadges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  verifyTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#E6F8F5',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  verifyTagText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#004E58',
    maxWidth: 260,
  },
  editFieldLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#334155',
    marginTop: 4,
  },
  editNameInput: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    backgroundColor: '#F8FAF9',
    paddingHorizontal: 14,
    fontSize: 14.5,
    color: '#0F172A',
  },
  editErrorText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#BA1A1A',
  },
  editSaveBtn: {
    minHeight: 48,
    borderRadius: 14,
    backgroundColor: '#006874',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  editSaveBtnText: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
});
