"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Cpu,
  History,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  TrendingUp,
  Upload,
} from "lucide-react";
import { ApiError, apiRequest } from "@/shared/api/api-client";
import {
  formatNumber,
  formatPercent,
  formatVietnamDate,
  formatVietnamDateTime,
} from "@/shared/lib/format";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/shared/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/shared/ui/dialog";
import { EmptyState } from "@/shared/ui/empty-state";
import { Skeleton } from "@/shared/ui/skeleton";

interface AIModelMetrics {
  precision: number | null;
  recall: number | null;
  map50: number | null;
  map5095: number | null;
  epochs: number | null;
  imgsz: number | null;
  classes: number | null;
}

interface AIModelVersion {
  id: string;
  modelRole: string;
  name: string;
  versionLabel: string;
  artifactPath: string;
  sha256: string;
  status: "Candidate" | "Active" | "Retired";
  metricsSource: "CheckpointValidation" | "LockedFieldTestSet" | "OperatorDeclared";
  datasetVersion: string | null;
  trainedAt: string | null;
  trainedBy: string | null;
  metrics: AIModelMetrics | null;
  notes: string | null;
  createdBy: string | null;
  createdAt: string;
  producedResultCount: number;
}

interface AIModelActivation {
  id: string;
  modelRole: string;
  fromVersionId: string | null;
  fromVersionLabel: string | null;
  toVersionId: string;
  toVersionLabel: string;
  outcome: "Succeeded" | "FailedReload";
  reason: string;
  errorDetail: string | null;
  changedBy: string | null;
  changedByName: string | null;
  changedAt: string;
}

interface AIRuntimeHealth {
  reachable: boolean;
  status: string;
  loadedModelVersion: string | null;
  loadedArtifactSha256: string | null;
  policyVersion: string | null;
  errorDetail: string | null;
}

interface AIModelAuxiliaryInfo {
  role: string;
  artifact: string;
  managementMode: string;
}

interface AIModelOverview {
  versions: AIModelVersion[];
  activations: AIModelActivation[];
  runtimeHealth: AIRuntimeHealth;
  auxiliaryModels: AIModelAuxiliaryInfo[];
}

interface AIModelDriftPoint {
  weekStartUtc: string;
  modelVersion: string;
  sampleCount: number;
  meanCvConfidence: number | null;
  lowConfidenceCount: number;
  unclearFeatureCount: number;
}

interface AIModelDriftReport {
  windowWeeks: number;
  generatedAtUtc: string;
  disclaimer: string;
  points: AIModelDriftPoint[];
}

function getStatusBadge(status: AIModelVersion["status"]) {
  if (status === "Active") return { label: "Đang hoạt động", variant: "teal" as const };
  if (status === "Candidate") return { label: "Chờ kích hoạt", variant: "blue" as const };
  return { label: "Đã thay thế", variant: "neutral" as const };
}

function getMetricsSourceBadge(source: AIModelVersion["metricsSource"]) {
  if (source === "LockedFieldTestSet") {
    return {
      label: "Kiểm thử thực địa khóa",
      hint: "Đánh giá trên bộ kiểm thử thực địa cố định.",
      variant: "teal" as const,
    };
  }
  if (source === "CheckpointValidation") {
    return {
      label: "Tập kiểm định huấn luyện",
      hint: "Chỉ số từ tập kiểm định khi huấn luyện (chưa phải bộ kiểm thử thực địa khóa).",
      variant: "amber" as const,
    };
  }
  return {
    label: "Tự khai báo",
    hint: "Chỉ số do người vận hành tự khai báo (chưa kiểm thử thực địa khóa).",
    variant: "amber" as const,
  };
}

function formatMetricDelta(candidateVal: number | null | undefined, activeVal: number | null | undefined) {
  if (candidateVal == null) return null;
  const baseText = formatPercent(candidateVal * 100, 1);
  if (activeVal == null || candidateVal === activeVal) {
    return { baseText, deltaText: null, positive: true };
  }
  const diff = (candidateVal - activeVal) * 100;
  const sign = diff > 0 ? "+" : "";
  return {
    baseText,
    deltaText: `${sign}${diff.toLocaleString("vi-VN", { maximumFractionDigits: 1 })}%`,
    positive: diff >= 0,
  };
}

export default function AIModelsManagementPage() {
  const [overview, setOverview] = useState<AIModelOverview | null>(null);
  const [drift, setDrift] = useState<AIModelDriftReport | null>(null);
  const [driftWeeks, setDriftWeeks] = useState<number>(8);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Register Candidate Modal state
  const [registerOpen, setRegisterOpen] = useState(false);
  const [registerSubmitting, setRegisterSubmitting] = useState(false);
  const [registerError, setRegisterError] = useState<string | null>(null);
  const [regName, setRegName] = useState("accessibility_v8s");
  const [regVersionLabel, setRegVersionLabel] = useState("");
  const [regArtifactPath, setRegArtifactPath] = useState("yolo/");
  const [regSha256, setRegSha256] = useState("");
  const [regMetricsSource, setRegMetricsSource] =
    useState<AIModelVersion["metricsSource"]>("LockedFieldTestSet");
  const [regDatasetVersion, setRegDatasetVersion] = useState("");
  const [regTrainedBy, setRegTrainedBy] = useState("AccessMap Team");
  const [regPrecision, setRegPrecision] = useState("");
  const [regRecall, setRegRecall] = useState("");
  const [regMap50, setRegMap50] = useState("");
  const [regMap5095, setRegMap5095] = useState("");
  const [regNotes, setRegNotes] = useState("");
  const manifestInputRef = useRef<HTMLInputElement | null>(null);
  const [manifestHint, setManifestHint] = useState<string | null>(null);

  // Activate / Rollback Modal state
  const [targetVersion, setTargetVersion] = useState<AIModelVersion | null>(null);
  const [activateReason, setActivateReason] = useState("");
  const [ackNonLockedMetrics, setAckNonLockedMetrics] = useState(false);
  const [activateSubmitting, setActivateSubmitting] = useState(false);
  const [activateError, setActivateError] = useState<string | null>(null);
  const [syncingRuntime, setSyncingRuntime] = useState(false);

  const loadData = useCallback(async (weeks: number) => {
    setLoading(true);
    setError(null);
    try {
      const [overviewRes, driftRes] = await Promise.all([
        apiRequest<AIModelOverview>("/api/v1/admin/ai-models", { noCache: true }),
        apiRequest<AIModelDriftReport>(`/api/v1/admin/ai-models/drift?weeks=${weeks}`, { noCache: true }),
      ]);
      setOverview(overviewRes.data);
      setDrift(driftRes.data);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? `${err.message} (${err.code ?? err.status})`
          : "Không thể tải dữ liệu quản lý mô hình AI.";
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData(driftWeeks);
  }, [driftWeeks, loadData]);

  const activeVersion = useMemo(
    () => overview?.versions.find((v) => v.status === "Active") ?? null,
    [overview],
  );

  const runtimeMismatch = useMemo(
    () =>
      Boolean(
        overview?.runtimeHealth.reachable &&
          activeVersion &&
          ((overview.runtimeHealth.loadedModelVersion &&
            overview.runtimeHealth.loadedModelVersion !== activeVersion.versionLabel) ||
            (overview.runtimeHealth.loadedArtifactSha256 &&
              overview.runtimeHealth.loadedArtifactSha256.toLowerCase() !==
                activeVersion.sha256.toLowerCase())),
      ),
    [overview, activeVersion],
  );

  const handleSyncRuntime = async () => {
    setSyncingRuntime(true);
    setFeedback(null);
    try {
      const res = await apiRequest<AIModelOverview["runtimeHealth"]>(
        "/api/v1/admin/ai-models/sync",
        { method: "POST" },
      );
      setFeedback({
        ok: true,
        text: `Đã đồng bộ AI Service về phiên bản ${res.data.loadedModelVersion ?? activeVersion?.versionLabel ?? "Active"}.`,
      });
      await loadData(driftWeeks);
    } catch (err) {
      setFeedback({
        ok: false,
        text:
          err instanceof ApiError
            ? `${err.message} (${err.code ?? err.status})`
            : "Không thể đồng bộ lại AI Service với phiên bản Active trong cơ sở dữ liệu.",
      });
    } finally {
      setSyncingRuntime(false);
    }
  };

  const handleManifestFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setRegisterError(null);
    setManifestHint(null);
    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Invalid manifest object");
      }

      const pickStr = (...keys: string[]) => {
        for (const k of keys) {
          const val = parsed[k];
          if (typeof val === "string" && val.trim() !== "") return val.trim();
        }
        return null;
      };

      const metricsObj =
        (parsed.metrics && typeof parsed.metrics === "object" && !Array.isArray(parsed.metrics)
          ? (parsed.metrics as Record<string, unknown>)
          : parsed.metricsJson &&
              typeof parsed.metricsJson === "object" &&
              !Array.isArray(parsed.metricsJson)
            ? (parsed.metricsJson as Record<string, unknown>)
            : parsed) as Record<string, unknown>;

      const pickMetric = (...keys: string[]) => {
        for (const src of [metricsObj, parsed]) {
          for (const k of keys) {
            const num = Number(src[k]);
            if (src[k] !== undefined && src[k] !== null && src[k] !== "" && Number.isFinite(num) && num >= 0 && num <= 1) {
              return num.toFixed(4);
            }
          }
        }
        return null;
      };

      const name = pickStr("name", "modelName", "model_name");
      if (name) setRegName(name);

      const versionLabel = pickStr("versionLabel", "version_label");
      if (versionLabel) setRegVersionLabel(versionLabel);

      const artifactPath = pickStr("artifactPath", "artifact_path");
      if (artifactPath) setRegArtifactPath(artifactPath);

      const sha256 = pickStr("sha256", "artifactSha256", "artifact_sha256");
      if (sha256) setRegSha256(sha256.toLowerCase());

      const src = pickStr("metricsSource", "metrics_source");
      if (
        src === "LockedFieldTestSet" ||
        src === "CheckpointValidation" ||
        src === "OperatorDeclared"
      ) {
        setRegMetricsSource(src);
      }

      const datasetVersion = pickStr("datasetVersion", "dataset_version");
      if (datasetVersion) setRegDatasetVersion(datasetVersion);

      const trainedBy = pickStr("trainedBy", "trained_by");
      if (trainedBy) setRegTrainedBy(trainedBy);

      const notes = pickStr("notes");
      if (notes) setRegNotes(notes);

      const p = pickMetric("precision", "p");
      if (p !== null) setRegPrecision(p);
      const r = pickMetric("recall", "r");
      if (r !== null) setRegRecall(r);
      const m50 = pickMetric("map50", "mAP50");
      if (m50 !== null) setRegMap50(m50);
      const m5095 = pickMetric("map50_95", "map5095", "mAP50_95");
      if (m5095 !== null) setRegMap5095(m5095);

      setManifestHint(
        `Đã tự động điền thông tin từ ${file.name}. Vui lòng kiểm tra lại trước khi đăng ký.`,
      );
    } catch {
      setRegisterError(
        "Không thể đọc tệp model-manifest.json. Vui lòng chọn đúng tệp JSON hợp lệ xuất từ Colab.",
      );
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegisterError(null);

    const parsedMetrics: Record<string, number> = {};
    const pairs: Array<[string, string]> = [
      ["precision", regPrecision],
      ["recall", regRecall],
      ["map50", regMap50],
      ["map50_95", regMap5095],
    ];
    for (const [key, raw] of pairs) {
      if (raw.trim() !== "") {
        const val = Number(raw);
        if (!Number.isFinite(val) || val < 0 || val > 1) {
          setRegisterError(`Chỉ số ${key} phải nằm trong khoảng 0 đến 1.`);
          return;
        }
        parsedMetrics[key] = val;
      }
    }

    setRegisterSubmitting(true);
    try {
      await apiRequest<AIModelVersion>("/api/v1/admin/ai-models", {
        method: "POST",
        body: {
          modelRole: "PrimaryCV",
          name: regName.trim(),
          versionLabel: regVersionLabel.trim(),
          artifactPath: regArtifactPath.trim(),
          sha256: regSha256.trim().toLowerCase(),
          metricsSource: regMetricsSource,
          datasetVersion: regDatasetVersion.trim() || null,
          trainedAt: null,
          trainedBy: regTrainedBy.trim() || null,
          metricsJson: Object.keys(parsedMetrics).length > 0 ? parsedMetrics : null,
          notes: regNotes.trim() || null,
        },
      });
      setRegisterOpen(false);
      setRegVersionLabel("");
      setRegArtifactPath("yolo/");
      setRegSha256("");
      setRegPrecision("");
      setRegRecall("");
      setRegMap50("");
      setRegMap5095("");
      setRegNotes("");
      setManifestHint(null);
      setFeedback({ ok: true, text: "Đã thêm phiên bản mô hình AI mới." });
      await loadData(driftWeeks);
    } catch (err) {
      setRegisterError(
        err instanceof ApiError
          ? `${err.message} (${err.code ?? err.status})`
          : "Không thể đăng ký phiên bản mô hình AI.",
      );
    } finally {
      setRegisterSubmitting(false);
    }
  };

  const handleActivateConfirm = async () => {
    if (!targetVersion) return;
    const trimmed = activateReason.trim();
    if (trimmed.length < 10) {
      setActivateError("Vui lòng nhập lý do chuyển đổi tối thiểu 10 ký tự.");
      return;
    }

    setActivateSubmitting(true);
    setActivateError(null);
    try {
      await apiRequest<AIModelVersion>(
        `/api/v1/admin/ai-models/${targetVersion.id}/activate`,
        {
          method: "POST",
          body: { reason: trimmed },
        },
      );
      const label = targetVersion.versionLabel;
      setTargetVersion(null);
      setActivateReason("");
      setFeedback({
        ok: true,
        text: `Đã nạp nóng và kích hoạt phiên bản ${label} trên AI service.`,
      });
      await loadData(driftWeeks);
    } catch (err) {
      setActivateError(
        err instanceof ApiError
          ? `${err.message} (${err.code ?? err.status})`
          : "Không thể nạp lại mô hình trên AI service. Phiên bản đang chạy được giữ nguyên.",
      );
      await loadData(driftWeeks);
    } finally {
      setActivateSubmitting(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1400px] space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
            Hệ thống · Quản lý mô hình AI
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-950">
            Quản lý phiên bản mô hình AI
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">
            Theo dõi trạng thái dịch vụ AI, so sánh chỉ số đánh giá, kích hoạt hoặc khôi phục
            an toàn phiên bản nhận diện chính và xem chỉ báo độ tin cậy theo tuần.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => void loadData(driftWeeks)} disabled={loading}>
            <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />
            Làm mới
          </Button>
          <Button onClick={() => { setRegisterError(null); setManifestHint(null); setRegisterOpen(true); }}>
            <Plus className="size-4" />
            Thêm phiên bản mới
          </Button>
        </div>
      </div>

      {feedback ? (
        <div
          className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm ${
            feedback.ok
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-rose-200 bg-rose-50 text-rose-900"
          }`}
        >
          {feedback.ok ? (
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-700" />
          ) : (
            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-rose-700" />
          )}
          <span>{feedback.text}</span>
        </div>
      ) : null}

      {error ? (
        <Card className="border-rose-200 bg-rose-50/70">
          <CardContent className="flex items-center gap-3 py-4 text-sm text-rose-800">
            <AlertTriangle className="size-5 shrink-0 text-rose-700" />
            <span>{error}</span>
          </CardContent>
        </Card>
      ) : null}

      {loading && !overview ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-44 w-full rounded-xl" />
          <Skeleton className="h-44 w-full rounded-xl" />
        </div>
      ) : overview ? (
        <>
          {/* Runtime Health & Scope Clarification */}
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader className="pb-3">
                <div className="space-y-1">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Activity className="size-4 shrink-0 text-emerald-700" />
                    Trạng thái dịch vụ AI
                  </CardTitle>
                  <CardDescription>
                    Luồng chuyển đổi nạp mô hình vào bộ nhớ dịch vụ AI trước; chỉ khi thành công mới cập nhật trạng thái hoạt động trong hệ thống.
                  </CardDescription>
                </div>
                <Badge
                  className="shrink-0 whitespace-nowrap"
                  variant={
                    !overview.runtimeHealth.reachable || runtimeMismatch
                      ? "red"
                      : "teal"
                  }
                >
                  {!overview.runtimeHealth.reachable
                    ? "Không phản hồi"
                    : runtimeMismatch
                      ? "Lệch phiên bản với DB"
                      : "Đang hoạt động"}
                </Badge>
              </CardHeader>
              <CardContent className="grid gap-3 sm:grid-cols-3">
                {runtimeMismatch ? (
                  <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-rose-700" />
                      <div>
                        <p className="font-semibold">
                          AI Service đang nạp{" "}
                          <span className="font-mono">
                            {overview.runtimeHealth.loadedModelVersion ?? "—"}
                          </span>{" "}
                          nhưng bản Active trong DB là{" "}
                          <span className="font-mono">
                            {activeVersion?.versionLabel ?? "—"}
                          </span>
                          .
                        </p>
                        <p className="mt-0.5 text-rose-800/90">
                          Có thể container AI vừa khởi động lại về trọng số mặc định. Hệ thống sẽ tự đồng bộ hoặc bạn bấm đồng bộ ngay.
                        </p>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      className="border-rose-300 bg-white text-rose-800 hover:bg-rose-100"
                      onClick={() => void handleSyncRuntime()}
                      disabled={syncingRuntime}
                    >
                      <RefreshCw
                        className={`size-3.5 ${syncingRuntime ? "animate-spin" : ""}`}
                      />
                      {syncingRuntime ? "Đang đồng bộ…" : "Đồng bộ lại AI Service"}
                    </Button>
                  </div>
                ) : null}
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">
                    Đang nạp trên AI Service
                  </p>
                  <p className="mt-1 font-mono text-sm font-semibold text-slate-900">
                    {overview.runtimeHealth.loadedModelVersion ?? activeVersion?.versionLabel ?? "—"}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Active DB: {activeVersion?.versionLabel ?? "—"}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">
                    SHA-256 Artifact
                  </p>
                  <p className="mt-1 truncate font-mono text-xs text-slate-800" title={overview.runtimeHealth.loadedArtifactSha256 ?? activeVersion?.sha256 ?? ""}>
                    {(overview.runtimeHealth.loadedArtifactSha256 ?? activeVersion?.sha256 ?? "—").slice(0, 18)}…
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Policy: {overview.runtimeHealth.policyVersion ?? "—"}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">
                    Ghi chú hiệu chuẩn
                  </p>
                  <p className="mt-1 text-xs leading-5 text-slate-600">
                    {overview.runtimeHealth.errorDetail
                      ? overview.runtimeHealth.errorDetail
                      : "Kiểm tra lại ngưỡng tin cậy 60% / 80% sau mỗi lần đổi trọng số mô hình."}
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <div className="space-y-1">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Cpu className="size-4 shrink-0 text-slate-700" />
                    Phạm vi quản lý phiên bản
                  </CardTitle>
                  <CardDescription>
                    Chỉ mô hình nhận diện chính được chuyển đổi động; các bộ dò phụ giữ cố định.
                  </CardDescription>
                </div>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {overview.auxiliaryModels.map((aux) => (
                  <div
                    key={aux.role}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50 px-2.5 py-2"
                  >
                    <div>
                      <p className="font-semibold text-slate-800">{aux.role}</p>
                      <p className="font-mono text-[11px] text-slate-500">{aux.artifact}</p>
                    </div>
                    <Badge variant="neutral">Cố định</Badge>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>

          {/* Registered Versions & Comparison */}
          <Card>
            <CardHeader>
              <div className="space-y-1">
                <CardTitle className="text-base">
                  Danh sách phiên bản mô hình chính & So sánh chỉ số
                </CardTitle>
                <CardDescription>
                  Phân biệt rõ nguồn chỉ số từ tập kiểm định khi huấn luyện với bộ kiểm thử thực địa khóa. Tệp mô hình trên máy chủ được đối chiếu SHA-256 trước khi nạp.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              {overview.versions.length === 0 ? (
                <EmptyState
                  title="Chưa có phiên bản mô hình"
                  description="Hãy thêm phiên bản mô hình mới để bắt đầu quản lý."
                />
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full min-w-[940px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold uppercase text-slate-500">
                        <th className="px-4 py-3">Phiên bản</th>
                        <th className="px-4 py-3">Trạng thái</th>
                        <th className="px-4 py-3">Nguồn chỉ số</th>
                        <th className="px-4 py-3">Độ chính xác / Độ bao phủ</th>
                        <th className="px-4 py-3">mAP@50 / mAP@50-95</th>
                        <th className="px-4 py-3">Kết quả đã tạo</th>
                        <th className="whitespace-nowrap px-4 py-3 text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {overview.versions.map((ver) => {
                        const statusBadge = getStatusBadge(ver.status);
                        const sourceBadge = getMetricsSourceBadge(ver.metricsSource);
                        const isActive = ver.status === "Active";
                        const prec = formatMetricDelta(ver.metrics?.precision, isActive ? null : activeVersion?.metrics?.precision);
                        const rec = formatMetricDelta(ver.metrics?.recall, isActive ? null : activeVersion?.metrics?.recall);
                        const map50 = formatMetricDelta(ver.metrics?.map50, isActive ? null : activeVersion?.metrics?.map50);
                        const map5095 = formatMetricDelta(ver.metrics?.map5095, isActive ? null : activeVersion?.metrics?.map5095);

                        return (
                          <tr key={ver.id} className="align-top">
                            <td className="px-4 py-3">
                              <div className="font-mono font-semibold text-slate-950">
                                {ver.versionLabel}
                              </div>
                              <div className="mt-0.5 text-xs text-slate-500">
                                {ver.name} · Bộ dữ liệu: {ver.datasetVersion ?? "—"}
                              </div>
                              <div className="mt-1 font-mono text-[11px] text-slate-500">
                                {ver.artifactPath} · {ver.sha256.slice(0, 12)}…
                              </div>
                              {ver.notes ? (
                                <p className="mt-1 max-w-xs text-xs text-slate-600">{ver.notes}</p>
                              ) : null}
                            </td>
                            <td className="px-4 py-3">
                              <Badge className="whitespace-nowrap" variant={statusBadge.variant}>
                                {statusBadge.label}
                              </Badge>
                              <div className="mt-1 text-[11px] text-slate-500">
                                {ver.modelRole === "PrimaryCV" ? "Nhận diện chính" : ver.modelRole}
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <Badge
                                className="whitespace-nowrap"
                                variant={sourceBadge.variant}
                                title={sourceBadge.hint}
                              >
                                {sourceBadge.label}
                              </Badge>
                            </td>
                            <td className="px-4 py-3 text-xs">
                              <div>
                                P:{" "}
                                <span className="font-semibold text-slate-900">
                                  {prec ? prec.baseText : "—"}
                                </span>
                                {prec?.deltaText ? (
                                  <span className={`ml-1 ${prec.positive ? "text-emerald-700" : "text-rose-700"}`}>
                                    ({prec.deltaText})
                                  </span>
                                ) : null}
                              </div>
                              <div className="mt-1">
                                R:{" "}
                                <span className="font-semibold text-slate-900">
                                  {rec ? rec.baseText : "—"}
                                </span>
                                {rec?.deltaText ? (
                                  <span className={`ml-1 ${rec.positive ? "text-emerald-700" : "text-rose-700"}`}>
                                    ({rec.deltaText})
                                  </span>
                                ) : null}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-xs">
                              <div>
                                mAP@50:{" "}
                                <span className="font-semibold text-slate-900">
                                  {map50 ? map50.baseText : "—"}
                                </span>
                                {map50?.deltaText ? (
                                  <span className={`ml-1 ${map50.positive ? "text-emerald-700" : "text-rose-700"}`}>
                                    ({map50.deltaText})
                                  </span>
                                ) : null}
                              </div>
                              <div className="mt-1">
                                mAP@50-95:{" "}
                                <span className="font-semibold text-slate-900">
                                  {map5095 ? map5095.baseText : "—"}
                                </span>
                                {map5095?.deltaText ? (
                                  <span className={`ml-1 ${map5095.positive ? "text-emerald-700" : "text-rose-700"}`}>
                                    ({map5095.deltaText})
                                  </span>
                                ) : null}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-xs">
                              <span className="font-semibold text-slate-900">
                                {formatNumber(ver.producedResultCount)}
                              </span>
                              <span className="text-slate-500"> lượt phân tích</span>
                              <div className="mt-1 text-[11px] text-slate-500">
                                {formatVietnamDate(ver.createdAt)}
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-right">
                              {ver.status === "Active" ? (
                                <Badge className="whitespace-nowrap" variant="teal">
                                  Đang chạy
                                </Badge>
                              ) : ver.status === "Candidate" ? (
                                <Button
                                  size="sm"
                                  className="whitespace-nowrap"
                                  onClick={() => {
                                    setActivateError(null);
                                    setActivateReason("");
                                    setAckNonLockedMetrics(false);
                                    setTargetVersion(ver);
                                  }}
                                >
                                  Kích hoạt
                                </Button>
                              ) : (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="whitespace-nowrap"
                                  onClick={() => {
                                    setActivateError(null);
                                    setActivateReason("");
                                    setAckNonLockedMetrics(false);
                                    setTargetVersion(ver);
                                  }}
                                >
                                  <RotateCcw className="size-3.5" />
                                  Khôi phục
                                </Button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Drift & Staleness Indicator + Activation Audit History */}
          <div className="grid gap-6 xl:grid-cols-2">
            <Card>
              <CardHeader>
                <div className="space-y-1">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <TrendingUp className="size-4 shrink-0 text-emerald-700" />
                    Chỉ báo độ tin cậy AI theo tuần
                  </CardTitle>
                  <CardDescription>
                    {drift?.disclaimer ??
                      "Chỉ báo tham khảo (không phải cảnh báo thống kê tự động)."}
                  </CardDescription>
                </div>
                <select
                  value={driftWeeks}
                  onChange={(e) => setDriftWeeks(Number(e.target.value))}
                  className="shrink-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
                  aria-label="Khoảng thời gian theo dõi"
                >
                  <option value={4}>4 tuần gần nhất</option>
                  <option value={8}>8 tuần gần nhất</option>
                  <option value={12}>12 tuần gần nhất</option>
                </select>
              </CardHeader>
              <CardContent>
                {!drift || drift.points.length === 0 ? (
                  <EmptyState
                    title="Chưa có mẫu AI hoàn tất"
                    description="Các tuần có phân tích AI hoàn tất sẽ hiển thị cùng cỡ mẫu N."
                  />
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50/80 font-semibold uppercase text-slate-500">
                          <th className="px-3 py-2.5">Tuần (UTC)</th>
                          <th className="px-3 py-2.5">Phiên bản</th>
                          <th className="px-3 py-2.5">Cỡ mẫu (N)</th>
                          <th className="px-3 py-2.5">CV TB</th>
                          <th className="px-3 py-2.5">Thấp (&lt;60%)</th>
                          <th className="px-3 py-2.5">Chưa rõ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {drift.points.map((pt) => (
                          <tr key={`${pt.weekStartUtc}-${pt.modelVersion}`}>
                            <td className="px-3 py-2.5 font-medium text-slate-800">
                              {formatVietnamDate(pt.weekStartUtc)}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-slate-700">
                              {pt.modelVersion}
                            </td>
                            <td className="px-3 py-2.5 font-semibold text-slate-950">
                              N = {formatNumber(pt.sampleCount)}
                            </td>
                            <td className="px-3 py-2.5">
                              {pt.meanCvConfidence != null
                                ? formatPercent(pt.meanCvConfidence * 100, 1)
                                : "—"}
                            </td>
                            <td className="px-3 py-2.5 text-amber-700">
                              {formatNumber(pt.lowConfidenceCount)}
                            </td>
                            <td className="px-3 py-2.5 text-slate-600">
                              {formatNumber(pt.unclearFeatureCount)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <div className="space-y-1">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <History className="size-4 shrink-0 text-slate-700" />
                    Lịch sử kích hoạt & khôi phục
                  </CardTitle>
                  <CardDescription>
                    Mọi lần kích hoạt, khôi phục hoặc nạp lỗi đều được lưu lại bất biến để đối chiếu kiểm toán.
                  </CardDescription>
                </div>
              </CardHeader>
              <CardContent>
                {overview.activations.length === 0 ? (
                  <EmptyState
                    title="Chưa có lượt chuyển đổi nào"
                    description="Lịch sử sẽ xuất hiện khi bạn kích hoạt hoặc khôi phục một phiên bản."
                  />
                ) : (
                  <div className="space-y-2.5">
                    {overview.activations.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 font-mono font-semibold text-slate-900">
                            <span>{item.fromVersionLabel ?? "—"}</span>
                            <ArrowRight className="size-3.5 text-slate-400" />
                            <span>{item.toVersionLabel}</span>
                          </div>
                          <Badge variant={item.outcome === "Succeeded" ? "teal" : "red"}>
                            {item.outcome === "Succeeded" ? "Thành công" : "Nạp AI thất bại"}
                          </Badge>
                        </div>
                        <p className="mt-1.5 text-slate-700">{item.reason}</p>
                        {item.errorDetail ? (
                          <p className="mt-1 rounded bg-rose-50 px-2 py-1 font-mono text-[11px] text-rose-700">
                            {item.errorDetail}
                          </p>
                        ) : null}
                        <p className="mt-1.5 text-[11px] text-slate-500">
                          {item.changedByName ?? "Quản trị viên"} · {formatVietnamDateTime(item.changedAt)}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      ) : null}

      {/* Register Candidate Dialog */}
      <Dialog open={registerOpen} onOpenChange={setRegisterOpen}>
        <DialogContent className="max-w-xl">
          <DialogTitle>Thêm phiên bản mô hình AI mới</DialogTitle>
          <DialogDescription>
            Vì lý do bảo mật, tệp mô hình (<code>.pt</code>) cần được chép sẵn lên máy chủ. Vui lòng nhập đường dẫn tệp và mã SHA-256 để hệ thống đối chiếu trước khi nạp.
          </DialogDescription>
          <form onSubmit={(e) => void handleRegisterSubmit(e)} className="mt-4 space-y-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-slate-700">
                  Tự động điền từ tệp JSON xuất ra từ Colab (không tải tệp <code>.pt</code>)
                </p>
                {manifestHint ? (
                  <p className="mt-0.5 text-[11px] font-medium text-emerald-700">
                    {manifestHint}
                  </p>
                ) : null}
              </div>
              <input
                ref={manifestInputRef}
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleManifestFileChange(e)}
                className="hidden"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => manifestInputRef.current?.click()}
              >
                <Upload className="size-3.5" />
                Nạp từ model-manifest.json
              </Button>
            </div>
            {registerError ? (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {registerError}
              </div>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-semibold text-slate-700">
                Tên mô hình
                <input
                  required
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                />
              </label>
              <label className="block text-xs font-semibold text-slate-700">
                Mã phiên bản (duy nhất)
                <input
                  required
                  placeholder="vd: yolov8s-accessmap-v2"
                  value={regVersionLabel}
                  onChange={(e) => setRegVersionLabel(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm font-normal"
                />
              </label>
            </div>
            <label className="block text-xs font-semibold text-slate-700">
              Đường dẫn tệp mô hình (.pt)
              <input
                required
                placeholder="yolo/accessibility_v8s_v2.pt"
                value={regArtifactPath}
                onChange={(e) => setRegArtifactPath(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm font-normal"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              SHA-256 (64 ký tự hex)
              <input
                required
                placeholder="218c2e58cef6a7d3a3204c6b7eb637d0ad9261d7757fff68a8ae760cc7534c3c"
                value={regSha256}
                onChange={(e) => setRegSha256(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs font-normal"
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-semibold text-slate-700">
                Nguồn chỉ số đánh giá
                <select
                  value={regMetricsSource}
                  onChange={(e) =>
                    setRegMetricsSource(e.target.value as AIModelVersion["metricsSource"])
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal"
                >
                  <option value="LockedFieldTestSet">Bộ kiểm thử thực địa khóa (Khuyến nghị)</option>
                  <option value="CheckpointValidation">Tập kiểm định khi huấn luyện</option>
                  <option value="OperatorDeclared">Tự khai báo</option>
                </select>
              </label>
              <label className="block text-xs font-semibold text-slate-700">
                Phiên bản bộ dữ liệu
                <input
                  placeholder="vd: accessmap-2"
                  value={regDatasetVersion}
                  onChange={(e) => setRegDatasetVersion(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <label className="block text-xs font-semibold text-slate-700" title="Tỷ lệ dự đoán đúng trong số các khung AI khoanh">
                Độ chính xác (P)
                <input
                  type="number"
                  step="0.0001"
                  min="0"
                  max="1"
                  value={regPrecision}
                  onChange={(e) => setRegPrecision(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm font-normal"
                />
              </label>
              <label className="block text-xs font-semibold text-slate-700" title="Tỷ lệ vật thể thật AI phát hiện được">
                Độ bao phủ (R)
                <input
                  type="number"
                  step="0.0001"
                  min="0"
                  max="1"
                  value={regRecall}
                  onChange={(e) => setRegRecall(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm font-normal"
                />
              </label>
              <label className="block text-xs font-semibold text-slate-700" title="Độ chính xác trung bình khi khung khớp ≥ 50% (IoU 0.50)">
                mAP@50
                <input
                  type="number"
                  step="0.0001"
                  min="0"
                  max="1"
                  value={regMap50}
                  onChange={(e) => setRegMap50(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm font-normal"
                />
              </label>
              <label className="block text-xs font-semibold text-slate-700" title="Độ chính xác trung bình khắt khe hơn (IoU 0.50 đến 0.95)">
                mAP@50-95
                <input
                  type="number"
                  step="0.0001"
                  min="0"
                  max="1"
                  value={regMap5095}
                  onChange={(e) => setRegMap5095(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm font-normal"
                />
              </label>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-semibold text-slate-700">
                Đơn vị huấn luyện
                <input
                  value={regTrainedBy}
                  onChange={(e) => setRegTrainedBy(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                />
              </label>
              <label className="block text-xs font-semibold text-slate-700">
                Ghi chú
                <input
                  placeholder="Bản demo hoặc mô tả thay đổi..."
                  value={regNotes}
                  onChange={(e) => setRegNotes(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setRegisterOpen(false)}>
                Hủy
              </Button>
              <Button type="submit" disabled={registerSubmitting}>
                {registerSubmitting ? "Đang lưu..." : "Thêm phiên bản"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Activate / Rollback Confirmation Dialog */}
      <Dialog
        open={Boolean(targetVersion)}
        onOpenChange={(open) => {
          if (!open) {
            setTargetVersion(null);
            setAckNonLockedMetrics(false);
          }
        }}
      >
        <DialogContent>
          <DialogTitle>
            {targetVersion?.status === "Retired"
              ? `Khôi phục phiên bản ${targetVersion.versionLabel}`
              : `Kích hoạt phiên bản ${targetVersion?.versionLabel}`}
          </DialogTitle>
          <DialogDescription>
            Hệ thống sẽ kiểm tra mã SHA-256 và nạp mô hình vào dịch vụ AI trước. Nếu nạp thất bại, phiên bản đang chạy được giữ nguyên và lỗi sẽ được lưu lại trong lịch sử.
          </DialogDescription>
          <div className="mt-4 space-y-3 text-sm">
            {targetVersion && targetVersion.metricsSource !== "LockedFieldTestSet" ? (
              <div className="space-y-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-900">
                <p className="font-semibold">
                  Cảnh báo nguồn số liệu: {targetVersion.metricsSource === "OperatorDeclared"
                    ? "Tự khai báo"
                    : "Tập kiểm định khi huấn luyện"}
                </p>
                <p>
                  Phiên bản này chưa có báo cáo vượt qua bộ kiểm thử thực địa khóa. Chỉ nên dùng cho demo hoặc khôi phục khẩn cấp khi quản trị viên xác nhận rõ rủi ro.
                </p>
                <label className="flex cursor-pointer items-start gap-2 font-medium text-rose-950">
                  <input
                    type="checkbox"
                    checked={ackNonLockedMetrics}
                    onChange={(e) => setAckNonLockedMetrics(e.target.checked)}
                    className="mt-0.5 size-4 rounded border-rose-300"
                  />
                  <span>Tôi xác nhận phiên bản này chưa đánh giá trên bộ test thực địa khóa và vẫn muốn chuyển đổi.</span>
                </label>
              </div>
            ) : null}
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Lưu ý: Sau khi đổi phiên bản, nên rà soát lại các ngưỡng 60% / 80% vì điểm độ tin cậy AI giữa các phiên bản có thể khác nhau.
            </div>
            {activateError ? (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {activateError}
              </div>
            ) : null}
            <label className="block text-xs font-semibold text-slate-700">
              Lý do chuyển đổi (bắt buộc, tối thiểu 10 ký tự)
              <textarea
                rows={3}
                value={activateReason}
                onChange={(e) => setActivateReason(e.target.value)}
                placeholder="Ghi rõ lý do kích hoạt hoặc rollback để lưu nhật ký kiểm toán..."
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
              />
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setTargetVersion(null);
                  setAckNonLockedMetrics(false);
                }}
              >
                Hủy
              </Button>
              <Button
                onClick={() => void handleActivateConfirm()}
                disabled={
                  activateSubmitting ||
                  (targetVersion !== null &&
                    targetVersion.metricsSource !== "LockedFieldTestSet" &&
                    !ackNonLockedMetrics)
                }
              >
                {activateSubmitting ? "Đang nạp & xác nhận..." : "Xác nhận chuyển đổi"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
