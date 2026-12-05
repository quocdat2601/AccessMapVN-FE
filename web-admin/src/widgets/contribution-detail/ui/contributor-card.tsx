import Link from "next/link";
import { ArrowRight, UserRound } from "lucide-react";
import type { ContributionDetail } from "@/entities/contribution";
import { Badge } from "@/shared/ui/badge";
import { Card } from "@/shared/ui/card";
import { Progress } from "@/shared/ui/progress";

export function ContributorCard({ detail }: { detail: ContributionDetail }) {
  const history = detail.contributorHistory;
  const standing = detail.contributor.reputationScore;
  const standingBadge =
    standing >= 40
      ? { variant: "teal" as const, label: "Bình thường" }
      : standing >= 20
        ? { variant: "amber" as const, label: "Hạn chế" }
        : { variant: "red" as const, label: "Cần theo dõi" };
  return <Card className="p-4"><div className="flex items-center justify-between"><h2 className="flex items-center gap-2 text-sm font-bold text-slate-950"><UserRound className="size-4 text-slate-400" />Người đóng góp</h2><Badge variant={standingBadge.variant}>{standingBadge.label}</Badge></div><div className="mt-4 flex items-center gap-3"><div className="grid size-11 place-items-center rounded-full bg-teal-700 text-sm font-bold text-white">{detail.contributor.initials}</div><div><p className="font-bold text-slate-900">{detail.contributor.name}</p><p className="text-xs text-slate-500">Cộng tác viên khảo sát cộng đồng</p></div></div><div className="mt-4 rounded-lg bg-slate-50 p-3"><div className="flex justify-between text-xs"><span className="text-slate-500">Điểm uy tín</span><strong>{standing}/100</strong></div><Progress value={standing} className="mt-2 h-1.5" />{history.reputationDelta ? <p className="mt-1.5 text-[10px] font-medium text-teal-700">+{history.reputationDelta} điểm danh vọng từ hồ sơ này</p> : null}</div><div className="mt-3 grid grid-cols-3 gap-2 text-center"><div className="rounded-lg bg-slate-50 p-2"><strong className="block text-sm text-teal-700">{history.approved}</strong><span className="text-[10px] text-slate-500">Đã duyệt</span></div><div className="rounded-lg bg-amber-50 p-2"><strong className="block text-sm text-amber-700">{history.supplements}</strong><span className="text-[10px] text-slate-500">Bổ sung</span></div><div className="rounded-lg bg-red-50 p-2"><strong className="block text-sm text-red-700">{history.violations}</strong><span className="text-[10px] text-slate-500">Vi phạm</span></div></div><Link href="/admin/nguoi-dung-uy-tin" className="mt-3 flex items-center justify-between text-xs font-semibold text-teal-700 hover:underline">Xem lịch sử đóng góp<ArrowRight className="size-3.5" /></Link></Card>;
}
