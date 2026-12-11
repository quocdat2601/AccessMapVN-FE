export type NotificationCategory = 'report' | 'submission' | 'reward' | 'dispute' | 'comment' | 'system';

export interface MappedNotification {
  id: string;
  outboxId: string;
  eventType: string;
  sourceType: string;
  sourceId: string;
  sourceEventId: string;
  title: string;
  body: string;
  category: NotificationCategory;
  targetRoute: string;
  receivedAt: string;
  read: boolean;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function isWf04Notification({ sourceType, eventType }: { sourceType?: unknown; eventType?: unknown }) {
  return sourceType === 'UserScoreHistory' || sourceType === 'ContributionEvent' ||
    eventType === 'ClaimAssessmentRevised' || eventType === 'ContributionRewardGranted' ||
    eventType === 'ReportRewardCorrected' || eventType === 'AccountStandingAdjusted' ||
    eventType === 'ReputationAdjustmentApplied' || eventType === 'StandingReversalRequested';
}

export function mapBackendNotification(rawData: Record<string, unknown>): MappedNotification | null {
  const eventType = asString(rawData.eventType);
  if (!eventType) return null;

  const outboxId = asString(rawData.outboxId) || `${eventType}-${Date.now()}`;
  const sourceType = asString(rawData.sourceType);
  const sourceId = asString(rawData.sourceId);
  const sourceEventId = asString(rawData.sourceEventId);
  const receivedAt = asString(rawData.createdAt) || new Date().toISOString();

  const base = {
    id: outboxId,
    outboxId,
    eventType,
    sourceType,
    sourceId,
    sourceEventId,
    receivedAt,
    read: false,
  };

  if (sourceType === 'InaccurateInformationReport' || eventType.startsWith('Report')) {
    const reportRoute = sourceId ? `/reports/${encodeURIComponent(sourceId)}` : '/reports';
    switch (eventType) {
      case 'ReportEvidenceRequested':
        return {
          ...base,
          category: 'report',
          title: 'Báo cáo cần bổ sung minh chứng',
          body: 'Quản trị viên đã yêu cầu thêm mô tả hoặc ảnh/video cho báo cáo của bạn. Chạm để gửi bổ sung ngay.',
          targetRoute: reportRoute,
        };
      case 'ReportResolved':
        return {
          ...base,
          category: 'report',
          title: 'Báo cáo sai lệch đã có kết quả',
          body: 'Quản trị viên đã hoàn tất xử lý báo cáo của bạn. Chạm để xem kết luận chi tiết.',
          targetRoute: reportRoute,
        };
      case 'ReportOutcomeRevised':
        return {
          ...base,
          category: 'report',
          title: 'Kết quả báo cáo đã được cập nhật',
          body: 'Quản trị viên vừa điều chỉnh kết luận xử lý báo cáo của bạn. Chạm để xem chi tiết.',
          targetRoute: reportRoute,
        };
      case 'ReportStatusChanged':
        return {
          ...base,
          category: 'report',
          title: 'Cập nhật trạng thái báo cáo',
          body: 'Báo cáo sai lệch của bạn vừa chuyển sang bước xử lý mới. Chạm để theo dõi.',
          targetRoute: reportRoute,
        };
      case 'ReportRewardCorrected':
        return {
          ...base,
          category: 'reward',
          title: 'Cập nhật điểm thưởng báo cáo',
          body: 'Điểm danh vọng từ báo cáo sai lệch của bạn vừa được đối soát và cập nhật.',
          targetRoute: '/profile',
        };
      default:
        return {
          ...base,
          category: 'report',
          title: 'Cập nhật báo cáo sai lệch',
          body: 'Có thay đổi mới liên quan đến báo cáo bạn đã gửi.',
          targetRoute: reportRoute,
        };
    }
  }

  if (sourceType === 'Submission' || eventType === 'SubmissionStatusChanged' || eventType === 'ClaimAssessmentRevised') {
    if (eventType === 'ClaimAssessmentRevised') {
      return {
        ...base,
        category: 'submission',
        title: 'Nhận định đóng góp đã được điều chỉnh',
        body: 'Quản trị viên đã rà soát lại nhận định tiếp cận trong hồ sơ đóng góp của bạn.',
        targetRoute: '/profile',
      };
    }
    const status = asString(rawData.status);
    if (status === 'AwaitingMoreInfo') {
      return {
        ...base,
        category: 'submission',
        title: 'Hồ sơ cần bổ sung minh chứng',
        body: 'Kiểm duyệt viên đã yêu cầu bổ sung ảnh/video cho hồ sơ của bạn. Mở Hồ sơ → Lịch sử đóng góp để nộp lại.',
        targetRoute: '/profile',
      };
    }
    if (status === 'Published') {
      return {
        ...base,
        category: 'submission',
        title: 'Hồ sơ đóng góp đã được duyệt!',
        body: 'Dữ liệu tiếp cận bạn đóng góp đã được công bố lên bản đồ AccessMapVN.',
        targetRoute: '/profile',
      };
    }
    if (status === 'Rejected') {
      return {
        ...base,
        category: 'submission',
        title: 'Hồ sơ đóng góp không được duyệt',
        body: 'Kiểm duyệt viên đã từ chối hồ sơ của bạn. Chạm để xem chi tiết trong Lịch sử đóng góp.',
        targetRoute: '/profile',
      };
    }
    if (status === 'PendingModeration') {
      return {
        ...base,
        category: 'submission',
        title: 'AI đã thẩm định xong hồ sơ',
        body: 'Hồ sơ của bạn đã chuyển vào hàng đợi kiểm duyệt viên xét duyệt.',
        targetRoute: '/profile',
      };
    }
    return {
      ...base,
      category: 'submission',
      title: 'Cập nhật hồ sơ đóng góp tiếp cận',
      body: 'Hồ sơ ảnh/video đóng góp của bạn vừa chuyển trạng thái kiểm duyệt hoặc đã được xuất bản lên bản đồ.',
      targetRoute: '/profile',
    };
  }

  if (
    sourceType === 'UserScoreHistory' ||
    sourceType === 'ContributionEvent' ||
    eventType === 'ContributionRewardGranted' ||
    eventType === 'ContributionEventReviewed' ||
    eventType === 'ConductReviewConfirmed' ||
    eventType === 'ReputationAdjustmentRequested' ||
    eventType === 'StandingReversalRequested' ||
    eventType === 'SubmissionPublished'
  ) {
    if (eventType === 'ContributionRewardGranted' && sourceType === 'UserScoreHistory') {
      return {
        ...base,
        category: 'reward',
        title: 'Hệ thống đã xử lý điểm đóng góp',
        body: 'Xem lịch sử điểm để biết thay đổi thực tế từ đóng góp đủ điều kiện.',
        targetRoute: '/profile',
      };
    }
    if (eventType === 'SubmissionPublished') {
      return {
        ...base,
        category: 'submission',
        title: 'Hồ sơ đóng góp đã được công bố',
        body: 'Điểm chỉ được ghi nhận sau khi hệ thống xử lý đóng góp đủ điều kiện.',
        targetRoute: '/profile',
      };
    }
    if (eventType === 'ConductReviewConfirmed') {
      return {
        ...base,
        category: 'reward',
        title: 'Thông báo rà soát vi phạm tài khoản',
        body: 'Quản trị viên đã ghi nhận một kết luận kiểm duyệt liên quan đến hoạt động của bạn.',
        targetRoute: '/profile',
      };
    }
    return {
      ...base,
      category: 'reward',
      title: 'Cập nhật uy tín & danh vọng',
      body: 'Chỉ số uy tín hoặc điểm thưởng đóng góp của bạn vừa có cập nhật từ hệ thống kiểm duyệt.',
      targetRoute: '/profile',
    };
  }

  if (
    sourceType === 'DisputeCase' ||
    sourceType === 'TemporaryAccessAdvisory' ||
    eventType.startsWith('Dispute') ||
    eventType.startsWith('Advisory') ||
    eventType === 'EvidenceRequested'
  ) {
    switch (eventType) {
      case 'DisputeOpened':
        return {
          ...base,
          category: 'dispute',
          title: 'Tiện ích đang được cộng đồng đối chiếu',
          body: 'Có quan sát mới khác với dữ liệu bạn đã đóng góp; hệ thống vừa mở hồ sơ rà soát mâu thuẫn.',
          targetRoute: '/map',
        };
      case 'EvidenceRequested':
        return {
          ...base,
          category: 'dispute',
          title: 'Hồ sơ xử lý mâu thuẫn cần bổ sung bằng chứng thực địa',
          body: 'Quản trị viên đề nghị khảo sát và gửi thêm ảnh/video xác minh cho tiện ích đang có mâu thuẫn dữ liệu.',
          targetRoute: '/map',
        };
      case 'DisputeResolvedUpdated':
        return {
          ...base,
          category: 'dispute',
          title: 'Dữ liệu tiếp cận đã được cập nhật mới',
          body: 'Hồ sơ xử lý mâu thuẫn đã khép lại với phiên bản thông tin tiếp cận mới nhất trên bản đồ.',
          targetRoute: '/map',
        };
      case 'DisputeResolvedBaseline':
        return {
          ...base,
          category: 'dispute',
          title: 'Xác nhận giữ nguyên dữ liệu gốc',
          body: 'Hồ sơ xử lý mâu thuẫn đã hoàn tất rà soát và giữ nguyên trạng thái tiếp cận ban đầu.',
          targetRoute: '/map',
        };
      case 'AdvisoryStarted':
        return {
          ...base,
          category: 'dispute',
          title: 'Cảnh báo tiếp cận tạm thời mới',
          body: 'Một địa điểm liên quan đến đóng góp của bạn vừa được gắn cảnh báo tiếp cận tạm thời.',
          targetRoute: '/map',
        };
      case 'AdvisoryExpired':
        return {
          ...base,
          category: 'dispute',
          title: 'Cảnh báo tiếp cận tạm thời đã hết hạn',
          body: 'Cảnh báo tạm thời tại tiện ích liên quan đến đóng góp của bạn vừa kết thúc.',
          targetRoute: '/map',
        };
      default:
        return {
          ...base,
          category: 'dispute',
          title: 'Cập nhật rà soát tiện ích tiếp cận',
          body: 'Trạng thái rà soát tiện ích liên quan vừa có cập nhật mới.',
          targetRoute: '/map',
        };
    }
  }

  if (sourceType === 'Comment' || eventType === 'CommentReplied') {
    const replierName = asString(rawData.replierName);
    const snippet = asString(rawData.snippet);
    return {
      ...base,
      sourceId: asString(rawData.locationId) || sourceId,
      category: 'comment',
      title: replierName
        ? `${replierName} đã phản hồi bình luận của bạn`
        : 'Có phản hồi mới cho bình luận của bạn',
      body: snippet
        ? `"${snippet}"`
        : 'Có người dùng vừa phản hồi bình luận của bạn tại một địa điểm trên bản đồ.',
      targetRoute: '/map',
    };
  }

  return {
    ...base,
    category: 'system',
    title: 'Thông báo từ AccessMapVN',
    body: `Có cập nhật mới từ hệ thống (${eventType}).`,
    targetRoute: '/profile',
  };
}
