import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { requireOptionalNativeModule } from 'expo-modules-core';
import type * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';

const isExpoGo =
  Constants.appOwnership === 'expo' ||
  (Constants.executionEnvironment as string) === 'storeClient';

type NotificationsModule = typeof import('expo-notifications');

function hasPushTokenNativeModule(): boolean {
  if (isExpoGo || Platform.OS === 'web') return false;
  try {
    return requireOptionalNativeModule('ExpoPushTokenManager') != null;
  } catch {
    return false;
  }
}

export function getNotificationsModule(): NotificationsModule | null {
  if (!hasPushTokenNativeModule()) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-notifications') as NotificationsModule;
  } catch {
    return null;
  }
}

import { ApiError, apiClient, createUuidV4 } from '@/shared/api/client';
import { getOwnerReputation, refreshReputationAfterOutcome } from '@/features/auth/model/reputation';
import { isWf04Notification, mapBackendNotification, type MappedNotification } from './notificationMapper';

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

interface BackendNotificationInboxItem {
  id: string;
  eventType: string;
  submissionId?: string | null;
  relatedCaseId?: string | null;
  payload?: Record<string, unknown> | null;
  createdAt: string;
}

const SKIPPED_SUBMISSION_STATUSES = new Set(['Submitted', 'AIProcessing', 'Cancelled']);

type InboxListener = (items: MappedNotification[]) => void;
const inboxListeners = new Set<InboxListener>();
export type LiveSyncScope = 'location' | 'report' | 'map' | 'all';
export interface LiveSyncEvent {
  scope: LiveSyncScope;
  sourceId?: string;
  eventType: string;
}
type LiveSyncListener = (event: LiveSyncEvent) => void;
const liveSyncListeners = new Set<LiveSyncListener>();

export function subscribeLiveSync(listener: LiveSyncListener): () => void {
  liveSyncListeners.add(listener);
  return () => {
    liveSyncListeners.delete(listener);
  };
}

export function emitLiveSync(event: LiveSyncEvent) {
  liveSyncListeners.forEach((listener) => listener(event));
}
let handlerConfigured = false;
let wf04InboxOwner: string | null = null;
let inboxRevision = 0;
let lastInbox: MappedNotification[] = [];
let inboxWrite = Promise.resolve();

function publishInbox(items: MappedNotification[]) {
  lastInbox = items;
  inboxListeners.forEach((listener) => listener(items));
}

export function setWf04NotificationOwner(userId: string | null) {
  if (wf04InboxOwner === userId) return;
  wf04InboxOwner = userId;
  const revision = ++inboxRevision;
  publishInbox(lastInbox.filter((item) => !isWf04Notification(item)));
  void readInbox(revision).then((items) => {
    if (revision === inboxRevision) publishInbox(items);
  });
}
let registerInFlight: Promise<void> | null = null;
let inboxSyncInFlight: Promise<void> | null = null;

export function configureForegroundNotificationHandler() {
  if (handlerConfigured) return;
  const NotificationsMod = getNotificationsModule();
  if (!NotificationsMod) return;
  handlerConfigured = true;
  NotificationsMod.setNotificationHandler({
    handleNotification: async (notification) => {
      const rawData = (notification.request.content.data ?? {}) as Record<string, unknown>;
      const isLocalBanner = rawData._local === '1' || rawData._local === true;
      const canShow = !isWf04Notification(rawData) ||
        (isLocalBanner && wf04InboxOwner !== null && rawData._wf04Owner === wf04InboxOwner);
      return {
        shouldShowBanner: canShow && (isLocalBanner || Boolean(notification.request.content.title)),
        shouldShowList: canShow && (isLocalBanner || Boolean(notification.request.content.title)),
        shouldPlaySound: canShow && isLocalBanner,
        shouldSetBadge: canShow,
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

function privateInboxKey(userId: string) {
  return INBOX_STORAGE_KEY + ':wf04:' + userId;
}

async function readInboxAt(key: string): Promise<MappedNotification[]> {
  try {
    const raw = await AsyncStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) ? parsed as MappedNotification[] : [];
  } catch {
    return [];
  }
}

async function readInbox(revision = inboxRevision): Promise<MappedNotification[]> {
  const owner = wf04InboxOwner;
  const [general, privateItems] = await Promise.all([
    readInboxAt(INBOX_STORAGE_KEY),
    owner ? readInboxAt(privateInboxKey(owner)) : Promise.resolve([]),
  ]);
  const publicItems = general.filter((item) => !isWf04Notification(item));
  if (revision !== inboxRevision) return publicItems;
  return [...publicItems, ...privateItems].sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)).slice(0, MAX_INBOX_ITEMS);
}

async function updateInboxAt(key: string, update: (items: MappedNotification[]) => MappedNotification[]) {
  const action = inboxWrite.then(async () => {
    const previous = await readInboxAt(key);
    const items = update(key === INBOX_STORAGE_KEY ? previous.filter((item) => !isWf04Notification(item)) : previous);
    await AsyncStorage.setItem(key, JSON.stringify(items.slice(0, MAX_INBOX_ITEMS)));
  });
  inboxWrite = action.catch(() => {});
  await inboxWrite;
  const revision = inboxRevision;
  const items = await readInbox(revision);
  if (revision === inboxRevision) publishInbox(items);
}

export async function loadNotificationInbox(): Promise<MappedNotification[]> {
  return readInbox();
}

export function subscribeNotificationInbox(listener: InboxListener): () => void {
  inboxListeners.add(listener);
  const revision = inboxRevision;
  void readInbox(revision).then((items) => {
    if (revision === inboxRevision && inboxListeners.has(listener)) listener(items);
  });
  return () => { inboxListeners.delete(listener); };
}

export async function appendNotificationToInbox(mapped: MappedNotification, verifiedOwner?: string): Promise<boolean> {
  const isPrivate = isWf04Notification(mapped);
  if (isPrivate && !verifiedOwner) return false;
  const key = isPrivate && verifiedOwner ? privateInboxKey(verifiedOwner) : INBOX_STORAGE_KEY;
  let inserted = false;
  await updateInboxAt(key, (items) => {
    if (items.some((item) => item.outboxId === mapped.outboxId)) return items;
    inserted = true;
    return [mapped, ...items];
  });
  return inserted;
}

function markInboxRead(matches: (item: MappedNotification) => boolean) {
  const owner = wf04InboxOwner;
  const update = (items: MappedNotification[]) => items.map((item) => matches(item) ? { ...item, read: true } : item);
  return Promise.all([
    updateInboxAt(INBOX_STORAGE_KEY, update),
    ...(owner ? [updateInboxAt(privateInboxKey(owner), update)] : []),
  ]);
}

export async function markNotificationRead(id: string) {
  await markInboxRead((item) => item.id === id);
}

export async function markAllNotificationsRead() {
  await markInboxRead(() => true);
}

export async function ensureAndroidNotificationChannel() {
  if (Platform.OS !== 'android') return;
  const NotificationsMod = getNotificationsModule();
  if (!NotificationsMod) return;
  await NotificationsMod.setNotificationChannelAsync(ANDROID_CHANNEL_ID, {
    name: 'Cập nhật báo cáo & đóng góp',
    description: 'Thông báo kết quả kiểm duyệt hồ sơ đóng góp, báo cáo sai lệch và xử lý mâu thuẫn.',
    importance: NotificationsMod.AndroidImportance.HIGH,
    vibrationPattern: [0, 220, 120, 220],
    lightColor: '#006874',
  }).catch(() => {});
}

const OS_BANNER_PRIORITY: Record<MappedNotification['category'], number> = {
  report: 1,
  submission: 1,
  dispute: 1,
  comment: 2,
  reward: 3,
  system: 4,
};

function emitLiveSyncForMapped(mapped: MappedNotification): void {
  if (mapped.category === 'report') {
    emitLiveSync({
      scope: 'report',
      sourceId: mapped.sourceId || undefined,
      eventType: mapped.eventType,
    });
  } else if (
    mapped.category === 'dispute' ||
    mapped.category === 'submission' ||
    mapped.category === 'comment'
  ) {
    emitLiveSync({
      scope: 'location',
      sourceId: mapped.sourceId || undefined,
      eventType: mapped.eventType,
    });
    emitLiveSync({
      scope: 'map',
      sourceId: mapped.sourceId || undefined,
      eventType: mapped.eventType,
    });
  }
}

async function scheduleOsNotificationBanner(
  title: string,
  body: string,
  rawData: Record<string, unknown>,
  owner?: string
): Promise<void> {
  await ensureAndroidNotificationChannel();
  const NotificationsMod = getNotificationsModule();
  if (!NotificationsMod) return;
  await NotificationsMod.scheduleNotificationAsync({
    content: {
      title,
      subtitle: 'AccessMap VN',
      body,
      color: '#0C756E',
      sound: true,
      data: {
        ...rawData,
        _local: '1',
        ...(owner ? { _wf04Owner: owner } : {}),
      },
      ...(Platform.OS === 'android' ? { channelId: ANDROID_CHANNEL_ID } : {}),
    },
    trigger: null,
  }).catch(() => {});
}

async function scheduleConsolidatedOsNotification(
  entries: Array<{ mapped: MappedNotification; rawData: Record<string, unknown> }>,
  owner?: string
): Promise<void> {
  if (entries.length === 0) return;

  let primary = entries[entries.length - 1];
  let bestRank = OS_BANNER_PRIORITY[primary.mapped.category] ?? 99;
  for (let i = entries.length - 2; i >= 0; i -= 1) {
    const candidate = entries[i];
    const rank = OS_BANNER_PRIORITY[candidate.mapped.category] ?? 99;
    if (rank < bestRank) {
      bestRank = rank;
      primary = candidate;
    }
  }

  let body = primary.mapped.body;
  if (entries.length > 1) {
    const companions = entries.filter((entry) => entry !== primary);
    const companionTitles = companions.slice(-2).reverse().map((entry) => entry.mapped.title);
    const extraCount = companions.length - companionTitles.length;
    const secondarySummary =
      extraCount > 0
        ? `${companionTitles.join(', ')} (+${extraCount} cập nhật khác)`
        : companionTitles.join(', ');
    body = `${primary.mapped.body}\n• ${secondarySummary}`;
  }

  await scheduleOsNotificationBanner(primary.mapped.title, body, primary.rawData, owner);
}

async function presentMappedNotification(
  rawData: Record<string, unknown>,
  options?: { verifiedAuthenticatedOwner?: string; suppressBanner?: boolean }
): Promise<MappedNotification | null> {
  if (rawData._local === '1' || rawData._local === true) return null;
  const mapped = mapBackendNotification(rawData);
  if (!mapped) return null;

  const isFromAuthenticatedInbox = Boolean(options?.verifiedAuthenticatedOwner);
  const suppressBanner = Boolean(options?.suppressBanner);

  if (!isFromAuthenticatedInbox) {
    emitLiveSyncForMapped(mapped);
  }

  let owner: string | undefined;
  if (isWf04Notification(mapped)) {
    if (options?.verifiedAuthenticatedOwner) {
      owner = options.verifiedAuthenticatedOwner;
      if (!suppressBanner && wf04InboxOwner === owner) {
        refreshReputationAfterOutcome();
      }
    } else {
      const revision = inboxRevision;
      owner = wf04InboxOwner ?? (await readEndpointState())?.userId;
      if (!owner) return null;
      // The push contract carries a source ID but no recipient ID.
      // A matching current owner ledger entry is required before storing or displaying a private push.
      if (mapped.sourceType !== 'UserScoreHistory' && mapped.sourceType !== 'ContributionEvent') {
        if (wf04InboxOwner === owner && mapped.eventType === 'ClaimAssessmentRevised') refreshReputationAfterOutcome();
        return null;
      }
      try {
        const reputation = await getOwnerReputation(owner, new AbortController().signal);
        if (revision !== inboxRevision) return null;
        if (wf04InboxOwner === owner) refreshReputationAfterOutcome();
        const belongsToOwner = reputation.history.some((entry) => mapped.sourceType === 'UserScoreHistory'
          ? entry.id === mapped.sourceId : entry.eventId === mapped.sourceId);
        if (!belongsToOwner) return null;
      } catch {
        return null;
      }
    }
  }

  const inserted = await appendNotificationToInbox(mapped, owner);
  if (!inserted || (owner && wf04InboxOwner !== owner)) return null;

  if (isFromAuthenticatedInbox && !suppressBanner) {
    emitLiveSyncForMapped(mapped);
  }

  if (!suppressBanner) {
    await scheduleOsNotificationBanner(mapped.title, mapped.body, rawData, owner);
  }

  return mapped;
}

export async function syncNotificationsFromBackend(
  userId: string,
  options?: { announceNew?: boolean }
): Promise<void> {
  if (!userId) return;
  if (inboxSyncInFlight) return inboxSyncInFlight;

  const announceNew = options?.announceNew ?? false;

  inboxSyncInFlight = (async () => {
    try {
      const response = await apiClient.get<{ items?: BackendNotificationInboxItem[] }>(
        '/api/v1/notifications?limit=30',
        { auth: 'required' }
      );
      const rawItems = Array.isArray(response?.items) ? response.items : [];
      if (rawItems.length === 0) return;

      const filtered = rawItems.filter((item) => {
        if (item.eventType === 'SubmissionStatusChanged') {
          const status = typeof item.payload?.status === 'string' ? item.payload.status.trim() : '';
          if (SKIPPED_SUBMISSION_STATUSES.has(status)) return false;
        }
        return true;
      });

      // Process oldest-to-newest so newest entries sit at the top of the inbox.
      const chronological = [...filtered].reverse();
      const newlyInserted: Array<{ mapped: MappedNotification; rawData: Record<string, unknown> }> = [];

      for (const item of chronological) {
        const payloadObj =
          item.payload && typeof item.payload === 'object' ? item.payload : {};
        const rawData: Record<string, unknown> = {
          ...payloadObj,
          outboxId: item.id,
          eventType: item.eventType,
          createdAt: item.createdAt,
        };
        const mapped = await presentMappedNotification(rawData, {
          verifiedAuthenticatedOwner: userId,
          suppressBanner: true,
        });
        if (mapped) {
          newlyInserted.push({ mapped, rawData });
        }
      }

      if (announceNew && newlyInserted.length > 0) {
        for (const entry of newlyInserted) {
          emitLiveSyncForMapped(entry.mapped);
        }
        if (wf04InboxOwner === userId && newlyInserted.some((entry) => isWf04Notification(entry.mapped))) {
          refreshReputationAfterOutcome();
        }
        await scheduleConsolidatedOsNotification(newlyInserted, userId);
      }
    } catch {
      // Silent best-effort sync; network hiccups will retry on next interval / foreground resume.
    } finally {
      inboxSyncInFlight = null;
    }
  })();

  return inboxSyncInFlight;
}

if (hasPushTokenNativeModule() && !TaskManager.isTaskDefined(BACKGROUND_NOTIFICATION_TASK)) {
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
      const NotificationsMod = getNotificationsModule();
      if (!NotificationsMod) return;
      configureForegroundNotificationHandler();
      await ensureAndroidNotificationChannel();

      const currentPerm = await NotificationsMod.getPermissionsAsync();
      let finalStatus = currentPerm.status;
      if (finalStatus !== 'granted') {
        const requested = await NotificationsMod.requestPermissionsAsync();
        finalStatus = requested.status;
      }
      if (finalStatus !== 'granted') return;

      await NotificationsMod.registerTaskAsync(BACKGROUND_NOTIFICATION_TASK).catch(() => {});

      let token = explicitToken?.trim();
      if (!token) {
        const pushToken = await NotificationsMod.getDevicePushTokenAsync();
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
