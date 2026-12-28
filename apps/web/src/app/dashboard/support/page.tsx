"use client";

import { SupportChat } from "@/components/dashboard/support-chat";

/** The support chat on its own page: the sidebar link, and every reply's notification. */
export default function SupportPage() {
  return (
    <div className="flex h-[calc(100vh-4rem)] bg-surface sm:p-4">
      <SupportChat className="mx-auto max-w-3xl overflow-hidden sm:rounded-2xl sm:border sm:border-hairline" />
    </div>
  );
}
