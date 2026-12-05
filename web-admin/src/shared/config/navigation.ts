import type { LucideIcon } from "lucide-react";
import {
  BellRing,
  ChartNoAxesCombined,
  CircleGauge,
  FileCheck2,
  FileWarning,
  Gavel,
  MapPin,
  MessageSquareWarning,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  UsersRound,
} from "lucide-react";

export interface NavigationItem {
  label: string;
  href: string;
  icon: LucideIcon;
  badge?: string;
}

export interface NavigationGroup {
  label: string;
  items: NavigationItem[];
}

export const navigationGroups: NavigationGroup[] = [
  { label: "Tổng quan", items: [{ label: "Tổng quan", href: "/admin", icon: CircleGauge }] },
  {
    label: "Kiểm duyệt",
    items: [
      { label: "Hồ sơ đóng góp", href: "/admin/ho-so-dong-gop", icon: FileCheck2 },
      { label: "Tranh chấp tiếp cận", href: "/admin/tranh-chap-tiep-can", icon: Gavel },
      { label: "Báo cáo sai lệch", href: "/admin/bao-cao-sai-lech", icon: FileWarning },
      { label: "Bình luận cộng đồng", href: "/admin/binh-luan-cong-dong", icon: MessageSquareWarning },
      { label: "Báo cáo người dùng", href: "/admin/bao-cao-nguoi-dung", icon: ShieldAlert },
    ],
  },
  {
    label: "Nền tảng",
    items: [
      { label: "Địa điểm & Hợp nhất", href: "/admin/dia-diem", icon: MapPin },
      { label: "Người dùng và uy tín", href: "/admin/nguoi-dung-uy-tin", icon: UsersRound },
      { label: "Báo cáo dữ liệu & Độ phủ", href: "/admin/bao-cao-du-lieu-do-phu", icon: ChartNoAxesCombined },
    ],
  },
  {
    label: "Hệ thống",
    items: [
      { label: "Cảnh báo & Sự cố", href: "/admin/canh-bao-su-co", icon: BellRing },
      { label: "Cài đặt hệ thống", href: "/admin/cai-dat-he-thong", icon: Settings2 },
    ],
  },
];

export const platformName = "AccessMapVN";
export const regionLabel = "TP.HCM & Hà Nội";
export const trustBadgeIcon = ShieldCheck;
