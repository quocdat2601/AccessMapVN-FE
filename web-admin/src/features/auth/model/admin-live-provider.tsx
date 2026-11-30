"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { BellRing, X, ArrowUpRight } from "lucide-react";
import { contributionRepository, type ContributionRecord } from "@/entities/contribution";

export interface AdminNotificationItem {
  id: string;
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
  liveVersion: number;
  markAsRead: (id: string) => void;
  markAllAsRead: () => void;
}

const POLL_INTERVAL_MS = 12_000;
const MAX_NOTIFICATIONS = 15;
const TOAST_AUTO_DISMISS_MS = 7_000;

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
    submissionId: record.id,
    title: isNewArrival ? `Hồ sơ đóng góp mới: ${placeName}` : `Chờ kiểm duyệt: ${placeName}`,
    description: `${contributorName} · ${typeLabel}`,
    href: `/admin/ho-so-dong-gop/${record.id}`,
    createdAt: record.submittedAt || new Date().toISOString(),
    read: !isNewArrival,
    isNewArrival,
  };
}

export function AdminLiveProvider({ children }: { children: React.ReactNode }) {
  const [notifications, setNotifications] = useState<AdminNotificationItem[]>([]);
  const [pendingTotal, setPendingTotal] = useState(0);
  const [liveVersion, setLiveVersion] = useState(0);
  const [toasts, setToasts] = useState<AdminNotificationItem[]>([]);

  const knownPendingIdsRef = useRef<Set<string> | null>(null);
  const readIdsRef = useRef<Set<string>>(new Set());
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
        const res = await contributionRepository.getQueue(
          { status: "pending", sort: "newest", page: 1, pageSize: 20 },
          signal,
        );
        if (signal?.aborted) return;

        const items = res.items ?? [];
        const totalPending = res.summary?.awaitingDecision ?? res.summary?.total ?? items.length;
        setPendingTotal(totalPending);

        const currentIds = new Set(items.map((item) => item.id));

        if (knownPendingIdsRef.current === null) {
          // Baseline load: populate dropdown with existing pending items (marked unread only if user hasn't read them, or read by default to avoid noise)
          knownPendingIdsRef.current = currentIds;
          const initialList = items.slice(0, MAX_NOTIFICATIONS).map((item) => {
            const notif = toNotificationItem(item, false);
            return { ...notif, read: false };
          });
          setNotifications(initialList);
          return;
        }

        const newItems = items.filter((item) => !knownPendingIdsRef.current!.has(item.id));
        knownPendingIdsRef.current = currentIds;

        if (newItems.length > 0) {
          setLiveVersion((v) => v + 1);
          window.dispatchEvent(new CustomEvent("admin:new-submissions", { detail: { count: newItems.length } }));

          const incomingNotifs = newItems.map((item) => toNotificationItem(item, true));
          incomingNotifs.forEach((notif) => pushToast(notif));

          setNotifications((prev) => {
            const existingMap = new Map(prev.map((n) => [n.submissionId, n]));
            const merged: AdminNotificationItem[] = [...incomingNotifs];
            for (const item of items) {
              if (!newItems.some((n) => n.id === item.id)) {
                const prevItem = existingMap.get(item.id);
                const isRead = readIdsRef.current.has(`sub-${item.id}`) || Boolean(prevItem?.read);
                merged.push({
                  ...toNotificationItem(item, Boolean(prevItem?.isNewArrival)),
                  read: isRead,
                });
              }
            }
            return merged.slice(0, MAX_NOTIFICATIONS);
          });
        } else {
          // Keep list synced with current pending items (remove items that were moderated elsewhere)
          setNotifications((prev) => {
            const prevMap = new Map(prev.map((n) => [n.submissionId, n]));
            return items.slice(0, MAX_NOTIFICATIONS).map((item) => {
              const old = prevMap.get(item.id);
              const isRead = readIdsRef.current.has(`sub-${item.id}`) || Boolean(old?.read);
              return {
                ...toNotificationItem(item, Boolean(old?.isNewArrival)),
                read: isRead,
              };
            });
          });
        }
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
    setNotifications((prev) => prev.map((item) => (item.id === id ? { ...item, read: true } : item)));
  }, []);

  const markAllAsRead = useCallback(() => {
    setNotifications((prev) => {
      prev.forEach((item) => readIdsRef.current.add(item.id));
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
