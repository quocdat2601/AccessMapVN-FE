import React, { useState } from 'react';
import {
  Alert,
  Modal,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  TouchableOpacity,
  View,
} from 'react-native';
import { Text } from '@/shared/ui/AppText';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  useAccessibility,
  type MobilityPreset,
} from '../model/AccessibilityContext';

export interface AccessibilitySettingsModalProps {
  visible: boolean;
  onClose: () => void;
}

export function AccessibilitySettingsModal({ visible, onClose }: AccessibilitySettingsModalProps) {
  const insets = useSafeAreaInsets();
  const {
    settings,
    updateSettings,
    resetSettings,
    triggerHaptic,
  } = useAccessibility();

  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 2400);
  };

  const handleMobilityPresetChange = (preset: MobilityPreset) => {
    updateSettings({ defaultMobilityProfile: preset });
    showToast('Đã cập nhật hồ sơ di chuyển mặc định');
  };

  const handleReset = () => {
    Alert.alert(
      'Đặt lại trợ năng',
      'Bạn có chắc muốn khôi phục toàn bộ cài đặt trợ năng về mặc định ban đầu?',
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Đặt lại',
          style: 'destructive',
          onPress: async () => {
            await resetSettings();
            showToast('Đã khôi phục cài đặt mặc định');
          },
        },
      ]
    );
  };

  const handleSaveAndClose = () => {
    triggerHaptic(50);
    showToast('Đã lưu và áp dụng cài đặt trợ năng!');
    setTimeout(onClose, 400);
  };

  const safeTop = Math.max(
    insets.top,
    Platform.OS === 'android' ? (StatusBar.currentHeight ?? 24) : 0,
    14
  );

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen">
      <View
        style={[
          styles.container,
          { paddingTop: safeTop },
        ]}
      >
        <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

        {/* 1. Header Bar */}
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={onClose}
            accessibilityLabel="Đóng cài đặt trợ năng"
            accessibilityRole="button"
            activeOpacity={0.75}
          >
            <Ionicons name="arrow-back" size={22} color="#0F172A" />
          </TouchableOpacity>

          <View style={styles.headerTitleContainer}>
            <View style={styles.headerBadgeRow}>
              <View style={styles.headerIconCircle}>
                <MaterialCommunityIcons name="human-wheelchair" size={18} color="#004F58" />
              </View>
              <Text style={styles.headerTitle}>Cài Đặt Trợ Năng</Text>
            </View>
            <Text style={styles.headerSubtitle}>
              Cấu hình hồ sơ di chuyển &amp; tiếp cận vật lý
            </Text>
          </View>

          <TouchableOpacity
            style={styles.resetButton}
            onPress={handleReset}
            activeOpacity={0.7}
          >
            <Text style={styles.resetButtonText}>Đặt lại</Text>
          </TouchableOpacity>
        </View>

        {/* 2. Scrollable Body */}
        <ScrollView
          style={styles.scrollBody}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom, 24) + 80 },
          ]}
          showsVerticalScrollIndicator={false}
        >
          {/* Toast feedback */}
          {toastMessage && (
            <View style={styles.toastCard}>
              <Ionicons name="checkmark-circle" size={18} color="#059669" />
              <Text style={styles.toastText}>{toastMessage}</Text>
            </View>
          )}

          {/* Standard compliance badge banner */}
          <View style={styles.standardBanner}>
            <MaterialCommunityIcons name="certificate-outline" size={20} color="#004F58" />
            <View style={{ flex: 1 }}>
              <Text style={styles.standardBannerTitle}>
                Tiêu chuẩn tiếp cận vật lý QCVN 10:2024/BXD
              </Text>
              <Text style={styles.standardBannerSub}>
                Tập trung hỗ trợ người dùng xe lăn, người hạn chế vận động, người cao tuổi và xe đẩy.
              </Text>
            </View>
          </View>

          {/* SECTION 1: HỒ SƠ DI CHUYỂN MẶC ĐỊNH */}
          <View style={styles.sectionHeaderRow}>
            <MaterialCommunityIcons name="wheelchair-accessibility" size={19} color="#004F58" />
            <Text style={styles.sectionTitle}>1. HỒ SƠ TIẾP CẬN MẶC ĐỊNH</Text>
          </View>

          <View style={styles.settingCard}>
            <Text style={styles.settingLabel}>
              Thể trạng / Phương thức di chuyển chính
            </Text>
            <Text style={[styles.settingDesc, { marginBottom: 12 }]}>
              Hệ thống sẽ tự động cấu hình bộ lọc bản đồ và đường đi theo thể trạng này:
            </Text>

            <View style={styles.mobilityGrid}>
              {(
                [
                  {
                    key: 'wheelchair',
                    title: 'Xe lăn',
                    sub: 'Cần ram dốc, thang máy, cửa rộng ≥90cm',
                    icon: 'wheelchair-accessibility',
                  },
                  {
                    key: 'motor_impaired',
                    title: 'Hạn chế vận động',
                    sub: 'Lối đi phẳng, ít bậc thang, có ram dốc',
                    icon: 'walk',
                  },
                  {
                    key: 'elderly',
                    title: 'Người cao tuổi',
                    sub: 'Thang máy, nhà vệ sinh tiếp cận, lối đi an toàn',
                    icon: 'human-cane',
                  },
                  {
                    key: 'stroller',
                    title: 'Xe đẩy em bé',
                    sub: 'Lối đi không bậc, cửa rộng, ram dốc',
                    icon: 'baby-carriage',
                  },
                ] as const
              ).map((m) => {
                const active = settings.defaultMobilityProfile === m.key;
                return (
                  <TouchableOpacity
                    key={m.key}
                    style={[
                      styles.mobilityCard,
                      active && styles.mobilityCardActive,
                    ]}
                    onPress={() => handleMobilityPresetChange(m.key)}
                    activeOpacity={0.75}
                  >
                    <View style={styles.mobilityCardHeader}>
                      <MaterialCommunityIcons
                        name={m.icon as any}
                        size={20}
                        color={active ? '#004F58' : '#64748B'}
                      />
                      {active && (
                        <Ionicons name="checkmark-circle" size={16} color="#004F58" />
                      )}
                    </View>
                    <Text style={[styles.mobilityCardTitle, active && styles.mobilityCardTitleActive]}>
                      {m.title}
                    </Text>
                    <Text style={[styles.mobilityCardSub, active && styles.mobilityCardSubActive]}>
                      {m.sub}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.settingDivider} />
            <View style={styles.settingRow}>
              <View style={{ flex: 1, paddingRight: 12 }}>
                <Text style={styles.settingLabel}>Tự động áp dụng khi mở bản đồ</Text>
                <Text style={styles.settingDesc}>
                  Khi mở ứng dụng, bản đồ sẽ ngay lập tức kích hoạt bộ lọc tương ứng
                </Text>
              </View>
              <Switch
                value={settings.autoEnforceRampAndElevator}
                onValueChange={(val) => {
                  updateSettings({ autoEnforceRampAndElevator: val });
                  showToast(val ? 'Đã bật Tự động lọc' : 'Đã tắt Tự động lọc');
                }}
                thumbColor={settings.autoEnforceRampAndElevator ? '#004F58' : '#F1F5F9'}
                trackColor={{ false: '#CBD5E1', true: '#99F6E4' }}
              />
            </View>
          </View>

          {/* SECTION 2: TRẢI NGHIỆM SỬ DỤNG */}
          <View style={styles.sectionHeaderRow}>
            <MaterialCommunityIcons name="tune-variant" size={19} color="#004F58" />
            <Text style={styles.sectionTitle}>2. TRẢI NGHIỆM SỬ DỤNG</Text>
          </View>

          <View style={styles.settingCard}>
            {/* Haptic Feedback */}
            <View style={styles.settingRow}>
              <View style={{ flex: 1, paddingRight: 12 }}>
                <View style={styles.labelWithIconRow}>
                  <MaterialCommunityIcons name="vibrate" size={18} color="#004F58" />
                  <Text style={styles.settingLabel}>Rung phản hồi (Haptic Feedback)</Text>
                </View>
                <Text style={styles.settingDesc}>
                  Rung nhẹ thiết bị khi chọn địa điểm, chạm nút bấm hoặc lọc tiêu chí
                </Text>
              </View>
              <Switch
                value={settings.hapticFeedback}
                onValueChange={(val) => {
                  updateSettings({ hapticFeedback: val });
                  if (val) triggerHaptic(60);
                  showToast(val ? 'Đã bật Rung phản hồi' : 'Đã tắt Rung phản hồi');
                }}
                thumbColor={settings.hapticFeedback ? '#004F58' : '#F1F5F9'}
                trackColor={{ false: '#CBD5E1', true: '#99F6E4' }}
              />
            </View>

            {/* Reduce Motion */}
            <View style={styles.settingDivider} />
            <View style={styles.settingRow}>
              <View style={{ flex: 1, paddingRight: 12 }}>
                <Text style={styles.settingLabel}>Giảm hiệu ứng chuyển động (Reduce Motion)</Text>
                <Text style={styles.settingDesc}>
                  Hạn chế bay lượn camera bản đồ và hoạt ảnh nhanh cho người dễ chóng mặt
                </Text>
              </View>
              <Switch
                value={settings.reduceMotion}
                onValueChange={(val) => {
                  updateSettings({ reduceMotion: val });
                  showToast(val ? 'Đã bật Giảm chuyển động' : 'Đã tắt Giảm chuyển động');
                }}
                thumbColor={settings.reduceMotion ? '#004F58' : '#F1F5F9'}
                trackColor={{ false: '#CBD5E1', true: '#99F6E4' }}
              />
            </View>
          </View>
        </ScrollView>

        {/* 3. Sticky Bottom Save Bar */}
        <View
          style={[
            styles.bottomBar,
            { paddingBottom: Math.max(insets.bottom, 16) },
          ]}
        >
          <TouchableOpacity
            style={styles.saveButton}
            onPress={handleSaveAndClose}
            activeOpacity={0.85}
          >
            <Ionicons name="checkmark-done" size={20} color="#FFFFFF" />
            <Text style={styles.saveButtonText}>Lưu &amp; Áp dụng cài đặt</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleContainer: {
    flex: 1,
    paddingHorizontal: 12,
  },
  headerBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  headerIconCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#99F6E4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0F172A',
  },
  headerSubtitle: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  resetButton: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
  },
  resetButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#64748B',
  },
  scrollBody: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 14,
    gap: 14,
  },
  toastCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 12,
  },
  toastText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#065F46',
  },
  standardBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: '#E6F8F5',
    borderWidth: 1,
    borderColor: '#99F6E4',
    borderRadius: 14,
    padding: 12,
  },
  standardBannerTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#004F58',
  },
  standardBannerSub: {
    fontSize: 11,
    color: '#334155',
    lineHeight: 16,
    marginTop: 2,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 6,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#004F58',
    letterSpacing: 0.6,
  },
  settingCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  settingLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
  },
  settingDesc: {
    fontSize: 12,
    color: '#64748B',
    lineHeight: 17,
    marginTop: 2,
  },
  labelWithIconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  settingDivider: {
    height: 1,
    backgroundColor: '#F1F5F9',
    marginVertical: 10,
  },
  mobilityGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  mobilityCard: {
    width: '48.5%',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 10,
  },
  mobilityCardActive: {
    backgroundColor: '#E6F8F5',
    borderColor: '#004F58',
    borderWidth: 1.5,
  },
  mobilityCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  mobilityCardTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
  },
  mobilityCardTitleActive: {
    color: '#004F58',
  },
  mobilityCardSub: {
    fontSize: 10,
    color: '#64748B',
    lineHeight: 14,
    marginTop: 2,
  },
  mobilityCardSubActive: {
    color: '#004F58',
  },
  bottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  saveButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#004F58',
    borderRadius: 14,
    height: 48,
    shadowColor: '#004F58',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 3,
  },
  saveButtonText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
  },
});
