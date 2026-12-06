import assert from 'node:assert/strict';
import { mapBackendNotification } from '../src/features/notifications/model/notificationMapper.ts';
import { mergePendingCommentPreview, toCommunityReview } from '../src/features/discovery/ui/components/location-detail/types.ts';

export function runCommentTests() {
  const inbox = mapBackendNotification({
    eventType: 'CommentReplied',
    sourceType: 'Comment',
    sourceId: 'target-comment',
    locationId: 'location',
  });
  assert.equal(inbox?.category, 'comment');
  assert.equal(inbox?.sourceId, 'location');

  const review = toCommunityReview({
    id: 'comment',
    body: 'Useful detail',
    authorLabel: 'Member',
    createdAt: '2026-01-01T00:00:00Z',
    recencyWeight: 0.1,
    isRecentContext: false,
    helpfulCount: 7,
    disagreeCount: 2,
    viewerReaction: 'Helpful',
    replyCount: 3,
  });
  assert.equal(review.helpfulCount, 7);
  assert.equal(review.disagreeCount, 2);
  assert.equal(review.viewerReaction, 'Helpful');
  assert.equal(review.replyCount, 3);
  const pending = { ...review, id: 'pending', status: 'PendingReview' };
  const pendingNowPublished = { ...pending, id: 'published' };
  const published = { ...pendingNowPublished, status: 'Approved' };
  const stale = { ...review, id: 'stale', status: 'Approved' };
  assert.deepEqual(
    mergePendingCommentPreview([pending, pendingNowPublished, stale], [published]),
    [pending, published],
  );
  assert.deepEqual(mergePendingCommentPreview([stale], []), []);
  const push = mapBackendNotification({
    eventType: 'CommentReplied',
    sourceType: 'Comment',
    sourceId: 'target-comment',
  });
  assert.equal(push?.sourceId, 'target-comment');
  console.log('  Comment reaction and notification mapping fixtures passed.');
}
