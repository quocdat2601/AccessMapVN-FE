import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';

import { ApiError, apiClient, createUuidV4 } from '@/shared/api/client';
import { mapBackendNotification, type MappedNotification } from './notificationMapper';

export const ANDROID_CHANNEL_ID = 'accessmap-updates';
export const BACKGROUND_NOTIFICATION_TASK = 'ACCESSMAP_BACKGROUND_FCM_TASK';

const ENDPOINT_STORAGE_KEY = '@accessmap_push_endpoint_v1';
const INBOX_STORAGE_KEY = '@accessmap_notification_inbox_v1';
const MAX_INBOX_ITEMS = 50;

interface StoredEndpointState {
  userId: string;
  installationId: string;
  version: number;
  token: string;
}

interface NotificationEndpointResponse {
  endpointId: string;
  installationId: string;
  version: number;
  isActive: boolean;
  updatedAt: string;
}

type InboxListener = (items: MappedNotification[]) => void;
const inboxListeners = new Set<InboxListener>();
let handlerConfigured = false;
let registerInFlight: Promise<void> | null = null;

export function configureForegroundNotificationHandler() {
  if (handlerConfigured) return;
  handlerConfigured = true;
  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      const rawData = (notification.request.content.data ?? {}) as Record<string, unknown>;
      const isLocalBanner = rawData._local === '1' || rawData._local === true;
      return {
        shouldShowBanner: isLocalBanner || Boolean(notification.request.content.title),
        shouldShowList: isLocalBanner || Boolean(notification.request.content.title),
        shouldPlaySound: isLocalBanner,
        shouldSetBadge: true,
      };
    },
  });
}

function parseDataRecord(candidate: unknown): Record<string, unknown> {
  if (!candidate) return {};
  if (typeof candidate === 'string') {
    try {
      const parsed = JSON.parse(candidate);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  if (typeof candidate === 'object') {
    return candidate as Record<string, unknown>;
  }
  return {};
}

export function extractNotificationDataPayload(raw: unknown): Record<string, unknown> {
  const root = parseDataRecord(raw);
  const nestedNotification = parseDataRecord(root.notification);
  const nestedRequest = parseDataRecord(nestedNotification.request);
  const nestedContent = parseDataRecord(nestedRequest.content);
  const nestedDataString = parseDataRecord(parseDataRecord(root.data).dataString);
  const directData = parseDataRecord(root.data);
  const contentData = parseDataRecord(nestedContent.data);

  return {
    ...root,
    ...directData,
    ...nestedDataString,
    ...contentData,
  };
}

async function readInbox(): Promise<MappedNotification[]> {
  try {
    const raw = await AsyncStorage.getItem(INBOX_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as MappedNotification[]) : [];
  } catch {
    return [];
  }
}

async function writeInbox(items: MappedNotification[]) {
  const trimmed = items.slice(0, MAX_INBOX_ITEMS);
  await AsyncStorage.setItem(INBOX_STORAGE_KEY, JSON.stringify(trimmed)).catch(() => {});
  inboxListeners.forEach((listener) => listener(trimmed));
}

export async function loadNotificationInbox(): Promise<MappedNotification[]> {
  return readInbox();
}

export function subscribeNotificationInbox(listener: InboxListener): () => void {
  inboxListeners.add(listener);
  void readInbox().then((items) => listener(items));
  return () => {
    inboxListeners.delete(listener);
  };
}

export async function appendNotificationToInbox(mapped: MappedNotification): Promise<boolean> {
  const existing = await readInbox();
  if (existing.some((item) => item.outboxId === mapped.outboxId)) {
    return false;
  }
  await writeInbox([mapped, ...existing]);
  return true;
}

export async function markNotificationRead(id: string) {
  const items = await readInbox();
  let changed = false;
  const next = items.map((item) => {
    if (item.id === id && !item.read) {
      changed = true;
      return { ...item, read: true };
    }
    return item;
  });
  if (changed) await writeInbox(next);
}

export async function markAllNotificationsRead() {
  const items = await readInbox();
  if (items.every((item) => item.read)) return;
  await writeInbox(items.map((item) => (item.read ? item : { ...item, read: true })));
}

export async function ensureAndroidNotificationChannel() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL_ID, {
    name: 'Cập nhật báo cáo & đóng góp',
    description: 'Thông báo kết quả kiểm duyệt hồ sơ đóng góp, báo cáo sai lệch và tranh chấp.',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 220, 120, 220],
    lightColor: '#006874',
    sound: 'default',
  }).catch(() => {});
}

async function presentMappedNotification(rawData: Record<string, unknown>) {
  if (rawData._local === '1' || rawData._local === true) return;
  const mapped = mapBackendNotification(rawData);
  if (!mapped) return;

  const inserted = await appendNotificationToInbox(mapped);
  if (!inserted) return;

  await ensureAndroidNotificationChannel();
  await Notifications.scheduleNotificationAsync({
    content: {
      title: mapped.title,
      body: mapped.body,
      sound: 'default',
      data: {
        ...rawData,
        _local: '1',
      },
      ...(Platform.OS === 'android' ? { channelId: ANDROID_CHANNEL_ID } : {}),
    },
    trigger: null,
  }).catch(() => {});
}

if (!TaskManager.isTaskDefined(BACKGROUND_NOTIFICATION_TASK)) {
  TaskManager.defineTask(BACKGROUND_NOTIFICATION_TASK, async ({ data, error }) => {
    if (error) return;
    const extracted = extractNotificationDataPayload(data);
    await presentMappedNotification(extracted);
  });
}

export async function handleForegroundNotification(notification: Notifications.Notification) {
  const extracted = extractNotificationDataPayload(notification.request.content.data);
  await presentMappedNotification(extracted);
}

async function readEndpointState(): Promise<StoredEndpointState | null> {
  try {
    const raw = await AsyncStorage.getItem(ENDPOINT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredEndpointState>;
    if (!parsed.userId || !parsed.installationId || !parsed.token || typeof parsed.version !== 'number') {
      return null;
    }
    return parsed as StoredEndpointState;
  } catch {
    return null;
  }
}

async function putEndpointWithRetry(userId: string, token: string) {
  const previous = await readEndpointState();
  const canUpdateExisting =
    previous !== null &&
    previous.userId === userId &&
    previous.installationId.length > 0 &&
    previous.version >= 1;

  if (canUpdateExisting && previous.token === token) {
    // Still refresh backend binding if a fresh login/session happened, using expectedVersion
  }

  const attemptPut = async (installationId: string, expectedVersion?: number) => {
    const body =
      expectedVersion != null
        ? { token, expectedVersion }
        : { token };
    return apiClient.put<NotificationEndpointResponse>(
      `/api/v1/notification-endpoints/${encodeURIComponent(installationId)}`,
      body,
      {
        auth: 'required',
        idempotencyKey: createUuidV4(),
      }
    );
  };

  let installationId = canUpdateExisting ? previous.installationId : createUuidV4();
  let res: NotificationEndpointResponse;
  try {
    res = await attemptPut(installationId, canUpdateExisting ? previous.version : undefined);
  } catch (err) {
    if (err instanceof ApiError && err.status === 409) {
      installationId = createUuidV4();
      res = await attemptPut(installationId);
    } else {
      throw err;
    }
  }

  const nextState: StoredEndpointState = {
    userId,
    installationId: res.installationId || installationId,
    version: res.version,
    token,
  };
  await AsyncStorage.setItem(ENDPOINT_STORAGE_KEY, JSON.stringify(nextState));
}

export async function registerPushEndpointForCurrentUser(
  userId: string,
  explicitToken?: string
): Promise<void> {
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') return;
  if (!Device.isDevice) return;
  if (registerInFlight) return registerInFlight;

  registerInFlight = (async () => {
    try {
      configureForegroundNotificationHandler();
      await ensureAndroidNotificationChannel();

      const currentPerm = await Notifications.getPermissionsAsync();
      let finalStatus = currentPerm.status;
      if (finalStatus !== 'granted') {
        const requested = await Notifications.requestPermissionsAsync();
        finalStatus = requested.status;
      }
      if (finalStatus !== 'granted') return;

      await Notifications.registerTaskAsync(BACKGROUND_NOTIFICATION_TASK).catch(() => {});

      let token = explicitToken?.trim();
      if (!token) {
        const pushToken = await Notifications.getDevicePushTokenAsync();
        token = typeof pushToken?.data === 'string' ? pushToken.data.trim() : '';
      }
      if (!token) return;

      await putEndpointWithRetry(userId, token);
    } catch (err) {
      console.warn('[pushNotificationService] Registration skipped/failed:', err);
    } finally {
      registerInFlight = null;
    }
  })();

  return registerInFlight;
}

export async function unregisterPushEndpointOnSignOut(): Promise<void> {
  const existing = await readEndpointState();
  if (!existing) return;
  try {
    await apiClient.delete(`/api/v1/notification-endpoints/${encodeURIComponent(existing.installationId)}`, {
      auth: 'required',
      idempotencyKey: createUuidV4(),
      body: JSON.stringify({ expectedVersion: existing.version }),
    });
  } catch {
    // Best-effort revoke before clearing local session
  } finally {
    await AsyncStorage.removeItem(ENDPOINT_STORAGE_KEY).catch(() => {});
  }
}
