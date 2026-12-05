import { Bot } from "lucide-react";
import type { AiOutcome } from "@/entities/dashboard";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/card";
import { formatNumber } from "@/shared/lib/format";

export function AiOutcomes({ data }: { data: AiOutcome[] }) {
  const total = data.reduce((sum, item) => sum + item.value, 0);
  return (
    <Card className="h-full">
      <CardHeader className="p-4 pb-2"><div><CardTitle className="flex items-center gap-2"><Bot className="size-4 text-slate-400" />Trạng thái hồ sơ</CardTitle><CardDescription>Trong tối đa 1.000 hồ sơ gần nhất, không gồm hồ sơ đã hủy.</CardDescription></div></CardHeader>
      <CardContent className="px-4 pb-4 pt-1">
        <p className="mb-2 text-xs text-slate-600">Tổng: <strong className="text-slate-900">{formatNumber(total)} hồ sơ</strong></p>
        <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100" aria-label="Phân bổ trạng thái hồ sơ">
          {data.map((item) => <div key={item.label} title={`${item.label}: ${formatNumber(item.value)} hồ sơ`} style={{ width: `${item.percentage}%`, backgroundColor: item.color }} />)}
        </div>
        <div className="mt-3 space-y-2">
          {data.map((item) => (
            <div key={item.label} className="flex items-center gap-2 text-xs">
              <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
              <span className="flex-1 text-slate-600">{item.label}</span>
              <strong className="text-slate-900">{formatNumber(item.value)} hồ sơ</strong>
              <span className="w-12 text-right text-slate-500">{item.percentage.toLocaleString("vi-VN")}%</span>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
