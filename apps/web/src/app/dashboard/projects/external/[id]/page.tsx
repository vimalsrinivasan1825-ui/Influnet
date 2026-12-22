"use client";

/**
 * One external project (migration 213): the whole job in one place.
 * Details and stage at the top, then tasks, deliverables, payments received
 * and notes. Everything saves as you go.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowLeft,
  CheckSquare,
  ExternalLink,
  IndianRupee,
  Loader2,
  NotebookPen,
  Pencil,
  Plus,
  Square,
  Trash2,
  Video,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DELIVERABLE_LABEL,
  PLATFORMS,
  STATUS_BADGE,
  STATUS_LABEL,
  fmtDay,
  inr,
  type DeliverableStatus,
  type ExternalProject,
  type ExternalStatus,
  type ProjectEntry,
  type ProjectTotals,
} from "@/lib/external-projects";

interface Detail {
  project: ExternalProject;
  entries: ProjectEntry[];
  totals: ProjectTotals;
}

const STATUSES: ExternalStatus[] = ["planning", "active", "on_hold", "completed", "cancelled"];
const DSTATUSES: DeliverableStatus[] = ["todo", "in_progress", "submitted", "approved", "posted"];

export default function ExternalProjectPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [data, setData] = useState<Detail | null>(null);
  const [missing, setMissing] = useState(false);

  async function load() {
    const r = await apiFetch<Detail>(`/api/personal-projects/${id}`);
    if (r.ok && r.data) setData(r.data);
    else setMissing(true);
  }
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function patchProject(body: Partial<ExternalProject>) {
    const r = await apiFetch(`/api/personal-projects/${id}`, { method: "PATCH", body: JSON.stringify(body) });
    if (!r.ok) {
      toast.error(r.error || "Could not save.");
      return false;
    }
    await load();
    return true;
  }

  async function addEntry(body: Partial<ProjectEntry>) {
    const r = await apiFetch(`/api/personal-projects/${id}/entries`, { method: "POST", body: JSON.stringify(body) });
    if (!r.ok) {
      toast.error(r.error || "Could not add it.");
      return false;
    }
    await load();
    return true;
  }

  async function updateEntry(entryId: string, body: Partial<ProjectEntry>) {
    const r = await apiFetch(`/api/personal-projects/${id}/entries/${entryId}`, { method: "PATCH", body: JSON.stringify(body) });
    if (!r.ok) toast.error(r.error || "Could not save.");
    await load();
  }

  async function removeEntry(entryId: string) {
    const r = await apiFetch(`/api/personal-projects/${id}/entries/${entryId}`, { method: "DELETE" });
    if (!r.ok) toast.error(r.error || "Could not delete.");
    await load();
  }

  async function deleteProject() {
    if (!window.confirm("Delete this project and everything in it? This cannot be undone.")) return;
    const r = await apiFetch(`/api/personal-projects/${id}`, { method: "DELETE" });
    if (!r.ok) {
      toast.error(r.error || "Could not delete.");
      return;
    }
    router.push("/dashboard/projects/external");
  }

  if (missing) {
    return (
      <div className="mx-auto max-w-4xl p-6">
        <Card className="p-6 text-sm text-content-soft">This project does not exist, or it is not yours.</Card>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="mx-auto flex max-w-4xl flex-col gap-4 p-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-40 rounded-2xl" />
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    );
  }

  const { project: p, entries, totals } = data;
  const tasks = entries.filter((e) => e.kind === "task");
  const deliverables = entries.filter((e) => e.kind === "deliverable");
  const payments = entries.filter((e) => e.kind === "payment");
  const notes = entries.filter((e) => e.kind === "note").slice().reverse();

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-5 p-4 sm:p-6">
      <Link href="/dashboard/projects/external" className="flex w-fit items-center gap-1.5 text-sm font-semibold text-content-soft hover:text-content">
        <ArrowLeft className="size-4" /> External projects
      </Link>

      <DetailsCard project={p} onSave={patchProject} onDelete={deleteProject} />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Budget" value={inr(p.budget)} />
        <Stat label="Received" value={inr(totals.received)} />
        <Stat label="Still due" value={totals.balance == null ? "—" : inr(totals.balance)} tone={totals.balance ? "warning" : undefined} />
        <Stat
          label="Progress"
          value={`${totals.tasksDone}/${totals.tasks} tasks`}
          hint={totals.deliverables ? `${totals.deliverablesPosted}/${totals.deliverables} posted` : undefined}
        />
      </div>

      <TasksCard tasks={tasks} onAdd={addEntry} onUpdate={updateEntry} onRemove={removeEntry} />
      <DeliverablesCard items={deliverables} onAdd={addEntry} onUpdate={updateEntry} onRemove={removeEntry} />
      <PaymentsCard items={payments} onAdd={addEntry} onRemove={removeEntry} />
      <NotesCard items={notes} onAdd={addEntry} onRemove={removeEntry} />
    </div>
  );
}

function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "warning" }) {
  return (
    <Card className="flex flex-col gap-0.5 p-4">
      <span className="text-xs font-semibold uppercase tracking-wide text-content-muted">{label}</span>
      <span className={`text-lg font-bold tabular-nums ${tone === "warning" ? "text-warning" : "text-content"}`}>{value}</span>
      {hint && <span className="text-xs text-content-muted">{hint}</span>}
    </Card>
  );
}

function DetailsCard({
  project: p,
  onSave,
  onDelete,
}: {
  project: ExternalProject;
  onSave: (b: Partial<ExternalProject>) => Promise<boolean>;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({
    title: p.title,
    customer_name: p.customer_name ?? "",
    budget: p.budget != null ? String(p.budget) : "",
    start_date: p.start_date ?? "",
    due_date: p.due_date ?? "",
    description: p.description ?? "",
    platforms: p.platforms ?? [],
  });

  async function save() {
    const budget = f.budget.trim() === "" ? null : Number(f.budget.replace(/,/g, ""));
    if (budget !== null && !(budget >= 0)) {
      toast.error("Budget should be a number.");
      return;
    }
    setBusy(true);
    const ok = await onSave({
      title: f.title,
      customer_name: f.customer_name,
      budget,
      start_date: f.start_date || null,
      due_date: f.due_date || null,
      description: f.description,
      platforms: f.platforms,
    });
    setBusy(false);
    if (ok) setEditing(false);
  }

  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs font-semibold uppercase tracking-wide text-content-muted">External project</div>
          <h1 className="text-xl font-bold text-content">{p.title}</h1>
          <div className="text-sm text-content-soft">{p.customer_name || "No customer named"}</div>
        </div>
        <div className="flex items-center gap-2">
          <Select
            aria-label="Stage"
            value={p.status}
            onChange={(e) => void onSave({ status: e.target.value as ExternalStatus })}
            className="h-9 w-40"
          >
            {STATUSES.map((s) => (
              <option key={s} value={s}>{STATUS_LABEL[s]}</option>
            ))}
          </Select>
          {!editing && (
            <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
              <Pencil className="size-4" /> Edit
            </Button>
          )}
        </div>
      </div>

      {!editing ? (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm text-content-soft">
            <Badge variant={STATUS_BADGE[p.status]} size="sm">{STATUS_LABEL[p.status]}</Badge>
            {p.start_date && <span>Starts {fmtDay(p.start_date)}</span>}
            {p.due_date && <span>· Due {fmtDay(p.due_date)}</span>}
            {(p.platforms ?? []).length > 0 && <span>· {(p.platforms ?? []).join(", ")}</span>}
          </div>
          {p.description && <p className="whitespace-pre-wrap text-sm text-content">{p.description}</p>}
        </>
      ) : (
        <div className="flex flex-col gap-4 border-t border-hairline pt-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label>Title</Label>
              <Input value={f.title} maxLength={160} onChange={(e) => setF({ ...f, title: e.target.value })} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Customer</Label>
              <Input value={f.customer_name} maxLength={160} onChange={(e) => setF({ ...f, customer_name: e.target.value })} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Budget (₹)</Label>
              <Input inputMode="numeric" value={f.budget} onChange={(e) => setF({ ...f, budget: e.target.value })} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Starts</Label>
              <Input type="date" value={f.start_date} onChange={(e) => setF({ ...f, start_date: e.target.value })} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Due</Label>
              <Input type="date" value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} />
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {PLATFORMS.map((pl) => {
              const on = f.platforms.includes(pl);
              return (
                <button
                  key={pl}
                  type="button"
                  onClick={() => setF({ ...f, platforms: on ? f.platforms.filter((x) => x !== pl) : [...f.platforms, pl] })}
                  className={`rounded-full border px-3 py-1 text-sm font-semibold transition-colors ${on ? "border-brand bg-brand/10 text-content" : "border-hairline text-content-soft hover:text-content"}`}
                >
                  {pl}
                </button>
              );
            })}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label>Brief</Label>
            <Textarea rows={4} maxLength={4000} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={save} disabled={busy}>
              {busy && <Loader2 className="size-4 animate-spin" />} Save
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
            <Button size="sm" variant="destructive" className="ml-auto" onClick={onDelete}>
              <Trash2 className="size-4" /> Delete project
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}

type AddFn = (b: Partial<ProjectEntry>) => Promise<boolean>;
type UpdateFn = (id: string, b: Partial<ProjectEntry>) => Promise<void>;
type RemoveFn = (id: string) => Promise<void>;

function SectionTitle({ icon, title, count }: { icon: React.ReactNode; title: string; count?: string }) {
  return (
    <h2 className="flex items-center gap-2 text-sm font-bold text-content">
      {icon} {title}
      {count && <span className="font-semibold text-content-muted">{count}</span>}
    </h2>
  );
}

function RemoveButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="rounded-lg p-1.5 text-content-muted hover:bg-danger-soft hover:text-danger">
      <Trash2 className="size-4" />
    </button>
  );
}

function TasksCard({ tasks, onAdd, onUpdate, onRemove }: { tasks: ProjectEntry[]; onAdd: AddFn; onUpdate: UpdateFn; onRemove: RemoveFn }) {
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    if (await onAdd({ kind: "task", title, due_date: due || null })) {
      setTitle("");
      setDue("");
    }
  }
  const done = tasks.filter((t) => t.done).length;
  return (
    <Card className="flex flex-col gap-3 p-5">
      <SectionTitle icon={<CheckSquare className="size-4" />} title="Tasks" count={tasks.length ? `${done}/${tasks.length}` : undefined} />
      {tasks.length === 0 && <p className="text-sm text-content-muted">Break the job into steps: script, shoot, edit, send for approval.</p>}
      <ul className="flex flex-col divide-y divide-hairline">
        {tasks.map((t) => (
          <li key={t.id} className="flex items-center gap-3 py-2">
            <button type="button" aria-label={t.done ? "Mark not done" : "Mark done"} onClick={() => onUpdate(t.id, { done: !t.done })} className="text-content-soft hover:text-content">
              {t.done ? <CheckSquare className="size-5 text-success" /> : <Square className="size-5" />}
            </button>
            <span className={`flex-1 text-sm ${t.done ? "text-content-muted line-through" : "text-content"}`}>{t.title}</span>
            {t.due_date && <span className="text-xs text-content-muted">{fmtDay(t.due_date)}</span>}
            <RemoveButton label={`Delete ${t.title}`} onClick={() => onRemove(t.id)} />
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="flex flex-wrap gap-2">
        <Input className="min-w-48 flex-1" value={title} maxLength={200} placeholder="Add a task" onChange={(e) => setTitle(e.target.value)} />
        <Input className="w-40" type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Due date" />
        <Button type="submit" size="sm" variant="outline"><Plus className="size-4" /> Add</Button>
      </form>
    </Card>
  );
}

function DeliverablesCard({ items, onAdd, onUpdate, onRemove }: { items: ProjectEntry[]; onAdd: AddFn; onUpdate: UpdateFn; onRemove: RemoveFn }) {
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    if (await onAdd({ kind: "deliverable", title, due_date: due || null })) {
      setTitle("");
      setDue("");
    }
  }
  return (
    <Card className="flex flex-col gap-3 p-5">
      <SectionTitle icon={<Video className="size-4" />} title="Deliverables" count={items.length ? String(items.length) : undefined} />
      {items.length === 0 && <p className="text-sm text-content-muted">Each post, reel or video you owe, with its status and the live link once it is up.</p>}
      <ul className="flex flex-col divide-y divide-hairline">
        {items.map((d) => (
          <DeliverableRow key={d.id} item={d} onUpdate={onUpdate} onRemove={onRemove} />
        ))}
      </ul>
      <form onSubmit={add} className="flex flex-wrap gap-2">
        <Input className="min-w-48 flex-1" value={title} maxLength={200} placeholder="e.g. 1 Instagram reel, 30 sec" onChange={(e) => setTitle(e.target.value)} />
        <Input className="w-40" type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Due date" />
        <Button type="submit" size="sm" variant="outline"><Plus className="size-4" /> Add</Button>
      </form>
    </Card>
  );
}

function DeliverableRow({ item: d, onUpdate, onRemove }: { item: ProjectEntry; onUpdate: UpdateFn; onRemove: RemoveFn }) {
  const [link, setLink] = useState(d.link ?? "");
  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold text-content">{d.title}</div>
        {d.due_date && <div className="text-xs text-content-muted">Due {fmtDay(d.due_date)}</div>}
      </div>
      <Select aria-label="Status" className="h-9 sm:w-44" value={d.status ?? "todo"} onChange={(e) => onUpdate(d.id, { status: e.target.value as DeliverableStatus })}>
        {DSTATUSES.map((s) => <option key={s} value={s}>{DELIVERABLE_LABEL[s]}</option>)}
      </Select>
      <div className="flex items-center gap-1 sm:w-64">
        <Input
          className="h-9"
          value={link}
          placeholder="Post link"
          onChange={(e) => setLink(e.target.value)}
          onBlur={() => {
            if ((d.link ?? "") !== link.trim()) void onUpdate(d.id, { link: link.trim() || null });
          }}
        />
        {d.link && (
          <a href={d.link} target="_blank" rel="noopener noreferrer" aria-label="Open the post" className="rounded-lg p-1.5 text-content-muted hover:text-content">
            <ExternalLink className="size-4" />
          </a>
        )}
      </div>
      <RemoveButton label={`Delete ${d.title}`} onClick={() => onRemove(d.id)} />
    </li>
  );
}

function PaymentsCard({ items, onAdd, onRemove }: { items: ProjectEntry[]; onAdd: AddFn; onRemove: RemoveFn }) {
  const [amount, setAmount] = useState("");
  const [on, setOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [method, setMethod] = useState("UPI");
  const [note, setNote] = useState("");
  async function add(e: React.FormEvent) {
    e.preventDefault();
    const n = Number(amount.replace(/,/g, ""));
    if (!(n > 0)) {
      toast.error("Enter the amount received.");
      return;
    }
    if (await onAdd({ kind: "payment", amount: n, happened_on: on || null, method, body: note || null })) {
      setAmount("");
      setNote("");
    }
  }
  return (
    <Card className="flex flex-col gap-3 p-5">
      <SectionTitle icon={<IndianRupee className="size-4" />} title="Payments received" />
      {items.length === 0 && <p className="text-sm text-content-muted">Log each payment the customer makes; the balance updates by itself.</p>}
      <ul className="flex flex-col divide-y divide-hairline">
        {items.map((pm) => (
          <li key={pm.id} className="flex items-center gap-3 py-2 text-sm">
            <span className="font-semibold tabular-nums text-content">{inr(pm.amount)}</span>
            <span className="text-content-soft">{[fmtDay(pm.happened_on), pm.method].filter(Boolean).join(" · ")}</span>
            {pm.body && <span className="truncate text-content-muted">{pm.body}</span>}
            <span className="ml-auto" />
            <RemoveButton label="Delete payment" onClick={() => onRemove(pm.id)} />
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="flex flex-wrap gap-2">
        <Input className="w-32" inputMode="numeric" placeholder="Amount ₹" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <Input className="w-40" type="date" value={on} onChange={(e) => setOn(e.target.value)} aria-label="Received on" />
        <Select className="w-36" value={method} onChange={(e) => setMethod(e.target.value)} aria-label="Method">
          {["UPI", "Bank transfer", "Cash", "Cheque", "Card", "Other"].map((m) => <option key={m}>{m}</option>)}
        </Select>
        <Input className="min-w-40 flex-1" placeholder="Note (optional)" value={note} maxLength={4000} onChange={(e) => setNote(e.target.value)} />
        <Button type="submit" size="sm" variant="outline"><Plus className="size-4" /> Add</Button>
      </form>
    </Card>
  );
}

function NotesCard({ items, onAdd, onRemove }: { items: ProjectEntry[]; onAdd: AddFn; onRemove: RemoveFn }) {
  const [body, setBody] = useState("");
  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;
    if (await onAdd({ kind: "note", body })) setBody("");
  }
  return (
    <Card className="flex flex-col gap-3 p-5">
      <SectionTitle icon={<NotebookPen className="size-4" />} title="Notes" />
      <form onSubmit={add} className="flex flex-col gap-2">
        <Textarea rows={2} maxLength={4000} value={body} placeholder="Call notes, feedback from the customer, ideas" onChange={(e) => setBody(e.target.value)} />
        <Button type="submit" size="sm" variant="outline" className="w-fit"><Plus className="size-4" /> Add note</Button>
      </form>
      <ul className="flex flex-col gap-2">
        {items.map((n) => (
          <li key={n.id} className="flex items-start gap-2 rounded-xl bg-surface-muted p-3">
            <div className="min-w-0 flex-1">
              <p className="whitespace-pre-wrap text-sm text-content">{n.body}</p>
              <span className="text-xs text-content-muted">{new Date(n.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</span>
            </div>
            <RemoveButton label="Delete note" onClick={() => onRemove(n.id)} />
          </li>
        ))}
      </ul>
    </Card>
  );
}
