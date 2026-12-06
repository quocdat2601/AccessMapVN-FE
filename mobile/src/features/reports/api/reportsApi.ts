import type { ImagePickerAsset } from 'expo-image-picker';

import {
  type AccessibilityFeatureType,
  type PublishedFeatureStatus,
} from '@/features/community';
import { resolveLocationScopeId } from '@/features/community/api/communityApi';
import {
  submitContributionToBackend,
  uploadMediaToBackend,
} from '@/features/contribution/api/mediaUploadService';
import { apiClient, createUuidV4 } from '@/shared/api/client';
import type {
  AddReportEvidenceInput,
  CreateReportInput,
  ReportDetail,
  ReportEvidenceItem,
  ReportHistoryItem,
  ReportSummary,
} from '../model/types';

const CANONICAL_REPORT_FEATURES = new Set(['Ramp', 'Elevator', 'AccessibleRestroom', 'EntranceDoor']);

function asNumberOrNull(value: unknown): number | null {
  if (value == null || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function mapHistory(raw: any): ReportHistoryItem {
  return {
    id: String(raw.id ?? `${raw.occurredAt ?? raw.createdAt}-${raw.toStatus}`),
    fromStatus: raw.fromStatus ?? null,
    toStatus: raw.toStatus,
    reason: String(raw.reason ?? ''),
    outcome: raw.outcome ?? null,
    occurredAt: String(raw.occurredAt ?? raw.createdAt ?? ''),
  };
}

function mapEvidence(raw: any): ReportEvidenceItem {
  const firstMediaId = Array.isArray(raw.mediaIds) && raw.mediaIds.length > 0 ? String(raw.mediaIds[0]) : null;
  return {
    id: String(raw.evidenceId ?? raw.id ?? ''),
    description: raw.description ?? null,
    ownedMediaId: raw.ownedMediaId ?? raw.linkedSubmissionId ?? firstMediaId,
    sourceVersion: Number(raw.linkedSubmissionRevision ?? raw.sourceVersion ?? 0),
    createdAt: String(raw.createdAt ?? raw.createdAtUtc ?? ''),
  };
}

function mapSummary(raw: any): ReportSummary {
  return {
    id: String(raw.id ?? raw.reportId ?? ''),
    locationId: String(raw.locationId ?? raw.location?.id ?? ''),
    locationName: String(raw.locationName ?? raw.location?.name ?? 'Địa điểm'),
    featureType: raw.featureType ?? null,
    observedFeatureVersion: asNumberOrNull(raw.observedFeatureVersion),
    reason: raw.reason,
    description: String(raw.description ?? ''),
    status: raw.status,
    isStaleBaseline: Boolean(raw.isStaleBaseline),
    publicResolutionNote: raw.publicResolutionNote ?? null,
    version: Number(raw.version ?? 1),
    createdAt: String(raw.createdAt ?? raw.createdAtUtc ?? ''),
    updatedAt: raw.updatedAt ?? raw.updatedAtUtc ?? null,
  };
}

export async function createReport(
  locationId: string,
  input: CreateReportInput,
  userId: string
): Promise<ReportSummary> {
  const isCanonicalFeature = Boolean(
    input.featureType && CANONICAL_REPORT_FEATURES.has(String(input.featureType))
  );
  const scopeId =
    input.scopeId ??
    (isCanonicalFeature ? await resolveLocationScopeId(locationId, input.featureType) : null);

  const hasPublishedFeature = Boolean(
    isCanonicalFeature &&
      scopeId &&
      ((input.observedFeatureVersion ?? 0) >= 1 || input.reason === 'MissingFeature')
  );

  const rawDescription = input.description.trim();
  const description =
    rawDescription.length >= 10
      ? rawDescription.slice(0, 1500)
      : `${rawDescription} (Báo cáo thực tế tại địa điểm)`.slice(0, 1500);

  const payload = hasPublishedFeature
    ? {
        targetType: 'Feature',
        scopeId,
        featureType: input.featureType,
        ...(input.observedFeatureVersion && input.observedFeatureVersion >= 1
          ? { observedFeatureVersion: input.observedFeatureVersion }
          : {}),
        ...(input.linkedSubmissionId ? { linkedSubmissionId: input.linkedSubmissionId } : {}),
        reason: input.reason === 'WrongAddressOrPin' ? 'Other' : input.reason,
        description,
      }
    : {
        targetType: 'Location',
        reason: input.reason === 'WrongAddressOrPin' ? 'WrongAddressOrPin' : 'Other',
        description,
        ...(input.linkedSubmissionId ? { linkedSubmissionId: input.linkedSubmissionId } : {}),
        ...(input.reason === 'WrongAddressOrPin' && input.proposedAddress
          ? { proposedAddress: input.proposedAddress }
          : {}),
        ...(input.reason === 'WrongAddressOrPin' && input.proposedPosition
          ? { proposedPosition: input.proposedPosition }
          : {}),
      };

  const raw = await apiClient.postIdempotent<any>(
    `/api/v1/locations/${encodeURIComponent(locationId)}/reports`,
    payload,
    `report-create:${userId}:${locationId}:${createUuidV4()}`,
    { auth: 'required' }
  );
  return mapSummary(raw);
}

export async function fetchMyReports(cursor?: string): Promise<{
  items: ReportSummary[];
  nextCursor: string | null;
}> {
  const raw = await apiClient.get<any>('/api/v1/me/reports', {
    auth: 'required',
    params: { cursor },
  });
  const items = Array.isArray(raw) ? raw : raw.items ?? raw.data ?? [];
  return {
    items: items.map(mapSummary),
    nextCursor: Array.isArray(raw) ? null : raw.nextCursor ?? null,
  };
}

function mapDetail(raw: any): ReportDetail {
  const core = raw.report ?? raw;
  const summary = mapSummary({
    ...core,
    reason: raw.reason ?? core.reason,
    description: raw.description ?? core.description,
  });
  return {
    ...summary,
    proposedAddress: raw.proposedAddress ?? core.proposedAddress ?? null,
    proposedLatitude: asNumberOrNull(raw.proposedLatitude ?? core.proposedLatitude),
    proposedLongitude: asNumberOrNull(raw.proposedLongitude ?? core.proposedLongitude),
    requestForInformation:
      raw.requestedDetail ?? raw.requestForInformation ?? raw.moreInfoRequest ?? core.requestedDetail ?? null,
    history: (raw.history ?? raw.statusHistory ?? core.history ?? []).map(mapHistory),
    evidence: (raw.evidence ?? core.evidence ?? []).map(mapEvidence),
  };
}

export async function fetchMyReport(reportId: string): Promise<ReportDetail> {
  const raw = await apiClient.get<any>(`/api/v1/me/reports/${encodeURIComponent(reportId)}`, {
    auth: 'required',
  });
  return mapDetail(raw);
}

export async function addReportEvidence(
  reportId: string,
  input: AddReportEvidenceInput,
  userId: string
): Promise<ReportDetail> {
  const strictBody = {
    expectedVersion: input.expectedVersion,
    ...(input.description?.trim() ? { description: input.description.trim() } : {}),
    ...(input.linkedSubmissionId ? { linkedSubmissionId: input.linkedSubmissionId } : {}),
  };
  const raw = await apiClient.postIdempotent<any>(
    `/api/v1/me/reports/${encodeURIComponent(reportId)}/evidence`,
    strictBody,
    `report-evidence:${userId}:${reportId}:${input.expectedVersion}`,
    { auth: 'required' }
  );
  return raw.report ? mapDetail(raw) : fetchMyReport(reportId);
}

const FEATURE_TYPE_TO_TAG: Record<string, string> = {
  Ramp: 'exterior_ramp_present',
  Elevator: 'elevator_present',
  EntranceDoor: 'door_width_ok',
  AccessibleRestroom: 'accessible_restroom_sign',
  TactilePaving: 'exterior_ramp_present',
};

export async function createReportEvidenceSubmission(params: {
  locationId: string;
  locationName?: string;
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
  uri: string;
  base64?: string;
  featureType?: AccessibilityFeatureType;
  claimedStatus?: PublishedFeatureStatus;
  description: string;
}): Promise<{ submissionId?: string; uploadedUrl?: string }> {
  try {
    const gpsLat =
      typeof params.latitude === 'number' && Number.isFinite(params.latitude)
        ? params.latitude
        : undefined;
    const gpsLng =
      typeof params.longitude === 'number' && Number.isFinite(params.longitude)
        ? params.longitude
        : undefined;
    const scopeId = await resolveLocationScopeId(params.locationId, params.featureType);
    const uploadedUrl = await uploadMediaToBackend(params.uri, params.base64, {
      locationId: params.locationId,
      scopeId: scopeId ?? undefined,
      latitude: gpsLat,
      longitude: gpsLng,
      accuracyMeters: params.accuracyMeters,
      textDescription: params.description,
    });
    const mappedTag = params.featureType
      ? (FEATURE_TYPE_TO_TAG[String(params.featureType)] ?? 'exterior_ramp_present')
      : 'exterior_ramp_present';
    const result = await submitContributionToBackend(
      {
        client_submission_id: createUuidV4(),
        location_id: params.locationId,
        feature_tags: [mappedTag],
        gps_lat: gpsLat,
        gps_lng: gpsLng,
        text_description: params.description,
      },
      {
        uploadedUrl,
        locationName: params.locationName,
        scopeId: scopeId ?? undefined,
        claimedStatus: params.claimedStatus ?? 'Limited',
      }
    );
    return { submissionId: result.submission_id, uploadedUrl };
  } catch (err) {
    console.warn('[createReportEvidenceSubmission] Failed to attach media submission:', err);
    return {};
  }
}

export async function uploadReportMedia(
  locationId: string,
  asset: ImagePickerAsset,
  _userId: string,
  deviceGps?: { latitude: number; longitude: number; accuracyMeters?: number } | null
): Promise<string> {
  const source = await fetch(asset.uri);
  if (!source.ok) throw new Error('Không thể đọc tệp minh chứng đã chọn.');
  const bytes = await source.arrayBuffer();
  if (bytes.byteLength === 0 || bytes.byteLength > 25 * 1024 * 1024) {
    throw new Error('Tệp minh chứng phải có dung lượng từ 1 byte đến 25 MB.');
  }

  const isVideo = asset.type === 'video' || /\.(mp4|mov|m4v|webm)$/i.test(asset.uri);
  const mimeType = isVideo ? 'video/mp4' : (asset.mimeType ?? 'image/jpeg');
  const nowIso = new Date().toISOString();
  const hasGps =
    deviceGps != null &&
    Number.isFinite(deviceGps.latitude) &&
    Number.isFinite(deviceGps.longitude);
  const intent = await apiClient.post<{
    mediaId: string;
    uploadUrl: string;
    method?: string;
    headers?: Record<string, string>;
  }>(
    '/api/v1/media/upload-intents',
    {
      mediaType: isVideo ? 'Video' : 'Photo',
      contentType: mimeType,
      fileSizeBytes: bytes.byteLength,
      captureMetadata: {
        source: 'InAppCamera',
        capturedAt: nowIso,
        ...(hasGps
          ? {
              position: {
                latitude: deviceGps!.latitude,
                longitude: deviceGps!.longitude,
                accuracyMeters: deviceGps!.accuracyMeters ?? 5,
                fixRecordedAt: nowIso,
              },
            }
          : {}),
        locationId,
      },
      proposedScope: { kind: 'BuildingGeneral', label: 'Toàn địa điểm' },
    },
    { auth: 'required' }
  );
  const putRes = await fetch(intent.uploadUrl, {
    method: intent.method || 'PUT',
    headers: intent.headers ?? { 'Content-Type': mimeType },
    body: bytes,
  });
  if (!putRes.ok) throw new Error(`Không thể tải minh chứng lên kho riêng tư (${putRes.status}).`);
  return intent.mediaId;
}
