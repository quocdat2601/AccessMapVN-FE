"use client";

import { apiRequest } from "@/shared/api/api-client";
import type { DashboardData, DateRangeKey } from "../model/types";
import type { DashboardRepository } from "./dashboard-repository";
import { mockDashboardData } from "./mock-dashboard-data";

function isRouteUnavailable(err: unknown): boolean {
  if (!err || typeof err !== "object" || !("status" in err)) return false;
  const status = (err as { status: number }).status;
  return status === 404 || status === 405;
}

function normalizeWorklistHref(href?: string, type?: string): string {
  const raw = String(href ?? "").trim();
  const subMatch = raw.match(/\/api\/v1\/admin\/submissions\/([0-9a-fA-F-]{36})/);
  if (subMatch?.[1]) return `/admin/ho-so-dong-gop/${subMatch[1]}`;
  const repMatch = raw.match(/\/api\/v1\/admin\/reports\/([0-9a-fA-F-]{36})/);
  if (repMatch?.[1]) return `/admin/bao-cao-sai-lech`;
  const dispMatch = raw.match(/\/api\/v1\/admin\/community-disputes\/([0-9a-fA-F-]{36})/);
  if (dispMatch?.[1]) return `/admin/tranh-chap-tiep-can`;
  if (raw.startsWith("/api/v1/admin/")) {
    if (type === "submission") return "/admin/ho-so-dong-gop";
    return "/admin/tranh-chap-tiep-can";
  }
  return raw || "/admin/ho-so-dong-gop";
}

export class BackendDashboardRepository implements DashboardRepository {
  async getDashboard(range: DateRangeKey, signal?: AbortSignal): Promise<DashboardData> {
    try {
      const response = await apiRequest<DashboardData>(
        `/api/v1/admin/dashboard?range=${encodeURIComponent(range)}`,
        { signal },
      );
      const data = response.data;
      if (Array.isArray(data?.priorities)) {
        data.priorities = data.priorities.map((item) => ({
          ...item,
          href: normalizeWorklistHref(item.href, item.type),
        }));
      }
      return data;
    } catch (err: unknown) {
      if (!isRouteUnavailable(err)) throw err;
      const [pendingRes, disputesRes] = await Promise.allSettled([
        apiRequest<{ items?: unknown[] }>("/api/v1/admin/submissions/pending?limit=50", { signal }),
        apiRequest<{ items?: unknown[] }>("/api/v1/admin/community-disputes?pageSize=50", { signal }),
      ]);
      const base = structuredClone(mockDashboardData[range]);
      const pendingCount =
        pendingRes.status === "fulfilled" && Array.isArray(pendingRes.value.data?.items)
          ? pendingRes.value.data.items.length
          : base.summary.pendingSubmissions;
      const disputeCount =
        disputesRes.status === "fulfilled" && Array.isArray(disputesRes.value.data?.items)
          ? disputesRes.value.data.items.length
          : base.summary.pendingDisputes;
      base.summary.pendingSubmissions = pendingCount;
      base.summary.pendingDisputes = disputeCount;
      base.generatedAt = new Date().toISOString();
      if (base.metrics[0]?.id === "pending") {
        base.metrics[0].value = pendingCount;
      }
      return base;
    }
  }
}

export const backendDashboardRepository: DashboardRepository = new BackendDashboardRepository();
