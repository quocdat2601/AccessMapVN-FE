import type { SavedFavoritePlace } from '@/features/auth/model/favoritesStorage';
import type { ContributionSubmissionRecord } from './types';

export function toContributionMapTarget(
  contribution: Pick<ContributionSubmissionRecord, 'locationId' | 'locationName'>
): SavedFavoritePlace | null {
  const id = contribution.locationId.trim();
  if (!id) return null;

  return {
    id,
    name: contribution.locationName.trim() || 'Địa điểm đóng góp',
    category: 'other',
    savedAt: new Date().toISOString(),
  };
}
