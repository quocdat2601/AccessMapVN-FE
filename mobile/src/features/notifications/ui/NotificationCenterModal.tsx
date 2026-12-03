import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Text } from '@/shared/ui/AppText';

import { useAuth } from '@/features/auth';
import { Colors } from '@/shared/theme';
import type { MappedNotification, NotificationCategory } from '../model/notificationMapper';
import {
  markAllNotificationsRead,
  markNotificationRead,
  subscribeNotificationInbox,
  syncNotificationsFromBackend,
} from '../model/pushNotificationService';

interface NotificationCenterModalProps {
  visible: boolean;
  onClose: () => void;
}

const CATEGORY_ICON: Record<
  NotificationCategory,
  { name: React.ComponentProps<typeof MaterialCommunityIcons>['name']; color: string; bg: string }
> = {
  report: { name: 'flag-outline', color: '#B45309', bg: '#FEF3C7' },
  submission: { name: 'clipboard-check-outline', color: '#006874', bg: '#CCFBF1' },
  reward: { name: 'star-circle-outline', color: '#047857', bg: '#D1FAE5' },
  dispute: { name: 'scale-balance', color: '#BE123C', bg: '#FFE4E6' },
  comment: { name: 'comment-text-outline', color: '#1D4ED8', bg: '#DBEAFE' },
  system: { name: 'bell-outline', color: '#334155', bg: '#E2E8F0' },
};

function formatTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('vi-VN');
}

export function NotificationCenterModal({ visible, onClose }: NotificationCenterModalProps) {
  const router = useRouter();
  const { user, isGuest } = useAuth();
  const [items, setItems] = useState<MappedNotification[]>([]);

  useEffect(() => {
    return subscribeNotificationInbox(setItems);
  }, []);

  useEffect(() => {
    if (!visible || isGuest || !user?.id) return;
    void syncNotificationsFromBackend(user.id, { announceNew: false });
  }, [visible, isGuest, user?.id]);

  const unreadCount = items.filter((item) => !item.read).length;

  return (
    <Modal animationType="slide" transparent visible={visible} onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={() => {}}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <View>
              <Text style={styles.title}>Thông báo</Text>
              <Text style={styles.subtitle}>
                {unreadCount > 0 ? `${unreadCount} thông báo chưa đọc` : 'Cập nhật hồ sơ & báo cáo từ quản trị viên'}
              </Text>
            </View>
            <View style={styles.headerActions}>
              {unreadCount > 0 ? (
                <TouchableOpacity
                  onPress={() => void markAllNotificationsRead()}
                  style={styles.markReadBtn}
                  activeOpacity={0.75}
                >
                  <Text style={styles.markReadText}>Đánh dấu đã đọc</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                accessibilityLabel="Đóng thông báo"
                onPress={onClose}
                style={styles.closeBtn}
              >
                <Ionicons name="close" size={20} color="#334155" />
              </TouchableOpacity>
            </View>
          </View>

          <ScrollView contentContainerStyle={styles.scrollContent}>
            {items.length === 0 ? (
              <View style={styles.emptyBox}>
                <MaterialCommunityIcons name="bell-sleep-outline" size={40} color="#64748B" />
                <Text style={styles.emptyTitle}>Chưa có thông báo đẩy mới</Text>
                <Text style={styles.emptyBody}>
                  Khi quản trị viên duyệt hồ sơ đóng góp, yêu cầu bổ sung hoặc xử lý báo cáo sai lệch, thông báo sẽ hiện tại đây và trên thanh trạng thái.
                </Text>
                <View style={styles.quickActions}>
                  <TouchableOpacity
                    style={styles.quickBtn}
                    onPress={() => {
                      onClose();
                      router.push('/reports' as never);
                    }}
                  >
                    <MaterialCommunityIcons name="flag-outline" size={16} color="#006874" />
                    <Text style={styles.quickBtnText}>Báo cáo của tôi</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.quickBtn}
                    onPress={() => {
                      onClose();
                      router.push('/profile' as never);
                    }}
                  >
                    <MaterialCommunityIcons name="clipboard-text-clock-outline" size={16} color="#006874" />
                    <Text style={styles.quickBtnText}>Hồ sơ & Đóng góp</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              items.map((item) => {
                const iconMeta = CATEGORY_ICON[item.category] ?? CATEGORY_ICON.system;
                return (
                  <TouchableOpacity
                    key={item.id}
                    activeOpacity={0.8}
                    onPress={() => {
                      void markNotificationRead(item.id);
                      onClose();
                      router.push(item.targetRoute as never);
                    }}
                    style={[styles.itemCard, !item.read && styles.itemCardUnread]}
                  >
                    <View style={[styles.itemIconWrap, { backgroundColor: iconMeta.bg }]}>
                      <MaterialCommunityIcons name={iconMeta.name} size={20} color={iconMeta.color} />
                    </View>
                    <View style={styles.itemCopy}>
                      <View style={styles.itemTitleRow}>
                        <Text style={styles.itemTitle}>{item.title}</Text>
                        {!item.read ? <View style={styles.unreadDot} /> : null}
                      </View>
                      <Text style={styles.itemBody}>{item.body}</Text>
                      <Text style={styles.itemTime}>{formatTime(item.receivedAt)}</Text>
                    </View>
                  </TouchableOpacity>
                );
              })
            )}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '82%',
    minHeight: '45%',
    paddingTop: 10,
  },
  handle: {
    alignSelf: 'center',
    backgroundColor: '#CBD5E1',
    borderRadius: 2,
    height: 4,
    marginBottom: 8,
    width: 40,
  },
  header: {
    alignItems: 'center',
    borderBottomColor: '#E2E8F0',
    borderBottomWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  title: {
    color: '#0F172A',
    fontSize: 18,
    fontWeight: '800',
  },
  subtitle: {
    color: '#64748B',
    fontSize: 12,
    marginTop: 2,
  },
  headerActions: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  markReadBtn: {
    backgroundColor: '#F0FDFA',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  markReadText: {
    color: '#006874',
    fontSize: 12,
    fontWeight: '700',
  },
  closeBtn: {
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    borderRadius: 16,
    height: 32,
    justifyContent: 'center',
    width: 32,
  },
  scrollContent: {
    padding: 14,
    paddingBottom: 28,
  },
  emptyBox: {
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderColor: '#E2E8F0',
    borderRadius: 16,
    borderWidth: 1,
    padding: 22,
  },
  emptyTitle: {
    color: '#0F172A',
    fontSize: 15,
    fontWeight: '700',
    marginTop: 10,
  },
  emptyBody: {
    color: '#64748B',
    fontSize: 12.5,
    lineHeight: 19,
    marginTop: 6,
    textAlign: 'center',
  },
  quickActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
  },
  quickBtn: {
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderColor: '#99F6E4',
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  quickBtnText: {
    color: Colors.primary,
    fontSize: 12.5,
    fontWeight: '700',
  },
  itemCard: {
    backgroundColor: '#FFFFFF',
    borderColor: '#E2E8F0',
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 12,
    marginBottom: 10,
    padding: 12,
  },
  itemCardUnread: {
    backgroundColor: '#F0FDFA',
    borderColor: '#99F6E4',
  },
  itemIconWrap: {
    alignItems: 'center',
    borderRadius: 12,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  itemCopy: {
    flex: 1,
  },
  itemTitleRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  itemTitle: {
    color: '#0F172A',
    flex: 1,
    fontSize: 13.5,
    fontWeight: '700',
  },
  unreadDot: {
    backgroundColor: Colors.poiHospital,
    borderRadius: 4,
    height: 8,
    width: 8,
  },
  itemBody: {
    color: '#475569',
    fontSize: 12.5,
    lineHeight: 18,
    marginTop: 3,
  },
  itemTime: {
    color: '#94A3B8',
    fontSize: 11,
    marginTop: 5,
  },
});
