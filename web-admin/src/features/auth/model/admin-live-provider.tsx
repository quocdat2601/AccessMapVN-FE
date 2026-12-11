"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { BellRing, X, ArrowUpRight } from "lucide-react";
import { contributionRepository, type ContributionRecord } from "@/entities/contribution";
import {
  communityModerationRepository,
  disputeStatusLabels,
  featureLabels,
  reportReasonLabels,
  type DisputeQueueItem,
  type ReportQueueItem,
} from "@/entities/community-moderation";

export interface AdminNotificationItem {
  id: string;
  kind: "submission" | "report" | "dispute";
  submissionId: string;
  title: string;
  description: string;
  href: string;
  createdAt: string;
  read: boolean;
  isNewArrival: boolean;
}

interface AdminLiveContextValue {
  notifications: AdminNotificationItem[];
  unreadCount: number;
  pendingTotal: number;
  pendingReportsTotal: number;
  pendingDisputesTotal: number;
  liveVersion: number;
  markAsRead: (id: string) => void;
  markAllAsRead: () => void;
}

const POLL_INTERVAL_MS = 12_000;
const MAX_NOTIFICATIONS = 15;
const TOAST_AUTO_DISMISS_MS = 7_000;
const READ_IDS_STORAGE_KEY = "amvn_admin_read_notifs";

function loadStoredReadIds(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(READ_IDS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function saveStoredReadIds(ids: Set<string>) {
  if (typeof window === "undefined") return;
  try {
    const arr = Array.from(ids).slice(-200);
    window.localStorage.setItem(READ_IDS_STORAGE_KEY, JSON.stringify(arr));
  } catch {
    // ignore storage quota errors
  }
}

const AdminLiveContext = createContext<AdminLiveContextValue | null>(null);

function formatRelativeTime(isoDate: string): string {
  const ts = Date.parse(isoDate);
  if (Number.isNaN(ts)) return "Vừa xong";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "Vừa xong";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} giờ trước`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays} ngày trước`;
}

function toNotificationItem(record: ContributionRecord, isNewArrival: boolean): AdminNotificationItem {
  const placeName = record.place?.name || "Địa điểm chưa rõ tên";
  const contributorName = record.contributor?.name || "Người dùng";
  const typeLabel = record.type === "new_place" ? "Địa điểm mới" : "Cập nhật địa điểm";
  return {
    id: `sub-${record.id}`,
    kind: "submission",
    submissionId: record.id,
    title: isNewArrival ? `Hồ sơ đóng góp mới: ${placeName}` : `Chờ kiểm duyệt: ${placeName}`,
    description: `${contributorName} · ${typeLabel}`,
    href: `/admin/ho-so-dong-gop/${record.id}`,
    createdAt: record.submittedAt || new Date().toISOString(),
    read: !isNewArrival,
    isNewArrival,
  };
}

function toReportNotificationItem(item: ReportQueueItem, isNewArrival: boolean): AdminNotificationItem {
  const placeName = item.locationName || item.locationId || "Địa điểm";
  const reasonLabel = reportReasonLabels[item.reason] ?? item.reason;
  return {
    id: `rep-${item.id}`,
    kind: "report",
    submissionId: item.id,
    title: isNewArrival ? `Báo cáo sai lệch mới: ${placeName}` : `Chờ xử lý báo cáo: ${placeName}`,
    description: item.description ? `${reasonLabel} · ${item.description}` : reasonLabel,
    href: `/admin/bao-cao-sai-lech/${item.id}`,
    createdAt: item.createdAt || new Date().toISOString(),
    read: !isNewArrival,
    isNewArrival,
  };
}

function toDisputeNotificationItem(item: DisputeQueueItem, isNewArrival: boolean): AdminNotificationItem {
  const placeName = item.locationName || item.locationId || "Địa điểm";
  const featureLabel = featureLabels[item.featureType] ?? item.featureType;
  const statusLabel = disputeStatusLabels[item.status] ?? item.status;
  return {
    id: `disp-${item.id}`,
    kind: "dispute",
    submissionId: item.id,
    title: isNewArrival ? `Mâu thuẫn mới: ${placeName}` : `Mâu thuẫn đang mở: ${placeName}`,
    description: `${featureLabel} · ${statusLabel}`,
    href: `/admin/tranh-chap-tiep-can/${item.id}`,
    createdAt: item.openedAt || new Date().toISOString(),
    read: !isNewArrival,
    isNewArrival,
  };
}

export function AdminLiveProvider({ children }: { children: React.ReactNode }) {
  const [notifications, setNotifications] = useState<AdminNotificationItem[]>([]);
  const [pendingTotal, setPendingTotal] = useState(0);
  const [pendingReportsTotal, setPendingReportsTotal] = useState(0);
  const [pendingDisputesTotal, setPendingDisputesTotal] = useState(0);
  const [liveVersion, setLiveVersion] = useState(0);
  const [toasts, setToasts] = useState<AdminNotificationItem[]>([]);

  const knownPendingIdsRef = useRef<Set<string> | null>(null);
  const knownReportIdsRef = useRef<Set<string> | null>(null);
  const knownDisputeIdsRef = useRef<Set<string> | null>(null);
  const latestSubNotifsRef = useRef<AdminNotificationItem[]>([]);
  const latestRepNotifsRef = useRef<AdminNotificationItem[]>([]);
  const latestDisputeNotifsRef = useRef<AdminNotificationItem[]>([]);
  const readIdsRef = useRef<Set<string>>(loadStoredReadIds());
  const toastTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
  }, []);

  const pushToast = useCallback(
    (item: AdminNotificationItem) => {
      setToasts((prev) => [item, ...prev.filter((t) => t.id !== item.id)].slice(0, 3));
      const existingTimer = toastTimersRef.current.get(item.id);
      if (existingTimer) clearTimeout(existingTimer);
      const timer = setTimeout(() => {
        dismissToast(item.id);
      }, TOAST_AUTO_DISMISS_MS);
      toastTimersRef.current.set(item.id, timer);
    },
    [dismissToast],
  );

  const pollPendingSubmissions = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const [subsResult, reportsResult, disputesResult] = await Promise.allSettled([
          contributionRepository.getQueue(
            { status: "pending", sort: "newest", page: 1, pageSize: 20 },
            signal,
          ),
          communityModerationRepository.getReports(
            { status: "Submitted", page: 1, pageSize: 20 },
            signal,
          ),
          communityModerationRepository.getDisputes(
            { status: "Open", page: 1, pageSize: 20 },
            signal,
          ),
        ]);
        if (signal?.aborted) return;

        let bumped = false;

        if (subsResult.status === "fulfilled") {
          const res = subsResult.value;
          const items = res.items ?? [];
          const totalPending = res.summary?.awaitingDecision ?? res.summary?.total ?? items.length;
          setPendingTotal(totalPending);

          const currentIds = new Set(items.map((item) => item.id));
          if (knownPendingIdsRef.current === null) {
            knownPendingIdsRef.current = currentIds;
            latestSubNotifsRef.current = items.slice(0, MAX_NOTIFICATIONS).map((item) => ({
              ...toNotificationItem(item, false),
              read: readIdsRef.current.has(`sub-${item.id}`),
            }));
          } else {
            const newItems = items.filter((item) => !knownPendingIdsRef.current!.has(item.id));
            knownPendingIdsRef.current = currentIds;

            if (newItems.length > 0) {
              bumped = true;
              window.dispatchEvent(new CustomEvent("admin:new-submissions", { detail: { count: newItems.length } }));
              newItems.forEach((item) => pushToast(toNotificationItem(item, true)));
            }

            const prevMap = new Map(latestSubNotifsRef.current.map((n) => [n.id, n]));
            latestSubNotifsRef.current = items.slice(0, MAX_NOTIFICATIONS).map((item) => {
              const id = `sub-${item.id}`;
              const isNew = newItems.some((n) => n.id === item.id);
              const old = prevMap.get(id);
              const isRead = isNew ? false : readIdsRef.current.has(id) || Boolean(old?.read);
              return {
                ...toNotificationItem(item, isNew || Boolean(old?.isNewArrival)),
                read: isRead,
              };
            });
          }
        }

        if (reportsResult.status === "fulfilled") {
          const repRes = reportsResult.value;
          const repItems = repRes.items ?? [];
          setPendingReportsTotal(repRes.total ?? repItems.length);

          const currentRepIds = new Set(repItems.map((item) => item.id));
          if (knownReportIdsRef.current === null) {
            knownReportIdsRef.current = currentRepIds;
            latestRepNotifsRef.current = repItems.slice(0, MAX_NOTIFICATIONS).map((item) => ({
              ...toReportNotificationItem(item, false),
              read: readIdsRef.current.has(`rep-${item.id}`),
            }));
          } else {
            const newReports = repItems.filter((item) => !knownReportIdsRef.current!.has(item.id));
            knownReportIdsRef.current = currentRepIds;

            if (newReports.length > 0) {
              bumped = true;
              window.dispatchEvent(new CustomEvent("admin:new-reports", { detail: { count: newReports.length } }));
              newReports.forEach((item) => pushToast(toReportNotificationItem(item, true)));
            }

            const prevRepMap = new Map(latestRepNotifsRef.current.map((n) => [n.id, n]));
            latestRepNotifsRef.current = repItems.slice(0, MAX_NOTIFICATIONS).map((item) => {
              const id = `rep-${item.id}`;
              const isNew = newReports.some((n) => n.id === item.id);
              const old = prevRepMap.get(id);
              const isRead = isNew ? false : readIdsRef.current.has(id) || Boolean(old?.read);
              return {
                ...toReportNotificationItem(item, isNew || Boolean(old?.isNewArrival)),
                read: isRead,
              };
            });
          }
        }

        if (disputesResult.status === "fulfilled") {
          const dispRes = disputesResult.value;
          const dispItems = dispRes.items ?? [];
          setPendingDisputesTotal(dispRes.total ?? dispItems.length);

          const currentDispIds = new Set(dispItems.map((item) => item.id));
          if (knownDisputeIdsRef.current === null) {
            knownDisputeIdsRef.current = currentDispIds;
            latestDisputeNotifsRef.current = dispItems.slice(0, MAX_NOTIFICATIONS).map((item) => ({
              ...toDisputeNotificationItem(item, false),
              read: readIdsRef.current.has(`disp-${item.id}`),
            }));
          } else {
            const newDisputes = dispItems.filter((item) => !knownDisputeIdsRef.current!.has(item.id));
            knownDisputeIdsRef.current = currentDispIds;

            if (newDisputes.length > 0) {
              bumped = true;
              window.dispatchEvent(new CustomEvent("admin:new-disputes", { detail: { count: newDisputes.length } }));
              newDisputes.forEach((item) => pushToast(toDisputeNotificationItem(item, true)));
            }

            const prevDispMap = new Map(latestDisputeNotifsRef.current.map((n) => [n.id, n]));
            latestDisputeNotifsRef.current = dispItems.slice(0, MAX_NOTIFICATIONS).map((item) => {
              const id = `disp-${item.id}`;
              const isNew = newDisputes.some((n) => n.id === item.id);
              const old = prevDispMap.get(id);
              const isRead = isNew ? false : readIdsRef.current.has(id) || Boolean(old?.read);
              return {
                ...toDisputeNotificationItem(item, isNew || Boolean(old?.isNewArrival)),
                read: isRead,
              };
            });
          }
        }

        if (bumped) {
          setLiveVersion((v) => v + 1);
        }

        const combined = [
          ...latestSubNotifsRef.current,
          ...latestRepNotifsRef.current,
          ...latestDisputeNotifsRef.current,
        ]
          .sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0))
          .slice(0, MAX_NOTIFICATIONS);
        setNotifications(combined);
      } catch {
        // Silent ignore during background polling
      }
    },
    [pushToast],
  );

  useEffect(() => {
    const controller = new AbortController();
    void pollPendingSubmissions(controller.signal);

    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") {
        void pollPendingSubmissions();
      }
    }, POLL_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void pollPendingSubmissions();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    const timers = toastTimersRef.current;
    return () => {
      controller.abort();
      clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, [pollPendingSubmissions]);

  const markAsRead = useCallback((id: string) => {
    readIdsRef.current.add(id);
    saveStoredReadIds(readIdsRef.current);
    setNotifications((prev) => prev.map((item) => (item.id === id ? { ...item, read: true } : item)));
  }, []);

  const markAllAsRead = useCallback(() => {
    setNotifications((prev) => {
      prev.forEach((item) => readIdsRef.current.add(item.id));
      saveStoredReadIds(readIdsRef.current);
      return prev.map((item) => ({ ...item, read: true }));
    });
  }, []);

  const unreadCount = notifications.filter((item) => !item.read).length;

  return (
    <AdminLiveContext.Provider
      value={{
        notifications,
        unreadCount,
        pendingTotal,
        pendingReportsTotal,
        pendingDisputesTotal,
        liveVersion,
        markAsRead,
        markAllAsRead,
      }}
    >
      {children}

      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2 px-4 sm:px-0"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className="flex items-start gap-3 rounded-xl border border-teal-200 bg-white p-3.5 shadow-lg ring-1 ring-slate-900/5 transition-all"
            >
              <div className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-teal-50 text-teal-700">
                <BellRing className="size-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-slate-900">{toast.title}</p>
                <p className="mt-0.5 truncate text-xs text-slate-500">{toast.description}</p>
                <div className="mt-2 flex items-center gap-3">
                  <Link
                    href={toast.href}
                    onClick={() => {
                      markAsRead(toast.id);
                      dismissToast(toast.id);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-800 hover:underline"
                  >
                    Kiểm duyệt ngay
                    <ArrowUpRight className="size-3.5" />
                  </Link>
                  <span className="text-[10px] text-slate-400">{formatRelativeTime(toast.createdAt)}</span>
                </div>
              </div>
              <button
                type="button"
                aria-label="Đóng thông báo"
                onClick={() => dismissToast(toast.id)}
                className="rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </AdminLiveContext.Provider>
  );
}

export function useAdminLive() {
  return useContext(AdminLiveContext);
}

export { formatRelativeTime };
