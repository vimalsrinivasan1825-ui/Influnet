import { Badge } from "@/components/ui/badge";
import { dateOnly, timeOnly } from "./kit";

/** One phone signed in to the account (account_sessions, migrations 210 and 250). */
export interface AppInstall {
  session_id: string;
  platform: string;
  app_version: string | null;
  build_number: string | null;
  os_version: string | null;
  update_id: string | null;
  update_created_at: string | null;
  code_built_at: string | null;
  build_reported_at: string | null;
  signed_in_at: string;
  last_seen_at: string;
  ended_at: string | null;
}

const when = (iso: string | null) => (iso ? `${dateOnly(iso)}, ${timeOnly(iso)}` : "—");

/** What each phone runs: the same facts as the bottom of Settings in the app, in IST. */
export function AppInstalls({ installs }: { installs: AppInstall[] }) {
  return (
    <div className="flex flex-col divide-y divide-hairline">
      {installs.map((i) => {
        const system = i.platform === "ios" ? "iOS" : "Android";
        const facts: [string, string][] = i.build_reported_at
          ? [
              ["Build number", i.build_number ?? "—"],
              [`${system} version`, i.os_version ?? "—"],
              ["Update date", i.update_id ? when(i.update_created_at) : "No update yet, runs the store build"],
              ["Build time", when(i.code_built_at)],
              ["Update ID", i.update_id ?? "—"],
              ["Last seen", when(i.last_seen_at)],
            ]
          : [["Last seen", when(i.last_seen_at)]];
        return (
          <div key={i.session_id} className="flex flex-col gap-3 py-3 text-sm first:pt-0 last:pb-0">
            <div className="flex items-center justify-between gap-3">
              <div className="font-semibold text-content">
                {i.platform === "ios" ? "iPhone" : "Android"} · {i.app_version || "unknown version"}
              </div>
              <Badge variant={i.ended_at ? "neutral" : "info"} size="sm">{i.ended_at ? "signed out" : "signed in"}</Badge>
            </div>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
              {facts.map(([label, value]) => (
                <div key={label} className="min-w-0">
                  <dt className="text-xs text-content-muted">{label}</dt>
                  <dd className="break-words text-content">{value}</dd>
                </div>
              ))}
            </dl>
            {!i.build_reported_at && (
              <p className="text-xs text-content-muted">
                Build and update details appear once this phone opens a newer version of the app.
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
