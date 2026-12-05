import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { useAuth } from './AuthProvider';
import { reputationError, subscribeReputationOutcome } from './reputation';

type FailedStatus = ReturnType<typeof reputationError>;
type ReadState<T> = { status: 'loaded'; data: T } | { status: 'guest' | 'loading' | FailedStatus; data?: undefined };

const STALE_MS = 30_000;

export function useReputationRead<T>(read: (userId: string, signal: AbortSignal) => Promise<T>, active = true) {
  const { user, isGuest } = useAuth();
  const userId = !isGuest ? user?.id : undefined;
  const [result, setResult] = useState<{ ownerId: string; state: ReadState<T> }>();
  const resultRef = useRef(result);
  resultRef.current = result;
  const lastLoadedAtRef = useRef<{ ownerId: string; at: number } | null>(null);
  const request = useRef<AbortController | null>(null);

  const fetchReputation = useCallback(async (options?: { force?: boolean; silent?: boolean }) => {
    if (!active || !userId) return;
    const force = options?.force ?? true;
    const silent = options?.silent ?? false;

    const existing = resultRef.current;
    const hasLoadedForOwner = existing?.ownerId === userId && existing.state.status === 'loaded';
    if (
      !force &&
      hasLoadedForOwner &&
      lastLoadedAtRef.current?.ownerId === userId &&
      Date.now() - lastLoadedAtRef.current.at < STALE_MS
    ) {
      return;
    }

    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;

    if (!hasLoadedForOwner) {
      setResult({ ownerId: userId, state: { status: 'loading' } });
    }

    try {
      const data = await read(userId, controller.signal);
      if (!controller.signal.aborted) {
        lastLoadedAtRef.current = { ownerId: userId, at: Date.now() };
        setResult({ ownerId: userId, state: { status: 'loaded', data } });
      }
    } catch (error) {
      if (!controller.signal.aborted && !(silent && hasLoadedForOwner)) {
        setResult({ ownerId: userId, state: { status: reputationError(error) } });
      }
    }
  }, [active, read, userId]);

  useFocusEffect(useCallback(() => {
    void fetchReputation({ force: false, silent: true });
    const unsubscribe = subscribeReputationOutcome(() => void fetchReputation({ force: true, silent: true }));
    return () => {
      request.current?.abort();
      unsubscribe();
    };
  }, [fetchReputation]));

  const reload = useCallback(() => fetchReputation({ force: true, silent: false }), [fetchReputation]);

  const state: ReadState<T> = !userId
    ? { status: 'guest' }
    : active && result?.ownerId === userId && result ? result.state : { status: 'loading' };
  return { state, reload, userId };
}
