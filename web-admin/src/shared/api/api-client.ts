"use client";

import { getApiBaseUrl } from "@/shared/config/runtime";
import { createBrowserSupabaseClient } from "@/shared/lib/supabase/client";

export interface ApiProblemDetails {
  code?: string;
  message?: string;
  correlationId?: string;
  details?: unknown;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly correlationId?: string;
  readonly details?: unknown;

  constructor(status: number, problem: ApiProblemDetails = {}) {
    super(problem.message || `Yêu cầu thất bại (${status}).`);
    this.name = "ApiError";
    this.status = status;
    this.code = problem.code;
    this.correlationId = problem.correlationId;
    this.details = problem.details;
  }

  get isConcurrencyConflict() {
    return (
      this.status === 409 ||
      this.status === 412 ||
      this.code === "CONCURRENCY_CONFLICT" ||
      this.code === "STALE_VERSION"
    );
  }
}

export interface ApiResponse<T> {
  data: T;
  etag?: string;
}

interface ApiRequestOptions extends Omit<RequestInit, "body" | "headers"> {
  body?: unknown;
  etag?: string;
  idempotencyKey?: string;
  headers?: HeadersInit;
  noCache?: boolean;
  skipCacheInvalidation?: boolean;
}

const GET_CACHE_TTL_MS = 20_000;
const getResponseCache = new Map<string, { value: ApiResponse<unknown>; expiresAt: number }>();
const inFlightGetRequests = new Map<string, Promise<ApiResponse<unknown>>>();

export function invalidateApiCache(pathPrefix?: string) {
  if (!pathPrefix) {
    getResponseCache.clear();
    return;
  }
  const normalized = normalizePath(pathPrefix);
  for (const key of Array.from(getResponseCache.keys())) {
    if (key.includes(normalized)) {
      getResponseCache.delete(key);
    }
  }
}

function isCacheableGetPath(normalizedPath: string): boolean {
  if (normalizedPath.includes("/auth/") || normalizedPath.includes("/csrf")) return false;
  if (/\/media\/[^/]+\/url$/.test(normalizedPath)) return false;
  if (normalizedPath.includes("/ai-models/health")) return false;
  return true;
}

const PORTAL_AUTH_STORAGE_KEY = "accessmap_admin_portal_auth";

export interface StoredPortalAuth {
  accessToken: string;
  csrfToken?: string;
  sessionId?: string;
}

export function getStoredPortalAuth(): StoredPortalAuth | null {
  if (typeof window === "undefined") return null;
  try {
    const raw =
      window.localStorage.getItem(PORTAL_AUTH_STORAGE_KEY) ??
      window.sessionStorage.getItem(PORTAL_AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredPortalAuth;
    if (parsed?.accessToken) {
      window.localStorage.setItem(PORTAL_AUTH_STORAGE_KEY, raw);
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function setStoredPortalAuth(auth: StoredPortalAuth | null) {
  if (typeof window === "undefined") return;
  try {
    if (!auth) {
      window.localStorage.removeItem(PORTAL_AUTH_STORAGE_KEY);
      window.sessionStorage.removeItem(PORTAL_AUTH_STORAGE_KEY);
      getResponseCache.clear();
      return;
    }
    const serialized = JSON.stringify(auth);
    window.localStorage.setItem(PORTAL_AUTH_STORAGE_KEY, serialized);
    window.sessionStorage.setItem(PORTAL_AUTH_STORAGE_KEY, serialized);
  } catch {
    // Ignore storage restrictions
  }
}

function normalizePath(path: string) {
  return path.startsWith("/") ? path : `/${path}`;
}

async function parsePayload(response: Response): Promise<unknown> {
  if (response.status === 204) return undefined;

  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json") || contentType.includes("+json")) {
    return response.json().catch(() => undefined);
  }

  const text = await response.text();
  return text || undefined;
}

function toProblem(payload: unknown): ApiProblemDetails {
  if (!payload || typeof payload !== "object") {
    return typeof payload === "string" ? { message: payload } : {};
  }

  const value = payload as Record<string, unknown>;
  return {
    code: typeof value.code === "string" ? value.code : undefined,
    message:
      typeof value.message === "string"
        ? value.message
        : typeof value.title === "string"
          ? value.title
          : undefined,
    correlationId:
      typeof value.correlationId === "string" ? value.correlationId : undefined,
    details: value.details ?? value.errors,
  };
}

let portalRefreshPromise: Promise<StoredPortalAuth | null> | null = null;

async function fetchPortalCsrfToken(apiBaseUrl: string): Promise<string | undefined> {
  try {
    const res = await fetch(`${apiBaseUrl}/api/v1/admin/auth/csrf`, {
      method: "GET",
      headers: { Accept: "application/json" },
      credentials: "include",
      cache: "no-store",
    });
    if (!res.ok) return undefined;
    const data = (await res.json().catch(() => undefined)) as { csrfToken?: string } | undefined;
    return data?.csrfToken;
  } catch {
    return undefined;
  }
}

function isJwtExpiringSoon(token: string, bufferSeconds = 60): boolean {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return false;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
    const payload = JSON.parse(atob(padded)) as { exp?: number };
    if (typeof payload.exp !== "number") return false;
    return payload.exp * 1000 < Date.now() + bufferSeconds * 1000;
  } catch {
    return false;
  }
}

export async function refreshPortalAuth(): Promise<StoredPortalAuth | null> {
  if (typeof window === "undefined") return null;
  if (portalRefreshPromise) return portalRefreshPromise;

  portalRefreshPromise = (async () => {
    try {
      const apiBaseUrl = getApiBaseUrl();
      if (!apiBaseUrl) return null;

      const stored = getStoredPortalAuth();
      let csrfToken = stored?.csrfToken;
      if (!csrfToken) {
        csrfToken = await fetchPortalCsrfToken(apiBaseUrl);
      }
      if (!csrfToken) {
        setStoredPortalAuth(null);
        return null;
      }

      const doRefresh = (token: string) =>
        fetch(`${apiBaseUrl}/api/v1/admin/auth/refresh`, {
          method: "POST",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
            "X-CSRF-TOKEN": token,
            "Idempotency-Key": crypto.randomUUID(),
          },
          credentials: "include",
          body: "{}",
          cache: "no-store",
        });

      let response = await doRefresh(csrfToken);
      if (response.status === 403) {
        const freshCsrf = await fetchPortalCsrfToken(apiBaseUrl);
        if (freshCsrf) {
          csrfToken = freshCsrf;
          response = await doRefresh(freshCsrf);
        }
      }

      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          setStoredPortalAuth(null);
        }
        return null;
      }

      const data = (await response.json().catch(() => undefined)) as
        | { accessToken?: string; csrfToken?: string; sessionId?: string }
        | undefined;
      if (!data?.accessToken) return null;

      const nextAuth: StoredPortalAuth = {
        accessToken: data.accessToken,
        csrfToken: data.csrfToken ?? csrfToken,
        sessionId: data.sessionId ?? stored?.sessionId,
      };
      setStoredPortalAuth(nextAuth);
      return nextAuth;
    } catch {
      return null;
    } finally {
      portalRefreshPromise = null;
    }
  })();

  return portalRefreshPromise;
}

export async function logoutPortalSession(): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    const apiBaseUrl = getApiBaseUrl();
    if (!apiBaseUrl) return;

    let portalAuth = getStoredPortalAuth();
    if (!portalAuth?.accessToken) {
      portalAuth = await refreshPortalAuth();
    }
    if (!portalAuth?.accessToken) return;

    let csrfToken = portalAuth.csrfToken;
    if (!csrfToken) {
      csrfToken = await fetchPortalCsrfToken(apiBaseUrl);
    }
    if (!csrfToken) return;

    await fetch(`${apiBaseUrl}/api/v1/admin/auth/logout`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${portalAuth.accessToken}`,
        "X-CSRF-TOKEN": csrfToken,
      },
      credentials: "include",
      cache: "no-store",
    });
  } catch {
    // Best-effort portal session revocation before clearing local tokens.
  } finally {
    setStoredPortalAuth(null);
  }
}

function buildApiHeaders(
  options: ApiRequestOptions,
  bearerToken: string,
  csrfToken?: string,
): Headers {
  const method = (options.method ?? "GET").toUpperCase();
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");
  headers.set("Authorization", `Bearer ${bearerToken}`);
  if (csrfToken) headers.set("X-CSRF-TOKEN", csrfToken);
  if (options.body !== undefined) headers.set("Content-Type", "application/json");
  if (options.etag) headers.set("If-Match", options.etag);
  if (options.idempotencyKey) {
    headers.set("Idempotency-Key", options.idempotencyKey);
  } else if (
    (method === "POST" || method === "PATCH" || method === "PUT" || method === "DELETE") &&
    !headers.has("Idempotency-Key")
  ) {
    headers.set("Idempotency-Key", crypto.randomUUID());
  }
  return headers;
}

async function executeAuthorizedFetch(
  path: string,
  options: ApiRequestOptions = {},
): Promise<Response> {
  const apiBaseUrl = getApiBaseUrl();
  if (!apiBaseUrl) {
    throw new ApiError(0, {
      code: "API_NOT_CONFIGURED",
      message: "Chưa cấu hình NEXT_PUBLIC_API_BASE_URL.",
    });
  }

  let portalAuth = getStoredPortalAuth();
  if (portalAuth?.accessToken && isJwtExpiringSoon(portalAuth.accessToken, 60)) {
    const refreshed = await refreshPortalAuth();
    if (refreshed?.accessToken) {
      portalAuth = refreshed;
    }
  }
  let bearerToken = portalAuth?.accessToken;

  if (!bearerToken) {
    portalAuth = await refreshPortalAuth();
    bearerToken = portalAuth?.accessToken;
  }

  if (!bearerToken) {
    const supabase = createBrowserSupabaseClient();
    const { data } = await supabase.auth.getSession();
    if (data.session?.access_token) {
      const isExpiring = data.session.expires_at
        ? data.session.expires_at * 1000 < Date.now() + 60000
        : false;
      if (isExpiring) {
        const { data: refreshed } = await supabase.auth.refreshSession();
        bearerToken = refreshed.session?.access_token ?? data.session.access_token;
      } else {
        bearerToken = data.session.access_token;
      }
    }
  }

  if (!bearerToken) {
    throw new ApiError(401, {
      code: "AUTHENTICATION_REQUIRED",
      message: "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.",
    });
  }

  const normalized = normalizePath(path);
  const method = (options.method ?? "GET").toUpperCase();
  const targetUrl = `${apiBaseUrl}${normalized}`;
  const serializedBody =
    options.body === undefined ? undefined : JSON.stringify(options.body);
  const { noCache: _noCache, skipCacheInvalidation: _skipInvalidation, ...fetchOptions } = options;

  let response = await fetch(targetUrl, {
    ...fetchOptions,
    headers: buildApiHeaders(options, bearerToken, portalAuth?.csrfToken),
    credentials: portalAuth ? "include" : options.credentials,
    body: serializedBody,
    cache: "no-store",
  });

  if (
    (method === "GET" || method === "HEAD") &&
    response.status === 503 &&
    !fetchOptions.signal?.aborted
  ) {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        fetchOptions.signal?.removeEventListener("abort", onAbort);
        resolve();
      }, 400);
      const onAbort = () => {
        clearTimeout(timer);
        reject(new DOMException("Aborted", "AbortError"));
      };
      fetchOptions.signal?.addEventListener("abort", onAbort, { once: true });
    });
    response = await fetch(targetUrl, {
      ...fetchOptions,
      headers: buildApiHeaders(options, bearerToken, portalAuth?.csrfToken),
      credentials: portalAuth ? "include" : options.credentials,
      body: serializedBody,
      cache: "no-store",
    });
  }

  if (response.status === 401) {
    if (portalAuth?.accessToken) {
      const refreshed = await refreshPortalAuth();
      if (refreshed?.accessToken) {
        response = await fetch(targetUrl, {
          ...fetchOptions,
          headers: buildApiHeaders(options, refreshed.accessToken, refreshed.csrfToken),
          credentials: "include",
          body: serializedBody,
          cache: "no-store",
        });
      } else {
        setStoredPortalAuth(null);
      }
    } else {
      const supabase = createBrowserSupabaseClient();
      const { data: refreshed } = await supabase.auth.refreshSession();
      if (refreshed.session?.access_token) {
        bearerToken = refreshed.session.access_token;
        response = await fetch(targetUrl, {
          ...fetchOptions,
          headers: buildApiHeaders(options, bearerToken),
          credentials: options.credentials,
          body: serializedBody,
          cache: "no-store",
        });
      }
    }
  }

  if (!response.ok) {
    const payload = await parsePayload(response);
    const problem = toProblem(payload);
    if (
      response.status === 401 &&
      typeof window !== "undefined" &&
      !window.location.pathname.startsWith("/login")
    ) {
      setStoredPortalAuth(null);
      try {
        const supabase = createBrowserSupabaseClient();
        await supabase.auth.signOut({ scope: "local" });
      } catch {
        // Ignore signOut cleanup error
      }
      const next = `${window.location.pathname}${window.location.search}`;
      window.location.replace(`/login?reason=expired&next=${encodeURIComponent(next)}`);
    }
    throw new ApiError(response.status, problem);
  }

  if (method !== "GET" && !options.skipCacheInvalidation) {
    getResponseCache.clear();
  }

  return response;
}

function withCallerAbort<T>(
  promise: Promise<T>,
  signal?: AbortSignal | null,
): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(new DOMException("Aborted", "AbortError"));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener("abort", onAbort);
        reject(err);
      },
    );
  });
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<ApiResponse<T>> {
  const apiBaseUrl = getApiBaseUrl();
  const normalized = normalizePath(path);
  const method = (options.method ?? "GET").toUpperCase();
  const targetUrl = apiBaseUrl ? `${apiBaseUrl}${normalized}` : normalized;
  const canUseGetCache =
    Boolean(apiBaseUrl) &&
    typeof window !== "undefined" &&
    method === "GET" &&
    !options.noCache &&
    isCacheableGetPath(normalized);

  if (canUseGetCache) {
    const cached = getResponseCache.get(targetUrl);
    if (cached && cached.expiresAt > Date.now()) {
      return withCallerAbort(Promise.resolve(cached.value as ApiResponse<T>), options.signal);
    }
    const existing = inFlightGetRequests.get(targetUrl);
    if (existing) {
      return withCallerAbort(existing as Promise<ApiResponse<T>>, options.signal);
    }
  }

  const executeRequest = async (): Promise<ApiResponse<T>> => {
    const requestOptions = canUseGetCache ? { ...options, signal: undefined } : options;
    const response = await executeAuthorizedFetch(path, requestOptions);
    const payload = await parsePayload(response);
    const result: ApiResponse<T> = {
      data: payload as T,
      etag: response.headers.get("etag") ?? undefined,
    };

    if (canUseGetCache) {
      getResponseCache.set(targetUrl, {
        value: result as ApiResponse<unknown>,
        expiresAt: Date.now() + GET_CACHE_TTL_MS,
      });
    }

    return result;
  };

  if (canUseGetCache) {
    const pending = executeRequest().finally(() => {
      if (inFlightGetRequests.get(targetUrl) === pending) {
        inFlightGetRequests.delete(targetUrl);
      }
    });
    inFlightGetRequests.set(targetUrl, pending as Promise<ApiResponse<unknown>>);
    return withCallerAbort(pending, options.signal);
  }

  return executeRequest();
}

export async function apiRequestBlob(
  path: string,
  options: ApiRequestOptions = {},
): Promise<{ blob: Blob; headers: Headers }> {
  const response = await executeAuthorizedFetch(path, options);
  const blob = await response.blob();
  return { blob, headers: response.headers };
}
