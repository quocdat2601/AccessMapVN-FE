import type {
  AccessibilityFeatureType,
  CommunityCommentStatus,
  FeatureCommunityLabel,
  PublishedFeatureStatus,
  PublicCommunityComment,
} from '@/features/community';

export type AccessibilityIconName =
  | 'wheelchair-accessibility'
  | 'elevator-passenger'
  | 'slope-uphill'
  | 'toilet'
  | 'door'
  | 'dots-grid'
  | 'shield-check'
  | 'check-decagram';

export type FeatureVerificationLevel =
  | 'verified_compliant'
  | 'unverified_presence'
  | 'limited'
  | 'not_available'
  | 'unknown';

export interface AccessibilityDetailFeature {
  id: string;
  icon: AccessibilityIconName;
  label: string;
  featureType: AccessibilityFeatureType;
  publishedStatus: PublishedFeatureStatus;
  verificationLevel?: FeatureVerificationLevel;
  specLabel?: string;
  confirmations?: number;
  status?: string;
  description?: string;
  communityLabel?: FeatureCommunityLabel;
  eligibleVoterCount?: number;
  contradictingVoterCount?: number;
  freshnessPercent?: number;
  advisory?: { reason: string; endsAt: string } | null;
  featureVersion?: number;
  confidencePercent?: number;
}

export interface EvidenceItem {
  id: string;
  title: string;
  subtitle: string;
  contributorName?: string | null;
  badge: string;
  isFaceBlurred?: boolean;
  imageUrl?: string;
  mediaType?: 'image' | 'video';
  thumbnailUrl?: string;
  videoUrl?: string;
  specTag?: string;
  specIcon?: string;
}


export interface CommunityReview {
  id: string;
  author: string;
  initials: string;
  age: string;
  helpfulCount: number;
  likesCount?: number;
  disagreeCount?: number;
  viewerReaction?: 'Helpful' | 'Disagree' | null;
  replyCount?: number;
  comment: string;
  status?: CommunityCommentStatus;
  isOwn?: boolean;
  createdAtIso?: string;
  version?: number;
  isEdited?: boolean;
  editableUntilIso?: string | null;
  parentCommentId?: string | null;
  replyToAuthorLabel?: string | null;
}

export function mergePendingCommentPreview(cached: CommunityReview[], fresh: CommunityReview[]): CommunityReview[] {
  const ids = new Set(fresh.map((item) => item.id));
  return [...cached.filter((item) => item.status === 'PendingReview' && !ids.has(item.id)), ...fresh];
}

export function toCommunityReview(comment: PublicCommunityComment): CommunityReview {
  const author = comment.authorLabel || 'Thành viên cộng đồng';
  const date = new Date(comment.createdAt);
  return {
    id: comment.id,
    author,
    initials: author.slice(0, 2).toUpperCase(),
    age: Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('vi-VN'),
    helpfulCount: comment.helpfulCount,
    disagreeCount: comment.disagreeCount,
    viewerReaction: comment.viewerReaction,
    replyCount: comment.replyCount,
    comment: comment.body,
    status: 'Approved',
    isOwn: Boolean(comment.isMine),
    createdAtIso: comment.createdAt,
    version: comment.version ?? 1,
    isEdited: Boolean(comment.isEdited),
    editableUntilIso: comment.editableUntil ?? null,
    parentCommentId: comment.parentCommentId ?? null,
    replyToAuthorLabel: comment.replyToAuthorLabel ?? null,
  };
}
