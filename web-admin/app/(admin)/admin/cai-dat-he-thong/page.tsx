"use client";

import { useEffect, useState } from "react";
import {
  Settings2,
  Save,
  CheckCircle2,
  MapPin,
  Sparkles,
  ShieldAlert,
  Plus,
  X,
} from "lucide-react";
import { apiRequest } from "@/shared/api/api-client";
import {
  communityModerationRepository,
  type CommentModerationPolicy,
  type ReputationPolicyConfig,
} from "@/entities/community-moderation";
import { formatPercent } from "@/shared/lib/format";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/shared/ui/card";

export default function SystemSettingsPage() {
  const [policy, setPolicy] = useState<PolicyReference | null>(null);
  const [policyUnavailable, setPolicyUnavailable] = useState(false);

  // Comment Moderation & Banned Keywords Policy (persisted in PostgreSQL)
  const [commentPolicy, setCommentPolicy] = useState<CommentModerationPolicy>({
    autoPublishComments: true,
    editWindowMinutes: 60,
    blockExternalLinks: true,
    allowedDomains: ["accessmap.vn"],
    bannedKeywords: [],
    maxReportsPer10Minutes: 3,
    falseReportAlertThreshold: 3,
    repeatedTargetAlertThreshold: 3,
    autoHideCommentReportCount: 3,
  });
  const [newKeywordInput, setNewKeywordInput] = useState("");
  const [newDomainInput, setNewDomainInput] = useState("");
  const [policySaving, setPolicySaving] = useState(false);
  const [policySaveResult, setPolicySaveResult] = useState<{ ok: boolean; text: string } | null>(null);

  const [repPolicy, setRepPolicy] = useState<ReputationPolicyConfig | null>(null);
  const [repSaving, setRepSaving] = useState(false);
  const [repSaveResult, setRepSaveResult] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    communityModerationRepository
      .getCommentPolicy()
      .then((res) => setCommentPolicy(res.data))
      .catch(() => {});
    communityModerationRepository
      .getReputationPolicy()
      .then((res) => setRepPolicy(res.data))
      .catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    void apiRequest<PolicyReference>("/api/v1/admin/policy-reference")
      .then(({ data }) => { if (active) setPolicy(data); })
      .catch(() => { if (active) setPolicyUnavailable(true); });
    return () => { active = false; };
  }, []);

  const handleSave = async () => {
    setPolicySaving(true);
    setPolicySaveResult(null);
    try {
      const saved =
        await communityModerationRepository.saveCommentPolicy(commentPolicy);
      setCommentPolicy(saved.data);
      setPolicySaveResult({ ok: true, text: "Đã lưu bộ lọc bình luận và ngưỡng chống spam vào cơ sở dữ liệu." });
    } catch {
      setPolicySaveResult({ ok: false, text: "Không thể lưu bộ lọc bình luận. Vui lòng thử lại." });
    } finally {
      setPolicySaving(false);
    }
  };

  const handleSaveReputationPolicy = async () => {
    if (!repPolicy) return;
    setRepSaveResult(null);
    if (
      repPolicy.limitedStandingMin <= 0 ||
      repPolicy.normalStandingMin <= repPolicy.limitedStandingMin ||
      repPolicy.normalStandingMin > 100 ||
      repPolicy.initialStanding < 0 ||
      repPolicy.initialStanding > 100
    ) {
      setRepSaveResult({
        ok: false,
        text: "Mốc điểm uy tín không hợp lệ (cần 0 < Hạn chế nhẹ < Bình thường ≤ 100).",
      });
      return;
    }
    if (
      !(
        repPolicy.normalSubmissionLimit >= repPolicy.limitedSubmissionLimit &&
        repPolicy.limitedSubmissionLimit >= repPolicy.restrictedSubmissionLimit &&
        repPolicy.restrictedSubmissionLimit > 0
      ) ||
      !(
        repPolicy.normalReportLimit >= repPolicy.limitedReportLimit &&
        repPolicy.limitedReportLimit >= repPolicy.restrictedReportLimit &&
        repPolicy.restrictedReportLimit > 0
      )
    ) {
      setRepSaveResult({
        ok: false,
        text: "Giới hạn lượt mỗi ngày phải thỏa mãn: Bình thường ≥ Hạn chế nhẹ ≥ Bị hạn chế > 0.",
      });
      return;
    }
    if (repPolicy.fabricationPenalty < repPolicy.attributableFalseSubmissionPenalty) {
      setRepSaveResult({
        ok: false,
        text: "Mức trừ cố ý làm giả phải ≥ mức trừ đóng góp sai.",
      });
      return;
    }
    setRepSaving(true);
    try {
      const saved = await communityModerationRepository.saveReputationPolicy(repPolicy);
      setRepPolicy(saved.data);
      setRepSaveResult({
        ok: true,
        text: "Đã lưu cấu hình Điểm uy tín & Giới hạn quyền vào cơ sở dữ liệu.",
      });
      const refreshed = await apiRequest<PolicyReference>("/api/v1/admin/policy-reference");
      setPolicy(refreshed.data);
    } catch (err) {
      setRepSaveResult({
        ok: false,
        text: err instanceof Error ? err.message : "Không thể lưu cấu hình Điểm uy tín.",
      });
    } finally {
      setRepSaving(false);
    }
  };

  const handleAddKeywords = () => {
    const parts = newKeywordInput
      .split(/[,\n]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    if (parts.length === 0) return;
    setCommentPolicy((prev) => ({
      ...prev,
      bannedKeywords: Array.from(new Set([...prev.bannedKeywords, ...parts])),
    }));
    setNewKeywordInput("");
  };

  const handleAddDomain = () => {
    const d = newDomainInput.trim().toLowerCase();
    if (!d) return;
    setCommentPolicy((prev) => ({
      ...prev,
      allowedDomains: Array.from(new Set([...prev.allowedDomains, d])),
    }));
    setNewDomainInput("");
  };

  return (
    <div className="mx-auto w-full max-w-[1200px] space-y-6 p-4 sm:p-6 xl:p-7">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="grid size-11 place-items-center rounded-xl bg-teal-50 text-teal-700 shadow-sm border border-teal-100">
            <Settings2 className="size-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-extrabold tracking-tight text-slate-950 sm:text-2xl">
                Cài đặt hệ thống & Tham số nghiệp vụ
              </h1>
            </div>
            <p className="mt-0.5 text-sm text-slate-500">
              Xem tham số đánh giá AI, xác thực vị trí, quy tắc tính điểm và quản lý bộ lọc bình luận.
            </p>
          </div>
        </div>
      </div>

      {policySaveResult && (
        <div
          role="status"
          className={`flex items-center gap-3 rounded-xl border p-4 text-sm font-medium shadow-sm ${
            policySaveResult.ok
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-red-200 bg-red-50 text-red-800"
          }`}
        >
          <CheckCircle2 className={`size-5 shrink-0 ${policySaveResult.ok ? "text-emerald-600" : "text-red-600"}`} />
          <div>
            <strong>{policySaveResult.text}</strong>
          </div>
        </div>
      )}

      {/* Grid Content */}
      <div className="grid gap-6 md:grid-cols-2">
        <Card className="shadow-sm">
          <CardHeader>
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-teal-700 font-semibold text-sm">
                <Sparkles className="size-4" /> Kiểm duyệt đóng góp
              </div>
              <CardTitle className="text-lg">Ngưỡng đánh giá AI</CardTitle>
              <CardDescription>
                AI đưa ra khuyến nghị. Kiểm duyệt viên quyết định công bố hoặc từ chối.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {policy ? (
              <>
                <PolicyThreshold id="ai-high" label="Ngưỡng tin cậy cao" value={policy.ai.highConfidenceAdvisoryThreshold} />
                <PolicyThreshold id="ai-low" label="Ngưỡng tin cậy thấp" value={policy.ai.lowConfidenceAdvisoryThreshold} />
                <p className="text-xs text-slate-500">Chỉ xem. Khoảng điều chỉnh trên Admin chưa được hỗ trợ.</p>
              </>
            ) : (
              <p className="text-sm text-slate-500" role="status">
                {policyUnavailable ? "Không thể tải ngưỡng AI đang áp dụng." : "Đang tải ngưỡng AI…"}
              </p>
            )}
          </CardContent>
        </Card>
        {/* Card 2: Bán kính GPS & Minh chứng */}
        <Card className="shadow-sm">
          <CardHeader>
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-teal-700 font-semibold text-sm">
                <MapPin className="size-4" /> Bán kính thực địa & Minh chứng
                ảnh/video
              </div>
              <CardTitle className="text-lg">Xác thực vị trí thực tế</CardTitle>
              <CardDescription>
                Quy chuẩn chống gian lận tọa độ và kiểm soát chất lượng dữ liệu
                hiện trường.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {policy ? (
              <>
                <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm">
                  <span className="font-medium text-slate-800">Khoảng cách GPS tối đa cho phép</span>
                  <span className="font-bold text-teal-700 font-mono">{policy.verification.captureRadiusMeters} mét</span>
                </div>
                <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm">
                  <span className="font-medium text-slate-800">Sai số định vị GPS tối đa</span>
                  <span className="font-bold text-teal-700 font-mono">{policy.verification.maxCaptureHorizontalAccuracyMeters} mét</span>
                </div>
                <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm">
                  <span className="font-medium text-slate-800">Thời lượng video minh chứng</span>
                  <span className="font-bold text-teal-700 font-mono">
                    {policy.verification.minVideoDurationSeconds} – {policy.verification.maxVideoDurationSeconds} giây
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm">
                  <div>
                    <p className="font-medium text-slate-900">Đối chiếu GPS theo EXIF và vị trí thiết bị</p>
                    <p className="text-xs text-slate-500">
                      Hiệu lực vị trí GPS tối đa {policy.verification.maxCaptureGpsFixAgeSeconds} giây khi chụp.
                    </p>
                  </div>
                  <Badge variant="teal" className="shrink-0">Bắt buộc</Badge>
                </div>
                <p className="text-xs text-slate-500">Chỉ xem. Áp dụng theo cấu hình Backend.</p>
              </>
            ) : (
              <p className="text-sm text-slate-500" role="status">
                {policyUnavailable ? "Không thể tải tham số xác thực vị trí." : "Đang tải tham số xác thực vị trí…"}
              </p>
            )}
          </CardContent>
        </Card>

        <Card className="shadow-sm border-teal-100 bg-teal-50/30 md:col-span-2">
          <CardHeader>
            <CardTitle className="text-lg">Quy tắc tính điểm</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-slate-700">
            {policy ? (
              <ScoringReference scoring={policy.scoring} />
            ) : (
              <p role="status">{policyUnavailable ? "Không thể tải chính sách tính điểm." : "Đang tải chính sách tính điểm…"}</p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Card 4b: Cấu hình động Khung Điểm uy tín & Giới hạn quyền (DB-backed) */}
      <Card className="shadow-sm border-slate-200">
        <CardHeader>
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-teal-700 font-semibold text-sm">
                <Sparkles className="size-4" /> Quy tắc Điểm uy tín, Danh vọng &amp; Phân quyền
              </div>
              <CardTitle className="text-lg mt-0.5">
                Khung Điểm uy tín &amp; Giới hạn quyền hành vi
              </CardTitle>
              <CardDescription>
                Chỉnh sửa trực tiếp các mốc Điểm uy tín, hạn mức đóng góp/báo cáo mỗi ngày cho từng nhóm và mức cộng/trừ điểm.
              </CardDescription>
            </div>
            <Button
              size="sm"
              onClick={() => void handleSaveReputationPolicy()}
              disabled={!repPolicy || repSaving}
              className="bg-teal-600 hover:bg-teal-700 text-white shrink-0"
            >
              <Save className="size-4" />{" "}
              {repSaving ? "Đang lưu..." : "Lưu cấu hình uy tín"}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          {repSaveResult && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-sm ${
                repSaveResult.ok
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-red-200 bg-red-50 text-red-700"
              }`}
            >
              {repSaveResult.text}
            </div>
          )}

          {!repPolicy ? (
            <p className="text-sm text-slate-500">Đang tải cấu hình Điểm uy tín…</p>
          ) : (
            <>
              <div className="grid gap-3 md:grid-cols-3">
                <div className="space-y-2.5 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold uppercase tracking-wide text-emerald-800">
                      Mức Bình thường
                    </span>
                    <Badge variant="teal">≥ {repPolicy.normalStandingMin} điểm</Badge>
                  </div>
                  <label className="block text-xs font-medium text-slate-700">
                    Ngưỡng tối thiểu (Điểm uy tín)
                    <input
                      type="number"
                      min={2}
                      max={100}
                      value={repPolicy.normalStandingMin}
                      onChange={(e) =>
                        setRepPolicy((prev) =>
                          prev ? { ...prev, normalStandingMin: Number(e.target.value) || 0 } : prev,
                        )
                      }
                      className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-mono"
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block text-xs text-slate-600">
                      Đóng góp / ngày
                      <input
                        type="number"
                        min={1}
                        value={repPolicy.normalSubmissionLimit}
                        onChange={(e) =>
                          setRepPolicy((prev) =>
                            prev ? { ...prev, normalSubmissionLimit: Number(e.target.value) || 1 } : prev,
                          )
                        }
                        className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-mono"
                      />
                    </label>
                    <label className="block text-xs text-slate-600">
                      Báo cáo / ngày
                      <input
                        type="number"
                        min={1}
                        value={repPolicy.normalReportLimit}
                        onChange={(e) =>
                          setRepPolicy((prev) =>
                            prev ? { ...prev, normalReportLimit: Number(e.target.value) || 1 } : prev,
                          )
                        }
                        className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-mono"
                      />
                    </label>
                  </div>
                </div>

                <div className="space-y-2.5 rounded-xl border border-amber-200 bg-amber-50/40 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold uppercase tracking-wide text-amber-800">
                      Mức Hạn chế nhẹ
                    </span>
                    <Badge variant="amber">
                      {repPolicy.limitedStandingMin} – {Math.max(repPolicy.limitedStandingMin, repPolicy.normalStandingMin - 1)} điểm
                    </Badge>
                  </div>
                  <label className="block text-xs font-medium text-slate-700">
                    Ngưỡng tối thiểu (Điểm uy tín)
                    <input
                      type="number"
                      min={1}
                      max={99}
                      value={repPolicy.limitedStandingMin}
                      onChange={(e) =>
                        setRepPolicy((prev) =>
                          prev ? { ...prev, limitedStandingMin: Number(e.target.value) || 0 } : prev,
                        )
                      }
                      className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-mono"
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block text-xs text-slate-600">
                      Đóng góp / ngày
                      <input
                        type="number"
                        min={1}
                        value={repPolicy.limitedSubmissionLimit}
                        onChange={(e) =>
                          setRepPolicy((prev) =>
                            prev ? { ...prev, limitedSubmissionLimit: Number(e.target.value) || 1 } : prev,
                          )
                        }
                        className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-mono"
                      />
                    </label>
                    <label className="block text-xs text-slate-600">
                      Báo cáo / ngày
                      <input
                        type="number"
                        min={1}
                        value={repPolicy.limitedReportLimit}
                        onChange={(e) =>
                          setRepPolicy((prev) =>
                            prev ? { ...prev, limitedReportLimit: Number(e.target.value) || 1 } : prev,
                          )
                        }
                        className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-mono"
                      />
                    </label>
                  </div>
                </div>

                <div className="space-y-2.5 rounded-xl border border-rose-200 bg-rose-50/40 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold uppercase tracking-wide text-rose-800">
                      Mức Bị hạn chế
                    </span>
                    <Badge variant="red">&lt; {repPolicy.limitedStandingMin} điểm</Badge>
                  </div>
                  <p className="text-[11px] leading-4 text-rose-800">
                    Tài khoản dưới ngưỡng <strong>{repPolicy.limitedStandingMin}</strong> điểm bị siết hạn mức và cần kiểm duyệt kỹ.
                  </p>
                  <div className="grid grid-cols-2 gap-2 pt-2">
                    <label className="block text-xs text-slate-600">
                      Đóng góp / ngày
                      <input
                        type="number"
                        min={1}
                        value={repPolicy.restrictedSubmissionLimit}
                        onChange={(e) =>
                          setRepPolicy((prev) =>
                            prev ? { ...prev, restrictedSubmissionLimit: Number(e.target.value) || 1 } : prev,
                          )
                        }
                        className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-mono"
                      />
                    </label>
                    <label className="block text-xs text-slate-600">
                      Báo cáo / ngày
                      <input
                        type="number"
                        min={1}
                        value={repPolicy.restrictedReportLimit}
                        onChange={(e) =>
                          setRepPolicy((prev) =>
                            prev ? { ...prev, restrictedReportLimit: Number(e.target.value) || 1 } : prev,
                          )
                        }
                        className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-mono"
                      />
                    </label>
                  </div>
                </div>
              </div>

              <div className="grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2">
                <div className="space-y-2.5">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                    Điểm thưởng đóng góp hợp lệ
                  </h4>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <label className="block text-slate-600">
                      Uy tín khởi đầu (/100)
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={repPolicy.initialStanding}
                        onChange={(e) =>
                          setRepPolicy((prev) =>
                            prev ? { ...prev, initialStanding: Number(e.target.value) || 0 } : prev,
                          )
                        }
                        className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-2.5 text-sm font-mono"
                      />
                    </label>
                    <label className="block text-slate-600">
                      + Uy tín khi công bố
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={repPolicy.publicationStandingDelta}
                        onChange={(e) =>
                          setRepPolicy((prev) =>
                            prev ? { ...prev, publicationStandingDelta: Number(e.target.value) || 1 } : prev,
                          )
                        }
                        className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-2.5 text-sm font-mono"
                      />
                    </label>
                    <label className="block text-slate-600">
                      + Danh vọng địa điểm mới
                      <input
                        type="number"
                        min={1}
                        value={repPolicy.newLocationReputationPoints}
                        onChange={(e) =>
                          setRepPolicy((prev) =>
                            prev ? { ...prev, newLocationReputationPoints: Number(e.target.value) || 1 } : prev,
                          )
                        }
                        className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-2.5 text-sm font-mono"
                      />
                    </label>
                    <label className="block text-slate-600">
                      + Danh vọng bổ sung
                      <input
                        type="number"
                        min={1}
                        value={repPolicy.enrichmentReputationPoints}
                        onChange={(e) =>
                          setRepPolicy((prev) =>
                            prev ? { ...prev, enrichmentReputationPoints: Number(e.target.value) || 1 } : prev,
                          )
                        }
                        className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-2.5 text-sm font-mono"
                      />
                    </label>
                    <label className="block text-slate-600">
                      + Uy tín báo cáo đúng
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={repPolicy.validNovelFactualReportStandingDelta}
                        onChange={(e) =>
                          setRepPolicy((prev) =>
                            prev ? { ...prev, validNovelFactualReportStandingDelta: Number(e.target.value) || 1 } : prev,
                          )
                        }
                        className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-2.5 text-sm font-mono"
                      />
                    </label>
                    <label className="block text-slate-600">
                      + Danh vọng báo cáo đúng
                      <input
                        type="number"
                        min={1}
                        value={repPolicy.validNovelFactualReportReputationPoints}
                        onChange={(e) =>
                          setRepPolicy((prev) =>
                            prev ? { ...prev, validNovelFactualReportReputationPoints: Number(e.target.value) || 1 } : prev,
                          )
                        }
                        className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-2.5 text-sm font-mono"
                      />
                    </label>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                    Mức trừ Điểm uy tín khi vi phạm
                  </h4>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <label className="block text-slate-600">
                      Đóng góp sai
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={repPolicy.attributableFalseSubmissionPenalty}
                        onChange={(e) =>
                          setRepPolicy((prev) =>
                            prev ? { ...prev, attributableFalseSubmissionPenalty: Number(e.target.value) || 1 } : prev,
                          )
                        }
                        className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-2.5 text-sm font-mono"
                      />
                    </label>
                    <label className="block text-slate-600">
                      Cố ý làm giả
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={repPolicy.fabricationPenalty}
                        onChange={(e) =>
                          setRepPolicy((prev) =>
                            prev ? { ...prev, fabricationPenalty: Number(e.target.value) || 1 } : prev,
                          )
                        }
                        className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-2.5 text-sm font-mono"
                      />
                    </label>
                    <label className="block text-slate-600">
                      Báo cáo ác ý
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={repPolicy.maliciousReportPenalty}
                        onChange={(e) =>
                          setRepPolicy((prev) =>
                            prev ? { ...prev, maliciousReportPenalty: Number(e.target.value) || 1 } : prev,
                          )
                        }
                        className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-2.5 text-sm font-mono"
                      />
                    </label>
                    <label className="block text-slate-600">
                      Spam / Quảng cáo
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={repPolicy.commentSpamPenalty}
                        onChange={(e) =>
                          setRepPolicy((prev) =>
                            prev ? { ...prev, commentSpamPenalty: Number(e.target.value) || 1 } : prev,
                          )
                        }
                        className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-2.5 text-sm font-mono"
                      />
                    </label>
                    <label className="block text-slate-600">
                      Ngôn từ thù ghét / thô tục
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={repPolicy.commentHarassmentPenalty}
                        onChange={(e) =>
                          setRepPolicy((prev) =>
                            prev ? { ...prev, commentHarassmentPenalty: Number(e.target.value) || 1 } : prev,
                          )
                        }
                        className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-2.5 text-sm font-mono"
                      />
                    </label>
                    <label className="block text-slate-600">
                      Xâm phạm riêng tư / thao túng
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={repPolicy.commentPrivacyThreatPenalty}
                        onChange={(e) =>
                          setRepPolicy((prev) =>
                            prev ? { ...prev, commentPrivacyThreatPenalty: Number(e.target.value) || 1 } : prev,
                          )
                        }
                        className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-2.5 text-sm font-mono"
                      />
                    </label>
                  </div>
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Card 5: Quản lý Từ cấm, Chặn Web lạ & Chống Spam Báo cáo (DB-backed) */}
      <Card className="shadow-sm border-slate-200">
        <CardHeader>
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-teal-700 font-semibold text-sm">
                <ShieldAlert className="size-4" /> Kiểm duyệt bình luận, từ cấm
                và chống lạm dụng báo cáo
              </div>
              <CardTitle className="text-lg mt-0.5">
                Bộ lọc từ cấm (***) và ngưỡng bảo vệ cộng đồng
              </CardTitle>
              <CardDescription>
                Lưu trực tiếp vào PostgreSQL. Áp dụng ngay lập tức cho ứng dụng
                di động khi người dùng đăng/sửa bình luận hoặc gửi báo cáo.
              </CardDescription>
            </div>
            <Button
              size="sm"
              onClick={() => void handleSave()}
              disabled={policySaving}
              className="bg-teal-600 hover:bg-teal-700 text-white shrink-0"
            >
              <Save className="size-4" />{" "}
              {policySaving ? "Đang lưu..." : "Lưu bộ lọc"}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 cursor-pointer">
              <div>
                <p className="text-xs font-bold text-slate-900">
                  Đăng thẳng bình luận
                </p>
                <p className="text-[11px] text-slate-500">
                  Hiển thị ngay không chờ duyệt
                </p>
              </div>
              <input
                type="checkbox"
                className="size-4 accent-teal-600"
                checked={commentPolicy.autoPublishComments}
                onChange={(e) =>
                  setCommentPolicy({
                    ...commentPolicy,
                    autoPublishComments: e.target.checked,
                  })
                }
              />
            </label>

            <label className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 cursor-pointer">
              <div>
                <p className="text-xs font-bold text-slate-900">
                  Chặn liên kết ngoài
                </p>
                <p className="text-[11px] text-slate-500">
                  Cảnh báo và che liên kết ngoài bằng ***
                </p>
              </div>
              <input
                type="checkbox"
                className="size-4 accent-teal-600"
                checked={commentPolicy.blockExternalLinks}
                onChange={(e) =>
                  setCommentPolicy({
                    ...commentPolicy,
                    blockExternalLinks: e.target.checked,
                  })
                }
              />
            </label>

            <div className="rounded-xl border border-slate-200 p-3">
              <label className="block text-xs font-bold text-slate-900 mb-1">
                Thời hạn sửa bình luận (phút)
              </label>
              <input
                type="number"
                min={5}
                max={1440}
                className="h-8 w-full rounded-lg border border-slate-200 px-2.5 text-xs font-mono"
                value={commentPolicy.editWindowMinutes}
                onChange={(e) =>
                  setCommentPolicy({
                    ...commentPolicy,
                    editWindowMinutes: Number(e.target.value) || 60,
                  })
                }
              />
            </div>

            <div className="rounded-xl border border-slate-200 p-3">
              <label className="block text-xs font-bold text-slate-900 mb-1">
                Giới hạn báo cáo / 10 phút
              </label>
              <input
                type="number"
                min={1}
                max={30}
                className="h-8 w-full rounded-lg border border-slate-200 px-2.5 text-xs font-mono"
                value={commentPolicy.maxReportsPer10Minutes}
                onChange={(e) =>
                  setCommentPolicy({
                    ...commentPolicy,
                    maxReportsPer10Minutes: Number(e.target.value) || 3,
                  })
                }
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 p-3">
              <label className="block text-xs font-bold text-slate-900 mb-1">
                Cảnh báo báo cáo sai (lượt / 7 ngày)
              </label>
              <input
                type="number"
                min={1}
                max={20}
                className="h-8 w-full rounded-lg border border-slate-200 px-2.5 text-xs font-mono"
                value={commentPolicy.falseReportAlertThreshold}
                onChange={(e) =>
                  setCommentPolicy({
                    ...commentPolicy,
                    falseReportAlertThreshold: Number(e.target.value) || 3,
                  })
                }
              />
            </div>
            <div className="rounded-xl border border-slate-200 p-3">
              <label className="block text-xs font-bold text-slate-900 mb-1">
                Cảnh báo bị báo cáo nhiều (lượt)
              </label>
              <input
                type="number"
                min={2}
                max={20}
                className="h-8 w-full rounded-lg border border-slate-200 px-2.5 text-xs font-mono"
                value={commentPolicy.repeatedTargetAlertThreshold}
                onChange={(e) =>
                  setCommentPolicy({
                    ...commentPolicy,
                    repeatedTargetAlertThreshold: Number(e.target.value) || 3,
                  })
                }
              />
            </div>
            <div className="rounded-xl border border-slate-200 p-3">
              <label className="block text-xs font-bold text-slate-900 mb-1">
                Tự ẩn bình luận khi đủ lượt báo cáo (0 = tắt)
              </label>
              <input
                type="number"
                min={0}
                max={20}
                className="h-8 w-full rounded-lg border border-slate-200 px-2.5 text-xs font-mono"
                value={commentPolicy.autoHideCommentReportCount}
                onChange={(e) =>
                  setCommentPolicy({
                    ...commentPolicy,
                    autoHideCommentReportCount: Number(e.target.value) || 0,
                  })
                }
              />
            </div>
          </div>

          {/* Banned Keywords Manager */}
          <div className="space-y-3 border-t border-slate-100 pt-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  Danh sách từ cấm ({commentPolicy.bannedKeywords.length} từ
                  khóa)
                </h4>
                <p className="text-xs text-slate-500">
                  Nhập nhiều từ cách nhau bằng dấu phẩy hoặc xuống dòng. Hệ
                  thống tự bắt cả biến thể chèn dấu chấm/khoảng trắng.
                </p>
              </div>
              <div className="flex gap-2">
                <input
                  className="h-9 w-64 rounded-lg border border-slate-200 px-3 text-xs"
                  placeholder="Ví dụ: webcado, lừa đảo, cá độ..."
                  value={newKeywordInput}
                  onChange={(e) => setNewKeywordInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddKeywords();
                    }
                  }}
                />
                <Button size="sm" variant="outline" onClick={handleAddKeywords}>
                  <Plus className="size-3.5" /> Thêm từ
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 max-h-48 overflow-y-auto">
              {commentPolicy.bannedKeywords.map((kw) => (
                <span
                  key={kw}
                  className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-700"
                >
                  {kw}
                  <button
                    type="button"
                    onClick={() =>
                      setCommentPolicy((prev) => ({
                        ...prev,
                        bannedKeywords: prev.bannedKeywords.filter(
                          (k) => k !== kw,
                        ),
                      }))
                    }
                    className="rounded-full p-0.5 hover:bg-red-100"
                    aria-label={`Xóa ${kw}`}
                  >
                    <X className="size-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>

          {/* Allowed Domains */}
          <div className="space-y-2 border-t border-slate-100 pt-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <h4 className="text-sm font-bold text-slate-900">
                Tên miền hợp lệ được phép chia sẻ (
                {commentPolicy.allowedDomains.length})
              </h4>
              <div className="flex gap-2">
                <input
                  className="h-9 w-56 rounded-lg border border-slate-200 px-3 text-xs"
                  placeholder="vd: gov.vn, accessmap.vn"
                  value={newDomainInput}
                  onChange={(e) => setNewDomainInput(e.target.value)}
                />
                <Button size="sm" variant="outline" onClick={handleAddDomain}>
                  <Plus className="size-3.5" /> Thêm tên miền
                </Button>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {commentPolicy.allowedDomains.map((dom) => (
                <span
                  key={dom}
                  className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-medium text-teal-800"
                >
                  {dom}
                  <button
                    type="button"
                    onClick={() =>
                      setCommentPolicy((prev) => ({
                        ...prev,
                        allowedDomains: prev.allowedDomains.filter(
                          (d) => d !== dom,
                        ),
                      }))
                    }
                    className="rounded-full p-0.5 hover:bg-teal-100"
                  >
                    <X className="size-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

type Award = { standingDelta: number; reputationPoints: number };

interface PolicyReference {
  policyVersion: string;
  ai: {
    lowConfidenceAdvisoryThreshold: number;
    highConfidenceAdvisoryThreshold: number;
  };
  verification: {
    captureRadiusMeters: number;
    maxCaptureHorizontalAccuracyMeters: number;
    maxCaptureGpsFixAgeSeconds: number;
    minVideoDurationSeconds: number;
    maxVideoDurationSeconds: number;
  };
  scoring: {
    initialStanding: number;
    initialReputation: number;
    firstPublication: Award;
    enrichment: Award;
    usefulReport: Award;
    falseContribution: number;
    fabrication: number;
    maliciousReport: number;
    spam: number;
    harassment: number;
    privacyThreat: number;
    manipulation: number;
  };
}

function PolicyThreshold({ id, label, value }: { id: string; label: string; value: number }) {
  const percent = value * 100;
  return (
    <div>
      <div className="flex justify-between text-sm font-medium text-slate-800">
        <label htmlFor={id}>{label}</label>
        <output htmlFor={id}>{formatPercent(percent)}</output>
      </div>
      <input id={id} type="range" min={0} max={100} step="any" value={percent}
        disabled className="w-full cursor-not-allowed accent-teal-700" />
      <div className="flex justify-between text-xs text-slate-500" aria-hidden="true"><span>0%</span><span>100%</span></div>
    </div>
  );
}

function ScoringReference({ scoring }: { scoring: PolicyReference["scoring"] }) {
  const rewards = [
    { label: "Công bố lần đầu một địa điểm chuẩn", award: scoring.firstPublication },
    { label: "Bổ sung đủ điều kiện cho địa điểm hiện có", award: scoring.enrichment },
    { label: "Báo cáo sai lệch mới và hữu ích đã được xác minh", award: scoring.usefulReport },
  ];
  const deductions = [
    { label: "Đóng góp sai có thể quy trách nhiệm", amount: scoring.falseContribution },
    { label: "Cố ý làm giả (thay mức nhẹ hơn)", amount: scoring.fabrication },
    { label: "Báo cáo ác ý", amount: scoring.maliciousReport },
    { label: "Thư rác hoặc quảng cáo", amount: scoring.spam },
    { label: "Quấy rối hoặc thù ghét", amount: scoring.harassment },
    { label: "Xâm phạm riêng tư hoặc đe dọa", amount: scoring.privacyThreat },
    { label: "Thao túng có phối hợp", amount: scoring.manipulation },
  ];
  return (
    <>
      <p>Ban đầu <strong>{scoring.initialStanding}/100 Điểm uy tín</strong> và <strong>{scoring.initialReputation} Điểm danh vọng</strong>.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <p className="font-semibold">Thưởng đủ điều kiện</p>
          <ul className="space-y-1 text-xs">
            {rewards.map(({ label, award }) => (
              <li key={label}>{label} · +{award.standingDelta} Điểm uy tín, +{award.reputationPoints} Điểm danh vọng</li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-slate-500">Áp dụng điều kiện nguồn, chống trùng và chống lặp.</p>
        </div>
        <div>
          <p className="font-semibold">Trừ Điểm uy tín</p>
          <ul className="space-y-1 text-xs">
            {deductions.map(({ label, amount }) => <li key={label}>{label} · −{amount}</li>)}
          </ul>
        </div>
      </div>
      <p className="text-xs"><strong>Độ tin cậy đóng góp</strong> = số đúng ÷ (số đúng + số sai) × 100%.
        Chỉ tính đánh giá đủ điều kiện đã xử lý. Kết quả chưa đủ căn cứ được loại khỏi mẫu số.
        Không có nhận định được tính thì hiển thị “0%”. Việc công bố hồ sơ độc lập với chỉ số này.
      </p>
    </>
  );
}
