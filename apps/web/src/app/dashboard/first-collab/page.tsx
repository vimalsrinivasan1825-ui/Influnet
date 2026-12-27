import Link from "next/link";
import { Smartphone } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";

/** Reminders about the collab with Influnet link here; the collab itself is in the app. */
export default function FirstCollabPage() {
  return (
    <EmptyState
      icon={<Smartphone />}
      title="Your collab with Influnet is in the app"
      description="Open Influnet on your phone to see the request, pick a reel idea and follow your views."
      action={<Link href="/dashboard/home" className="text-sm font-semibold text-brand underline-offset-4 hover:underline">Back to Home</Link>}
    />
  );
}
