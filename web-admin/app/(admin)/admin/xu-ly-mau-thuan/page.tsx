import type { Metadata } from "next";
import { ModerationQueuePage } from "@/views/community-moderation";

export const metadata: Metadata = { title: "Xử lý mâu thuẫn" };

export default function Page() {
  return <ModerationQueuePage kind="disputes" />;
}
