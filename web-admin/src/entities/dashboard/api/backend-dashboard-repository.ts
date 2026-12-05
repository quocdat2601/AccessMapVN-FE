"use client";

import { apiRequest } from "@/shared/api/api-client";
import type { DashboardData, DateRangeKey } from "../model/types";
import type { DashboardRepository } from "./dashboard-repository";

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
  }
}

export const backendDashboardRepository: DashboardRepository = new BackendDashboardRepository();
