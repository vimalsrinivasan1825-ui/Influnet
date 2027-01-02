"use client";

/** How many creators each state has. A state opens the list of its creators. */
import Link from "next/link";
import { ExportButton, nf, useInsight } from "@/components/dashboard/admin/kit";
import { SectionCard } from "@/components/ui/section-card";

interface Row { state: string | null; creators: number; verified: number; joined_30_days: number }

export function CreatorsByState() {
  const { data, loading, error } = useInsight<{ total: number; rows: Row[] }>("creators_by_state", null);
  const rows = data?.rows ?? [];
  return (
    <SectionCard
      eyebrow="Real creators"
      title={`Creators by state${data ? ` (${nf.format(data.total)})` : ""}`}
      action={<ExportButton path="/api/admin/insights/creators_by_state?format=csv" filename="influnet-creators-by-state.csv" />}
    >
      {error ? <p role="alert" className="text-sm font-semibold text-danger">{error}</p>
        : loading && !data ? <p className="text-sm text-content-muted">Loading…</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-content-muted">
                <th className="py-2 pr-3 font-semibold">State</th>
                <th className="py-2 pr-3 text-right font-semibold">Creators</th>
                <th className="py-2 pr-3 text-right font-semibold">Verified</th>
                <th className="py-2 text-right font-semibold">Joined in 30 days</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.state ?? "-"} className="border-t border-hairline">
                  <td className="py-2.5 pr-3 font-semibold text-content">
                    {r.state ? (
                      <Link className="hover:text-brand hover:underline" href={`/dashboard/admin/users?role=influencer&state=${encodeURIComponent(r.state)}`}>{r.state}</Link>
                    ) : "Not given"}
                  </td>
                  <td className="py-2.5 pr-3 text-right tabular-nums">{nf.format(r.creators)}</td>
                  <td className="py-2.5 pr-3 text-right tabular-nums">{nf.format(r.verified)}</td>
                  <td className="py-2.5 text-right tabular-nums">{nf.format(r.joined_30_days)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </SectionCard>
  );
}
