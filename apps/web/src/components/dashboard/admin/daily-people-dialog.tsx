"use client";

/** The people behind one number on Daily metrics. Source: /api/admin/insights/daily_people. */

import { Linked } from "@/components/dashboard/admin/linked";
import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Badge, Button, DataTable, ErrorBanner, dateOnly, dateTime, nf, useInsight } from "@/components/dashboard/admin/kit";

export interface DailyCell {
  /** YYYY-MM-DD, India time. */
  day: string;
  /** The column's key in the daily report. */
  metric: string;
  label: string;
}

/** Rows that are something between two people, and what the second one is. */
const OTHER: Record<string, string> = {
  requests_sent: "Sent to", requests_accepted: "Sent to", proposals_sent: "Sent to",
  projects_created: "With", projects_completed: "With", applications: "Campaign by", payments_paid: "Paid to",
};

const ROLE: Record<string, string> = { influencer: "Creator", business_owner: "Business", admin: "Team" };

export function DailyPeopleDialog({ cell, onClose }: { cell: DailyCell; onClose: () => void }) {
  const [page, setPage] = useState(0);
  const { data, loading, error } = useInsight<{ total: number; rows: any[] }>(
    "daily_people",
    { from: cell.day, to: cell.day },
    { metric: cell.metric, limit: 50, offset: page * 50 },
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  const title = `${cell.label}, ${dateOnly(`${cell.day}T00:00:00+05:30`)}`;
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/45 p-3 sm:p-6" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="flex max-h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-surface-card shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-hairline px-5 py-4 sm:px-6">
          <h2 className="text-base font-bold text-content">
            {title} {data && <span className="font-semibold text-content-muted">({nf.format(data.total)})</span>}
          </h2>
          <Button variant="surface" size="sm" autoFocus aria-label="Close" onClick={onClose}><X /></Button>
        </div>
        <div className="overflow-y-auto pb-4">
          {error ? <div className="p-5"><ErrorBanner message={error} /></div> : (
            <DataTable
              loading={loading}
              rows={data?.rows ?? []}
              total={data?.total}
              page={page}
              onPage={setPage}
              columns={[
                { key: "name", label: "Name", render: (r) => (
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 font-semibold text-content">
                      {r.user_id ? r.company_name || r.name || "No name" : "Deleted account"}
                      {r.is_test && <Badge variant="warning" size="sm">Test</Badge>}
                    </p>
                    {r.email && <p className="text-xs text-content-muted"><Linked field="email" value={r.email} /></p>}
                  </div>
                ) },
                { key: "role", label: "Role", render: (r) => ROLE[r.role] ?? "—" },
                { key: "phone", label: "Phone", render: (r) => <span className="whitespace-nowrap">{r.phone || "—"}</span> },
                { key: "city", label: "City", render: (r) => r.city || "—" },
                ...(OTHER[cell.metric] ? [{ key: "other_name", label: OTHER[cell.metric], render: (r: any) => r.other_name || "—" }] : []),
                { key: "at", label: "Time", align: "right" as const, render: (r) => <span className="whitespace-nowrap">{dateTime(r.at)}</span> },
              ]}
            />
          )}
        </div>
      </div>
    </div>
  );
}
