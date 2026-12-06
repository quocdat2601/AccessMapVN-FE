import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from './AuthProvider';
import {
  getLeaderboard,
  getOwnerReputation,
  getPublicLeaderboard,
  reputationError,
  subscribeReputationOutcome,
} from './reputation';

type FailedStatus = ReturnType<typeof reputationError>;
type ReadState<T> = { status: 'loaded'; data: T } | { status: 'guest' | 'loading' | FailedStatus; data?: undefined };

const readerIds = new WeakMap<Function, string>();
let nextReaderSeq = 1;
function getReaderId(fn: Function): string {
  let id = readerIds.get(fn);
  if (!id) {
    id = `r${nextReaderSeq++}`;
    readerIds.set(fn, id);
  }
  return id;
}

const cacheStore = new Map<string, unknown>();
const inFlightStore = new Map<string, Promise<unknown>>();
const cacheListeners = new Set<(key: string) => void>();

function notifyCache(key: string) {
  for (const listener of cacheListeners) {
    listener(key);
  }
}

async function fetchWithModuleCache<T>(
  key: string,
  fetcher: (signal: AbortSignal) => Promise<T>,
  force: boolean
): Promise<T> {
  if (!force && cacheStore.has(key)) {
    return cacheStore.get(key) as T;
  }

  const existing = !force ? inFlightStore.get(key) : undefined;
  if (existing) {
    return (await existing) as T;
  }

  const controller = new AbortController();

  const task = fetcher(controller.signal)
    .then((data) => {
      cacheStore.set(key, data);
      notifyCache(key);
      return data;
    })
    .finally(() => {
      if (inFlightStore.get(key) === task) {
        inFlightStore.delete(key);
      }
    });

  inFlightStore.set(key, task);
  return await task;
}

export async function prefetchReputationData(userId?: string): Promise<void> {
  if (userId) {
    const boardKey = `${getReaderId(getLeaderboard)}:${userId}`;
    const ownerKey = `${getReaderId(getOwnerReputation)}:${userId}`;
    await Promise.allSettled([
      fetchWithModuleCache(
        boardKey,
        async (signal) => {
          try {
            return await getLeaderboard(userId, signal);
          } catch (err) {
            if (reputationError(err) === 'unauthorized') {
              return await getPublicLeaderboard(signal);
            }
            throw err;
          }
        },
        false
      ),
      fetchWithModuleCache(ownerKey, (signal) => getOwnerReputation(userId, signal), false),
    ]);
  } else {
    const publicKey = `${getReaderId(getPublicLeaderboard)}:public`;
    await Promise.allSettled([
      fetchWithModuleCache(publicKey, (signal) => getPublicLeaderboard(signal), false),
    ]);
  }
}

export function clearReputationCache() {
  for (const key of Array.from(cacheStore.keys())) {
    if (!key.endsWith(':public')) {
      cacheStore.delete(key);
    }
  }
}

export function useReputationRead<T>(
  read: (userId: string, signal: AbortSignal) => Promise<T>,
  active = true,
  options?: { publicRead?: (signal: AbortSignal) => Promise<T> }
) {
  const { user, isGuest } = useAuth();
  const userId = !isGuest ? user?.id : undefined;
  const publicRead = options?.publicRead;
  const effectiveReader = userId ? read : publicRead;
  const ownerScope = userId ?? (publicRead ? 'public' : undefined);
  const cacheKey =
    effectiveReader && ownerScope ? `${getReaderId(effectiveReader)}:${ownerScope}` : undefined;

  const [result, setResult] = useState<{ key: string; state: ReadState<T> } | undefined>(() => {
    if (cacheKey && cacheStore.has(cacheKey)) {
      return { key: cacheKey, state: { status: 'loaded', data: cacheStore.get(cacheKey) as T } };
    }
    return undefined;
  });
  const resultRef = useRef(result);
  resultRef.current = result;
  const mountedRef = useRef(true);
  const activeSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Sync immediately when cacheKey changes or module cache updates via background prefetch
  useEffect(() => {
    if (!cacheKey) return;
    if (cacheStore.has(cacheKey)) {
      setResult({ key: cacheKey, state: { status: 'loaded', data: cacheStore.get(cacheKey) as T } });
    }
    const listener = (updatedKey: string) => {
      if (mountedRef.current && updatedKey === cacheKey && cacheStore.has(cacheKey)) {
        setResult({ key: cacheKey, state: { status: 'loaded', data: cacheStore.get(cacheKey) as T } });
      }
    };
    cacheListeners.add(listener);
    return () => {
      cacheListeners.delete(listener);
    };
  }, [cacheKey]);

  const fetchReputation = useCallback(
    async (opts?: { force?: boolean; silent?: boolean }) => {
      if (!active || !cacheKey || !ownerScope || !effectiveReader) return;
      const force = opts?.force ?? true;
      const silent = opts?.silent ?? false;

      if (!force && cacheStore.has(cacheKey)) {
        const cachedData = cacheStore.get(cacheKey) as T;
        if (resultRef.current?.key !== cacheKey || resultRef.current.state.status !== 'loaded') {
          setResult({ key: cacheKey, state: { status: 'loaded', data: cachedData } });
        }
        return;
      }

      const existing = resultRef.current;
      const hasLoadedForKey = existing?.key === cacheKey && existing.state.status === 'loaded';
      const seq = ++activeSeqRef.current;

      if (!hasLoadedForKey && !cacheStore.has(cacheKey)) {
        setResult({ key: cacheKey, state: { status: 'loading' } });
      }

      try {
        const data = await fetchWithModuleCache(
          cacheKey,
          async (signal) => {
            if (!userId) return await publicRead!(signal);
            try {
              return await read(userId, signal);
            } catch (authErr) {
              if (publicRead && reputationError(authErr) === 'unauthorized') {
                return await publicRead(signal);
              }
              throw authErr;
            }
          },
          force
        );
        if (mountedRef.current && seq === activeSeqRef.current) {
          setResult({ key: cacheKey, state: { status: 'loaded', data } });
        }
      } catch (error) {
        if ((error as { name?: string } | null)?.name === 'AbortError') return;
        if (
          mountedRef.current &&
          seq === activeSeqRef.current &&
          !(silent && (hasLoadedForKey || cacheStore.has(cacheKey)))
        ) {
          setResult({ key: cacheKey, state: { status: reputationError(error) } });
        }
      }
    },
    [active, cacheKey, effectiveReader, ownerScope, publicRead, read, userId]
  );

  // Trigger initial/background load once when mounted or when cacheKey becomes active
  useEffect(() => {
    void fetchReputation({ force: false, silent: true });
    const unsubscribe = subscribeReputationOutcome(() => void fetchReputation({ force: true, silent: true }));
    return () => {
      unsubscribe();
    };
  }, [fetchReputation]);

  // Also ensure reputation events refresh if user navigates via Stack routes
  useFocusEffect(
    useCallback(() => {
      if (cacheKey && !cacheStore.has(cacheKey)) {
        void fetchReputation({ force: false, silent: true });
      }
    }, [cacheKey, fetchReputation])
  );

  const reload = useCallback(() => fetchReputation({ force: true, silent: false }), [fetchReputation]);

  const cachedNow = cacheKey && cacheStore.has(cacheKey)
    ? ({ status: 'loaded', data: cacheStore.get(cacheKey) as T } as ReadState<T>)
    : undefined;

  const state: ReadState<T> = !ownerScope
    ? { status: 'guest' }
    : cachedNow && (!result || result.key !== cacheKey || result.state.status === 'loading')
    ? cachedNow
    : active && result?.key === cacheKey && result
    ? result.state
    : { status: 'loading' };

  return { state, reload, userId };
}
