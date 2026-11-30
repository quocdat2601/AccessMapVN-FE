"use client";

import { useCallback, useEffect, useState } from "react";
import { contributionRepository, type ContributionQueueQuery, type ContributionQueueResponse } from "@/entities/contribution";

interface QueueState {
  data: ContributionQueueResponse | null;
  error: string | null;
  settledKey: string | null;
}

export function useContributionQueue(query: ContributionQueueQuery) {
  const [refreshTick, setRefreshTick] = useState(0);
  const requestKey = `${JSON.stringify(query)}:${refreshTick}`;
  const [state, setState] = useState<QueueState>({
    data: null,
    error: null,
    settledKey: null,
  });

  useEffect(() => {
    const controller = new AbortController();
    contributionRepository.getQueue(query, controller.signal)
      .then((response) => {
        if (controller.signal.aborted) return;
        setState({ data: response, error: null, settledKey: requestKey });
      })
      .catch((reason: unknown) => {
        if (reason instanceof DOMException && reason.name === "AbortError") return;
        setState((prev) => ({
          data: prev.data,
          error: "Không thể tải danh sách hồ sơ. Vui lòng thử lại.",
          settledKey: requestKey,
        }));
      });
    return () => controller.abort();
  }, [query, refreshTick, requestKey]);

  const refresh = useCallback(() => setRefreshTick((t) => t + 1), []);

  useEffect(() => {
    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") {
        setRefreshTick((t) => t + 1);
      }
    }, 12_000);

    const handleNewSubmissions = () => {
      setRefreshTick((t) => t + 1);
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        setRefreshTick((t) => t + 1);
      }
    };

    window.addEventListener("admin:new-submissions", handleNewSubmissions);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      clearInterval(intervalId);
      window.removeEventListener("admin:new-submissions", handleNewSubmissions);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  return {
    data: state.data,
    error: state.error,
    isLoading: !state.data && !state.error,
    isRefreshing: Boolean(state.data) && state.settledKey !== requestKey,
    refresh,
  };
}
