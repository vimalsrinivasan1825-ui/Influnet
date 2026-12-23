/** Shared labels for external projects (migration 213), web side. */
export type ExternalStatus = "planning" | "active" | "on_hold" | "completed" | "cancelled";
export type DeliverableStatus = "todo" | "in_progress" | "submitted" | "approved" | "posted";

export const STATUS_LABEL: Record<ExternalStatus, string> = {
  planning: "Planning",
  active: "In progress",
  on_hold: "On hold",
  completed: "Completed",
  cancelled: "Cancelled",
};

export const STATUS_BADGE: Record<ExternalStatus, "neutral" | "info" | "warning" | "success" | "danger"> = {
  planning: "neutral",
  active: "info",
  on_hold: "warning",
  completed: "success",
  cancelled: "danger",
};

export const DELIVERABLE_LABEL: Record<DeliverableStatus, string> = {
  todo: "To do",
  in_progress: "In progress",
  submitted: "Sent for review",
  approved: "Approved",
  posted: "Posted",
};

export const PLATFORMS = ["Instagram", "YouTube", "Facebook", "X", "LinkedIn", "Blog", "Other"] as const;

export interface ExternalProject {
  id: string;
  title: string;
  description: string | null;
  customer_name: string | null;
  contact_id: string | null;
  budget: number | null;
  status: ExternalStatus;
  start_date: string | null;
  due_date: string | null;
  platforms: string[] | null;
  updated_at: string;
}

export interface ProjectEntry {
  id: string;
  kind: "task" | "deliverable" | "payment" | "note";
  title: string | null;
  body: string | null;
  done: boolean;
  status: DeliverableStatus | null;
  due_date: string | null;
  link: string | null;
  amount: number | null;
  happened_on: string | null;
  method: string | null;
  created_at: string;
}

export interface ProjectTotals {
  received: number;
  balance: number | null;
  tasks: number;
  tasksDone: number;
  deliverables: number;
  deliverablesPosted: number;
}

export const inr = (n: number | null | undefined) =>
  n == null ? "—" : new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n);

export const fmtDay = (d: string | null) =>
  d ? new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : null;
