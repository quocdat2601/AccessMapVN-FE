import { AppState, type AppStateStatus } from 'react-native';

import {
  getStoredBackendAccessToken,
  refreshBackendAccessToken,
  resolveServiceUrl,
} from '@/shared/api/client';
import { emitLiveSync, syncNotificationsFromBackend } from './pushNotificationService';

const RECONNECT_DELAYS_MS = [2_000, 5_000, 10_000, 20_000];
const PING_INTERVAL_MS = 25_000;

interface LiveSocketMessage {
  type?: string;
  outboxId?: string;
  eventType?: string;
  sourceId?: string | null;
  locationId?: string;
  reason?: string;
  reportId?: string;
  status?: string;
}

function buildLiveSocketUrl(accessToken?: string | null): string {
  const httpBase = resolveServiceUrl(5267, process.env.EXPO_PUBLIC_API_URL);
  const wsBase = httpBase.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
  const query = accessToken ? `?access_token=${encodeURIComponent(accessToken)}` : '';
  return `${wsBase}/api/v1/live/ws${query}`;
}

export function startLiveSocket(userId?: string): () => void {
  if (typeof WebSocket === 'undefined') {
    return () => {};
  }

  let stopped = false;
  let socket: WebSocket | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let pingTimer: ReturnType<typeof setInterval> | null = null;
  let retryIndex = 0;

  const clearTimers = () => {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (pingTimer) {
      clearInterval(pingTimer);
      pingTimer = null;
    }
  };

  const closeSocket = () => {
    clearTimers();
    if (socket) {
      const current = socket;
      socket = null;
      current.onopen = null;
      current.onmessage = null;
      current.onerror = null;
      current.onclose = null;
      try {
        current.close();
      } catch {
        // ignore close errors
      }
    }
  };

  const scheduleReconnect = (tryRefreshToken: boolean) => {
    if (stopped || AppState.currentState !== 'active') return;
    if (reconnectTimer) return;
    const delay = RECONNECT_DELAYS_MS[Math.min(retryIndex, RECONNECT_DELAYS_MS.length - 1)];
    retryIndex += 1;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      void connect(tryRefreshToken);
    }, delay);
  };

  const handleMessage = (raw: string) => {
    let msg: LiveSocketMessage;
    try {
      msg = JSON.parse(raw) as LiveSocketMessage;
    } catch {
      return;
    }

    if (msg.type === 'connected') {
      emitLiveSync({ scope: 'map', eventType: 'SocketConnected' });
      return;
    }

    if (msg.type === 'notification') {
      if (userId) {
        void syncNotificationsFromBackend(userId, { announceNew: true });
      }
      return;
    }

    if (msg.type === 'location_updated') {
      emitLiveSync({
        scope: 'location',
        sourceId: msg.locationId || undefined,
        eventType: msg.reason || 'LocationUpdated',
      });
      return;
    }

    if (msg.type === 'report_updated') {
      emitLiveSync({
        scope: 'report',
        sourceId: msg.reportId || undefined,
        eventType: msg.status || 'ReportUpdated',
      });
      if (userId) {
        void syncNotificationsFromBackend(userId, { announceNew: true });
      }
    }
  };

  const connect = async (tryRefreshToken = false) => {
    if (stopped || AppState.currentState !== 'active') return;
    closeSocket();

    let token: string | null = null;
    if (userId) {
      token = tryRefreshToken
        ? (await refreshBackendAccessToken()) ?? (await getStoredBackendAccessToken())
        : await getStoredBackendAccessToken();
    }

    if (stopped || AppState.currentState !== 'active') return;

    const url = buildLiveSocketUrl(token);
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      scheduleReconnect(false);
      return;
    }

    socket = ws;

    ws.onopen = () => {
      if (stopped || socket !== ws) return;
      retryIndex = 0;
      pingTimer = setInterval(() => {
        if (socket === ws && ws.readyState === WebSocket.OPEN) {
          try {
            ws.send(JSON.stringify({ type: 'ping' }));
          } catch {
            // ignore send failure; onclose will handle reconnect
          }
        }
      }, PING_INTERVAL_MS);
    };

    ws.onmessage = (event) => {
      if (stopped || socket !== ws) return;
      if (typeof event.data === 'string') {
        handleMessage(event.data);
      }
    };

    ws.onerror = () => {
      // onclose will trigger reconnect
    };

    ws.onclose = (event) => {
      if (socket === ws) {
        clearTimers();
        socket = null;
      }
      if (!stopped && AppState.currentState === 'active') {
        const shouldRefresh = Boolean(userId) && event.code !== 1000;
        scheduleReconnect(shouldRefresh);
      }
    };
  };

  const appStateSub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
    if (stopped) return;
    if (nextState === 'active') {
      retryIndex = 0;
      void connect(false);
    } else {
      closeSocket();
    }
  });

  if (AppState.currentState === 'active') {
    void connect(false);
  }

  return () => {
    stopped = true;
    appStateSub.remove();
    closeSocket();
  };
}
