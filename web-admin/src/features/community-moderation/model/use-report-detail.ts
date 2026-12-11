"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  communityModerationRepository,
  formatEtagFromVersion,
  type MetadataCorrectionInput,
  type ReportDetail,
  type ReportTransitionInput,
} from "@/entities/community-moderation";
import { ApiError } from "@/shared/api/api-client";

export function useReportDetail(id: string) {
  const [data, setData] = useState<ReportDetail | null>(null);
  const [etag, setEtag] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isMutating, setIsMutating] = useState(false);
  const [revision, setRevision] = useState(0);
  const disputeAttempt = useRef<{ signature: string; key: string } | null>(null);
  const reload = useCallback(() => {
    setIsLoading(true);
    setError(null);
    setRevision((value) => value + 1);
  }, []);
  const silentReload = useCallback(() => {
    setRevision((value) => value + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void communityModerationRepository
      .getReport(id, controller.signal)
      .then((response) => {
        setData(response.data);
        setEtag(response.etag ?? formatEtagFromVersion(response.data.version));
        setError(null);
        setIsLoading(false);
      })
      .catch((reason: unknown) => {
        if (reason instanceof DOMException && reason.name === "AbortError") return;
        setError(reason instanceof Error ? reason.message : "Không thể tải báo cáo.");
        setIsLoading(false);
      });
    return () => controller.abort();
  }, [id, revision]);

  const reportStatus = data?.status;
  useEffect(() => {
    if (!reportStatus || reportStatus === "Resolved" || reportStatus === "Rejected" || isMutating) {
      return;
    }
    const handleVisibility = () => {
      if (document.visibilityState === "visible") silentReload();
    };
    document.addEventListener("visibilitychange", handleVisibility);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") silentReload();
    }, 15_000);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      clearInterval(timer);
    };
  }, [isMutating, reportStatus, silentReload]);

  const mutate = useCallback(
    async (
      operation: (currentEtag: string) => Promise<{
        data: { version: number };
        etag?: string;
      }>,
    ) => {
      if (!etag) {
        setError("Phản hồi không có ETag nên chưa thể cập nhật an toàn.");
        return false;
      }
      setIsMutating(true);
      setError(null);
      setConflict(false);
      try {
        const response = await operation(etag);
        setEtag(response.etag ?? formatEtagFromVersion(response.data.version));
        reload();
        return true;
      } catch (reason) {
        if (reason instanceof ApiError && reason.isConcurrencyConflict) {
          setConflict(true);
          setError("Báo cáo đã được quản trị viên khác cập nhật. Dữ liệu mới nhất đang được tải lại.");
          reload();
          return false;
        }
        setError(reason instanceof Error ? reason.message : "Không thể cập nhật báo cáo.");
        return false;
      } finally {
        setIsMutating(false);
      }
    },
    [etag, reload],
  );

  const transition = useCallback(
    async (input: ReportTransitionInput) => {
      if (!etag || !data) {
        setError("Phản hồi không có ETag nên chưa thể cập nhật an toàn.");
        return false;
      }
      setIsMutating(true);
      setError(null);
      setConflict(false);
      try {
        let currentVersion = input.expectedVersion;
        let currentEtag = etag;
        if (
          data.status === "Submitted" &&
          (input.decision === "Resolve" ||
            input.decision === "RequestEvidence" ||
            input.decision === "LinkDispute")
        ) {
          const startRes = await communityModerationRepository.transitionReport(
            id,
            {
              decision: "StartReview",
              expectedVersion: currentVersion,
              note: "Tiếp nhận xem xét báo cáo sai lệch.",
            },
            currentEtag,
          );
          currentVersion = startRes.data.version ?? currentVersion + 1;
          currentEtag = startRes.etag ?? formatEtagFromVersion(currentVersion) ?? currentEtag;
        }
        const response = await communityModerationRepository.transitionReport(
          id,
          { ...input, expectedVersion: currentVersion },
          currentEtag,
        );
        setEtag(response.etag ?? formatEtagFromVersion(response.data.version));
        reload();
        return true;
      } catch (reason: unknown) {
        if (reason instanceof ApiError && reason.isConcurrencyConflict) {
          setConflict(true);
          setError("Báo cáo đã được quản trị viên khác cập nhật. Dữ liệu mới nhất đang được tải lại.");
          reload();
          return false;
        }
        setError(reason instanceof Error ? reason.message : "Không thể cập nhật báo cáo.");
        return false;
      } finally {
        setIsMutating(false);
      }
    },
    [data, etag, id, reload],
  );

  const openAndLinkDispute = useCallback(
    async (reason: string, reports: Array<{ reportId: string; expectedVersion: number }>): Promise<{ caseId: string } | null> => {
      if (!data?.locationFeatureId || !data.observedFeatureVersion) {
        setError("Báo cáo này chưa gắn với tiện ích đã công bố nên chưa thể mở xử lý mâu thuẫn.");
        return null;
      }
      setIsMutating(true);
      setError(null);
      try {
        const input = {
          locationFeatureId: data.locationFeatureId,
          observedFeatureVersion: data.observedFeatureVersion,
          reason: reason.trim(),
          reportId: data.id,
          reports: [...reports].sort((a, b) => a.reportId.localeCompare(b.reportId)),
        };
        const signature = JSON.stringify(input);
        if (disputeAttempt.current?.signature !== signature) {
          disputeAttempt.current = { signature, key: crypto.randomUUID() };
        }
        const res = await communityModerationRepository.createDisputeOverride(input, disputeAttempt.current.key);
        const caseId = res.data.caseId;
        if (!caseId) throw new Error("Phản hồi tạo hồ sơ xử lý mâu thuẫn không có mã hồ sơ.");
        disputeAttempt.current = null;
        silentReload();
        return { caseId };
      } catch (reasonErr: unknown) {
        if (reasonErr instanceof ApiError && reasonErr.code === "INVOLVED_DISPUTE_REVIEW_FORBIDDEN") {
          setError("Không thể mở hồ sơ xử lý mâu thuẫn vì tài khoản của bạn có liên quan đến báo cáo, lượt bình chọn, hồ sơ đóng góp hoặc minh chứng. Hãy nhờ quản trị viên khác không liên quan xử lý.");
        } else {
          setError(reasonErr instanceof Error ? reasonErr.message : "Không thể mở hồ sơ xử lý mâu thuẫn.");
        }
        return null;
      } finally {
        setIsMutating(false);
      }
    },
    [data, silentReload],
  );

  return {
    data,
    etag,
    error,
    conflict,
    isLoading,
    isMutating,
    reload,
    transition,
    openAndLinkDispute,
    correctMetadata: (input: MetadataCorrectionInput) => {
      if (!data) return Promise.resolve(false);
      return mutate((currentEtag) =>
        communityModerationRepository.correctMetadata(data.locationId, input, currentEtag),
      );
    },
  };
}
