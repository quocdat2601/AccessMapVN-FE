"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { communityModerationRepository } from "@/entities/community-moderation";
import { confirmVoteCase, getContributionEvent, type MutationAttempt, voteCaseApi, wf04Error, type VoteCase, type VoteEvidenceInput } from "@/entities/community-moderation/api/wf04";
import { ApiError, apiRequest, getStoredPortalAuth } from "@/shared/api/api-client";
import { contributionEventStatusLabels, displayLabel, moderationCaseStatusLabels } from "@/entities/community-moderation/lib/presentation";
import { formatVietnamDateTime } from "@/shared/lib/format";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/shared/ui/dialog";

interface Subject { userId: string; name: string; email: string }
interface VoteSummary { voteId: string; voterId: string; comment?: string | null }
const field = "w-full rounded-lg border border-slate-200 bg-white p-2 text-sm";
const voteTypes: Record<number, string> = { 1: "Vẫn chính xác", 2: "Đã thay đổi" };
const voteIdFormat = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const proposedStatuses: Record<number, string> = { 0: "Chưa rõ", 1: "Sử dụng được", 2: "Hạn chế", 3: "Không sử dụng được" };

function VoteEvidenceList({ value }: { value: VoteCase }) {
  return (["Attributed", "Corroborating"] as const).map((role) => (
    <section key={role} className="space-y-1 rounded-xl border border-slate-200 p-3">
      <h4 className="text-sm font-bold">{role === "Attributed" ? "Phiếu của tài khoản bị xem xét" : "Phiếu đối chứng"}</h4>
      {value.evidence.filter((entry) => entry.role === role).map((entry) => (
        <div key={entry.voteId} className="border-t border-slate-100 pt-2 text-xs text-slate-600">
          <p>{voteTypes[entry.voteType] ?? "Phiếu bầu"} · {formatVietnamDateTime(entry.voteCreatedAt)}</p>
          {entry.proposedStatus !== null && <p>Trạng thái đề xuất: {proposedStatuses[entry.proposedStatus] ?? "Chưa rõ"}</p>}
          {entry.voteComment && <p>{entry.voteComment}</p>}
          <p className="break-all">Phiếu {entry.voteId} · Người bỏ phiếu {entry.voterId}</p>
          <p className="break-all">Tiện ích {entry.featureId} · phiên bản {entry.featureVersion}</p>
          {entry.disputeCaseId && <Link className="text-teal-800 underline" href={"/admin/tranh-chap-tiep-can/" + entry.disputeCaseId}>Xem hồ sơ xử lý mâu thuẫn</Link>}
          {entry.submissionId && <p className="break-all">Hồ sơ {entry.submissionId} · lần sửa {entry.submissionRevision}</p>}
        </div>
      ))}
      {!value.evidence.some((entry) => entry.role === role) && <p className="text-xs text-slate-500">Chưa có phiếu.</p>}
    </section>
  ));
}

export function VoteCaseDialog({ caseId, mutation, onNavigate, onClose, onChanged }: {
  caseId?: string; mutation: MutationAttempt; onNavigate: (id: string) => void; onClose: () => void; onChanged: () => void;
}) {
  const [value, setValue] = useState<VoteCase>();
  const [loadError, setLoadError] = useState<string>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [subjectQuery, setSubjectQuery] = useState("");
  const [subject, setSubject] = useState<Subject>();
  const [subjects, setSubjects] = useState<Subject[]>();
  const [related, setRelated] = useState<{ id: string; status: string }[]>();
  const [reason, setReason] = useState("");
  const [distinctReason, setDistinctReason] = useState("");
  const [reviewed, setReviewed] = useState<string[]>([]);
  const [inspected, setInspected] = useState<VoteCase>();
  const [voteId, setVoteId] = useState("");
  const [voteOptions, setVoteOptions] = useState<VoteSummary[]>();
  const [disputeVotes, setDisputeVotes] = useState<VoteSummary[]>();
  const [role, setRole] = useState<VoteEvidenceInput["role"]>("Attributed");
  const [disputeId, setDisputeId] = useState("");
  const [unpreviewedVote, setUnpreviewedVote] = useState<string>();
  const [draft, setDraft] = useState<VoteEvidenceInput[]>([]);
  const [appliedDelta, setAppliedDelta] = useState<number>();
  const [resolve, setResolve] = useState(false);

  const loadCase = useCallback(async (id: string, signal?: AbortSignal, sessionId?: string) => {
    try {
      const data = await voteCaseApi.read(id, signal);
      if (signal?.aborted || (sessionId && getStoredPortalAuth()?.sessionId !== sessionId)) return;
      setValue(data);
      setLoadError(undefined);
      return data;
    } catch (cause) {
      if (!signal?.aborted) setLoadError(wf04Error(cause));
    }
  }, []);

  useEffect(() => {
    if (!caseId) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => void loadCase(caseId, controller.signal), 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [caseId, loadCase]);

  const scoreStatus = value?.scoreStatus;
  useEffect(() => {
    if (!caseId || scoreStatus !== "Pending" || loadError) return;
    const controller = new AbortController();
    const sessionId = getStoredPortalAuth()?.sessionId;
    if (!sessionId) return;
    let timer: number;
    const poll = async () => {
      if (controller.signal.aborted || getStoredPortalAuth()?.sessionId !== sessionId) return;
      const next = await loadCase(caseId, controller.signal, sessionId);
      if (next?.scoreStatus === "Pending" && !controller.signal.aborted) timer = window.setTimeout(poll, 5000);
    };
    timer = window.setTimeout(poll, 5000);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [caseId, loadCase, loadError, scoreStatus]);

  const conductEventId = value?.conductEventId;
  const subjectUserId = value?.subjectUserId ?? subject?.userId;
  useEffect(() => {
    if (scoreStatus !== "Credited" || !conductEventId || !subjectUserId) return;
    const controller = new AbortController();
    void Promise.all([
      getContributionEvent(conductEventId, controller.signal),
      communityModerationRepository.getUserActivity360(subjectUserId, controller.signal),
    ]).then(([event, activity]) => {
      const ids = event.evidenceRefs.filter((ref) => ref.sourceType === "UserScoreHistory").map((ref) => ref.sourceId);
      if (!controller.signal.aborted) setAppliedDelta(activity.data.scoreHistory.find((row) => row.scoreType === "AccountStanding" && ids.includes(row.historyId))?.appliedDelta);
    }).catch(() => {});
    return () => controller.abort();
  }, [conductEventId, scoreStatus, subjectUserId]);

  const searchSubjects = async () => {
    setBusy(true); setError(undefined);
    try {
      const params = new URLSearchParams({ q: subjectQuery.trim(), limit: "20" });
      const { data } = await apiRequest<{ items: Subject[] }>("/api/v1/admin/users?" + params);
      setSubjects(data.items);
    } catch (cause) { setError(wf04Error(cause)); }
    finally { setBusy(false); }
  };

  const selectSubject = async (next: Subject) => {
    setSubject(next); setDraft([]); setRelated(undefined); setInspected(undefined); setReviewed([]); setError(undefined); setBusy(true);
    try {
      const rows: { id: string; status: string }[] = [];
      let page = 1;
      let totalPages: number;
      do {
        const result = await communityModerationRepository.getUserModerationCases({ caseType: "VoteManipulation", search: next.email, page, pageSize: 50 });
        rows.push(...result.items.filter((item) => item.subjectUserId === next.userId));
        totalPages = result.totalPages;
        page += 1;
      } while (page <= totalPages);
      setRelated(rows);
    } catch (cause) { setError(wf04Error(cause)); }
    finally { setBusy(false); }
  };

  const loadVotes = async () => {
    setBusy(true); setError(undefined);
    try {
      const result = await apiRequest<{ items: VoteSummary[] }>("/api/v1/admin/community-votes?page=1&pageSize=20");
      setVoteOptions(result.data.items);
    } catch (cause) { setError(wf04Error(cause)); }
    finally { setBusy(false); }
  };

  const readDisputeVotes = async (id: string) => {
    const { data } = await apiRequest<{ linkedVotes: VoteSummary[] }>("/api/v1/admin/community-disputes/" + encodeURIComponent(id));
    return data.linkedVotes;
  };

  const loadDisputeVotes = async () => {
    if (!disputeId.trim() || busy) return;
    setBusy(true); setError(undefined);
    try { setDisputeVotes(await readDisputeVotes(disputeId.trim())); }
    catch (cause) { setDisputeVotes(undefined); setError(wf04Error(cause)); }
    finally { setBusy(false); }
  };

  const addEvidence = async () => {
    if (!subjectUserId || !voteId.trim() || busy) return;
    setBusy(true); setError(undefined); setUnpreviewedVote(undefined);
    try {
      const id = voteId.trim();
      if (!voteIdFormat.test(id)) throw new Error("Mã phiếu không hợp lệ.");
      const retained = inspected?.evidence.find((entry) => entry.voteId === id);
      const linked = disputeId.trim() ? await readDisputeVotes(disputeId.trim()) : undefined;
      const vote = linked ? linked.find((entry) => entry.voteId === id) : retained ??
        (await apiRequest<VoteSummary>("/api/v1/admin/community-votes/" + encodeURIComponent(id)).catch((cause) => {
          if (cause instanceof ApiError && cause.status === 404) return undefined;
          throw cause;
        }))?.data;
      if (linked && !vote) throw new Error("Không tìm thấy phiếu trong hồ sơ xử lý mâu thuẫn đã chọn.");
      if (!vote) {
        setUnpreviewedVote(id);
        return;
      }
      if (role === "Attributed" && vote.voterId !== subjectUserId) throw new Error("Phiếu này không thuộc tài khoản bị xem xét.");
      addVoteId(vote.voteId);
    } catch (cause) { setError(wf04Error(cause)); }
    finally { setBusy(false); }
  };

  function addVoteId(id: string) {
    if (draft.some((entry) => entry.voteId === id) || value?.evidence.some((entry) => entry.voteId === id)) {
      setError("Phiếu này đã có trong vụ việc.");
      return;
    }
    if (draft.length + (value?.evidence.length ?? 0) >= 32) {
      setError("Mỗi vụ việc lưu tối đa 32 phiếu.");
      return;
    }
    setDraft([...draft, { voteId: id, role, ...(disputeId.trim() ? { disputeCaseId: disputeId.trim() } : {}) }]);
    setVoteId(""); setDisputeId(""); setDisputeVotes(undefined); setUnpreviewedVote(undefined);
  }

  const writeCase = async (action: "open" | "attach" | "confirm") => {
    if (!subjectUserId || busy) return;
    setBusy(true); setError(undefined);
    try {
      if (action === "open") {
        if (!related || !related.every((item) => reviewed.includes(item.id)) || !draft.some((entry) => entry.role === "Attributed")) {
          throw new Error("Hãy xem các vụ việc đã có và chọn ít nhất một phiếu của tài khoản.");
        }
        if (reason.trim().length < 10 || reason.trim().length > 500) throw new Error("Lý do phải có 10–500 ký tự.");
        const body = { subjectUserId, reason: reason.trim(), evidence: draft };
        const result = await mutation.run("open", body, (key) => voteCaseApi.open(body, key));
        if (result) { onChanged(); onNavigate(result.data.caseId); }
      } else if (value && action === "attach") {
        const body = { evidence: draft };
        const result = await mutation.run(value.caseId + ":evidence", body, (key) => voteCaseApi.attach(value.caseId, body, key));
        if (result) { setValue(result.data); setDraft([]); setReviewed([]); }
      } else if (value) {
        const body = confirmVoteCase(value, reason, distinctReason, reviewed);
        const result = await mutation.run(value.caseId + ":confirm", body, (key) => voteCaseApi.confirm(value.caseId, body, key));
        if (result) { setValue(result.data); onChanged(); }
      }
    } catch (cause) {
      setError(wf04Error(cause));
      if (value && cause instanceof ApiError && cause.isConcurrencyConflict) {
        setReviewed([]);
        await loadCase(value.caseId);
      }
    } finally { setBusy(false); }
  };

  const inspect = async (id: string) => {
    setBusy(true); setError(undefined);
    try {
      const entry = await voteCaseApi.read(id);
      setInspected(entry);
    } catch (cause) { setError(wf04Error(cause)); }
    finally { setBusy(false); }
  };

  const isOpen = value?.status === "Open";
  const prior = value?.relatedCases.filter((item) => item.confirmed && item.subjectUserId === subjectUserId) ?? [];
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent className="max-w-3xl space-y-4">
        <DialogTitle>{caseId ? "Xử lý thao túng phiếu bầu" : "Mở vụ việc thao túng phiếu bầu"}</DialogTitle>
        <DialogDescription>Xem phiếu đã lưu và các vụ việc liên quan trước khi quyết định.</DialogDescription>
        {(error || loadError) && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-800">{error ?? loadError}</p>}
        {caseId && loadError && <Button variant="outline" onClick={() => void loadCase(caseId)}>Thử tải lại</Button>}
        {caseId && !value && !loadError && <p role="status" className="text-sm text-slate-500">Đang tải vụ việc…</p>}
        {!caseId && (
          <section className="space-y-2">
            <label className="block text-sm font-semibold">Tài khoản bị xem xét
              <input className={field} value={subjectQuery} onChange={(event) => setSubjectQuery(event.target.value)} placeholder="Tìm theo tên hoặc email" />
            </label>
            <Button variant="outline" disabled={busy || !subjectQuery.trim()} onClick={() => void searchSubjects()}>Tìm tài khoản</Button>
            {subjects?.map((entry) => <Button key={entry.userId} variant="ghost" disabled={busy} onClick={() => void selectSubject(entry)}>{entry.name} · {entry.email}</Button>)}
            {subjects?.length === 0 && <p className="text-sm text-slate-500">Không tìm thấy tài khoản.</p>}
            {subject && <p className="text-sm">Đã chọn <strong>{subject.name}</strong>{!related && busy ? " · Đang tải vụ việc đã có…" : ""}</p>}
            {subject && !related && !busy && <Button variant="outline" onClick={() => void selectSubject(subject)}>Tải lại vụ việc đã có</Button>}
            {related?.map((item) => <Button key={item.id} variant="outline" disabled={busy} onClick={() => void inspect(item.id)}>{reviewed.includes(item.id) ? "Đã xem" : "Xem"} {item.id} · {displayLabel(moderationCaseStatusLabels, item.status)}</Button>)}
          </section>
        )}
        {value && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={isOpen ? "amber" : "teal"}>{isOpen ? "Đang mở" : value.status === "ActionTaken" ? "Đã xác nhận" : displayLabel(moderationCaseStatusLabels, value.status)}</Badge>
              <Badge variant="neutral">Bằng chứng v{value.evidenceVersion}</Badge>
              {loadError ? <Badge variant="red">Chưa tải được trạng thái điểm</Badge> : (
                <Badge variant={scoreStatus === "Credited" ? "teal" : "neutral"}>
                  {scoreStatus ? displayLabel(contributionEventStatusLabels, scoreStatus) : "Chưa có hiệu lực điểm"}
                </Badge>
              )}
              {scoreStatus === "Credited" && appliedDelta !== undefined && <span className="text-xs">Thay đổi uy tín thực tế: {appliedDelta}</span>}
            </div>
            <VoteEvidenceList value={value} />
            {value.relatedCases.length > 0 && (
              <section className="space-y-2 rounded-xl border border-slate-200 p-3">
                <h4 className="text-sm font-bold">Vụ việc liên quan</h4>
                {value.relatedCases.map((item) => (
                  <div key={item.caseId} className="flex flex-wrap items-center gap-2 text-xs">
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => void inspect(item.caseId)}>{item.caseId}</Button>
                    <span>{item.confirmed ? "Đã xác nhận" : displayLabel(moderationCaseStatusLabels, item.status)} · {item.subjectUserId === subjectUserId ? "Cùng tài khoản" : "Tài khoản khác"}</span>
                    {item.overlappingEvidence && <Badge variant="amber">Trùng minh chứng</Badge>}
                    {reviewed.includes(item.caseId) && <Badge variant="teal">Đã xem</Badge>}
                  </div>
                ))}
              </section>
            )}
            {value.conductEventId && scoreStatus === "Credited" && !loadError && (
              <Link className="text-sm font-semibold text-teal-800 underline" href={"/admin/nguoi-dung-uy-tin?" + new URLSearchParams({ reversalEvent: value.conductEventId, userId: value.subjectUserId })}>Xem xét đảo hiệu lực điều chỉnh điểm uy tín</Link>
            )}
          </>
        )}
        {inspected && (
          <section className="space-y-2 rounded-xl border border-teal-200 p-3">
            <h4 className="break-all text-sm font-bold">Bằng chứng vụ việc {inspected.caseId}</h4>
            <VoteEvidenceList value={inspected} />
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => { setReviewed((items) => [...new Set([...items, inspected.caseId])]); setInspected(undefined); }}>Đã xem minh chứng</Button>
              <Button variant="ghost" onClick={() => onNavigate(inspected.caseId)}>Mở vụ việc</Button>
            </div>
          </section>
        )}
        {subjectUserId && (!caseId || isOpen) && (
          <section className="space-y-2 rounded-xl border border-slate-200 p-3">
            <h4 className="text-sm font-bold">Chọn phiếu đã lưu</h4>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void loadVotes()}>Xem phiếu tạm giữ</Button>
            {voteOptions && <select aria-label="Phiếu tạm giữ" className={field} value="" onChange={(event) => setVoteId(event.target.value)}>
              <option value="">{voteOptions.length ? "Chọn phiếu tạm giữ…" : "Không có phiếu tạm giữ"}</option>
              {voteOptions.map((vote) => <option key={vote.voteId} value={vote.voteId}>{vote.comment || vote.voteId}</option>)}
            </select>}
            <label className="block text-sm">Mã phiếu đã lưu<input className={field} value={voteId} onChange={(event) => setVoteId(event.target.value)} /></label>
            <label className="block text-sm">Vai trò minh chứng<select className={field} value={role} onChange={(event) => setRole(event.target.value as VoteEvidenceInput["role"])}>
              <option value="Attributed">Phiếu của tài khoản bị xem xét</option><option value="Corroborating">Phiếu đối chứng</option>
            </select></label>
            <label className="block text-sm">Mã hồ sơ xử lý mâu thuẫn liên quan (tùy chọn)<input className={field} value={disputeId} onChange={(event) => { setDisputeId(event.target.value); setDisputeVotes(undefined); }} /></label>
            {disputeId.trim() && <Button size="sm" variant="outline" disabled={busy} onClick={() => void loadDisputeVotes()}>Tải phiếu từ hồ sơ xử lý mâu thuẫn</Button>}
            {disputeVotes && <select aria-label="Phiếu liên kết với hồ sơ xử lý mâu thuẫn" className={field} value="" onChange={(event) => setVoteId(event.target.value)}>
              <option value="">{disputeVotes.length ? "Chọn phiếu đã liên kết…" : "Hồ sơ xử lý mâu thuẫn chưa có phiếu liên kết"}</option>
              {disputeVotes.map((vote) => <option key={vote.voteId} value={vote.voteId}>{vote.comment || vote.voteId}</option>)}
            </select>}
            <Button size="sm" variant="outline" disabled={busy || !voteId.trim()} onClick={() => void addEvidence()}>Kiểm tra và chọn phiếu</Button>
            {unpreviewedVote && unpreviewedVote === voteId.trim() && !disputeId.trim() && (
              <div className="space-y-1 text-xs text-slate-600">
                <p>Phiếu này không có trong hàng chờ. Nếu mã lấy từ minh chứng đã lưu, có thể chọn để Backend xác minh khi lưu vụ việc.</p>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => addVoteId(unpreviewedVote)}>Chọn mã từ minh chứng đã lưu</Button>
              </div>
            )}
            {draft.map((entry) => <div key={entry.voteId} className="flex flex-wrap items-center gap-2 text-xs">
              <span className="break-all">{entry.voteId} · {entry.role === "Attributed" ? "Phiếu của tài khoản" : "Đối chứng"}</span>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setDraft((items) => items.filter((vote) => vote.voteId !== entry.voteId))}>Bỏ chọn</Button>
            </div>)}
            {isOpen && draft.length > 0 && <Button variant="outline" disabled={busy} onClick={() => void writeCase("attach")}>Lưu minh chứng bổ sung</Button>}
          </section>
        )}
        {!caseId && subject && (
          <div className="space-y-2">
            <label className="block text-sm font-semibold">Lý do mở vụ việc<textarea className={field} value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} /></label>
            <Button disabled={busy || !related || draft.length === 0} onClick={() => void writeCase("open")}>Mở vụ việc</Button>
          </div>
        )}
        {isOpen && (
          <section className="space-y-2 rounded-xl border border-teal-200 bg-teal-50/40 p-3">
            <label className="block text-sm font-semibold">Hình thức xử lý<select className={field} value={resolve ? "ConfirmVoteManipulation" : ""} onChange={(event) => setResolve(event.target.value === "ConfirmVoteManipulation")}>
              <option value="">Chọn quyết định…</option><option value="ConfirmVoteManipulation">Xác nhận thao túng phiếu bầu</option>
            </select></label>
            {resolve && (
              <>
                <p className="text-sm">Mức xử lý theo chính sách: −6 điểm uy tín. Hiệu lực thực tế do Backend áp dụng.</p>
                <label className="block text-sm">Lý do xác nhận<textarea className={field} value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} /></label>
                {prior.length > 0 && <label className="block text-sm">Lý do đây là hành vi riêng biệt<textarea className={field} value={distinctReason} maxLength={500} onChange={(event) => setDistinctReason(event.target.value)} /></label>}
                <Button disabled={busy || Boolean(loadError) || draft.length > 0} onClick={() => void writeCase("confirm")}>Xác nhận quyết định</Button>
              </>
            )}
          </section>
        )}
      </DialogContent>
    </Dialog>
  );
}
