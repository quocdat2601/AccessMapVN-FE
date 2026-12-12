import { Platform } from 'react-native';
import { supabase, isSupabaseConfigured } from '@/shared/lib/supabase';
import { ApiError, apiClient, createUuidV4 } from '@/shared/api/client';

export interface MediaUploadResponse {
  url: string;
  relativeUrl: string;
  fileName: string;
  size: number;
}

export interface ProposedUploadScope {
  kind: 'BuildingGeneral' | 'Entrance' | 'Floor' | 'Unit';
  label: string;
  floorNumber?: number;
}

export interface DuplicateSubmissionCandidate {
  locationId: string;
  name: string;
  address?: string | null;
}

export interface DuplicateLocationChallenge {
  status: string;
  action: string;
  candidates: DuplicateSubmissionCandidate[];
  confirmationToken: string;
}

export interface IdentityConfirmationInput {
  decision: 'UseExisting' | 'ConfirmDistinct' | 'DistinctPlace';
  confirmationToken: string;
  reason: string;
}

export interface SubmissionUserMeasurements {
  doorClearWidthCm?: number | null;
  rampHeightCm?: number | null;
  rampLengthCm?: number | null;
}

export interface UploadCaptureContext {
  latitude?: number;
  longitude?: number;
  targetLatitude?: number;
  targetLongitude?: number;
  accuracyMeters?: number;
  locationId?: string;
  scopeId?: string;
  textDescription?: string;
  proposedScope?: ProposedUploadScope;
}

export interface UploadedMediaMetadata {
  mediaId: string;
  suggestionCorrelationId?: string;
}

const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uploadedMediaMetadataByUrl = new Map<string, UploadedMediaMetadata>();
let lastUploadIntentError: string | null = null;

function sanitizeControlText(value?: string): string | undefined {
  if (!value) return undefined;
  const cleaned = value
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return cleaned.length > 0 ? cleaned : undefined;
}

const FEATURE_TAG_TO_BACKEND_TYPE: Record<string, string> = {
  exterior_ramp_present: 'Ramp',
  ramp_slope_comfortable: 'Ramp',
  elevator_present: 'Elevator',
  elevator_accessible: 'Elevator',
  door_width_ok: 'EntranceDoor',
  door_threshold_flat: 'EntranceDoor',
  door_lever_handle: 'EntranceDoor',
  door_detected: 'EntranceDoor',
  door_width_compliant: 'EntranceDoor',
  accessible_restroom_sign: 'AccessibleRestroom',
  restroom_accessible_stall: 'AccessibleRestroom',
  restroom_grab_bars: 'AccessibleRestroom',
  restroom_sink_clearance: 'AccessibleRestroom',
};

export function getUploadedMediaMetadata(url: string): UploadedMediaMetadata | undefined {
  return uploadedMediaMetadataByUrl.get(url);
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binaryString = atob(base64.replace(/\s/g, ''));
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

async function resolveBase64(uri: string, existingBase64?: string): Promise<string | undefined> {
  if (existingBase64 && existingBase64.trim().length > 0) {
    return existingBase64;
  }
  if (typeof FileReader === 'undefined') {
    return undefined;
  }
  try {
    const res = await fetch(uri);
    const blob = await res.blob();
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = reader.result as string;
        if (typeof result === 'string') {
          const comma = result.indexOf(',');
          resolve(comma >= 0 ? result.substring(comma + 1) : result);
        } else {
          resolve(undefined);
        }
      };
      reader.onerror = () => resolve(undefined);
      reader.readAsDataURL(blob);
    });
  } catch {
    return undefined;
  }
}

function getMediaFileInfo(uri: string): { ext: string; mimeType: string; isVideo: boolean } {
  const cleanPath = uri.split('?')[0].toLowerCase();
  if (cleanPath.endsWith('.mp4') || cleanPath.endsWith('.mov') || cleanPath.endsWith('.m4v') || cleanPath.endsWith('.webm')) {
    return { ext: 'mp4', mimeType: 'video/mp4', isVideo: true };
  }
  if (cleanPath.endsWith('.png')) {
    return { ext: 'png', mimeType: 'image/png', isVideo: false };
  }
  return { ext: 'jpg', mimeType: 'image/jpeg', isVideo: false };
}

function isClientValidationApiError(err: unknown): err is ApiError {
  return err instanceof ApiError && (err.status === 401 || err.status === 413 || err.status === 422);
}

/**
 * Uploads a local photo/video via Contract B Upload-Intents (AccessMapVN-Backend)
 * or falls back to Supabase Cloud Storage / legacy backend multipart upload.
 * Returns the uploaded media URL.
 */
async function tryUploadViaBackendIntent(
  fileBody: Uint8Array,
  fileSizeBytes: number,
  mimeType: string,
  isVideo: boolean,
  captureContext?: UploadCaptureContext,
  skipBatchAiCalls: boolean = false
): Promise<string | null> {
  lastUploadIntentError = null;
  const nowIso = new Date().toISOString();
  const hasGps = captureContext?.latitude != null && captureContext?.longitude != null;
  const lat = captureContext?.latitude;
  const lng = captureContext?.longitude;
  const proposedLat = captureContext?.targetLatitude ?? lat;
  const proposedLng = captureContext?.targetLongitude ?? lng;
  const hasProposedPosition = proposedLat != null && proposedLng != null;
  const hasLocationUuid = Boolean(
    captureContext?.locationId && UUID_V4_RE.test(captureContext.locationId)
  );

  const hasScopeUuid = Boolean(
    captureContext?.scopeId && UUID_V4_RE.test(captureContext.scopeId)
  );

  try {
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
        fileSizeBytes,
        captureMetadata: {
          source: 'InAppCamera',
          capturedAt: nowIso,
          ...(hasGps
            ? {
                position: {
                  latitude: lat,
                  longitude: lng,
                  accuracyMeters: captureContext?.accuracyMeters ?? 5,
                  fixRecordedAt: nowIso,
                },
              }
            : {}),
          ...(hasLocationUuid
            ? { locationId: captureContext!.locationId }
            : hasProposedPosition
              ? { proposedPlacePosition: { latitude: proposedLat, longitude: proposedLng } }
              : {}),
        },
        ...(hasScopeUuid
          ? { scopeId: captureContext!.scopeId }
          : { proposedScope: captureContext?.proposedScope ?? { kind: 'BuildingGeneral', label: 'Toàn địa điểm' } }),
      },
      { auth: 'required' }
    );

    if (!intent?.mediaId || !intent?.uploadUrl) {
      lastUploadIntentError = 'Phản hồi cấp phép tải ảnh không hợp lệ';
      return null;
    }

    const putRes = await fetch(intent.uploadUrl, {
      method: intent.method || 'PUT',
      headers: intent.headers ?? { 'Content-Type': mimeType },
      body: fileBody as unknown as BodyInit,
    });
    if (!putRes.ok) {
      const errBody = await putRes.text().catch(() => '');
      lastUploadIntentError = `HTTP ${putRes.status} khi tải ảnh lên lưu trữ`;
      console.warn(
        '[tryUploadViaBackendIntent] Storage PUT failed:',
        putRes.status,
        errBody.slice(0, 300)
      );
      return null;
    }

    // Best-effort owned pre-scan & AI suggestions correlation for AccessMapVN-Backend
    let suggestionCorrelationId: string | undefined;
    if (!skipBatchAiCalls) {
      const cleanText = sanitizeControlText(captureContext?.textDescription);
      await apiClient
        .post(
          '/api/v1/submissions/pre-scan',
          {
            mediaIds: [intent.mediaId],
            textDescription: cleanText,
          },
          { auth: 'required' }
        )
        .catch(() => null);

      const suggRes = await apiClient
        .post<{ correlationId?: string }>(
          '/api/v1/ai/suggestions',
          {
            mediaIds: [intent.mediaId],
            textDescription: cleanText,
          },
          { auth: 'required' }
        )
        .catch(() => null);
      suggestionCorrelationId = suggRes?.correlationId;
    }

    const cleanUrl = intent.uploadUrl.split('?')[0];
    const meta: UploadedMediaMetadata = {
      mediaId: intent.mediaId,
      suggestionCorrelationId,
    };
    uploadedMediaMetadataByUrl.set(cleanUrl, meta);
    uploadedMediaMetadataByUrl.set(intent.mediaId, meta);
    return cleanUrl;
  } catch (err) {
    if (isClientValidationApiError(err)) throw err;
    lastUploadIntentError = err instanceof Error ? err.message : 'UPLOAD_INTENT_FAILED';
    console.warn('[tryUploadViaBackendIntent] FAILED:', err);
    return null;
  }
}

export async function uploadMediaToBackend(
  uri: string,
  base64?: string,
  captureContext?: UploadCaptureContext,
  skipBatchAiCalls: boolean = false
): Promise<string> {
  const { ext, mimeType, isVideo } = getMediaFileInfo(uri);
  const fileName = `${Date.now()}_${Math.random().toString(36).substring(2, 9)}.${ext}`;

  let binaryBody: Uint8Array | undefined;

  try {
    const localRes = await fetch(uri);
    if (localRes.ok) {
      const buffer = await localRes.arrayBuffer();
      if (buffer.byteLength > 0) {
        binaryBody = new Uint8Array(buffer);
      }
    }
  } catch {
    // Fallback to base64 decoding below when native file fetch is unavailable
  }

  let effectiveBase64: string | undefined;
  if (!binaryBody) {
    effectiveBase64 = isVideo ? undefined : await resolveBase64(uri, base64);
    if (effectiveBase64) {
      binaryBody = base64ToUint8Array(effectiveBase64);
    }
  }

  // 0. Try AccessMapVN-Backend signed upload-intent flow when media bytes are readable
  if (binaryBody && binaryBody.byteLength > 0) {
    const intentUrl = await tryUploadViaBackendIntent(
      binaryBody,
      binaryBody.byteLength,
      mimeType,
      isVideo,
      captureContext,
      skipBatchAiCalls
    );
    if (intentUrl) return intentUrl;
  } else {
    lastUploadIntentError = 'Không đọc được dữ liệu ảnh/video cục bộ';
  }

  if (!isVideo && !effectiveBase64) {
    effectiveBase64 = await resolveBase64(uri, base64);
    if (!binaryBody && effectiveBase64) {
      binaryBody = base64ToUint8Array(effectiveBase64);
    }
  }

  // 1. Try Supabase Storage first (Cloud storage accessible by everyone globally)
  if (isSupabaseConfigured && (isVideo || effectiveBase64)) {
    try {
      const fileBody = binaryBody;
      if (fileBody) {
        const { data, error } = await supabase.storage
          .from('contributions-media')
          .upload(fileName, fileBody, {
            contentType: mimeType,
            cacheControl: '31536000',
            upsert: true,
          });

        if (!error && data) {
          const { data: publicUrlData } = supabase.storage
            .from('contributions-media')
            .getPublicUrl(fileName);

          if (publicUrlData?.publicUrl) {
            return publicUrlData.publicUrl;
          }
        }
      }
    } catch (e) {
      console.warn('[uploadMediaToBackend] Supabase storage upload failed, falling back to backend', e);
    }
  }

  // 2. Fallback: return original uri if Supabase & backend intent both failed
  return uri;
}

export interface BatchMediaUploadItem {
  uri: string;
  base64?: string;
}

export interface BatchMediaUploadResult {
  uploadedUrls: string[];
  mediaIds: string[];
  suggestionCorrelationId?: string;
}

/**
 * Uploads 1..3 media files (photos/videos) to MinIO via Upload-Intents,
 * then runs a single batch pre-scan and AI suggestions correlation for all mediaIds.
 */
export async function uploadMediaBatchToBackend(
  items: BatchMediaUploadItem[],
  captureContext?: UploadCaptureContext,
  onProgress?: (completed: number, total: number) => void
): Promise<BatchMediaUploadResult> {
  const bounded = items.slice(0, 3);
  const uploadedUrls: string[] = [];
  const mediaIds: string[] = [];

  for (let i = 0; i < bounded.length; i++) {
    const item = bounded[i];
    onProgress?.(i, bounded.length);
    const url =
      item.uri.startsWith('file:') || item.uri.startsWith('content:')
        ? await uploadMediaToBackend(item.uri, item.base64, captureContext, true)
        : item.uri;
    uploadedUrls.push(url);
    const meta = getUploadedMediaMetadata(url);
    if (meta?.mediaId && !mediaIds.includes(meta.mediaId)) {
      mediaIds.push(meta.mediaId);
    }
    onProgress?.(i + 1, bounded.length);
  }

  let suggestionCorrelationId: string | undefined;
  if (mediaIds.length > 0) {
    const cleanText = sanitizeControlText(captureContext?.textDescription);
    await apiClient
      .post(
        '/api/v1/submissions/pre-scan',
        {
          mediaIds,
          textDescription: cleanText,
        },
        { auth: 'required' }
      )
      .catch(() => null);

    const suggRes = await apiClient
      .post<{ correlationId?: string }>(
        '/api/v1/ai/suggestions',
        {
          mediaIds,
          textDescription: cleanText,
        },
        { auth: 'required' }
      )
      .catch(() => null);

    suggestionCorrelationId = suggRes?.correlationId;
    if (suggestionCorrelationId) {
      for (const url of uploadedUrls) {
        const existing = getUploadedMediaMetadata(url);
        if (existing) {
          const updated: UploadedMediaMetadata = {
            ...existing,
            suggestionCorrelationId,
          };
          uploadedMediaMetadataByUrl.set(url.split('?')[0], updated);
          uploadedMediaMetadataByUrl.set(existing.mediaId, updated);
        }
      }
    }
  }

  return { uploadedUrls, mediaIds, suggestionCorrelationId };
}

export async function submitContributionToBackend(
  legacyPayload: {
    client_submission_id: string;
    location_id: string;
    feature_tags: string[];
    gps_lat?: number;
    gps_lng?: number;
    text_description?: string;
    [key: string]: unknown;
  },
  options: {
    uploadedUrl?: string;
    uploadedUrls?: string[];
    mediaIds?: string[];
    suggestionCorrelationId?: string;
    locationName?: string;
    targetLatitude?: number;
    targetLongitude?: number;
    scopeId?: string;
    proposedScope?: ProposedUploadScope;
    claimedStatus?: 'Available' | 'Limited' | 'NotAvailable' | 'Unknown';
    userMeasurements?: SubmissionUserMeasurements | null;
    identityConfirmation?: IdentityConfirmationInput;
    trainingConsent?: boolean;
  }
): Promise<{
  submission_id?: string;
  submission_code?: string;
  status?: string;
  points_awarded?: number;
  message?: string;
  conflict_challenge?: DuplicateLocationChallenge;
}> {
  const urlCandidates = [
    ...(options.uploadedUrls ?? []),
    ...(options.uploadedUrl ? [options.uploadedUrl] : []),
  ];
  const resolvedMediaIds: string[] = [];
  let resolvedCorrelationId = options.suggestionCorrelationId;

  for (const id of options.mediaIds ?? []) {
    if (id && !resolvedMediaIds.includes(id)) resolvedMediaIds.push(id);
  }
  for (const url of urlCandidates) {
    const meta = getUploadedMediaMetadata(url);
    if (meta?.mediaId && !resolvedMediaIds.includes(meta.mediaId)) {
      resolvedMediaIds.push(meta.mediaId);
    }
    if (!resolvedCorrelationId && meta?.suggestionCorrelationId) {
      resolvedCorrelationId = meta.suggestionCorrelationId;
    }
  }
  const boundedMediaIds = resolvedMediaIds.slice(0, 3);
  const operationId = `submission-create:${legacyPayload.client_submission_id}`;

  if (boundedMediaIds.length > 0) {
    type CriterionObsPayload = {
      criterionCode: string;
      values: Record<string, number | boolean | string>;
      measurementMethod: string;
      evidenceRefs: Array<{ mediaId: string }>;
    };
    const allEvidenceRefs = boundedMediaIds.map((mediaId) => ({ mediaId }));
    const cleanTextDescription = sanitizeControlText(legacyPayload.text_description);
    const claims: Array<{
      featureType: string;
      claimedStatus: string;
      description?: string;
      criterionObservations?: CriterionObsPayload[];
    }> = [];
    const seenTypes = new Set<string>();
    const measurements = options.userMeasurements;
    for (const tag of legacyPayload.feature_tags || []) {
      const mapped = FEATURE_TAG_TO_BACKEND_TYPE[tag];
      if (!mapped || seenTypes.has(mapped)) continue;
      seenTypes.add(mapped);

      const criterionObservations: CriterionObsPayload[] = [];
      if (
        mapped === 'Ramp' &&
        measurements?.rampHeightCm != null &&
        measurements.rampHeightCm >= 0 &&
        measurements?.rampLengthCm != null &&
        measurements.rampLengthCm > 0
      ) {
        criterionObservations.push({
          criterionCode: 'RAMP_SLOPE',
          values: {
            riseMm: Math.round(measurements.rampHeightCm * 10),
            runMm: Math.round(measurements.rampLengthCm * 10),
          },
          measurementMethod: 'DirectMeasurement',
          evidenceRefs: allEvidenceRefs,
        });
      } else if (
        mapped === 'EntranceDoor' &&
        measurements?.doorClearWidthCm != null &&
        measurements.doorClearWidthCm >= 0
      ) {
        criterionObservations.push({
          criterionCode: 'ENTRANCE_CLEAR_WIDTH',
          values: {
            clearWidthMm: Math.round(measurements.doorClearWidthCm * 10),
          },
          measurementMethod: 'DirectMeasurement',
          evidenceRefs: allEvidenceRefs,
        });
      }

      claims.push({
        featureType: mapped,
        claimedStatus: options.claimedStatus ?? 'Available',
        description: cleanTextDescription,
        ...(criterionObservations.length > 0 ? { criterionObservations } : {}),
      });
    }
    if (claims.length === 0) {
      claims.push({
        featureType: 'Ramp',
        claimedStatus: 'Unknown',
        description: cleanTextDescription,
      });
    }

    const hasUuidLocation = UUID_V4_RE.test(legacyPayload.location_id);
    const hasUuidScope = Boolean(options.scopeId && UUID_V4_RE.test(options.scopeId));
    const resolvedConfirmation =
      !hasUuidLocation &&
      options.identityConfirmation &&
      options.identityConfirmation.decision !== 'UseExisting'
        ? {
            decision:
              options.identityConfirmation.decision === 'ConfirmDistinct'
                ? 'DistinctPlace'
                : options.identityConfirmation.decision,
            confirmationToken: options.identityConfirmation.confirmationToken,
            reason: options.identityConfirmation.reason,
          }
        : undefined;

    const contractBBody = {
      mediaIds: boundedMediaIds,
      accessibilityClaims: claims,
      ...(hasUuidLocation
        ? { locationId: legacyPayload.location_id }
        : {
            placeName: options.locationName || 'Địa điểm khảo sát',
            latitude: options.targetLatitude ?? legacyPayload.gps_lat,
            longitude: options.targetLongitude ?? legacyPayload.gps_lng,
            positionSource: 'ManualPin',
          }),
      ...(hasUuidScope
        ? { scopeId: options.scopeId }
        : { proposedScope: options.proposedScope ?? { kind: 'BuildingGeneral', label: 'Toàn địa điểm' } }),
      textDescription: cleanTextDescription,
      ...(resolvedCorrelationId
        ? { suggestionCorrelationId: resolvedCorrelationId }
        : {}),
      ...(resolvedConfirmation ? { identityConfirmation: resolvedConfirmation } : {}),
      trainingConsent: Boolean(options.trainingConsent),
    };

    try {
      const res = await apiClient.postIdempotent<{
        submissionId?: string;
        submissionCode?: string;
        status?: string;
        message?: string;
      }>('/api/v1/submissions', contractBBody, operationId, { auth: 'required' });

      return {
        submission_id: res?.submissionId,
        submission_code: res?.submissionCode,
        status: res?.status,
        points_awarded: 0,
        message: res?.message,
      };
    } catch (err: any) {
      if (
        err?.status === 409 &&
        err?.data &&
        Array.isArray(err.data.candidates) &&
        typeof err.data.confirmationToken === 'string'
      ) {
        return {
          conflict_challenge: err.data as DuplicateLocationChallenge,
        };
      }
      throw err;
    }
  }

  throw new Error(
    lastUploadIntentError
      ? `Không thể tải ảnh minh chứng lên máy chủ (${lastUploadIntentError}).`
      : 'Không thể tải ảnh minh chứng lên máy chủ lưu trữ. Vui lòng thử lại.'
  );
}

/**
 * Resubmit an existing submission in AwaitingMoreInfo status with 1-3 fresh media files
 * and updated QCVN accessibility claims via POST /api/v1/submissions/{id}/resubmit.
 */
export async function resubmitContributionToBackend(
  submissionId: string,
  legacyPayload: {
    feature_tags: string[];
    text_description: string;
  },
  options: {
    uploadedUrls?: string[];
    mediaIds?: string[];
    expectedRevision?: number;
    contributorNote?: string;
    claimedStatus?: 'Available' | 'Limited' | 'NotAvailable' | 'Unknown';
    userMeasurements?: {
      doorClearWidthCm?: number;
      rampHeightCm?: number;
      rampLengthCm?: number;
    } | null;
  } = {}
): Promise<{
  submission_id: string;
  submission_code?: string;
  status: string;
  revision: number;
  resubmission_count: number;
  message?: string;
}> {
  const candidateUrls =
    options.uploadedUrls && options.uploadedUrls.length > 0 ? options.uploadedUrls : [];
  const resolvedMediaIds: string[] = [];
  if (options.mediaIds && options.mediaIds.length > 0) {
    for (const id of options.mediaIds) {
      if (id && !resolvedMediaIds.includes(id)) resolvedMediaIds.push(id);
    }
  } else {
    for (const url of candidateUrls) {
      const m = uploadedMediaMetadataByUrl.get(url);
      if (m?.mediaId && !resolvedMediaIds.includes(m.mediaId)) {
        resolvedMediaIds.push(m.mediaId);
      }
    }
  }

  const boundedMediaIds = resolvedMediaIds.slice(0, 3);
  if (boundedMediaIds.length === 0) {
    throw new Error(
      lastUploadIntentError
        ? `Không thể nộp lại hồ sơ vì tải minh chứng thất bại (${lastUploadIntentError}).`
        : 'Cần ít nhất 1 ảnh hoặc video minh chứng hợp lệ để nộp lại hồ sơ.'
    );
  }

  const statusDetail = await apiClient.get<{
    submission?: {
      version?: number;
      revision?: number;
      resubmissionCount?: number;
    };
  }>(`/api/v1/submissions/${encodeURIComponent(submissionId)}/status`, {
    auth: 'required',
  });

  const expectedVersion = statusDetail?.submission?.version;
  const expectedRevision =
    statusDetail?.submission?.revision ?? options.expectedRevision ?? 1;

  if (!expectedVersion || expectedVersion <= 0) {
    throw new Error('Không lấy được phiên bản hiện tại của hồ sơ để nộp lại. Vui lòng thử lại.');
  }

  type CriterionObsPayload = {
    criterionCode: string;
    values: Record<string, number>;
    measurementMethod: string;
    evidenceRefs: Array<{ mediaId: string }>;
  };
  const allEvidenceRefs = boundedMediaIds.map((mediaId) => ({ mediaId }));
  const cleanTextDescription = sanitizeControlText(legacyPayload.text_description);
  const cleanContributorNote =
    sanitizeControlText(options.contributorNote) ??
    cleanTextDescription ??
    'Đã bổ sung minh chứng mới theo yêu cầu kiểm duyệt viên.';

  const claims: Array<{
    featureType: string;
    claimedStatus: string;
    description?: string;
    criterionObservations?: CriterionObsPayload[];
  }> = [];
  const seenTypes = new Set<string>();
  const measurements = options.userMeasurements;

  for (const tag of legacyPayload.feature_tags || []) {
    const mapped = FEATURE_TAG_TO_BACKEND_TYPE[tag];
    if (!mapped || seenTypes.has(mapped)) continue;
    seenTypes.add(mapped);

    const criterionObservations: CriterionObsPayload[] = [];
    if (
      mapped === 'Ramp' &&
      measurements?.rampHeightCm != null &&
      measurements.rampHeightCm >= 0 &&
      measurements?.rampLengthCm != null &&
      measurements.rampLengthCm > 0
    ) {
      criterionObservations.push({
        criterionCode: 'RAMP_SLOPE',
        values: {
          riseMm: Math.round(measurements.rampHeightCm * 10),
          runMm: Math.round(measurements.rampLengthCm * 10),
        },
        measurementMethod: 'DirectMeasurement',
        evidenceRefs: allEvidenceRefs,
      });
    } else if (
      mapped === 'EntranceDoor' &&
      measurements?.doorClearWidthCm != null &&
      measurements.doorClearWidthCm >= 0
    ) {
      criterionObservations.push({
        criterionCode: 'ENTRANCE_CLEAR_WIDTH',
        values: {
          clearWidthMm: Math.round(measurements.doorClearWidthCm * 10),
        },
        measurementMethod: 'DirectMeasurement',
        evidenceRefs: allEvidenceRefs,
      });
    }

    claims.push({
      featureType: mapped,
      claimedStatus: options.claimedStatus ?? 'Available',
      description: cleanTextDescription,
      ...(criterionObservations.length > 0 ? { criterionObservations } : {}),
    });
  }

  if (claims.length === 0) {
    claims.push({
      featureType: 'Ramp',
      claimedStatus: 'Unknown',
      description: cleanTextDescription,
    });
  }

  const operationId = createUuidV4();
  const res = await apiClient.post<{
    submissionId?: string;
    submissionCode?: string;
    status?: string;
    revision?: number;
    resubmissionCount?: number;
  }>(
    `/api/v1/submissions/${encodeURIComponent(submissionId)}/resubmit`,
    {
      expectedRevision,
      mediaIds: boundedMediaIds,
      accessibilityClaims: claims,
      textDescription: cleanTextDescription ?? null,
      contributorNote: cleanContributorNote,
    },
    {
      auth: 'required',
      idempotencyKey: operationId,
      headers: {
        'If-Match': `"${expectedVersion}"`,
      },
    }
  );

  return {
    submission_id: res?.submissionId ?? submissionId,
    submission_code: res?.submissionCode,
    status: res?.status ?? 'Submitted',
    revision: res?.revision ?? expectedRevision + 1,
    resubmission_count:
      res?.resubmissionCount ?? (statusDetail?.submission?.resubmissionCount ?? 0) + 1,
    message: `Hồ sơ (Lần gửi ${res?.revision ?? expectedRevision + 1}) đã được nộp lại và đang chờ AI thẩm định!`,
  };
}
