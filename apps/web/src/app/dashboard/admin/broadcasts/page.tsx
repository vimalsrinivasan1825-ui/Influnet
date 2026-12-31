"use client";

/**
 * Broadcasts — compose a push / in-app pop-up / tutorial / email, target an
 * audience, preview the real recipient count, test it on your own phone, then
 * schedule it once or on a repeat (migration 157).
 *
 * Deliberate friction, in order: nothing sends from the composer, a draft has
 * to be scheduled; the recipient count is fetched live before you can; a send
 * over the approval threshold needs a second admin; quiet hours hold anything
 * promotional until 9am IST.
 */

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Copy, ImagePlus, Megaphone, Pencil, Plus, Send, Users, X } from "lucide-react";
import { IPHONE_APP_WANTED } from "@influnet/core";
import { apiFetch } from "@/lib/api-client";
import { shrinkForBroadcast } from "@/lib/broadcast-image";
import { BROADCAST_LINKS } from "@/lib/broadcast-links";
import { PICTURES, shownPictures, type PictureKind } from "@/lib/broadcast-pictures";
import { formFromBroadcast, onlyPerson } from "@/lib/broadcast-reuse";
import { BroadcastPreview } from "@/components/dashboard/admin/broadcast-preview";
import { Switch } from "@/components/ui/switch";
import {
  AdminPage, Badge, Button, DataTable, ErrorBanner, Input, KpiRow, SectionCard,
  dateTime, nf, useInsight,
} from "@/components/dashboard/admin/kit";

const KIND_LABEL: Record<string, string> = {
  announcement: "Announcement", promo: "Promotion", tutorial: "Tutorial", system: "System", reminder: "Reminder",
};
const STATUS_VARIANT: Record<string, any> = {
  draft: "neutral", scheduled: "info", sending: "warning", sent: "success", paused: "warning", cancelled: "neutral", failed: "danger",
};

// useSearchParams() needs a Suspense boundary, or the build bails out of
// prerendering this route.
export default function BroadcastsPage() {
  return (
    <Suspense>
      <BroadcastsView />
    </Suspense>
  );
}

function BroadcastsView() {
  // The sidebar's "In-app pop-up" link lands here with the composer set up for one.
  const router = useRouter();
  const params = useSearchParams();
  const popup = params.get("compose") === "popup";
  // "Use again" and "Edit" land here with the broadcast to fill the form from.
  const from = params.get("from");
  const [source, setSource] = useState<Source | null>(null);
  const [rows, setRows] = useState<any[]>([]);
  const [summary, setSummary] = useState<any>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [composing, setComposing] = useState(false);

  const closeComposer = () => {
    setComposing(false);
    // Drop the parameter, so the same link opens the composer again.
    if (popup || from) window.history.replaceState(null, "", "/dashboard/admin/broadcasts");
  };

  const load = useCallback(async () => {
    setLoading(true);
    const res = await apiFetch<{ data: any }>("/api/admin/broadcasts?limit=100");
    if (!res.ok || !res.data) setError(res.error || "Could not load broadcasts");
    else {
      setError("");
      setRows(res.data.data?.rows ?? []);
      setSummary(res.data.data?.summary ?? {});
    }
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    setSource(null);
    if (!from) return;
    let cancelled = false;
    (async () => {
      const res = await apiFetch<{ data: any }>(`/api/admin/broadcasts/${encodeURIComponent(from)}?limit=1`);
      const broadcast = res.data?.data?.broadcast;
      if (cancelled) return;
      if (!res.ok || !broadcast) return setError(res.error || "Could not open that broadcast");
      const id = onlyPerson(broadcast.audience);
      const found = id ? await apiFetch<{ people: Person[] }>(`/api/admin/broadcasts/people?id=${id}`) : null;
      if (!cancelled) setSource({ broadcast, person: found?.data?.people?.[0] ?? null });
    })();
    return () => { cancelled = true; };
  }, [from]);

  return (
    <AdminPage
      eyebrow="Engagement"
      title="Broadcasts"
      subtitle="Push notifications, in-app pop-ups, tutorials and email — to everyone or to a segment"
      icon={<Megaphone />}
      error={error}
      actions={
        <Button variant="brand" size="xl" onClick={() => { closeComposer(); setComposing(true); }}>
          <Plus /> New broadcast
        </Button>
      }
    >
      <KpiRow
        loading={loading}
        items={[
          { label: "Scheduled", value: nf.format(summary.scheduled ?? 0), hint: `${summary.recurring ?? 0} repeating` },
          { label: "Sends (30 days)", value: nf.format(summary.sent_30d ?? 0), tone: "info" },
          { label: "Pushes delivered", value: nf.format(summary.push_delivered_30d ?? 0), tone: "success", hint: `${nf.format(summary.push_sent_30d ?? 0)} sent` },
          { label: "Opened", value: nf.format(summary.opened_30d ?? 0), tone: "warning", hint: "Tapped or clicked" },
        ]}
      />

      {from ? source && (
        <Composer key={source.broadcast.id} popup={false} source={source} onClose={closeComposer} onSaved={() => { closeComposer(); void load(); }} />
      ) : (composing || popup) && (
        <Composer key={popup ? "popup" : "new"} popup={popup} onClose={closeComposer} onSaved={() => { closeComposer(); void load(); }} />
      )}

      <SectionCard eyebrow={`${rows.length} broadcasts`} title="All broadcasts" bodyClassName="px-0 sm:px-0">
        <DataTable
          loading={loading}
          rows={rows}
          onRowClick={(r: any) => { window.location.href = `/dashboard/admin/broadcasts/${r.id}`; }}
          columns={[
            { key: "name", label: "Name", render: (r: any) => (
              <div className="min-w-0">
                <p className="truncate font-semibold text-content">{r.name}</p>
                <p className="truncate text-xs text-content-muted">{r.title}</p>
              </div>
            ) },
            { key: "kind", label: "Kind", render: (r: any) => <Badge size="sm" variant="neutral">{KIND_LABEL[r.kind] ?? r.kind}</Badge> },
            { key: "channels", label: "Channels", render: (r: any) => (
              <div className="flex flex-wrap gap-1">
                {(r.channels ?? []).map((c: string) => (
                  <Badge key={c} size="sm" variant="outline">{c === "in_app" ? "in-app" : c}</Badge>
                ))}
              </div>
            ) },
            { key: "schedule", label: "Schedule", render: (r: any) => (
              r.frequency === "once" ? (r.send_at ? dateTime(r.send_at) : "Not scheduled")
                : `${r.frequency} at ${String(r.time_ist ?? "").slice(0, 5)} IST`
            ) },
            { key: "status", label: "Status", render: (r: any) => <Badge size="sm" variant={STATUS_VARIANT[r.status] ?? "neutral"}>{r.status}</Badge> },
            { key: "stats", label: "Sent", align: "right", render: (r: any) => nf.format(r.stats?.sent ?? 0) },
            { key: "opened", label: "Opened", align: "right", render: (r: any) => nf.format(r.stats?.opened ?? 0) },
            { key: "again", label: "", align: "right", render: (r: any) => (r.system_owned ? null : (
              <Button
                variant="surface"
                size="sm"
                onClick={(e: React.MouseEvent) => { e.stopPropagation(); router.push(`/dashboard/admin/broadcasts?from=${r.id}`); }}
              >
                {r.status === "draft" ? <><Pencil /> Edit</> : <><Copy /> Use again</>}
              </Button>
            )) },
          ]}
          empty={
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-semibold text-content">No broadcasts yet.</p>
              <p className="mt-1 text-sm text-content-muted">Create one to reach creators or businesses on their phones.</p>
            </div>
          }
        />
      </SectionCard>
    </AdminPage>
  );
}

// ── Composer ────────────────────────────────────────────────────────────────

const AUDIENCE_PRESETS: { key: string; label: string; audience: Record<string, unknown> }[] = [
  // The person is filled in once picked. Until then the list is empty: nobody.
  { key: "person", label: "One person", audience: { role: "both", user_ids: [] } },
  { key: "test", label: "Test accounts only", audience: { role: "both", test_users: true } },
  { key: "test_creators", label: "Test creators only", audience: { role: "influencer", test_users: true } },
  { key: "creators_few_works", label: "Creators with fewer than 3 works", audience: { role: "influencer", works_below: 3 } },
  { key: "creators_unverified", label: "Creators not verified yet", audience: { role: "influencer", creator_verification: ["unverified", "needs_more_info"] } },
  { key: "everyone", label: "Everyone", audience: { role: "both" } },
  { key: "creators", label: "All creators", audience: { role: "influencer" } },
  { key: "businesses", label: "All businesses", audience: { role: "business_owner" } },
  { key: "creators_verified", label: "Verified creators", audience: { role: "influencer", creator_verification: ["verified"] } },
  { key: "businesses_approved", label: "Approved businesses", audience: { role: "business_owner", business_approval: ["approved"] } },
  { key: "free", label: "Free plan only", audience: { role: "both", tier: ["free"] } },
  { key: "pro", label: "Pro subscribers", audience: { role: "both", tier: ["pro"] } },
  { key: "expiring", label: "Pro expiring in 7 days", audience: { role: "both", pro_expiring_within_days: 7 } },
  { key: "dormant", label: "Away for 14+ days", audience: { role: "both", dormant_for_days: 14 } },
  { key: "app_users", label: "Has the app installed", audience: { role: "both", has_push_device: true } },
  // Platform comes from the device row. Builds older than the platform header
  // are recognised from the request instead, but only once they next call the
  // API — so soon after a release these two under-count, and "Has the app
  // installed" is the safer reach for anything everyone must see.
  { key: "ios", label: "iPhone users", audience: { role: "both", platforms: ["ios"] } },
  // They cannot update themselves: the app shows them the App Store (core/store-update.ts).
  { key: "ios_old", label: `iPhones older than ${IPHONE_APP_WANTED}`, audience: { role: "both", platforms: ["ios"], app_version_below: IPHONE_APP_WANTED, has_push_device: true } },
  { key: "android", label: "Android users", audience: { role: "both", platforms: ["android"] } },
];

/** The saved broadcast the form starts from, and who it was for if one person. */
interface Source { broadcast: Record<string, any>; person: Person | null }

function Composer({ popup, source, onClose, onSaved }: { popup: boolean; source?: Source; onClose: () => void; onSaved: () => void }) {
  // Only a draft is changed in place. Anything sent is copied.
  const [draftId, setDraftId] = useState<string | null>(source?.broadcast.status === "draft" ? source.broadcast.id : null);
  const [form, setForm] = useState(() => source ? formFromBroadcast(source.broadcast, AUDIENCE_PRESETS) : {
    name: "",
    kind: "announcement",
    title: "",
    body: "",
    icon_url: "",
    image_url: "",
    in_app_image_url: "",
    show_icon: true,
    show_banner: true,
    show_in_app_image: true,
    deep_link: "",
    cta_label: "",
    channels: (popup ? ["in_app"] : ["push", "in_app"]) as string[],
    in_app_style: "modal",
    // The safest audience is the one already picked.
    preset: "test",
    grouped: true,
    group_size: 50,
    group_minutes: 30,
    at_night: false,
    frequency: "once",
    send_at: "",
    time_ist: "10:00",
    by_weekday: [1] as number[],
    by_monthday: 1,
  });
  const [preview, setPreview] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const [person, setPerson] = useState<Person | null>(source?.person ?? null);
  const toOne = form.preset === "person";

  const audience = toOne
    ? { role: "both", user_ids: person ? [person.id] : [] }
    : form.preset === "same" && source
      ? source.broadcast.audience
      : AUDIENCE_PRESETS.find((p) => p.key === form.preset)?.audience ?? { role: "both" };

  useEffect(() => {
    if (toOne) return; // The person's own card says what they will get.
    let cancelled = false;
    (async () => {
      const res = await apiFetch<{ data: any }>("/api/admin/broadcasts/preview", {
        method: "POST",
        body: JSON.stringify({ audience, kind: form.kind }),
      });
      if (!cancelled && res.ok) setPreview(res.data?.data ?? null);
    })();
    return () => { cancelled = true; };
  }, [form.preset, form.kind]);

  const save = async (schedule: boolean) => {
    if (toOne && !person) return setErr("Choose who this goes to.");
    setBusy(true);
    setErr("");
    const payload: Record<string, unknown> = {
      name: form.name || form.title,
      kind: form.kind,
      title: form.title,
      body: form.body,
      icon_url: form.icon_url || null,
      image_url: form.image_url || null,
      in_app_image_url: form.in_app_image_url || null,
      show_icon: form.show_icon,
      show_banner: form.show_banner,
      show_in_app_image: form.show_in_app_image,
      deep_link: form.deep_link || null,
      cta_label: form.cta_label || null,
      channels: form.channels,
      in_app_style: form.in_app_style,
      audience,
      group_size: form.grouped && !toOne ? form.group_size : null,
      group_minutes: form.group_minutes,
      respect_quiet_hours: !form.at_night,
      frequency: form.frequency,
      send_at: form.frequency === "once" && form.send_at ? new Date(form.send_at).toISOString() : null,
      time_ist: form.frequency === "once" ? null : form.time_ist,
      by_weekday: form.frequency === "weekly" ? form.by_weekday : null,
      by_monthday: form.frequency === "monthly" ? form.by_monthday : null,
    };
    const created = await apiFetch<{ broadcast: { id: string } }>(draftId ? `/api/admin/broadcasts/${draftId}` : "/api/admin/broadcasts", {
      method: draftId ? "PATCH" : "POST",
      body: JSON.stringify(payload),
    });
    if (!created.ok || !created.data) {
      setErr(created.error || "Could not save this broadcast");
      setBusy(false);
      return;
    }
    // Saved now, so a second try after an error changes this one.
    setDraftId(created.data.broadcast.id);
    if (schedule) {
      const res = await apiFetch(`/api/admin/broadcasts/${created.data.broadcast.id}`, {
        method: "PATCH",
        body: JSON.stringify({ action: form.send_at ? "schedule" : "send_now" }),
      });
      if (!res.ok) {
        setErr(res.error || "Saved as a draft, but could not schedule it.");
        setBusy(false);
        return;
      }
    }
    setBusy(false);
    onSaved();
  };

  // The button's words follow the screen, unless someone wrote their own.
  const pickLink = (path: string) =>
    setForm((f) => {
      const words = (p: string) => BROADCAST_LINKS.find((l) => l.path === p)?.button ?? "";
      return { ...f, deep_link: path, cta_label: !f.cta_label || f.cta_label === words(f.deep_link) ? words(path) : f.cta_label };
    });

  // Only the card has room for a poster.
  const keepCard = (f: typeof form) => (shownPictures(f).inApp ? { ...f, in_app_style: "modal" } : f);

  const toggleChannel = (c: string) =>
    setForm((f) => ({ ...f, channels: f.channels.includes(c) ? f.channels.filter((x) => x !== c) : [...f.channels, c] }));

  const posterOn = shownPictures(form).inApp;
  const isDraft = source?.broadcast.status === "draft";

  return (
    <SectionCard
      eyebrow={source ? (isDraft ? "Draft" : "A new copy") : "New"}
      title={source ? (isDraft ? "Edit this draft" : "Use this broadcast again") : popup ? "Compose an in-app pop-up" : "Compose a broadcast"}
      action={<Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>}
      bodyClassName="p-0 sm:px-0"
    >
      <div className="grid xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 divide-y divide-hairline px-5 sm:px-6">
          <Step title="Message" about="The words people read.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Title" hint={`${form.title.length}/65 — what shows on the lock screen`}>
            <Input value={form.title} maxLength={65} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="New campaigns in your niche" />
          </Field>
              <Field label="Internal name" hint="Only you see this">
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="September creator update" />
          </Field>
            </div>
            <Field label="Message" hint={`${form.body.length}/240`}>
            <textarea
              value={form.body}
              maxLength={240}
              onChange={(e) => setForm({ ...form, body: e.target.value })}
              rows={3}
              className="w-full rounded-xl border border-hairline-strong bg-surface-card px-3.5 py-2.5 text-sm"
              placeholder="Three brands are looking for creators like you this week."
            />
          </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Tapping it opens">
              <select
                value={form.deep_link}
                onChange={(e) => pickLink(e.target.value)}
                className="h-10 w-full rounded-xl border border-hairline-strong bg-surface-card py-0 pl-3 pr-8 text-sm"
              >
                <option value="">Nothing (no button)</option>
                {BROADCAST_LINKS.map((l) => <option key={l.path} value={l.path}>{l.label}</option>)}
              </select>
            </Field>
              <Field label="Button label">
              <Input value={form.cta_label} maxLength={30} onChange={(e) => setForm({ ...form, cta_label: e.target.value })} placeholder="See campaigns" />
            </Field>
            </div>
          </Step>

          <Step title="Where it shows" about="Choose one or more.">
            <div role="group" aria-label="Channels" className="flex flex-col gap-1.5">
              <span className="text-[0.8125rem] font-semibold text-content">Channels</span>
            <div className="flex flex-wrap gap-2">
              {[["push", "Push notification"], ["in_app", "In-app"], ["email", "Email"]].map(([c, label]) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => toggleChannel(c)}
                  className={`rounded-xl border px-3 py-2 text-sm font-semibold transition-colors ${
                    form.channels.includes(c) ? "border-brand bg-brand-soft text-brand-strong" : "border-hairline bg-surface-card text-content-soft"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {form.channels.includes("in_app") && (
                <Field label="In-app style">
              <select
                value={form.in_app_style}
                onChange={(e) => setForm({ ...form, in_app_style: e.target.value })}
                className="h-10 w-full rounded-xl border border-hairline-strong bg-surface-card py-0 pl-3 pr-8 text-sm"
              >
                <option value="modal">Card in the middle of the screen</option>
                <option value="banner" disabled={!!posterOn}>Text strip at the top, no poster</option>
                <option value="toast" disabled={!!posterOn}>Small note that slides in, no poster</option>
              </select>
            </Field>
              )}
              <Field label="Kind">
            <select
              value={form.kind}
              onChange={(e) => setForm({ ...form, kind: e.target.value })}
              className="h-10 w-full rounded-xl border border-hairline-strong bg-surface-card py-0 pl-3 pr-8 text-sm"
            >
              <option value="announcement">Announcement</option>
              <option value="promo">Promotion</option>
              <option value="tutorial">Tutorial</option>
              <option value="reminder">Reminder</option>
              <option value="system">System message</option>
            </select>
          </Field>
            </div>
          </Step>

          <Step title="Pictures" about="Each one has its own switch. Turning one off keeps it here for later.">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {PICTURES.map((p) => (
                <PicturePicker
                  key={p.key}
                  kind={p}
                  url={form[p.key]}
                  on={form[p.show]}
                  unused={p.key === "icon_url" && shownPictures(form).smallUnused}
                  onSwitch={(v) => setForm((f) => keepCard({ ...f, [p.show]: v }))}
                  onChange={(url) => setForm((f) => keepCard({ ...f, [p.key]: url, ...(url ? { [p.show]: true } : {}) }))}
                />
              ))}
            </div>
            <p className="rounded-xl bg-surface-muted px-4 py-3 text-[0.8125rem] leading-relaxed text-content-soft">
              A notification carries one picture. While the wide one is on, Android uses its middle square as the small
              picture, so keep the important part in the middle. Turn the wide one off to send your own small picture.
            </p>
          </Step>

          <Step title="Who and when" about="Try it on yourself first.">
            <Field label="Who gets it">
            <select
              value={form.preset}
              onChange={(e) => setForm({ ...form, preset: e.target.value })}
              className="h-10 w-full rounded-xl border border-hairline-strong bg-surface-card py-0 pl-3 pr-8 text-sm"
            >
              {source && formFromBroadcast(source.broadcast, AUDIENCE_PRESETS).preset === "same" && <option value="same">Same people as last time</option>}
              {AUDIENCE_PRESETS.map((p) => (
                <option key={p.key} value={p.key}>{p.label}</option>
              ))}
            </select>
          </Field>

          {toOne ? <PersonPicker person={person} onPick={setPerson} /> : (<>
          <div className="rounded-xl border border-hairline bg-surface-muted px-4 py-3">
            <div className="flex items-center gap-2 text-sm font-bold text-content">
              <Users className="size-4 text-brand" />
              {preview ? `${nf.format(preview.total)} people` : "Counting…"}
            </div>
            {preview && (
              <ul className="mt-1.5 space-y-0.5 text-xs text-content-muted">
                <li>{nf.format(preview.creators)} creators · {nf.format(preview.businesses)} businesses</li>
                <li>{nf.format(preview.with_push_device)} have the app installed ({nf.format(preview.push_devices)} devices)</li>
                {preview.push_opted_out > 0 && <li>{nf.format(preview.push_opted_out)} opted out of this kind</li>}
              </ul>
            )}
          </div>

          <Field label="How it goes out" hint={form.grouped ? "Test accounts first, then the most recently active people. You can pause between groups." : "Everyone at the same moment. Best for small lists."}>
            <select
              value={form.grouped ? "groups" : "all"}
              onChange={(e) => setForm({ ...form, grouped: e.target.value === "groups" })}
              className="h-10 w-full rounded-xl border border-hairline-strong bg-surface-card py-0 pl-3 pr-8 text-sm"
            >
              <option value="groups">In groups, a few at a time</option>
              <option value="all">Everyone at once</option>
            </select>
          </Field>
          {form.grouped && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <Field label="People per group">
                  <Input type="number" min={1} max={5000} value={form.group_size} onChange={(e) => setForm({ ...form, group_size: Number(e.target.value) })} />
                </Field>
                <Field label="Minutes between groups">
                  <Input type="number" min={5} max={1440} value={form.group_minutes} onChange={(e) => setForm({ ...form, group_minutes: Number(e.target.value) })} />
                </Field>
              </div>
              {preview?.total > 0 && form.group_size > 0 && (
                <p className="text-xs font-semibold text-content-soft">{groupSummary(preview.total, form.group_size, form.group_minutes)}</p>
              )}
            </>
          )}
          </>)}


            <div className="grid gap-4 sm:grid-cols-2">
          <Field label="When">
            <select
              value={form.frequency}
              onChange={(e) => setForm({ ...form, frequency: e.target.value })}
              className="h-10 w-full rounded-xl border border-hairline-strong bg-surface-card py-0 pl-3 pr-8 text-sm"
            >
              <option value="once">Once</option>
              <option value="daily">Every day</option>
              <option value="weekly">Every week</option>
              <option value="monthly">Every month</option>
            </select>
          </Field>

          {form.frequency === "once" ? (
            <Field label="Send at" hint="Leave empty to send as soon as you press Schedule">
              <Input type="datetime-local" value={form.send_at} onChange={(e) => setForm({ ...form, send_at: e.target.value })} />
            </Field>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Time (IST)">
                <Input type="time" value={form.time_ist} onChange={(e) => setForm({ ...form, time_ist: e.target.value })} />
              </Field>
              {form.frequency === "weekly" && (
                <Field label="Day">
                  <select
                    value={form.by_weekday[0]}
                    onChange={(e) => setForm({ ...form, by_weekday: [Number(e.target.value)] })}
                    className="h-10 w-full rounded-xl border border-hairline-strong bg-surface-card py-0 pl-3 pr-8 text-sm"
                  >
                    {["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((d, i) => (
                      <option key={d} value={i + 1}>{d}</option>
                    ))}
                  </select>
                </Field>
              )}
              {form.frequency === "monthly" && (
                <Field label="Day of month">
                  <Input type="number" min={1} max={28} value={form.by_monthday} onChange={(e) => setForm({ ...form, by_monthday: Number(e.target.value) })} />
                </Field>
              )}
            </div>
          )}

            </div>

          {!toOne && <p className="text-xs text-content-muted">
            Announcements, promotions and tutorials are held between 9pm and 9am IST, and capped at one push per
            person per day. System messages and reminders are not.
          </p>}
          {!toOne && ["announcement", "promo", "tutorial"].includes(form.kind) && (
            <label className="flex min-h-10 items-center gap-2 text-sm font-semibold text-content">
              <input type="checkbox" className="size-4 accent-[var(--brand)]" checked={form.at_night} onChange={(e) => setForm({ ...form, at_night: e.target.checked })} />
              Send it even at night
            </label>
          )}
          </Step>
        </div>

        <aside className="border-t border-hairline bg-surface-muted/50 px-5 py-6 xl:border-l xl:border-t-0">
          <div className="xl:sticky xl:top-20">
            <h4 className="mb-3 text-[0.9375rem] font-semibold text-content">Preview</h4>
            <BroadcastPreview message={form} />
          </div>
        </aside>
      </div>

      <div className="border-t border-hairline px-5 py-4 sm:px-6">
        {err && <div className="mb-3"><ErrorBanner message={err} /></div>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[0.8125rem] text-content-muted">Save it as a draft to send yourself a test first.</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="surface" size="xl" disabled={busy || !form.title.trim() || !form.body.trim()} onClick={() => save(false)}>
              Save as draft
            </Button>
            <Button variant="brand" size="xl" disabled={busy || !form.title.trim() || !form.body.trim() || form.channels.length === 0} onClick={() => save(true)}>
              <Send /> {busy ? "Working…" : form.send_at || form.frequency !== "once" ? "Schedule" : "Send now"}
            </Button>
          </div>
        </div>
      </div>
    </SectionCard>
  );
}

function Step({ title, about, children }: { title: string; about: string; children: React.ReactNode }) {
  return (
    <section className="py-6">
      <h4 className="text-[0.9375rem] font-semibold text-content">{title}</h4>
      <p className="mt-0.5 text-[0.8125rem] text-content-muted">{about}</p>
      <div className="mt-4 flex flex-col gap-4">{children}</div>
    </section>
  );
}

/** "4 groups. The last one goes out about 1.5 hours after the first." */
function groupSummary(people: number, size: number, minutes: number): string {
  const groups = Math.ceil(people / size);
  if (groups < 2) return "Everyone fits in one group.";
  const total = (groups - 1) * minutes;
  const hours = Math.round(total / 6) / 10;
  return `${nf.format(groups)} groups. The last one goes out about ${total < 60 ? `${total} minutes` : `${nf.format(hours)} ${hours === 1 ? "hour" : "hours"}`} after the first, not counting nights.`;
}

function PicturePicker({ kind, url, on, unused, onSwitch, onChange }: {
  kind: PictureKind; url: string; on: boolean; unused: boolean; onSwitch: (on: boolean) => void; onChange: (url: string) => void;
}) {
  const [working, setWorking] = useState(false);
  const [err, setErr] = useState("");
  const [shape, setShape] = useState<{ url: string; ratio: number } | null>(null);
  // A little off is fine; past that the phone cuts or stretches the layout.
  const wrong = shape?.url === url && Math.abs(shape.ratio / kind.shape - 1) > 0.15;

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setWorking(true);
    setErr("");
    try {
      const picture = await shrinkForBroadcast(file, kind.maxWidth);
      const res = await apiFetch<{ url: string }>("/api/admin/broadcasts/image", {
        method: "POST", headers: { "Content-Type": "image/jpeg" }, body: picture,
      });
      if (!res.ok || !res.data) throw new Error(res.error || "Could not upload this picture.");
      onChange(res.data.url);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not upload this picture.");
    }
    setWorking(false);
  };

  return (
    <div className="flex min-w-0 flex-col rounded-2xl border border-hairline bg-surface-card p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-content">{kind.name}</p>
        <Switch checked={on} onCheckedChange={onSwitch} label={`Show the ${kind.name.toLowerCase()}`} />
      </div>
      <p className="mt-0.5 min-h-9 text-xs leading-snug text-content-muted">{unused ? "Not used while the wide picture is on." : kind.where}</p>
      <div className={`mt-2 h-40 ${on && !unused ? "" : "opacity-40"}`}>
        {url ? (
          <div className="relative flex h-full items-center justify-center overflow-hidden rounded-xl bg-surface-muted">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt={kind.name} onLoad={(e) => setShape({ url, ratio: e.currentTarget.naturalWidth / e.currentTarget.naturalHeight })} className="max-h-full max-w-full" />
            <button type="button" aria-label={`Remove the ${kind.name.toLowerCase()}`} onClick={() => onChange("")} className="absolute right-1.5 top-1.5 rounded-full bg-black/60 p-1.5 text-white hover:bg-black/80">
              <X className="size-3.5" />
            </button>
          </div>
        ) : (
          <label
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); void upload(e.dataTransfer.files[0]); }}
            className="flex h-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-hairline-strong px-3 text-center text-[0.8125rem] text-content-soft hover:border-brand focus-within:border-brand"
          >
            <ImagePlus className="size-5 text-brand" />
            <span className="font-semibold">{working ? "Uploading…" : "Choose or drop"}</span>
            <span className="text-xs text-content-muted">{kind.size}</span>
            <input type="file" aria-label={`Choose the ${kind.name.toLowerCase()}`} accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={working} onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
        )}
      </div>
      {err && <p role="alert" className="mt-2 text-xs font-semibold text-danger">{err}</p>}
      {url && wrong && <p role="alert" className="mt-2 text-xs font-semibold text-danger">This picture is a different shape, so it may be cut. Best size: {kind.size}.</p>}
    </div>
  );
}

interface Person {
  id: string; name: string; username: string | null; email: string | null;
  role: string; is_test: boolean; gets_push: boolean;
}

/** Search for one person and pick them. */
function PersonPicker({ person, onPick }: { person: Person | null; onPick: (p: Person | null) => void }) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Person[] | null>(null);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    setFound(null);
    setProblem("");
    if (q.trim().length < 2) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const res = await apiFetch<{ people: Person[] }>(`/api/admin/broadcasts/people?q=${encodeURIComponent(q.trim())}`);
      if (cancelled) return;
      if (res.ok) setFound(res.data?.people ?? []);
      else setProblem(res.error || "Could not search. Try again.");
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [q]);

  const about = (p: Person) =>
    [p.username && `@${p.username}`, p.role === "influencer" ? "Creator" : "Business", p.is_test && "Test account"].filter(Boolean).join(" · ");

  if (person) {
    return (
      <div className="rounded-xl border border-brand/30 bg-brand-soft px-4 py-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-content">Only to {person.name}</p>
            <p className="truncate text-xs text-content-soft">{about(person)}</p>
            {person.email && <p className="truncate text-xs text-content-muted">{person.email}</p>}
          </div>
          <Button variant="ghost" size="sm" onClick={() => onPick(null)}>Change</Button>
        </div>
        <p className="mt-2 text-xs text-content-soft">
          {person.gets_push
            ? "They have notifications on. It goes at any hour, and the one-a-day limit does not apply."
            : "They have no phone with notifications on, so a push will not reach them. A pop-up shows when they next open Influnet."}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, username or email" aria-label="Search for a person" autoComplete="off" />
      {problem && <p role="alert" className="text-xs font-semibold text-danger">{problem}</p>}
      {q.trim().length >= 2 && !problem && (
        <div className="overflow-hidden rounded-xl border border-hairline bg-surface-card">
          {found === null ? (
            <p className="px-3.5 py-2.5 text-sm text-content-muted">Searching…</p>
          ) : found.length === 0 ? (
            <p className="px-3.5 py-2.5 text-sm text-content-muted">Nobody found for that search.</p>
          ) : (
            found.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onPick(p)}
                className="block w-full border-b border-hairline px-3.5 py-2.5 text-left last:border-b-0 hover:bg-surface-muted"
              >
                <span className="block truncate text-sm font-semibold text-content">{p.name}</span>
                <span className="block truncate text-xs text-content-muted">{about(p)}{p.email ? ` · ${p.email}` : ""}</span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[0.8125rem] font-semibold text-content">{label}</span>
      {children}
      {hint && <span className="text-xs text-content-muted">{hint}</span>}
    </label>
  );
}
