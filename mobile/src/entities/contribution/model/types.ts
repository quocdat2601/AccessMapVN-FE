export type CaptureMode = 'photo' | 'video';

export interface GpsSnapshot {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  timestamp: number;
}

export interface CapturedContributionMedia {
  id: string;
  type: CaptureMode;
  uri: string;
  width?: number;
  height?: number;
  durationSeconds?: number;
  capturedAt: number;
  locationId: string;
  locationName: string;
  gps: GpsSnapshot | null;
  base64?: string;
}

export interface ContributionLocation {
  id: string;
  name: string;
  latitude?: number;
  longitude?: number;
}

export interface ContributionSubmissionRecord {
  id: string;
  submissionCode?: string;
  locationId: string;
  locationName: string;
  mediaUri: string;
  mediaUris?: string[];
  mediaCount?: number;
  mediaType: 'photo' | 'video';
  featureTags: string[];
  textDescription?: string;
  gps?: { latitude: number; longitude: number } | null;
  status:
    | 'Submitted'
    | 'AIProcessing'
    | 'AwaitingMoreInfo'
    | 'PendingModeration'
    | 'NeedsSupplement'
    | 'Published'
    | 'Rejected'
    | 'Cancelled'
    | 'Auto-Verified'
    | 'Pending Moderation';
  confidenceScore: number;
  pointsAwarded: number;
  createdAt: number;
  revision?: number;
  resubmissionCount?: number;
  moderatorNote?: string;
}
