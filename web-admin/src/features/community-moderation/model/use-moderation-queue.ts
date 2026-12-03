"use client";

import { useCallback, useEffect, useState } from "react";
import {
  communityModerationRepository,
  type AdminQueueQuery,
  type AdminQueueResponse,
  type CommunityCommentQueueItem,
  type DisputeQueueItem,
  type ReportQueueItem,
} from "@/entities/community-moderation";
import { ApiError } from "@/shared/api/api-client";

type QueueKind = "disputes" | "reports" | "comments";
type QueueItemByKind = {
  disputes: DisputeQueueItem;
  reports: ReportQueueItem;
  comments: CommunityCommentQueueItem;
};

function errorMessage(reason: unknown) {
  if (reason instanceof ApiError && reason.status === 403) {
    return "Tài khoản không có quyền kiểm duyệt cộng đồng (Community.Moderate).";
  }
  return reason instanceof Error ? reason.message : "Không thể tải hàng đợi kiểm duyệt.";
}

export function useModerationQueue<K extends QueueKind>(kind: K, query: AdminQueueQuery) {
  const [data, setData] = useState<AdminQueueResponse<QueueItemByKind[K]> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const operation =
      kind === "disputes"
        ? communityModerationRepository.getDisputes(query, controller.signal)
        : kind === "reports"
          ? communityModerationRepository.getReports(query, controller.signal)
          : communityModerationRepository.getComments(query, controller.signal);

    void operation
      .then((response) => {
        setData(response as AdminQueueResponse<QueueItemByKind[K]>);
        setError(null);
      })
      .catch((reason: unknown) => {
        if (reason instanceof DOMException && reason.name === "AbortError") return;
        setError(errorMessage(reason));
      });

    return () => controller.abort();
  }, [kind, query, revision]);

  useEffect(() => {
    const refresh = () => setRevision((value) => value + 1);
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    if (kind === "reports") {
      window.addEventListener("admin:new-reports", refresh);
    } else if (kind === "disputes") {
      window.addEventListener("admin:new-disputes", refresh);
    }
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (kind === "reports") {
        window.removeEventListener("admin:new-reports", refresh);
      } else if (kind === "disputes") {
        window.removeEventListener("admin:new-disputes", refresh);
      }
    };
  }, [kind]);

  const reload = useCallback(() => {
    setData(null);
    setError(null);
    setRevision((value) => value + 1);
  }, []);
  return { data, error, isLoading: !data && !error, reload };
}
