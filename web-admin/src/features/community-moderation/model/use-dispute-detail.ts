"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  communityModerationRepository,
  formatEtagFromVersion,
  type DisputeDecisionInput,
  type DisputeDetail,
} from "@/entities/community-moderation";
import { ApiError } from "@/shared/api/api-client";

export function useDisputeDetail(id: string) {
  const [data, setData] = useState<DisputeDetail | null>(null);
  const [etag, setEtag] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isMutating, setIsMutating] = useState(false);
  const [revision, setRevision] = useState(0);
  const pendingDecision = useRef<{ payload: string; key: string } | null>(null);
  const pendingStartReview = useRef<{ id: string; etag: string; key: string } | null>(null);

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

    async function load() {
      try {
        const response = await communityModerationRepository.getDispute(id, controller.signal);
        const dispute = response.data;

        const relatedReports = await Promise.all(dispute.linkedReportIds.map(async (reportId) => {
          const { data: report } = await communityModerationRepository.getReport(reportId, controller.signal);
          const evidence = await Promise.all(report.evidence.map(async (item) => {
            const results = await Promise.allSettled((item.mediaIds ?? []).map(async (mediaId) => {
              const access = await communityModerationRepository.getEvidenceAccess(reportId, mediaId, controller.signal);
              if (!access.data.accessUrl) throw new Error("Không thể tải đường dẫn minh chứng báo cáo.");
              return access.data.accessUrl;
            }));
            if (controller.signal.aborted) throw new DOMException("Aborted", "AbortError");
            const mediaUrls = results.map((result) => result.status === "fulfilled" ? result.value : "");
            return {
              ...item,
              mediaUrls,
              mediaLoadError: results.some((result) => result.status === "rejected")
                ? "Không thể tải một số tệp minh chứng báo cáo."
                : undefined,
            };
          }));
          return {
            id: report.id,
            version: report.version,
            linkedSubmissionId: report.linkedSubmissionId,
            reporterDisplayName: report.reporterDisplayName,
            reason: report.reason,
            description: report.description,
            status: report.status,
            createdAt: report.createdAt,
            evidence,
            publishedMediaIds: report.publishedMediaIds,
            hiddenMediaIds: report.hiddenMediaIds,
            previousFeatureStatus: report.previousFeatureStatus,
            newFeatureStatus: report.newFeatureStatus,
            history: report.history,
          };
        }));

        setData({ ...dispute, relatedReports });
        setEtag(response.etag ?? formatEtagFromVersion(dispute.version));
        setError(null);
        setIsLoading(false);
      } catch (reason: unknown) {
        if (reason instanceof DOMException && reason.name === "AbortError") return;
        setError(reason instanceof Error ? reason.message : "Không thể tải hồ sơ xử lý mâu thuẫn.");
        setIsLoading(false);
      }
    }

    void load();
    return () => controller.abort();
  }, [id, revision]);

  const disputeStatus = data?.status;
  useEffect(() => {
    if (
      !disputeStatus ||
      disputeStatus === "ResolvedBaseline" ||
      disputeStatus === "ResolvedUpdated" ||
      isMutating
    ) {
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
  }, [disputeStatus, isMutating, silentReload]);

  const decide = useCallback(
    async (input: DisputeDecisionInput) => {
      if (!etag) {
        setError("Phản hồi không có ETag nên chưa thể ghi quyết định an toàn.");
        return false;
      }
      setIsMutating(true);
      setError(null);
      setConflict(false);
      try {
        let currentEtag = etag;
        const closing = input.decision === "RetainBaseline" || input.decision === "RecordPublication";
        if (disputeStatus === "Open" && input.decision !== "StartReview" && !closing) {
          if (pendingStartReview.current?.id !== id || pendingStartReview.current.etag !== currentEtag) {
            pendingStartReview.current = { id, etag: currentEtag, key: crypto.randomUUID() };
          }
          const startRes = await communityModerationRepository.decideDispute(
            id,
            {
              decision: "StartReview",
              reason: "Tiếp nhận phân xử hồ sơ xử lý mâu thuẫn.",
            },
            currentEtag,
            pendingStartReview.current.key,
          );
          currentEtag = startRes.etag ?? formatEtagFromVersion(startRes.data.version) ?? currentEtag;
          pendingStartReview.current = null;
          setEtag(currentEtag);
          setData((previous) => previous ? {
            ...previous,
            status: startRes.data.status,
            version: startRes.data.version,
          } : previous);
        }
        const payload = JSON.stringify({ input, etag: currentEtag });
        if (pendingDecision.current?.payload !== payload) {
          pendingDecision.current = { payload, key: crypto.randomUUID() };
        }
        const response = await communityModerationRepository.decideDispute(id, input, currentEtag, pendingDecision.current.key);
        pendingDecision.current = null;
        setEtag(response.etag ?? formatEtagFromVersion(response.data.version));
        reload();
        return true;
      } catch (reason) {
        if (reason instanceof ApiError) {
          const inputErrors: Record<string, string> = {
            INVALID_DISPUTE_DECISION: "Quyết định hoặc lý do chung chưa hợp lệ. Kiểm tra lại bước xử lý và hồ sơ đính chính.",
            INVALID_DISPUTE_REPORT_OUTCOMES: "Kết luận từng báo cáo không hợp lệ hoặc bị trùng. Kiểm tra lại báo cáo liên kết.",
            INVALID_REPORT_OUTCOME: "Kết quả, phân loại hoặc lý do của một báo cáo chưa hợp lệ.",
            INVALID_DISPUTE_MEDIA_SELECTION: "Danh sách ảnh chọn ẩn hoặc công bố không hợp lệ. Kiểm tra quyền sử dụng và ảnh trùng.",
            INVALID_REPORT_MEDIA_SELECTION: "Ảnh công bố phải thuộc minh chứng báo cáo và không đồng thời bị ẩn.",
            INVALID_REPORT_EVIDENCE: "Minh chứng không còn thuộc báo cáo đang xử lý.",
          };
          if (reason.code && inputErrors[reason.code]) {
            setError(inputErrors[reason.code]);
            return false;
          }
          if (reason.code === "INVOLVED_DISPUTE_REVIEW_FORBIDDEN" || reason.code === "INVOLVED_REPORT_REVIEW_FORBIDDEN") {
            setError("Không thể xử lý mâu thuẫn vì tài khoản của bạn có liên quan đến báo cáo, lượt bình chọn, hồ sơ đóng góp hoặc minh chứng. Hãy nhờ quản trị viên khác không liên quan xử lý.");
            return false;
          }
          if (reason.code === "REPORTER_ISSUE_ALREADY_DECIDED") {
            setError("Một người đã có kết luận cho cùng vấn đề. Hãy xem lại và đánh dấu báo cáo trùng nếu phù hợp.");
            return false;
          }
          if (reason.code === "REPORT_ISSUE_CHANGED") {
            setError("Các báo cáo đã có lịch sử kết luận thuộc những vấn đề khác nhau; cần xem lại từng báo cáo trước khi khép hồ sơ xử lý mâu thuẫn.");
            return false;
          }
          if (reason.code === "CORRECTION_NOT_PUBLISHED") {
            setError("Hồ sơ đính chính chưa thực sự được công bố cho tiện ích này. Hãy duyệt xuất bản trước khi xác nhận.");
            return false;
          }
          if (reason.code === "INVALID_DISPUTE_TRANSITION") {
            setError("Không thể áp dụng quyết định ở trạng thái xử lý mâu thuẫn hiện tại. Hãy tải lại và kiểm tra hồ sơ.");
            return false;
          }
          if (reason.code === "DISPUTE_REPORT_OUTCOMES_REQUIRED" || reason.code === "REPORT_DISPUTE_LINK_CHANGED") {
            pendingDecision.current = null;
            setError("Danh sách hoặc trạng thái báo cáo liên kết đã thay đổi. Hãy tải lại và kiểm tra trước khi lưu.");
            return false;
          }
          if (reason.isConcurrencyConflict) {
            pendingDecision.current = null;
            setConflict(true);
            silentReload();
            setError("Hồ sơ xử lý mâu thuẫn hoặc báo cáo đã được cập nhật. Dữ liệu mới nhất đang được tải lại.");
            return false;
          }
        }
        setError(reason instanceof Error ? reason.message : "Không thể lưu quyết định.");
        return false;
      } finally {
        setIsMutating(false);
      }
    },
    [disputeStatus, etag, id, reload, silentReload],
  );

  return { data, etag, error, conflict, isLoading, isMutating, reload, decide };
}
