"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  CheckCircle2,
  GitMerge,
  History,
  Layers,
  MapPin,
  RefreshCw,
  Search,
  ShieldAlert,
} from "lucide-react";
import { ApiError, apiRequest } from "@/shared/api/api-client";
import { MutationAttempt, wf04Error } from "@/entities/community-moderation/api/wf04";
import { displayLabel, featureLabels, locationOriginLabels, locationStatusLabels, publishedStatusLabels } from "@/entities/community-moderation/lib/presentation";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/empty-state";
import { Skeleton } from "@/shared/ui/skeleton";

const SCOPE_KIND_LABELS: Record<string, string> = {
  BuildingGeneral: "Toàn công trình",
  Entrance: "Lối vào",
  Floor: "Theo tầng",
  Unit: "Khu / Phòng",
};

interface AdminLocationListItem {
  id: string;
  name: string;
  formattedAddress?: string | null;
  latitude: number;
  longitude: number;
  status: string;
  origin: string;
  metadataVersion: number;
  pendingSourceProposalCount: number;
  createdAt: string;
  updatedAt: string;
}

interface AdminLocationListResponse {
  items: AdminLocationListItem[];
  nextCursor?: string | null;
  hasMore: boolean;
}

interface AdminAccessScope {
  id: string;
  locationId: string;
  parentScopeId?: string | null;
  kind: string;
  floorNumber?: number | null;
  label: string;
  coverageStatus: string;
  latitude?: number | null;
  longitude?: number | null;
  positionStatus: string;
  positionVersion: number;
}

interface AdminLocationFeature {
  id: string;
  scopeId: string;
  featureType: string;
  currentStatus: string;
  confidence?: number | null;
  confidenceMode: string;
  version: number;
  isMergeRetired: boolean;
}

interface AdminMetadataHistoryItem {
  id: string;
  scopeId?: string | null;
  recordKind: string;
  changeType: string;
  decision?: string | null;
  sourceSubmissionId?: string | null;
  sourceReportId?: string | null;
  reason: string;
  locationVersion: number;
  effectiveAt: string;
  newValues: Record<string, unknown>;
}

interface AdminLocationDetail extends AdminLocationListItem {
  externalPlaceProvider?: string | null;
  externalPlaceId?: string | null;
  mergedIntoLocationId?: string | null;
  replacesLocationId?: string | null;
  scopes: AdminAccessScope[];
  currentFeatures: AdminLocationFeature[];
  pendingSourceProposals: AdminMetadataHistoryItem[];
  metadataHistory: AdminMetadataHistoryItem[];
}

interface LocationMergeConflict {
  sourceFeatureId: string;
  sourceScopeId: string;
  sourceScopeLabel: string;
  targetFeatureId: string;
  targetScopeId: string;
  targetScopeLabel: string;
  featureType: string;
  sourceStatus: string;
  targetStatus: string;
}

interface LocationMergePreview {
  sourceLocation: AdminLocationListItem;
  targetLocation: AdminLocationListItem;
  potentialConflicts: LocationMergeConflict[];
  affectedLocationCount: number;
  affectedScopeCount: number;
  affectedFeatureCount: number;
  affectedFavoriteCount: number;
  affectedAccountCount: number;
  mergeToken: string;
  tokenExpiresAt: string;
}

function statusBadgeVariant(status: string): "teal" | "amber" | "red" | "blue" | "neutral" {
  switch (status) {
    case "Active":
      return "teal";
    case "Provisional":
      return "amber";
    case "Closed":
    case "Hidden":
      return "red";
    case "Merged":
      return "blue";
    default:
      return "neutral";
  }
}

function LocationPicker({ selectedId, value, onChange }: {
  selectedId: string;
  value: string;
  onChange: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<AdminLocationListItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (query.trim().length < 2) return;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams({ q: query.trim(), limit: "20" });
        if (cursor) params.set("cursor", cursor);
        const result = await apiRequest<AdminLocationListResponse>(`/api/v1/admin/locations?${params}`);
        if (!cancelled) {
          setItems(result.data.items.filter((item) => item.id !== selectedId && (item.status === "Active" || item.status === "Provisional")));
          setNextCursor(result.data.nextCursor ?? null);
          setError(null);
        }
      } catch (cause) {
        if (!cancelled) {
          setItems([]);
          setNextCursor(null);
          setError(cause instanceof Error ? cause.message : "Không thể tìm địa điểm.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 300);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [query, cursor, selectedId]);

  return (
    <div className="space-y-2">
      <input
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setCursor(null);
          setItems([]);
          setNextCursor(null);
          setError(null);
          onChange("");
        }}
        placeholder="Tìm địa điểm theo tên hoặc địa chỉ..."
        className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs"
      />
      {query.trim().length >= 2 && (
        <>
          <select value={value} onChange={(event) => onChange(event.target.value)} className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs">
            <option value="">{loading ? "Đang tìm..." : "Chọn địa điểm"}</option>
            {items.map((item) => <option key={item.id} value={item.id}>{item.name} — {item.formattedAddress || "Chưa có địa chỉ"}</option>)}
          </select>
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{error || (!loading && items.length === 0 ? "Không có địa điểm phù hợp trên trang này." : "")}</span>
            <div className="flex gap-2">
              {cursor && <button type="button" onClick={() => { setCursor(null); setItems([]); setNextCursor(null); onChange(""); }} className="text-teal-700">Trang đầu</button>}
              {nextCursor && <button type="button" onClick={() => { setCursor(nextCursor); setItems([]); setNextCursor(null); onChange(""); }} className="text-teal-700">Trang tiếp</button>}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

interface LocationComment {
  id: string;
  userId: string;
  authorDisplayName: string;
  content: string;
  version: number;
  createdAt: string;
}

interface AdminMediaItem {
  mediaId: string;
  url: string;
  contentType: string;
  observedAt: string | null;
  contributorId: string;
  contributorName: string;
  featureTypes: string[];
  hidden: boolean;
}

function LocationMedia({ locationId, status, reloadToken, onChanged }: {
  locationId: string;
  status: string;
  reloadToken: number;
  onChanged: () => void;
}) {
  const [media, setMedia] = useState<AdminMediaItem[]>([]);
  const [version, setVersion] = useState<number | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mediaReload, setMediaReload] = useState(0);
  const attempt = useRef(new MutationAttempt());

  useEffect(() => {
    let cancelled = false;
    if (status !== "Active") return;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const result = await apiRequest<{ metadataVersion: number; items: AdminMediaItem[] }>(
          `/api/v1/admin/locations/${encodeURIComponent(locationId)}/public-media`,
        );
        if (!cancelled) { setMedia(result.data.items); setVersion(result.data.metadataVersion); }
      } catch (cause) {
        if (!cancelled) { setMedia([]); setVersion(null); setError(wf04Error(cause)); }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => { cancelled = true; };
  }, [locationId, status, reloadToken, mediaReload]);

  async function changeVisibility(item: AdminMediaItem) {
    if (version === null) return;
    if (reason.trim().length < 10 || reason.trim().length > 500) {
      setError("Lý do cần từ 10 đến 500 ký tự.");
      return;
    }
    const body = { hidden: !item.hidden, expectedMetadataVersion: version, reason: reason.trim() };
    setBusy(true);
    setError(null);
    try {
      const result = await attempt.current.run(`media:${locationId}:${item.mediaId}`, body, (idempotencyKey) =>
        apiRequest(`/api/v1/admin/locations/${encodeURIComponent(locationId)}/media/${encodeURIComponent(item.mediaId)}/visibility`, {
          method: "POST", body, idempotencyKey,
        }));
      if (!result) return;
      setSelected(null);
      setReason("");
      onChanged();
    } catch (cause) {
      setError(wf04Error(cause));
    } finally { setBusy(false); }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Ảnh và video công bố tại địa điểm</CardTitle>
        <CardDescription>Nội dung đang hiển thị và đã ẩn; chỉ thay đổi nội dung thuộc nguồn công bố hiện tại. Liên kết xem có thời hạn ngắn.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {status !== "Active" && <p className="text-xs text-slate-500">Chỉ quản lý ảnh khi địa điểm đang hoạt động.</p>}
        {status === "Active" && <Button type="button" size="sm" variant="outline" disabled={loading || busy} onClick={() => setMediaReload((value) => value + 1)}>Làm mới ảnh và video</Button>}
        {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
        {loading && <p className="text-xs text-slate-500">Đang tải ảnh...</p>}
        {status === "Active" && !loading && !error && media.length === 0 && <p className="text-xs text-slate-500">Không có ảnh đã duyệt.</p>}
        {status === "Active" && !loading && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {media.map((item) => (
            <div key={item.mediaId} className="space-y-2 rounded-lg border border-slate-200 p-3 text-xs">
              {item.contentType.startsWith("video/") ? (
                <video src={item.url} controls preload="metadata" className="h-36 w-full rounded-md object-contain" />
              ) : (
                // Signed URLs must not be sent through the Next image optimizer.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={item.url} alt="Ảnh minh chứng đã duyệt" className="h-36 w-full rounded-md object-cover" />
              )}
              <div className="flex items-center justify-between gap-2">
                <Link href={`/admin/nguoi-dung-uy-tin/${encodeURIComponent(item.contributorId)}`} className="font-semibold text-teal-700 hover:underline">{item.contributorName}</Link>
                <Badge variant={item.hidden ? "red" : "teal"}>{item.hidden ? "Đã ẩn" : "Đang hiển thị"}</Badge>
              </div>
              <p className="text-slate-500">{item.featureTypes.length ? item.featureTypes.map((feature) => displayLabel(featureLabels, feature)).join(", ") : "Minh chứng tiếp cận"}</p>
              {selected === item.mediaId ? (
                <div className="space-y-2">
                  <input value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} placeholder="Lý do (10–500 ký tự)" className="h-9 w-full rounded-lg border border-slate-200 px-3" />
                  <div className="flex gap-2">
                    <Button type="button" size="sm" disabled={busy} onClick={() => void changeVisibility(item)}>Xác nhận</Button>
                    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => { setSelected(null); setReason(""); }}>Hủy</Button>
                  </div>
                </div>
              ) : <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => { setSelected(item.mediaId); setReason(""); }}>{item.hidden ? "Hiện lại" : "Ẩn nội dung"}</Button>}
            </div>
          ))}
        </div>}
      </CardContent>
    </Card>
  );
}

function LocationComments({ locationId }: { locationId: string }) {
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<LocationComment[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [reload, setReload] = useState(0);
  const [reason, setReason] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const attempt = useRef(new MutationAttempt());

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const params = new URLSearchParams({ locationId, status: "Visible", page: String(page), pageSize: "20" });
        const result = await apiRequest<{ items: LocationComment[]; totalPages: number }>(`/api/v1/admin/comments?${params}`);
        if (!cancelled) {
          if (page > result.data.totalPages) {
            setPage(result.data.totalPages);
            return;
          }
          setItems(result.data.items);
          setTotalPages(result.data.totalPages);
          setError(null);
        }
      } catch (cause) {
        if (!cancelled) { setItems([]); setError(wf04Error(cause)); }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => { cancelled = true; };
  }, [locationId, page, reload]);

  async function hide(comment: LocationComment) {
    const trimmed = reason.trim();
    if (trimmed.length < 10 || trimmed.length > 1500) {
      setError("Lý do ẩn bình luận phải có từ 10 đến 1500 ký tự.");
      return;
    }
    const body = { decision: "Hide", expectedVersion: comment.version, reason: trimmed };
    setBusy(true);
    setError(null);
    try {
      const result = await attempt.current.run(`comment:${locationId}:${comment.id}`, body, (idempotencyKey) =>
        apiRequest(`/api/v1/admin/locations/${encodeURIComponent(locationId)}/comments/${encodeURIComponent(comment.id)}/moderation`, {
          method: "POST", body, idempotencyKey,
        }));
      if (!result) return;
      setSelected(null);
      setReason("");
      setReload((value) => value + 1);
    } catch (cause) {
      setError(wf04Error(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Bình luận đã duyệt tại địa điểm</CardTitle>
        <CardDescription>Gồm cả phản hồi; phản hồi của bình luận gốc đã ẩn có thể không xuất hiện trên bản đồ.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Link href="/admin/binh-luan-cong-dong" className="text-xs font-medium text-teal-700 hover:underline">Mở trang kiểm duyệt bình luận</Link>
        {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
        {loading && <p className="text-xs text-slate-500">Đang tải bình luận...</p>}
        {!loading && !error && items.length === 0 && <p className="text-xs text-slate-500">Không có bình luận đã duyệt trên trang này.</p>}
        {!loading && !error && items.map((comment) => (
          <div key={comment.id} className="space-y-2 rounded-lg border border-slate-200 p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <Link href={`/admin/nguoi-dung-uy-tin/${encodeURIComponent(comment.userId)}`} className="font-semibold text-teal-700 hover:underline">{comment.authorDisplayName}</Link>
              <span className="text-slate-500">{new Date(comment.createdAt).toLocaleString("vi-VN")}</span>
            </div>
            <p className="whitespace-pre-wrap break-words text-slate-800">{comment.content}</p>
            {selected === comment.id ? (
              <div className="space-y-2">
                <input value={reason} onChange={(event) => setReason(event.target.value)} maxLength={1500} placeholder="Lý do ẩn (10–1500 ký tự)" className="h-9 w-full rounded-lg border border-slate-200 px-3" />
                <div className="flex gap-2">
                  <Button type="button" size="sm" disabled={busy} onClick={() => void hide(comment)}>Xác nhận ẩn</Button>
                  <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => { setSelected(null); setReason(""); }}>Hủy</Button>
                </div>
              </div>
            ) : <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => { setSelected(comment.id); setReason(""); }}>Ẩn bình luận</Button>}
          </div>
        ))}
        <div className="flex items-center justify-between text-xs text-slate-500">
          <Button type="button" size="sm" variant="outline" disabled={page <= 1 || busy || loading} onClick={() => setPage((value) => value - 1)}>Trang trước</Button>
          <span>Trang {page} / {totalPages}</span>
          <Button type="button" size="sm" variant="outline" disabled={page >= totalPages || busy || loading} onClick={() => setPage((value) => value + 1)}>Trang sau</Button>
        </div>
      </CardContent>
    </Card>
  );
}

export default function AdminLocationsPage() {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [pendingOnly, setPendingOnly] = useState(false);
  const [cursor, setCursor] = useState<string | null>(null);
  const [cursorHistory, setCursorHistory] = useState<(string | null)[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);

  const [locations, setLocations] = useState<AdminLocationListItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminLocationDetail | null>(null);

  const [isLoadingList, setIsLoadingList] = useState(true);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  const mutationAttempt = useRef(new MutationAttempt());

  // Metadata patch state
  const [metaName, setMetaName] = useState("");
  const [metaAddress, setMetaAddress] = useState("");
  const [metaLat, setMetaLat] = useState("");
  const [metaLng, setMetaLng] = useState("");
  const [metaReason, setMetaReason] = useState("");

  // Scope position patch state
  const [editingScope, setEditingScope] = useState<AdminAccessScope | null>(null);
  const [scopeLat, setScopeLat] = useState("");
  const [scopeLng, setScopeLng] = useState("");
  const [scopeReason, setScopeReason] = useState("");

  // Lifecycle state
  const [lifecycleReason, setLifecycleReason] = useState("");
  const [restoreStatusNeeded, setRestoreStatusNeeded] = useState(false);
  const [restoreStatus, setRestoreStatus] = useState<"" | "Active" | "Provisional">("");

  // Merge state
  const [mergeTargetId, setMergeTargetId] = useState("");
  const [mergePreview, setMergePreview] = useState<LocationMergePreview | null>(null);
  const [conflictDecisions, setConflictDecisions] = useState<Record<string, string>>({});
  const [mergeReason, setMergeReason] = useState("");

  const triggerReload = useCallback(() => {
    setReloadToken((prev) => prev + 1);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setLifecycleReason("");
      setRestoreStatusNeeded(false);
      setRestoreStatus("");
      setActionError(null);
      setActionSuccess(null);
      setMergeTargetId("");
      setMergePreview(null);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [selectedId]);

  useEffect(() => {
    let cancelled = false;

    async function fetchList() {
      setIsLoadingList(true);
      try {
        const params = new URLSearchParams({ limit: "20" });
        if (search.trim()) params.set("q", search.trim());
        if (statusFilter) params.set("status", statusFilter);
        if (pendingOnly) params.set("hasPendingSourceChanges", "true");
        if (cursor) params.set("cursor", cursor);

        const res = await apiRequest<AdminLocationListResponse>(`/api/v1/admin/locations?${params.toString()}`);
        if (!cancelled) {
          const items = res.data.items ?? [];
          setLocations(items);
          setNextCursor(res.data.nextCursor ?? null);
          setListError(null);
          setSelectedId((prev) => {
            if (items.length === 0) return prev;
            if (!prev || !items.some((x) => x.id === prev)) return items[0].id;
            return prev;
          });
        }
      } catch (cause) {
        if (!cancelled) {
          setListError(cause instanceof Error ? cause.message : "Không thể tải danh sách địa điểm.");
        }
      } finally {
        if (!cancelled) setIsLoadingList(false);
      }
    }

    void fetchList();
    return () => {
      cancelled = true;
    };
  }, [search, statusFilter, pendingOnly, cursor, reloadToken]);

  useEffect(() => {
    if (!selectedId) {
      return;
    }

    let cancelled = false;
    async function fetchDetail() {
      try {
        const res = await apiRequest<AdminLocationDetail>(`/api/v1/admin/locations/${encodeURIComponent(selectedId!)}`);
        if (!cancelled) {
          const d = res.data;
          setDetail(d);
          setMetaName(d.name);
          setMetaAddress(d.formattedAddress ?? "");
          setMetaLat(String(d.latitude));
          setMetaLng(String(d.longitude));
          setMergePreview(null);
        }
      } catch {
        if (!cancelled) setDetail(null);
      } finally {
        if (!cancelled) setIsLoadingDetail(false);
      }
    }

    void fetchDetail();
    return () => {
      cancelled = true;
    };
  }, [selectedId, reloadToken]);

  async function handleMetadataSubmit(event: FormEvent) {
    event.preventDefault();
    if (!detail) return;
    setActionError(null);
    setActionSuccess(null);

    if (metaReason.trim().length < 10) {
      setActionError("Lý do cập nhật thông tin địa điểm cần ít nhất 10 ký tự.");
      return;
    }

    setIsSubmitting(true);
    try {
      const latNum = Number(metaLat);
      const lngNum = Number(metaLng);
      if (!metaLat.trim() || !metaLng.trim() || !Number.isFinite(latNum) || !Number.isFinite(lngNum)) {
        setActionError("Tọa độ địa điểm không hợp lệ.");
        return;
      }
      const body = {
          sourceProposalId: null,
          sourceReportId: null,
          sourceSubmissionId: null,
          decision: "Approve",
          name: metaName.trim() || null,
          formattedAddress: metaAddress.trim() || null,
          latitude: Number.isFinite(latNum) ? latNum : null,
          longitude: Number.isFinite(lngNum) ? lngNum : null,
          confirmScopeId: null,
          expectedMetadataVersion: detail.metadataVersion,
          reason: metaReason.trim(),
      };
      const result = await mutationAttempt.current.run(`metadata:${detail.id}`, body, (idempotencyKey) =>
        apiRequest(`/api/v1/admin/locations/${encodeURIComponent(detail.id)}/metadata`, {
          method: "PATCH", body, idempotencyKey,
        }));
      if (!result) return;
      setActionSuccess("Đã lưu quyết định cập nhật thông tin địa điểm.");
      setMetaReason("");
      triggerReload();
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : "Không thể cập nhật thông tin địa điểm.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleFeatureStatusUpdate(feature: AdminLocationFeature, nextStatus: "Unknown" | "NotAvailable" | "Limited" | "Available") {
    if (!detail || feature.currentStatus === nextStatus) return;
    setActionError(null);
    setActionSuccess(null);
    setIsSubmitting(true);
    try {
      const body = {
        featureId: feature.id,
        scopeId: feature.scopeId,
        featureType: feature.featureType,
        currentStatus: nextStatus,
        reason: `Admin cập nhật trực tiếp trạng thái ${displayLabel(featureLabels, feature.featureType)} thành ${displayLabel(publishedStatusLabels, nextStatus)}.`,
      };
      const result = await mutationAttempt.current.run(`feature:${detail.id}:${feature.id}`, body, (idempotencyKey) =>
        apiRequest(`/api/v1/admin/locations/${encodeURIComponent(detail.id)}/features`, {
          method: "PATCH",
          body,
          idempotencyKey,
        }),
      );
      if (!result) return;
      setActionSuccess(
        `Đã cập nhật ${displayLabel(featureLabels, feature.featureType)} thành "${displayLabel(publishedStatusLabels, nextStatus)}" trên bản đồ.`,
      );
      triggerReload();
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : "Không thể cập nhật trạng thái tiện ích.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleProposal(proposal: AdminMetadataHistoryItem, decision: "Approve" | "Dismiss") {
    if (!detail || isSubmitting) return;
    setActionError(null);
    setActionSuccess(null);
    if (metaReason.trim().length < 10) {
      setActionError("Nhập lý do tối thiểu 10 ký tự trong phần thông tin địa điểm trước khi xử lý đề xuất.");
      return;
    }
    setIsSubmitting(true);
    try {
      const body = {
          sourceProposalId: proposal.id,
          sourceReportId: proposal.sourceReportId ?? null,
          sourceSubmissionId: proposal.sourceSubmissionId ?? null,
          decision,
          name: null,
          formattedAddress: null,
          latitude: null,
          longitude: null,
          confirmScopeId: null,
          expectedMetadataVersion: detail.metadataVersion,
          reason: metaReason.trim(),
      };
      const result = await mutationAttempt.current.run(`metadata:${detail.id}`, body, (idempotencyKey) =>
        apiRequest(`/api/v1/admin/locations/${encodeURIComponent(detail.id)}/metadata`, {
          method: "PATCH", body, idempotencyKey,
        }));
      if (!result) return;
      setActionSuccess(decision === "Approve" ? "Đã áp dụng đề xuất." : "Đã bỏ qua đề xuất.");
      setMetaReason("");
      triggerReload();
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : "Không thể xử lý đề xuất.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleScopePositionSubmit(event: FormEvent) {
    event.preventDefault();
    if (!editingScope) return;
    setActionError(null);
    setActionSuccess(null);

    const latNum = Number(scopeLat);
    const lngNum = Number(scopeLng);
    if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) {
      setActionError("Tọa độ lối vào (vĩ độ / kinh độ) không hợp lệ.");
      return;
    }

    setIsSubmitting(true);
    try {
      await apiRequest(`/api/v1/admin/access-scopes/${encodeURIComponent(editingScope.id)}/position`, {
        method: "PATCH",
        body: {
          latitude: latNum,
          longitude: lngNum,
          expectedVersion: editingScope.positionVersion,
          reason: scopeReason.trim() || "Hiệu chỉnh tọa độ lối vào trên Admin Portal",
        },
      });
      setActionSuccess(`Đã cập nhật tọa độ phân khu ${editingScope.label}.`);
      setEditingScope(null);
      setScopeReason("");
      triggerReload();
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : "Không thể cập nhật tọa độ phân khu.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleLifecycleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!detail) return;
    setActionError(null);
    setActionSuccess(null);

    const lifecycleAction = detail.status === "Hidden" ? "Unhide"
      : detail.status === "Active" || detail.status === "Provisional" ? "Hide"
      : null;
    if (!lifecycleAction) {
      setActionError("Không thể thay đổi hiển thị địa điểm ở trạng thái hiện tại.");
      return;
    }

    if (lifecycleReason.trim().length < 10) {
      setActionError("Lý do chuyển trạng thái vòng đời phải tối thiểu 10 ký tự.");
      return;
    }
    if (lifecycleAction === "Unhide" && restoreStatusNeeded && !restoreStatus) {
      setActionError("Hãy chọn trạng thái khôi phục trước khi hiện lại địa điểm.");
      return;
    }

    setIsSubmitting(true);
    try {
      const body = {
          action: lifecycleAction,
          effectiveAt: null,
          evidenceSubmissionId: null,
          reportId: null,
          sourceProposalId: null,
          affectedScopeIds: null,
          replacementLocationId: null,
          expectedMetadataVersion: detail.metadataVersion,
          reason: lifecycleReason.trim(),
          ...(lifecycleAction === "Unhide" && restoreStatusNeeded ? { restoreStatus } : {}),
      };
      const result = await mutationAttempt.current.run(`lifecycle:${detail.id}`, body, (idempotencyKey) =>
        apiRequest(`/api/v1/admin/locations/${encodeURIComponent(detail.id)}/lifecycle`, {
          method: "PATCH", body, idempotencyKey,
        }));
      if (!result) return;
      setActionSuccess(`Đã ${lifecycleAction === "Hide" ? "ẩn" : "hiện lại"} địa điểm ${detail.name}.`);
      setLifecycleReason("");
      setRestoreStatusNeeded(false);
      setRestoreStatus("");
      triggerReload();
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === "HIDDEN_LOCATION_ORIGIN_UNKNOWN") {
        setRestoreStatusNeeded(true);
        setActionError("Không xác định được trạng thái trước khi ẩn. Hãy chọn trạng thái khôi phục phù hợp.");
      } else {
        setActionError(wf04Error(cause));
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleMergePreview() {
    if (!detail || !mergeTargetId.trim()) return;
    setActionError(null);
    setActionSuccess(null);
    setIsSubmitting(true);
    try {
      const res = await apiRequest<LocationMergePreview>(
        `/api/v1/admin/locations/${encodeURIComponent(detail.id)}/merge-preview?targetLocationId=${encodeURIComponent(mergeTargetId.trim())}`,
      );
      setMergePreview(res.data);
      const defaults: Record<string, string> = {};
      for (const c of res.data.potentialConflicts) {
        defaults[`${c.targetScopeId}:${displayLabel(featureLabels, c.featureType)}`] = c.targetFeatureId;
      }
      setConflictDecisions(defaults);
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : "Không thể xem trước hợp nhất địa điểm.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleMergeExecute(event: FormEvent) {
    event.preventDefault();
    if (!detail || !mergePreview) return;
    setActionError(null);
    setActionSuccess(null);

    if (mergeReason.trim().length < 10) {
      setActionError("Lý do hợp nhất địa điểm phải tối thiểu 10 ký tự.");
      return;
    }

    setIsSubmitting(true);
    try {
      const conflictList = mergePreview.potentialConflicts.map((c) => ({
        targetScopeId: c.targetScopeId,
        featureType: c.featureType,
        winningFeatureId: conflictDecisions[`${c.targetScopeId}:${displayLabel(featureLabels, c.featureType)}`] || c.targetFeatureId,
      }));

      await apiRequest(`/api/v1/admin/locations/${encodeURIComponent(detail.id)}/merge`, {
        method: "POST",
        body: {
          mergeToken: mergePreview.mergeToken,
          targetLocationId: mergePreview.targetLocation.id,
          conflictDecisions: conflictList,
          reason: mergeReason.trim(),
        },
      });
      setActionSuccess(`Đã hợp nhất ${detail.name} vào ${mergePreview.targetLocation.name}.`);
      setMergePreview(null);
      setMergeTargetId("");
      setMergeReason("");
      triggerReload();
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : "Hợp nhất địa điểm thất bại.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[1400px] space-y-4 p-4 sm:p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-teal-700">Nền tảng · Quản trị bản đồ chuẩn hóa</p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-extrabold text-slate-950">
            <MapPin className="size-6 text-teal-700" />
            Quản lý Địa điểm, Phân khu & Hợp nhất
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Duyệt đề xuất cập nhật thông tin, hiệu chỉnh tọa độ lối vào, đóng hoặc thay thế địa điểm và hợp nhất bản ghi trùng.
          </p>
        </div>
        <Button variant="outline" onClick={triggerReload} disabled={isLoadingList}>
          <RefreshCw className={`size-4 ${isLoadingList ? "animate-spin" : ""}`} />
          Làm mới
        </Button>
      </header>

      {actionError && (
        <div role="alert" className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <ShieldAlert className="size-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}
      {actionSuccess && (
        <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-3 text-sm font-medium text-teal-800">
          {actionSuccess}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[380px_minmax(0,1fr)] lg:items-start">
        <Card className="flex flex-col lg:sticky lg:top-20 lg:max-h-[calc(100vh-110px)]">
          <CardHeader className="shrink-0 flex-col items-stretch gap-3 space-y-0 border-b border-slate-100 pb-3">
            <div className="flex items-center justify-between gap-2">
              <CardTitle>Danh sách địa điểm</CardTitle>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                {locations.length} mục
              </span>
            </div>
            <CardDescription>Chọn một địa điểm để xem phân khu, cập nhật thông tin hoặc hợp nhất</CardDescription>
            <div className="space-y-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setCursor(null);
                    setCursorHistory([]);
                  }}
                  placeholder="Tìm tên, địa chỉ, mã địa điểm..."
                  className="h-9 w-full rounded-lg border border-slate-200 pl-9 pr-3 text-sm outline-none focus:border-teal-500"
                />
              </div>
              <div className="flex gap-2">
                <select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setCursor(null);
                    setCursorHistory([]);
                  }}
                  className="h-9 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs outline-none focus:border-teal-500"
                >
                  <option value="">Tất cả trạng thái</option>
                  <option value="Active">Đang hoạt động</option>
                  <option value="Provisional">Chờ chuẩn hóa</option>
                  <option value="Closed">Đã đóng cửa</option>
                  <option value="Hidden">Đang ẩn</option>
                  <option value="Merged">Đã hợp nhất</option>
                </select>
                <label className="flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 px-2.5 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={pendingOnly}
                    onChange={(e) => {
                      setPendingOnly(e.target.checked);
                      setCursor(null);
                      setCursorHistory([]);
                    }}
                  />
                  Có đề xuất chờ
                </label>
              </div>
            </div>
          </CardHeader>

          <CardContent className="flex-1 space-y-2 overflow-y-auto pt-3">
            {isLoadingList ? (
              <div className="space-y-2">
                <Skeleton className="h-16" />
                <Skeleton className="h-16" />
                <Skeleton className="h-16" />
              </div>
            ) : listError ? (
              <EmptyState title="Không tải được địa điểm" description={listError} />
            ) : locations.length === 0 ? (
              <EmptyState title="Không tìm thấy địa điểm" description="Thử thay đổi từ khóa hoặc bộ lọc." />
            ) : (
              locations.map((loc) => (
                <button
                  key={loc.id}
                  type="button"
                  onClick={() => {
                    if (loc.id !== selectedId) {
                      setMergeTargetId("");
                      setMergePreview(null);
                    }
                    setSelectedId(loc.id);
                  }}
                  className={`w-full rounded-xl border p-3 text-left transition ${
                    selectedId === loc.id
                      ? "border-teal-600 bg-teal-50/70 ring-1 ring-teal-600/20"
                      : "border-slate-200 bg-white hover:border-slate-300"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-semibold text-slate-900">{loc.name}</p>
                    <Badge variant={statusBadgeVariant(loc.status)}>{displayLabel(locationStatusLabels, loc.status)}</Badge>
                  </div>
                  <p className="mt-1 truncate text-xs text-slate-500">
                    {loc.formattedAddress || `${loc.latitude.toFixed(5)}, ${loc.longitude.toFixed(5)}`}
                  </p>
                  <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
                    <span>Phiên bản {loc.metadataVersion} · {displayLabel(locationOriginLabels, loc.origin)}</span>
                    {loc.pendingSourceProposalCount > 0 && (
                      <Badge variant="amber">{loc.pendingSourceProposalCount} đề xuất</Badge>
                    )}
                  </div>
                </button>
              ))
            )}
          </CardContent>

          {(cursorHistory.length > 0 || nextCursor) && (
            <div className="flex shrink-0 justify-between border-t border-slate-100 px-4 py-3">
              <Button
                size="sm"
                variant="outline"
                disabled={cursorHistory.length === 0}
                onClick={() => {
                  const prev = cursorHistory.at(-1) ?? null;
                  setCursorHistory((h) => h.slice(0, -1));
                  setCursor(prev);
                }}
              >
                Trang trước
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!nextCursor}
                onClick={() => {
                  setCursorHistory((h) => [...h, cursor]);
                  setCursor(nextCursor);
                }}
              >
                Trang sau
              </Button>
            </div>
          )}
        </Card>

        <div className="space-y-4">
          {isLoadingDetail ? (
            <Card>
              <CardContent className="space-y-3 p-6">
                <Skeleton className="h-8 w-1/2" />
                <Skeleton className="h-32" />
              </CardContent>
            </Card>
          ) : !detail ? (
            <Card>
              <CardContent className="p-8">
                <EmptyState title="Chọn một địa điểm" description="Nhấp vào một địa điểm bên trái để xem chi tiết và thao tác." />
              </CardContent>
            </Card>
          ) : (
            <>
              <Card>
                <CardHeader>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <CardTitle>{detail.name}</CardTitle>
                      <CardDescription className="mt-1 flex flex-wrap items-center gap-2">
                        <span>{detail.formattedAddress || "Chưa có địa chỉ"}</span>
                        <span>·</span>
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(detail.id);
                            setCopiedId(true);
                            setTimeout(() => setCopiedId(false), 1800);
                          }}
                          className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600 hover:bg-slate-200"
                          title="Nhấn để sao chép ID địa điểm"
                        >
                          {detail.id.slice(0, 8)}…{detail.id.slice(-4)}
                          <span className="font-sans text-[10px] font-semibold text-teal-700">
                            {copiedId ? "Đã chép" : "Chép ID"}
                          </span>
                        </button>
                      </CardDescription>
                    </div>
                    <div className="flex gap-2">
                      <Badge variant={statusBadgeVariant(detail.status)}>
                        {displayLabel(locationStatusLabels, detail.status)}
                      </Badge>
                      <Badge variant="neutral">Phiên bản {detail.metadataVersion}</Badge>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <form onSubmit={handleMetadataSubmit} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-slate-900">Thông tin địa điểm &amp; Tọa độ chuẩn</h3>
                        <p className="text-xs text-slate-500">Chỉnh sửa trực tiếp tên, địa chỉ, tọa độ hoặc duyệt đề xuất từ cộng đồng</p>
                      </div>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-600">Tên địa điểm</label>
                        <input
                          value={metaName}
                          onChange={(e) => setMetaName(e.target.value)}
                          className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-600">Địa chỉ chuẩn hóa</label>
                        <input
                          value={metaAddress}
                          onChange={(e) => setMetaAddress(e.target.value)}
                          className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-600">Vĩ độ (Lat)</label>
                        <input
                          value={metaLat}
                          onChange={(e) => setMetaLat(e.target.value)}
                          className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-mono"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-600">Kinh độ (Lng)</label>
                        <input
                          value={metaLng}
                          onChange={(e) => setMetaLng(e.target.value)}
                          className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-mono"
                        />
                      </div>
                    </div>
                    <div className="grid gap-3">
                      <input
                        value={metaReason}
                        onChange={(e) => setMetaReason(e.target.value)}
                        placeholder="Nhập lý do chỉnh sửa hoặc phê duyệt (>= 10 ký tự)..."
                        className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm"
                      />
                    </div>
                    <div className="flex justify-end">
                      <Button type="submit" size="sm" disabled={isSubmitting}>
                        <CheckCircle2 className="size-4" />
                        Lưu thông tin
                      </Button>
                    </div>
                  </form>

                  <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-slate-900">Hạng mục tiếp cận đang công bố</h3>
                        <p className="text-xs text-slate-500">
                          Chỉnh trực tiếp trạng thái hiển thị lên bản đồ Mobile (Chưa rõ · Không · Hạn chế · Có)
                        </p>
                      </div>
                      <Badge variant="neutral">
                        {detail.currentFeatures.filter((f) => !f.isMergeRetired).length} hạng mục
                      </Badge>
                    </div>
                    {detail.currentFeatures.filter((f) => !f.isMergeRetired).length === 0 ? (
                      <p className="text-xs text-slate-500">Chưa có hạng mục tiếp cận nào được công bố cho địa điểm này.</p>
                    ) : (
                      <div className="space-y-2">
                        {detail.currentFeatures
                          .filter((f) => !f.isMergeRetired)
                          .map((feat) => {
                            const statusChoices: Array<{ value: "Unknown" | "NotAvailable" | "Limited" | "Available"; label: string }> = [
                              { value: "Unknown", label: "Chưa rõ" },
                              { value: "NotAvailable", label: "Không" },
                              { value: "Limited", label: "Hạn chế" },
                              { value: "Available", label: "Có" },
                            ];
                            return (
                              <div
                                key={feat.id}
                                className="flex flex-col justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/60 p-3 sm:flex-row sm:items-center"
                              >
                                <div className="min-w-0">
                                  <p className="text-xs font-bold text-slate-900">
                                    {displayLabel(featureLabels, feat.featureType)}
                                  </p>
                                  <p className="text-[11px] text-slate-500">
                                    Đang công bố: <strong>{displayLabel(publishedStatusLabels, feat.currentStatus)}</strong> · v{feat.version}
                                  </p>
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {statusChoices.map((choice) => {
                                    const active = feat.currentStatus === choice.value;
                                    return (
                                      <button
                                        key={choice.value}
                                        type="button"
                                        disabled={isSubmitting || active}
                                        onClick={() => handleFeatureStatusUpdate(feat, choice.value)}
                                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                                          active
                                            ? "border-teal-700 bg-teal-700 text-white"
                                            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                                        }`}
                                      >
                                        {choice.label}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })}
                      </div>
                    )}
                  </div>

                  {detail.pendingSourceProposals.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="text-sm font-bold text-slate-900">Đề xuất đang chờ</h3>
                      {detail.pendingSourceProposals.map((proposal) => (
                        <div key={proposal.id} className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/40 p-3 text-xs">
                          <p>{proposal.reason}</p>
                          <p className="break-words text-slate-600">
                            {Object.entries(proposal.newValues).map(([key, value]) => `${key}: ${String(value)}`).join(" · ")}
                          </p>
                          <div className="flex gap-2">
                            <Button type="button" size="sm" disabled={isSubmitting} onClick={() => void handleProposal(proposal, "Approve")}>Áp dụng đề xuất</Button>
                            <Button type="button" size="sm" variant="outline" disabled={isSubmitting} onClick={() => void handleProposal(proposal, "Dismiss")}>Bỏ qua</Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="space-y-2">
                    <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                      <Layers className="size-4 text-teal-700" />
                      Phân khu / Lối vào ({detail.scopes.length})
                    </h3>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500">
                            <th className="py-2 pr-2">Phân khu</th>
                            <th className="py-2 px-2">Loại / Tầng</th>
                            <th className="py-2 px-2">Tọa độ</th>
                            <th className="py-2 px-2">Trạng thái vị trí</th>
                            <th className="py-2 pl-2 text-right">Thao tác</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {detail.scopes.map((sc) => (
                            <tr key={sc.id}>
                              <td className="py-2 pr-2 font-medium text-slate-900">{sc.label}</td>
                              <td className="py-2 px-2 text-slate-600">
                                {SCOPE_KIND_LABELS[sc.kind] ?? sc.kind}{sc.floorNumber != null ? ` · Tầng ${sc.floorNumber}` : ""}
                              </td>
                              <td className="py-2 px-2 font-mono text-slate-600">
                                {sc.latitude != null && sc.longitude != null
                                  ? `${sc.latitude.toFixed(5)}, ${sc.longitude.toFixed(5)}`
                                  : "Kế thừa địa điểm"}
                              </td>
                              <td className="py-2 px-2">
                                <Badge variant={sc.positionStatus === "Approved" ? "teal" : "amber"}>
                                  {sc.positionStatus === "Approved" ? "Đã chuẩn hóa" : "Đề xuất"} (v{sc.positionVersion})
                                </Badge>
                              </td>
                              <td className="py-2 pl-2 text-right">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setEditingScope(sc);
                                    setScopeLat(String(sc.latitude ?? detail.latitude));
                                    setScopeLng(String(sc.longitude ?? detail.longitude));
                                  }}
                                >
                                  Chỉnh vị trí
                                </Button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {editingScope && (
                      <form onSubmit={handleScopePositionSubmit} className="grid gap-2 rounded-lg border border-teal-200 bg-teal-50/40 p-3 sm:grid-cols-4">
                        <input
                          value={scopeLat}
                          onChange={(e) => setScopeLat(e.target.value)}
                          placeholder="Vĩ độ"
                          className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-mono"
                        />
                        <input
                          value={scopeLng}
                          onChange={(e) => setScopeLng(e.target.value)}
                          placeholder="Kinh độ"
                          className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-mono"
                        />
                        <input
                          value={scopeReason}
                          onChange={(e) => setScopeReason(e.target.value)}
                          placeholder="Lý do chỉnh tọa độ..."
                          className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs"
                        />
                        <div className="flex gap-1.5 justify-end">
                          <Button type="button" size="sm" variant="ghost" onClick={() => setEditingScope(null)}>
                            Hủy
                          </Button>
                          <Button type="submit" size="sm" disabled={isSubmitting}>
                            Lưu tọa độ
                          </Button>
                        </div>
                      </form>
                    )}
                  </div>
                </CardContent>
              </Card>

              <div className="grid gap-4">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Hiển thị địa điểm</CardTitle>
                    <CardDescription>Ẩn hoặc hiện lại địa điểm trên bản đồ mà không xóa dữ liệu tiện ích.</CardDescription>
                  </CardHeader>
                  <CardContent>
                    {detail.status === "Hidden" || detail.status === "Active" || detail.status === "Provisional" ? (
                    <form onSubmit={handleLifecycleSubmit} className="space-y-3">
                      <p className="text-xs text-slate-600">{detail.status === "Hidden" ? "Địa điểm đang bị ẩn. Hiện lại sẽ khôi phục trạng thái trước khi ẩn." : "Ẩn tạm thời sẽ giữ nguyên thông tin và tiện ích đã có."}</p>
                      {detail.status === "Hidden" && restoreStatusNeeded && (
                        <label className="block space-y-1 text-xs text-slate-700">
                          <span>Chọn trạng thái khôi phục khi không có lịch sử trước khi ẩn</span>
                          <select value={restoreStatus} onChange={(e) => setRestoreStatus(e.target.value as typeof restoreStatus)} className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm">
                            <option value="">Chọn trạng thái...</option>
                            <option value="Active">Đang hoạt động</option>
                            <option value="Provisional">Chờ xác minh</option>
                          </select>
                          <span className="block text-slate-500">Chọn theo tình trạng thực tế; hệ thống sẽ lưu lựa chọn và lý do.</span>
                        </label>
                      )}
                      <input
                        value={lifecycleReason}
                        onChange={(e) => setLifecycleReason(e.target.value)}
                        placeholder="Lý do thay đổi hiển thị (ít nhất 10 ký tự)..."
                        className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                      />
                      <Button type="submit" size="sm" disabled={isSubmitting} className="w-full">
                        {detail.status === "Hidden" ? "Hiện lại địa điểm" : "Ẩn địa điểm"}
                      </Button>
                    </form>
                    ) : <p className="text-xs text-slate-500">Không thể ẩn hoặc hiện lại địa điểm ở trạng thái {displayLabel(locationStatusLabels, detail.status)}.</p>}
                  </CardContent>
                </Card>

                <div hidden><Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <GitMerge className="size-4 text-teal-700" />
                      Hợp nhất Địa điểm Trùng lặp
                    </CardTitle>
                    <CardDescription>Gộp địa điểm đang chọn vào một địa điểm chính thức khác và xử lý xung đột tiện ích</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <LocationPicker key={detail.id} selectedId={detail.id} value={mergeTargetId} onChange={(id) => { setMergeTargetId(id); setMergePreview(null); }} />
                    <div className="flex justify-end">
                      <Button type="button" size="sm" variant="outline" disabled={isSubmitting || !mergeTargetId} onClick={() => void handleMergePreview()}>
                        Xem trước
                      </Button>
                    </div>

                    {mergePreview && (
                      <form onSubmit={handleMergeExecute} className="space-y-3 rounded-lg border border-amber-200 bg-amber-50/40 p-3 text-xs">
                        <p className="font-semibold text-slate-900">
                          Đích giữ lại: {mergePreview.targetLocation.name} · Ảnh hưởng {mergePreview.affectedLocationCount} địa điểm, {mergePreview.affectedFeatureCount} tiện ích
                        </p>
                        {mergePreview.potentialConflicts.map((c) => (
                          <div key={`${c.targetScopeId}:${displayLabel(featureLabels, c.featureType)}`} className="rounded border border-amber-200 bg-white p-2">
                            <p className="font-semibold">{displayLabel(featureLabels, c.featureType)} tại {c.targetScopeLabel}</p>
                            <select
                              value={conflictDecisions[`${c.targetScopeId}:${displayLabel(featureLabels, c.featureType)}`] || c.targetFeatureId}
                              onChange={(e) =>
                                setConflictDecisions((prev) => ({
                                  ...prev,
                                  [`${c.targetScopeId}:${displayLabel(featureLabels, c.featureType)}`]: e.target.value,
                                }))
                              }
                              className="mt-1 h-8 w-full rounded border border-slate-200 px-2"
                            >
                              <option value={c.targetFeatureId}>Giữ dữ liệu đích ({displayLabel(publishedStatusLabels, c.targetStatus)})</option>
                              <option value={c.sourceFeatureId}>Giữ dữ liệu nguồn ({displayLabel(publishedStatusLabels, c.sourceStatus)})</option>
                            </select>
                          </div>
                        ))}
                        <input
                          value={mergeReason}
                          onChange={(e) => setMergeReason(e.target.value)}
                          placeholder="Lý do hợp nhất (>= 10 ký tự)..."
                          required
                          className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs"
                        />
                        <Button type="submit" size="sm" disabled={isSubmitting} className="w-full">
                          Xác nhận Hợp nhất (Merge)
                        </Button>
                      </form>
                    )}
                  </CardContent>
                </Card></div>
              </div>

              <LocationMedia key={`media:${detail.id}`} locationId={detail.id} status={detail.status} reloadToken={reloadToken} onChanged={triggerReload} />
              <LocationComments key={`comments:${detail.id}`} locationId={detail.id} />

              {detail.metadataHistory.length > 0 && (
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <History className="size-4 text-slate-500" />
                      Lịch sử cập nhật thông tin ({detail.metadataHistory.length})
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2 text-xs">
                    {detail.metadataHistory.slice(0, 6).map((h) => (
                      <div key={h.id} className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2">
                        <div>
                          <span className="font-semibold text-slate-800">{h.changeType}</span> · {h.reason}
                        </div>
                        <span className="font-mono text-slate-400">v{h.locationVersion}</span>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
