"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  FileText,
  Loader2,
  MapPin,
  Scale,
  Search,
  UserRound,
  X,
} from "lucide-react";
import { backendContributionRepository } from "@/entities/contribution/api/backend-contribution-repository";
import type { ContributionQueueResponse } from "@/entities/contribution";
import { accountStatusLabels, displayLabel, locationStatusLabels } from "@/entities/community-moderation/lib/presentation";
import { formatNumber } from "@/shared/lib/format";
import { contributionStatusMeta, formatDateTime } from "@/entities/contribution/lib/presentation";
import {
  communityModerationRepository,
  disputeStatusLabels,
  featureLabels,
  formatAdminDate,
  reportReasonLabels,
  reportStatusLabels,
  type DisputeQueueItem,
  type ReportQueueItem,
} from "@/entities/community-moderation";
import { apiRequest } from "@/shared/api/api-client";
import { Badge } from "@/shared/ui/badge";
import { cn } from "@/shared/lib/cn";

interface SearchUserItem {
  userId: string;
  name: string;
  email: string;
  status: string;
  accountStandingScore: number;
  reputationPoints: number;
}

interface SearchLocationItem {
  id: string;
  name: string;
  formattedAddress?: string | null;
  status: string;
}

interface SearchDataset {
  users: SearchUserItem[];
  contributions: ContributionQueueResponse["items"];
  reports: ReportQueueItem[];
  disputes: DisputeQueueItem[];
  locations: SearchLocationItem[];
  loadedAt: number;
}

const CACHE_TTL_MS = 60_000;
const MAX_PER_GROUP = 4;

function normalizeText(value?: string | null): string {
  if (!value) return "";
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .trim();
}

function matchesQuery(queryNorm: string, ...fields: Array<string | null | undefined>): boolean {
  if (!queryNorm) return false;
  return fields.some((field) => normalizeText(field).includes(queryNorm));
}

export function AdminGlobalSearch({
  className,
  autoFocus = false,
  onNavigate,
}: {
  className?: string;
  autoFocus?: boolean;
  onNavigate?: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [dataset, setDataset] = useState<SearchDataset | null>(null);

  const loadDataset = useCallback(async (force = false) => {
    if (!force && dataset && Date.now() - dataset.loadedAt < CACHE_TTL_MS) {
      return;
    }
    setIsLoading(true);
    try {
      const [usersRes, contribRes, reportsRes, disputesRes, locationsRes] = await Promise.allSettled([
        apiRequest<{ items?: SearchUserItem[] }>("/api/v1/admin/users?limit=100"),
        backendContributionRepository.getQueue({ status: "all", pageSize: 100 }),
        communityModerationRepository.getReports({}),
        communityModerationRepository.getDisputes({}),
        apiRequest<{ items?: SearchLocationItem[] }>("/api/v1/admin/locations?limit=100"),
      ]);

      const rawUsers = usersRes.status === "fulfilled" ? (usersRes.value.data?.items ?? []) : [];
      setDataset({
        users: rawUsers.filter((u) => {
          const e = (u.email ?? "").trim().toLowerCase();
          const n = (u.name ?? "").trim().toLowerCase();
          return (
            e !== "admin@gmail.com" &&
            e !== "admin@accessmap.vn" &&
            n !== "admin accessmap" &&
            !e.endsWith("@example.test") &&
            !n.startsWith("logout fixture")
          );
        }),
        contributions: contribRes.status === "fulfilled" ? (contribRes.value.items ?? []) : [],
        reports: reportsRes.status === "fulfilled" ? (reportsRes.value.items ?? []) : [],
        disputes: disputesRes.status === "fulfilled" ? (disputesRes.value.items ?? []) : [],
        locations: locationsRes.status === "fulfilled" ? (locationsRes.value.data?.items ?? []) : [],
        loadedAt: Date.now(),
      });
    } finally {
      setIsLoading(false);
    }
  }, [dataset]);

  // Ctrl+K / Cmd+K shortcut + Escape to close
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
        void loadDataset();
      } else if (event.key === "Escape") {
        setOpen(false);
        inputRef.current?.blur();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [loadDataset]);

  // Click outside to close dropdown
  useEffect(() => {
    function handlePointerDown(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, []);

  const queryNorm = useMemo(() => normalizeText(query), [query]);

  const results = useMemo(() => {
    if (!dataset || queryNorm.length < 1) {
      return { users: [], contributions: [], reports: [], disputes: [], locations: [], total: 0 };
    }

    const matchedUsers = dataset.users.filter((u) =>
      matchesQuery(queryNorm, u.name, u.email, u.userId),
    );
    const matchedUserIds = new Set(matchedUsers.map((u) => u.userId));

    const matchedContributions = dataset.contributions.filter((c) =>
      matchesQuery(
        queryNorm,
        c.place.name,
        c.place.address,
        c.place.district,
        c.contributor.name,
        c.code,
        c.id,
      ) || matchedUserIds.has(c.contributor.id),
    );

    const matchedReports = dataset.reports.filter((r) =>
      matchesQuery(
        queryNorm,
        r.locationName,
        r.locationAddress,
        r.description,
        r.reason,
        reportReasonLabels[r.reason],
        r.featureType ? featureLabels[r.featureType] : undefined,
        r.id,
      ),
    );

    const matchedDisputes = dataset.disputes.filter((d) =>
      matchesQuery(
        queryNorm,
        d.locationName,
        d.locationAddress,
        d.openReason,
        featureLabels[d.featureType],
        d.id,
      ),
    );

    const matchedLocations = dataset.locations.filter((l) =>
      matchesQuery(queryNorm, l.name, l.formattedAddress, l.id),
    );

    return {
      users: matchedUsers.slice(0, MAX_PER_GROUP),
      contributions: matchedContributions.slice(0, MAX_PER_GROUP),
      reports: matchedReports.slice(0, MAX_PER_GROUP),
      disputes: matchedDisputes.slice(0, MAX_PER_GROUP),
      locations: matchedLocations.slice(0, MAX_PER_GROUP),
      total:
        matchedUsers.length +
        matchedContributions.length +
        matchedReports.length +
        matchedDisputes.length +
        matchedLocations.length,
    };
  }, [dataset, queryNorm]);

  function handleSelectItem() {
    setOpen(false);
    setQuery("");
    onNavigate?.();
  }

  return (
    <div ref={containerRef} className={cn("relative w-full max-w-lg", className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
      <input
        ref={inputRef}
        autoFocus={autoFocus}
        type="text"
        value={query}
        onFocus={() => {
          setOpen(true);
          void loadDataset();
        }}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
          if (!dataset) void loadDataset();
        }}
        aria-label="Tìm kiếm toàn cục"
        placeholder="Tìm người dùng, địa điểm, hồ sơ đóng góp, báo cáo..."
        className="h-10 w-full rounded-lg border border-slate-200/90 bg-slate-100/80 pl-9 pr-14 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:ring-2 focus:ring-emerald-100"
      />
      {query ? (
        <button
          type="button"
          onClick={() => {
            setQuery("");
            inputRef.current?.focus();
          }}
          aria-label="Xóa từ khóa tìm kiếm"
          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
        >
          <X className="size-3.5" />
        </button>
      ) : (
        <kbd className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-400 sm:inline-block">
          ⌘ K
        </kbd>
      )}

      {open && (
        <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 max-h-[72vh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-2xl">
          {isLoading && !dataset ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500">
              <Loader2 className="size-4 animate-spin text-emerald-700" />
              Đang tải dữ liệu tìm kiếm...
            </div>
          ) : queryNorm.length === 0 ? (
            <div className="px-3 py-4 text-xs text-slate-500">
              <p className="font-semibold text-slate-700">Tìm kiếm nhanh trên toàn hệ thống</p>
              <p className="mt-1 leading-5">
                Nhập tên người dùng, tên địa điểm (vd: <em>Hồ bơi</em>, <em>Công viên</em>), mã hồ sơ (<em>AMV-...</em>) hoặc nội dung báo cáo sai lệch.
              </p>
            </div>
          ) : results.total === 0 ? (
            <div className="px-3 py-6 text-center text-xs text-slate-500">
              Không tìm thấy kết quả nào cho <strong className="text-slate-700">“{query}”</strong>.
            </div>
          ) : (
            <div className="space-y-2.5">
              {/* 1. Người dùng */}
              {results.users.length > 0 && (
                <div>
                  <p className="flex items-center gap-1.5 px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    <UserRound className="size-3.5 text-emerald-700" />
                    Người dùng ({results.users.length})
                  </p>
                  <div className="space-y-0.5">
                    {results.users.map((u) => (
                      <Link
                        key={u.userId}
                        href={`/admin/nguoi-dung-uy-tin/${encodeURIComponent(u.userId)}`}
                        onClick={handleSelectItem}
                        className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 transition hover:bg-emerald-50/60"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-slate-900">{u.name}</p>
                          <p className="truncate text-[11px] text-slate-500">
                            {u.email} · Điểm uy tín {u.accountStandingScore}/100 · Điểm danh vọng {formatNumber(u.reputationPoints)}
                          </p>
                        </div>
                        <Badge variant={u.status === "Active" ? "teal" : "red"} className="shrink-0">
                          {displayLabel(accountStatusLabels, u.status)}
                        </Badge>
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {/* 2. Hồ sơ đóng góp */}
              {results.contributions.length > 0 && (
                <div className="border-t border-slate-100 pt-1.5 first:border-t-0 first:pt-0">
                  <p className="flex items-center gap-1.5 px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    <FileText className="size-3.5 text-emerald-700" />
                    Hồ sơ đóng góp ({results.contributions.length})
                  </p>
                  <div className="space-y-0.5">
                    {results.contributions.map((c) => {
                      const st = contributionStatusMeta[c.status];
                      return (
                        <Link
                          key={c.id}
                          href={`/admin/ho-so-dong-gop/${c.id}`}
                          onClick={handleSelectItem}
                          className="flex items-start justify-between gap-2 rounded-lg px-2.5 py-2 transition hover:bg-emerald-50/60"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-slate-900">
                              {c.place.name}
                            </p>
                            <p className="mt-0.5 truncate text-[11px] text-slate-500">
                              Người gửi: <strong className="font-medium text-slate-700">{c.contributor.name}</strong> · {c.code ?? c.id.slice(0, 10)} · {formatDateTime(c.submittedAt)}
                            </p>
                          </div>
                          <Badge variant={st.badge} className="shrink-0">
                            {st.label}
                          </Badge>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 3. Báo cáo sai lệch */}
              {results.reports.length > 0 && (
                <div className="border-t border-slate-100 pt-1.5 first:border-t-0 first:pt-0">
                  <p className="flex items-center gap-1.5 px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    <AlertTriangle className="size-3.5 text-amber-600" />
                    Báo cáo sai lệch ({results.reports.length})
                  </p>
                  <div className="space-y-0.5">
                    {results.reports.map((r) => (
                      <Link
                        key={r.id}
                        href={`/admin/bao-cao-sai-lech/${r.id}`}
                        onClick={handleSelectItem}
                        className="flex items-start justify-between gap-2 rounded-lg px-2.5 py-2 transition hover:bg-emerald-50/60"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-slate-900">
                            {r.locationName || r.locationId}
                          </p>
                          <p className="mt-0.5 truncate text-[11px] text-slate-600">
                            <span className="font-semibold text-amber-800">{reportReasonLabels[r.reason] ?? r.reason}:</span>{" "}
                            {r.description}
                          </p>
                          <p className="mt-0.5 text-[10px] text-slate-400">
                            Gửi lúc {formatAdminDate(r.createdAt)}
                          </p>
                        </div>
                        <Badge variant="amber" className="shrink-0">
                          {reportStatusLabels[r.status] ?? r.status}
                        </Badge>
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {/* 4. Tranh chấp tiếp cận */}
              {results.disputes.length > 0 && (
                <div className="border-t border-slate-100 pt-1.5 first:border-t-0 first:pt-0">
                  <p className="flex items-center gap-1.5 px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    <Scale className="size-3.5 text-rose-600" />
                    Tranh chấp tiếp cận ({results.disputes.length})
                  </p>
                  <div className="space-y-0.5">
                    {results.disputes.map((d) => (
                      <Link
                        key={d.id}
                        href={`/admin/tranh-chap-tiep-can/${d.id}`}
                        onClick={handleSelectItem}
                        className="flex items-start justify-between gap-2 rounded-lg px-2.5 py-2 transition hover:bg-emerald-50/60"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-slate-900">
                            {d.locationName || d.locationId}
                          </p>
                          <p className="mt-0.5 truncate text-[11px] text-slate-500">
                            {featureLabels[d.featureType] ?? d.featureType} · Mở lúc {formatAdminDate(d.openedAt)}
                          </p>
                        </div>
                        <Badge variant="blue" className="shrink-0">
                          {disputeStatusLabels[d.status] ?? d.status}
                        </Badge>
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {/* 5. Địa điểm */}
              {results.locations.length > 0 && (
                <div className="border-t border-slate-100 pt-1.5 first:border-t-0 first:pt-0">
                  <p className="flex items-center gap-1.5 px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    <MapPin className="size-3.5 text-teal-700" />
                    Địa điểm ({results.locations.length})
                  </p>
                  <div className="space-y-0.5">
                    {results.locations.map((loc) => (
                      <Link
                        key={loc.id}
                        href="/admin/dia-diem"
                        onClick={handleSelectItem}
                        className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 transition hover:bg-emerald-50/60"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-slate-900">{loc.name}</p>
                          {loc.formattedAddress && (
                            <p className="truncate text-[11px] text-slate-500">{loc.formattedAddress}</p>
                          )}
                        </div>
                        <Badge variant="neutral" className="shrink-0">
                          {displayLabel(locationStatusLabels, loc.status)}
                        </Badge>
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
