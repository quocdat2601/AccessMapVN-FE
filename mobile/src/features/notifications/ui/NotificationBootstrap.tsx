import type * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { useAuth } from '@/features/auth';
import { withReputationOwner } from '@/features/auth/model/reputation';
import { isWf04Notification, mapBackendNotification } from '../model/notificationMapper';
import {
  configureForegroundNotificationHandler,
  extractNotificationDataPayload,
  getNotificationsModule,
  handleForegroundNotification,
  markNotificationRead,
  loadNotificationInbox,
  setWf04NotificationOwner,
  registerPushEndpointForCurrentUser,
  syncNotificationsFromBackend,
} from '../model/pushNotificationService';

const INBOX_POLL_INTERVAL_MS = 10_000;

export function NotificationBootstrap() {
  const { user, isGuest } = useAuth();
  const router = useRouter();
  const userId = !isGuest ? user?.id : undefined;
  const handledResponseIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    configureForegroundNotificationHandler();
  }, []);

  useEffect(() => {
    if (isGuest || !user?.id) return;
    const NotificationsMod = getNotificationsModule();
    if (!NotificationsMod) return;
    void registerPushEndpointForCurrentUser(user.id);

    const tokenSub = NotificationsMod.addPushTokenListener((pushToken) => {
      const nextToken = typeof pushToken?.data === 'string' ? pushToken.data.trim() : '';
      if (nextToken && user?.id) {
        void registerPushEndpointForCurrentUser(user.id, nextToken);
      }
    });

    return () => {
      tokenSub.remove();
    };
  }, [isGuest, user?.id]);

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    void withReputationOwner(userId, controller.signal, () => Promise.resolve()).then(() => {
      if (!controller.signal.aborted) {
        setWf04NotificationOwner(userId);
        void syncNotificationsFromBackend(userId, { announceNew: false });
      }
    }).catch(() => {
      if (!controller.signal.aborted) {
        void syncNotificationsFromBackend(userId, { announceNew: false });
      }
    });

    const intervalId = setInterval(() => {
      if (AppState.currentState === 'active') {
        void syncNotificationsFromBackend(userId, { announceNew: true });
      }
    }, INBOX_POLL_INTERVAL_MS);

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void syncNotificationsFromBackend(userId, { announceNew: true });
      }
    });

    return () => {
      clearInterval(intervalId);
      appStateSub.remove();
      controller.abort();
      setWf04NotificationOwner(null);
    };
  }, [userId]);

  useEffect(() => {
    const NotificationsMod = getNotificationsModule();
    if (!NotificationsMod) return;

    const controller = new AbortController();
    const navigateFromResponse = async (response: Notifications.NotificationResponse | null) => {
      if (!response) return;
      const identifier = response.notification.request.identifier;
      if (handledResponseIdsRef.current.has(identifier)) return;

      const rawData = extractNotificationDataPayload(response.notification.request.content.data);
      const mapped = mapBackendNotification(rawData);
      if (!mapped) return;
      if (isWf04Notification(mapped)) {
        if (!userId || rawData._wf04Owner !== userId) return;
        const inbox = await loadNotificationInbox();
        if (!inbox.some((entry) => entry.id === mapped.id)) return;
      }
      if (controller.signal.aborted) return;
      handledResponseIdsRef.current.add(identifier);
      void markNotificationRead(mapped.id);
      router.push(mapped.targetRoute as never);
    };

    const receivedSub = NotificationsMod.addNotificationReceivedListener((notification) => {
      void handleForegroundNotification(notification);
    });

    const responseSub = NotificationsMod.addNotificationResponseReceivedListener((response) => {
      void navigateFromResponse(response);
    });

    void NotificationsMod.getLastNotificationResponseAsync()
      .then((lastResponse) => {
        void navigateFromResponse(lastResponse);
      })
      .catch(() => {});

    return () => {
      controller.abort();
      receivedSub.remove();
      responseSub.remove();
    };
  }, [router, userId]);

  return null;
}
