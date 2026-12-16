import Image from "next/image";
import { cn } from "@/shared/lib/cn";

export function Brand({ compact = false, className }: { compact?: boolean; className?: string }) {
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <div className="size-10 shrink-0 overflow-hidden rounded-xl bg-[#0C756E] shadow-sm">
        <Image
          src="/accessmapvn-logo.png"
          width={48}
          height={48}
          alt="Biểu trưng AccessMapVN"
          className="size-full scale-[1.14] object-cover"
          priority
        />
      </div>
      {!compact && (
        <div className="min-w-0">
          <div className="truncate text-[17px] font-extrabold tracking-tight text-slate-950">AccessMapVN</div>
          <div className="truncate text-xs font-medium text-slate-500">Quản trị vận hành</div>
        </div>
      )}
    </div>
  );
}
