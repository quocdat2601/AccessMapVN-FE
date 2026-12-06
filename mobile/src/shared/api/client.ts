import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { NativeModules, Platform } from 'react-native';

import { supabase } from '@/shared/lib/supabase';

type AuthMode = 'none' | 'optional' | 'required';

const BACKEND_AUTH_STORAGE_KEY = '@accessmap_backend_auth_tokens';

export interface StoredBackendTokens {
  accessToken: string;
  refreshToken?: string;
  sessionId?: string;
  expiresAt?: number;
}

type BackendAuthClearedListener = () => void;
const backendAuthClearedListeners = new Set<BackendAuthClearedListener>();

export function subscribeBackendAuthCleared(listener: BackendAuthClearedListener): () => void {
  backendAuthClearedListeners.add(listener);
  return () => {
    backendAuthClearedListeners.delete(listener);
  };
}

function notifyBackendAuthCleared() {
  backendAuthClearedListeners.forEach((listener) => listener());
}

export function createUuidV4(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export async function setStoredBackendTokens(tokens: StoredBackendTokens | null): Promise<void> {
  if (!tokens) {
    await AsyncStorage.removeItem(BACKEND_AUTH_STORAGE_KEY).catch(() => {});
    return;
  }
  await AsyncStorage.setItem(BACKEND_AUTH_STORAGE_KEY, JSON.stringify(tokens)).catch(() => {});
}

export async function getStoredBackendTokens(): Promise<StoredBackendTokens | null> {
  try {
    const raw = await AsyncStorage.getItem(BACKEND_AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredBackendTokens;
    return parsed?.accessToken ? parsed : null;
  } catch {
    return null;
  }
}

export async function getStoredBackendAccessToken(): Promise<string | null> {
  const parsed = await getStoredBackendTokens();
  if (!parsed?.accessToken) return null;
  if (typeof parsed.expiresAt === 'number' && Date.now() >= parsed.expiresAt - 30_000) {
    return null;
  }
  return parsed.accessToken;
}

export interface RequestOptions extends RequestInit {
  params?: Record<string, string | number | boolean | null | undefined>;
  auth?: AuthMode;
  idempotencyKey?: string;
  timeoutMs?: number;
}

export interface ApiErrorBody {
  code?: string;
  title?: string;
  message?: string;
  correlationId?: string;
  details?: unknown;
}

export class ApiError extends Error {
  readonly code?: string;
  readonly correlationId?: string;
  readonly details?: unknown;

  constructor(
    message: string,
    public readonly status: number,
    public readonly data?: ApiErrorBody | string
  ) {
    super(message);
    this.name = 'ApiError';
    if (data && typeof data === 'object') {
      this.code = data.code;
      this.correlationId = data.correlationId;
      this.details = data.details;
    }
  }
}

export class AuthenticationRequiredError extends ApiError {
  constructor() {
    super('Bạn cần đăng nhập để thực hiện thao tác này.', 401, {
      code: 'AUTHENTICATION_REQUIRED',
      message: 'Authentication is required.',
    });
    this.name = 'AuthenticationRequiredError';
  }
}

/**
 * Automatically detects the host IP of the machine running Expo/Metro.
 * This allows a development build on a physical device to reach local services.
 */
export function getDevHost(): string | null {
  try {
    const rawHost =
      (Constants as any)?.expoGoConfig?.debuggerHost ??
      (Constants as any)?.manifest2?.extra?.expoGo?.debuggerHost ??
      (Constants as any)?.manifest?.debuggerHost ??
      Constants?.expoConfig?.hostUri;

    if (rawHost && typeof rawHost === 'string') {
      const ip = rawHost.split(':')[0];
      if (ip && ip !== 'localhost' && ip !== '127.0.0.1') return ip;
    }

    const expUrl = (Constants as any)?.experienceUrl ?? (Constants as any)?.linkingUri;
    if (expUrl && typeof expUrl === 'string') {
      const match = expUrl.match(/^[a-zA-Z]+:\/\/([^:/]+)/);
      if (match?.[1] && match[1] !== 'localhost' && match[1] !== '127.0.0.1') {
        return match[1];
      }
    }
  } catch {
    // Expo constants are unavailable in Node-based unit tests.
  }

  try {
    const scriptURL = (NativeModules as any)?.SourceCode?.scriptURL;
    if (scriptURL && typeof scriptURL === 'string') {
      const match = scriptURL.match(/^https?:\/\/([^:/]+)/);
      if (match?.[1] && match[1] !== 'localhost' && match[1] !== '127.0.0.1') {
        return match[1];
      }
    }
  } catch {
    // React Native native modules are unavailable in Node-based unit tests.
  }

  return null;
}

export function resolveServiceUrl(port: number, envOverride?: string): string {
  const trimmed = envOverride?.trim();
  if (trimmed) return trimmed.replace(/\/$/, '');

  const devHost = getDevHost();
  if (devHost) return `http://${devHost}:${port}`;

  return Platform?.OS === 'android'
    ? `http://10.0.2.2:${port}`
    : `http://localhost:${port}`;
}

function responseMessage(status: number, data: ApiErrorBody | string): string {
  if (typeof data === 'object' && data) {
    if (data.message) return data.message;
    if (typeof data.code === 'string' && data.code.trim()) return `${data.code} (${status})`;
    if (typeof data.title === 'string' && data.title.trim()) return `${data.title} (${status})`;
  }
  if (typeof data === 'string' && data.trim()) return data;
  return `Request failed with status ${status}`;
}

let refreshInFlight: Promise<string | null> | null = null;

export async function refreshBackendAccessToken(): Promise<string | null> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const stored = await getStoredBackendTokens();
      if (!stored?.refreshToken) return null;

      const baseUrl = resolveServiceUrl(5267, process.env.EXPO_PUBLIC_API_URL);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      let response: Response;
      try {
        response = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'Idempotency-Key': createUuidV4(),
          },
          body: JSON.stringify({ refreshToken: stored.refreshToken }),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }

      if (!response.ok) {
        if (response.status === 401 || response.status === 403 || response.status === 422) {
          await setStoredBackendTokens(null);
          notifyBackendAuthCleared();
        }
        return null;
      }

      const data = (await response.json()) as {
        accessToken?: string;
        refreshToken?: string;
        sessionId?: string;
        expiresIn?: number;
      };
      if (!data?.accessToken) return null;

      await setStoredBackendTokens({
        accessToken: data.accessToken,
        refreshToken: data.refreshToken ?? stored.refreshToken,
        sessionId: data.sessionId ?? stored.sessionId,
        expiresAt:
          typeof data.expiresIn === 'number'
            ? Date.now() + data.expiresIn * 1000
            : stored.expiresAt,
      });
      return data.accessToken;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

async function accessToken(auth: AuthMode): Promise<string | null> {
  if (auth === 'none') return null;

  const stored = await getStoredBackendTokens();
  if (stored?.accessToken) {
    const expiringSoon =
      typeof stored.expiresAt === 'number' && Date.now() >= stored.expiresAt - 30_000;
    if (!expiringSoon) return stored.accessToken;

    const refreshed = await refreshBackendAccessToken();
    if (refreshed) return refreshed;
    if (auth === 'required') throw new AuthenticationRequiredError();
    return null;
  }

  const { data, error } = await supabase.auth.getSession();
  if (error && auth === 'required') throw new AuthenticationRequiredError();

  const token = data.session?.access_token ?? null;
  if (!token && auth === 'required') throw new AuthenticationRequiredError();
  return token;
}

const DEFAULT_TIMEOUT_MS = 12000;
const GET_RETRY_BASE_DELAYS_MS = [400, 1000];
const TRANSIENT_GET_STATUSES = new Set([0, 408, 502, 503, 504]);

function isAbortError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const msg = error.message.toLowerCase();
  return error.name === 'AbortError' || msg.includes('abort') || msg.includes('cancel');
}

function createAbortError(): Error {
  const err = new Error('Request aborted.');
  err.name = 'AbortError';
  return err;
}

function jitteredBackoffMs(baseMs: number): number {
  return Math.round(baseMs * (0.75 + Math.random() * 0.5));
}

function waitWithAbort(ms: number, externalSignal?: AbortSignal | null): Promise<void> {
  if (externalSignal?.aborted) return Promise.reject(createAbortError());
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      externalSignal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError());
    };
    externalSignal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function fetchWithComposedSignal(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  externalSignal?: AbortSignal | null
): Promise<Response> {
  if (externalSignal?.aborted) throw createAbortError();
  const controller = new AbortController();
  let timedOut = false;
  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } catch (error) {
    if (externalSignal?.aborted && !timedOut) {
      throw error instanceof Error ? error : createAbortError();
    }
    if (timedOut || isAbortError(error)) {
      throw new ApiError('Kết nối máy chủ quá thời gian (Timeout).', 408, {
        code: 'TIMEOUT',
        message: 'Request timed out.',
      });
    }
    throw new ApiError(
      error instanceof Error ? error.message : 'Không thể kết nối máy chủ.',
      0,
      { code: 'NETWORK_ERROR', message: 'Không thể kết nối máy chủ.' }
    );
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

async function request<T>(endpoint: string, options: RequestOptions = {}): Promise<T> {
  const {
    params,
    headers,
    auth = 'optional',
    idempotencyKey,
    timeoutMs: customTimeoutMs,
    signal: externalSignal,
    ...rest
  } = options;
  const baseUrl = resolveServiceUrl(5267, process.env.EXPO_PUBLIC_API_URL);
  let url = `${baseUrl}${endpoint}`;

  if (params) {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null) query.append(key, String(value));
    });
    const queryString = query.toString();
    if (queryString) url += `${url.includes('?') ? '&' : '?'}${queryString}`;
  }

  const token = await accessToken(auth);
  const requestHeaders = new Headers(headers);
  requestHeaders.set('Accept', 'application/json');
  if (rest.body != null && !requestHeaders.has('Content-Type')) {
    requestHeaders.set('Content-Type', 'application/json');
  }
  if (token) requestHeaders.set('Authorization', `Bearer ${token}`);
  if (idempotencyKey) requestHeaders.set('Idempotency-Key', idempotencyKey);

  const timeoutMs = customTimeoutMs ?? DEFAULT_TIMEOUT_MS;
  const isSafeGet = (rest.method ?? 'GET').toUpperCase() === 'GET';
  const maxAttempts = isSafeGet ? GET_RETRY_BASE_DELAYS_MS.length + 1 : 1;

  let response!: Response;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      response = await fetchWithComposedSignal(
        url,
        { ...rest, headers: requestHeaders },
        timeoutMs,
        externalSignal
      );
    } catch (error) {
      const canRetry =
        isSafeGet &&
        attempt < maxAttempts - 1 &&
        !externalSignal?.aborted &&
        error instanceof ApiError &&
        TRANSIENT_GET_STATUSES.has(error.status);
      if (!canRetry) throw error;
      await waitWithAbort(jitteredBackoffMs(GET_RETRY_BASE_DELAYS_MS[attempt]), externalSignal);
      continue;
    }

    if (
      isSafeGet &&
      attempt < maxAttempts - 1 &&
      !externalSignal?.aborted &&
      TRANSIENT_GET_STATUSES.has(response.status)
    ) {
      await waitWithAbort(jitteredBackoffMs(GET_RETRY_BASE_DELAYS_MS[attempt]), externalSignal);
      continue;
    }
    break;
  }

  if (
    response.status === 401 &&
    auth !== 'none' &&
    !endpoint.startsWith('/api/v1/auth/')
  ) {
    const stored = await getStoredBackendTokens();
    if (stored?.refreshToken) {
      const refreshedToken = await refreshBackendAccessToken();
      if (refreshedToken) {
        const retryHeaders = new Headers(requestHeaders);
        retryHeaders.set('Authorization', `Bearer ${refreshedToken}`);
        response = await fetchWithComposedSignal(
          url,
          { ...rest, headers: retryHeaders },
          timeoutMs,
          externalSignal
        );
      }
    }
  }

  const rawText = await response.text();

  if (!response.ok) {
    let errorData: ApiErrorBody | string = rawText;
    if (rawText) {
      try {
        errorData = JSON.parse(rawText) as ApiErrorBody;
      } catch {
        errorData = rawText;
      }
    }
    throw new ApiError(responseMessage(response.status, errorData), response.status, errorData);
  }

  if (response.status === 204 || !rawText) return {} as T;
  try {
    return JSON.parse(rawText) as T;
  } catch {
    return rawText as unknown as T;
  }
}

const IDEMPOTENCY_PREFIX = 'accessmap:idempotency:';
const idempotencyLookups = new Map<string, Promise<PendingIdempotency>>();

interface PendingIdempotency {
  key: string;
  fingerprint: string;
}

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === 'object') {
    return Object.keys(value as Record<string, unknown>)
      .sort()
      .reduce<Record<string, unknown>>((result, key) => {
        result[key] = stableValue((value as Record<string, unknown>)[key]);
        return result;
      }, {});
  }
  return value;
}

function fingerprint(value: unknown): string {
  const input = JSON.stringify(stableValue(value));
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

function createIdempotencyKey(): string {
  return createUuidV4();
}

async function pendingIdempotency(operationId: string, body: unknown): Promise<PendingIdempotency> {
  const storageKey = `${IDEMPOTENCY_PREFIX}${operationId}`;
  const bodyFingerprint = fingerprint(body);
  const saved = await AsyncStorage.getItem(storageKey);

  if (saved) {
    try {
      const pending = JSON.parse(saved) as PendingIdempotency;
      if (pending.fingerprint === bodyFingerprint && pending.key) return pending;
    } catch {
      // Replace corrupt local state with a new operation key.
    }
  }

  const pending = { key: createIdempotencyKey(), fingerprint: bodyFingerprint };
  await AsyncStorage.setItem(storageKey, JSON.stringify(pending));
  return pending;
}

function isFinalResponse(error: unknown): boolean {
  return error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 429;
}

/**
 * Reuses one Idempotency-Key for the same logical write and payload. The key is
 * retained after network/5xx/429 failures and cleared only after a final response.
 */
async function postIdempotent<T>(
  endpoint: string,
  body: unknown,
  operationId: string,
  options: RequestOptions = {}
): Promise<T> {
  const storageKey = `${IDEMPOTENCY_PREFIX}${operationId}`;
  let lookup = idempotencyLookups.get(operationId);
  if (!lookup) {
    lookup = pendingIdempotency(operationId, body);
    idempotencyLookups.set(operationId, lookup);
  }
  const pending = await lookup;

  try {
    const result = await request<T>(endpoint, {
      ...options,
      method: 'POST',
      body: JSON.stringify(body),
      idempotencyKey: pending.key,
    });
    await AsyncStorage.removeItem(storageKey);
    return result;
  } catch (error) {
    if (isFinalResponse(error)) await AsyncStorage.removeItem(storageKey);
    throw error;
  } finally {
    idempotencyLookups.delete(operationId);
  }
}

/** Multipart helper for the WF-01 AI service; it intentionally does not attach app auth. */
export async function postMultipart<T = unknown>(
  url: string,
  formData: FormData,
  timeoutMs = 15_000,
  retries = 1
): Promise<T> {
  const attempt = async (): Promise<T> => {
    // Use standard fetch first (native OkHttp streaming on Android, handles FormData reliably)
    if (typeof fetch === 'function') {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
          },
          body: formData,
          signal: controller.signal,
        });
        clearTimeout(timeoutId);
        if (response.ok) {
          try {
            return (await response.json()) as T;
          } catch {
            return (await response.text()) as unknown as T;
          }
        }
        const errText = await response.text().catch(() => '');
        throw new Error(`Server responded with status ${response.status}: ${errText}`);
      } catch (fetchErr: any) {
        clearTimeout(timeoutId);
        if (controller.signal.aborted) {
          throw new Error(`Request timed out after ${timeoutMs}ms`);
        }
        // If server returned a 4xx/5xx HTTP error, do not retry with XHR
        if (fetchErr.message?.startsWith('Server responded with status')) {
          throw fetchErr;
        }
      }
    }

    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', url);
      xhr.timeout = timeoutMs;
      xhr.setRequestHeader('Accept', 'application/json');
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            resolve(JSON.parse(xhr.responseText));
          } catch {
            resolve(xhr.responseText as T);
          }
        } else {
          reject(new Error(`Server responded with status ${xhr.status}: ${xhr.responseText}`));
        }
      };
      xhr.onerror = () => reject(new Error(`Network request failed to ${url} (status: ${xhr.status || 'aborted/offline'})`));
      xhr.ontimeout = () => reject(new Error(`Request timed out after ${timeoutMs}ms`));
      xhr.send(formData as any);
    });
  };

  try {
    return await attempt();
  } catch (err: any) {
    if (retries > 0 && !err?.message?.startsWith('Server responded with status')) {
      await new Promise((r) => setTimeout(r, 400));
      return postMultipart(url, formData, timeoutMs, retries - 1);
    }
    throw err;
  }
}

export const apiClient = {
  get: <T>(endpoint: string, options?: RequestOptions) =>
    request<T>(endpoint, { ...options, method: 'GET' }),
  post: <T>(endpoint: string, body?: unknown, options?: RequestOptions) =>
    request<T>(endpoint, {
      ...options,
      method: 'POST',
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  postIdempotent,
  put: <T>(endpoint: string, body?: unknown, options?: RequestOptions) =>
    request<T>(endpoint, {
      ...options,
      method: 'PUT',
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  patch: <T>(endpoint: string, body?: unknown, options?: RequestOptions) =>
    request<T>(endpoint, {
      ...options,
      method: 'PATCH',
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  delete: <T>(endpoint: string, options?: RequestOptions) =>
    request<T>(endpoint, { ...options, method: 'DELETE' }),
};
