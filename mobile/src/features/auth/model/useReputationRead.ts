import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { useAuth } from './AuthProvider';
import { reputationError, subscribeReputationOutcome } from './reputation';

type FailedStatus = ReturnType<typeof reputationError>;
type ReadState<T> = { status: 'loaded'; data: T } | { status: 'guest' | 'loading' | FailedStatus; data?: undefined };

export function useReputationRead<T>(read: (userId: string, signal: AbortSignal) => Promise<T>, active = true) {
  const { user, isGuest } = useAuth();
  const userId = !isGuest ? user?.id : undefined;
  const [result, setResult] = useState<{ owner: typeof user; state: ReadState<T> }>();
  const request = useRef<AbortController | null>(null);

  const reload = useCallback(async () => {
    if (!active || !userId) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setResult({ owner: user, state: { status: 'loading' } });
    try {
      const data = await read(userId, controller.signal);
      if (!controller.signal.aborted) setResult({ owner: user, state: { status: 'loaded', data } });
    } catch (error) {
      if (!controller.signal.aborted) setResult({ owner: user, state: { status: reputationError(error) } });
    }
  }, [active, read, user, userId]);

  useFocusEffect(useCallback(() => {
    void reload();
    const unsubscribe = subscribeReputationOutcome(() => void reload());
    return () => {
      request.current?.abort();
      unsubscribe();
    };
  }, [reload]));

  const state: ReadState<T> = !userId
    ? { status: 'guest' }
    : active && result?.owner === user && result ? result.state : { status: 'loading' };
  return { state, reload, userId };
}
