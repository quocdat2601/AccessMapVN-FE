import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';

import { useAuth } from '@/features/auth';
import { mapBackendNotification } from '../model/notificationMapper';
import {
  configureForegroundNotificationHandler,
  extractNotificationDataPayload,
  handleForegroundNotification,
  markNotificationRead,
  registerPushEndpointForCurrentUser,
} from '../model/pushNotificationService';

export function NotificationBootstrap() {
  const { user, isGuest } = useAuth();
  const router = useRouter();
  const handledResponseIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    configureForegroundNotificationHandler();
  }, []);

  useEffect(() => {
    if (isGuest || !user?.id) return;
    void registerPushEndpointForCurrentUser(user.id);

    const tokenSub = Notifications.addPushTokenListener((pushToken) => {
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
    const navigateFromResponse = (response: Notifications.NotificationResponse | null) => {
      if (!response) return;
      const identifier = response.notification.request.identifier;
      if (handledResponseIdsRef.current.has(identifier)) return;
      handledResponseIdsRef.current.add(identifier);

      const rawData = extractNotificationDataPayload(response.notification.request.content.data);
      const mapped = mapBackendNotification(rawData);
      if (!mapped) return;

      void markNotificationRead(mapped.id);
      router.push(mapped.targetRoute as never);
    };

    const receivedSub = Notifications.addNotificationReceivedListener((notification) => {
      void handleForegroundNotification(notification);
    });

    const responseSub = Notifications.addNotificationResponseReceivedListener((response) => {
      navigateFromResponse(response);
    });

    void Notifications.getLastNotificationResponseAsync()
      .then((lastResponse) => {
        navigateFromResponse(lastResponse);
      })
      .catch(() => {});

    return () => {
      receivedSub.remove();
      responseSub.remove();
    };
  }, [router]);

  return null;
}
