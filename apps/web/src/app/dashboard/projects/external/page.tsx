"use client";

/**
 * External projects (migrations 208 + 213): a creator's own work for customers
 * who are not on Influnet. Each one is a small workspace with tasks,
 * deliverables, payments received and notes. No partner, no sign-off.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, Briefcase, Loader2, Plus } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Label, Textarea } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { SegmentedTabs } from "@/components/ui/tabs";
import {
  PLATFORMS,
  STATUS_BADGE,
  STATUS_LABEL,
  fmtDay,
  inr,
  type ExternalProject,
  type ExternalStatus,
} from "@/lib/external-projects";

type Filter = "open" | "completed" | "cancelled" | "all";

export default function ExternalProjectsPage() {
  const router = useRouter();
  const [projects, setProjects] = useState<ExternalProject[] | null>(null);
  const [filter, setFilter] = useState<Filter>("open");
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    title: "",
    customer_name: "",
    budget: "",
    start_date: "",
    due_date: "",
    description: "",
    platforms: [] as string[],
    status: "active" as ExternalStatus,
  });

  async function load() {
    const r = await apiFetch<{ projects: ExternalProject[] }>("/api/personal-projects");
    if (r.ok && r.data) setProjects(r.data.projects);
    else {
      setProjects([]);
      toast.error(r.error || "Could not load your projects.");
    }
  }
  useEffect(() => {
    void load();
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!form.title.trim()) {
      toast.error("Give the project a title.");
      return;
    }
    const budget = form.budget.trim() === "" ? null : Number(form.budget.replace(/,/g, ""));
    if (budget !== null && !(budget >= 0)) {
      toast.error("Budget should be a number.");
      return;
    }
    setBusy(true);
    const r = await apiFetch<{ project: ExternalProject }>("/api/personal-projects", {
      method: "POST",
      body: JSON.stringify({
        title: form.title,
        customer_name: form.customer_name,
        description: form.description,
        budget,
        start_date: form.start_date || null,
        due_date: form.due_date || null,
        platforms: form.platforms,
        status: form.status,
      }),
    });
    setBusy(false);
    if (!r.ok || !r.data) {
      toast.error(r.error || "Could not create the project.");
      return;
    }
    router.push(`/dashboard/projects/external/${r.data.project.id}`);
  }

  const rows = (projects ?? []).filter((p) =>
    filter === "all" ? true : filter === "open" ? ["planning", "active", "on_hold"].includes(p.status) : p.status === filter,
  );

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5 p-4 sm:p-6">
      <Link href="/dashboard/projects" className="flex w-fit items-center gap-1.5 text-sm font-semibold text-content-soft hover:text-content">
        <ArrowLeft className="size-4" /> Campaign projects
      </Link>
      <PageHeader
        title="External projects"
        subtitle="Work for customers outside Influnet: tasks, deliverables, payments and notes in one place."
        icon={<Briefcase />}
        actions={
          !creating && (
            <Button onClick={() => setCreating(true)}>
              <Plus className="size-4" /> New project
            </Button>
          )
        }
      />

      {creating && (
        <Card className="p-5">
          <form onSubmit={create} className="flex flex-col gap-4">
            <h2 className="text-base font-semibold text-content">New external project</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <Label htmlFor="xp-title">Project title</Label>
                <Input id="xp-title" value={form.title} maxLength={160} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Diwali reels for Ananya Jewellers" />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="xp-customer">Customer</Label>
                <Input id="xp-customer" value={form.customer_name} maxLength={160} onChange={(e) => setForm({ ...form, customer_name: e.target.value })} placeholder="Brand or person" />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="xp-budget">Budget (₹)</Label>
                <Input id="xp-budget" inputMode="numeric" value={form.budget} onChange={(e) => setForm({ ...form, budget: e.target.value })} placeholder="25000" />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="xp-start">Starts</Label>
                <Input id="xp-start" type="date" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="xp-due">Due</Label>
                <Input id="xp-due" type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} />
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Platforms</Label>
              <div className="flex flex-wrap gap-1.5">
                {PLATFORMS.map((p) => {
                  const on = form.platforms.includes(p);
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setForm({ ...form, platforms: on ? form.platforms.filter((x) => x !== p) : [...form.platforms, p] })}
                      className={`rounded-full border px-3 py-1 text-sm font-semibold transition-colors ${on ? "border-brand bg-brand/10 text-content" : "border-hairline text-content-soft hover:text-content"}`}
                    >
                      {p}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Stage</Label>
              <div className="flex flex-wrap gap-1.5">
                {(["planning", "active"] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setForm({ ...form, status: s })}
                    className={`rounded-full border px-3 py-1 text-sm font-semibold transition-colors ${form.status === s ? "border-brand bg-brand/10 text-content" : "border-hairline text-content-soft hover:text-content"}`}
                  >
                    {STATUS_LABEL[s]}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="xp-desc">Brief</Label>
              <Textarea id="xp-desc" rows={3} maxLength={4000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="What was agreed, references, anything to remember" />
            </div>
            <div className="flex gap-2">
              <Button type="submit" disabled={busy}>
                {busy && <Loader2 className="size-4 animate-spin" />} Create project
              </Button>
              <Button type="button" variant="ghost" onClick={() => setCreating(false)}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}

      <SegmentedTabs
        value={filter}
        onValueChange={setFilter}
        tabs={[
          { value: "open", label: "Ongoing" },
          { value: "completed", label: "Completed" },
          { value: "cancelled", label: "Cancelled" },
          { value: "all", label: "All" },
        ]}
      />

      {projects === null ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {[1, 2].map((i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}
        </div>
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Briefcase />}
            title={projects.length === 0 ? "No external projects yet" : "Nothing here"}
            description={
              projects.length === 0
                ? "Add work you do for customers outside Influnet and manage it here, start to finish."
                : "No projects match this filter."
            }
          />
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {rows.map((p) => (
            <Link key={p.id} href={`/dashboard/projects/external/${p.id}`}>
              <Card className="flex h-full flex-col gap-2 p-4 transition-colors hover:border-brand/40">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-semibold text-content">{p.title}</span>
                  <Badge variant={STATUS_BADGE[p.status]} size="sm">{STATUS_LABEL[p.status]}</Badge>
                </div>
                <div className="text-sm text-content-soft">
                  {[p.customer_name, p.budget != null ? inr(p.budget) : null].filter(Boolean).join(" · ") || "External customer"}
                </div>
                <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-content-muted">
                  {p.due_date && <span>Due {fmtDay(p.due_date)}</span>}
                  {(p.platforms ?? []).length > 0 && <span>{(p.platforms ?? []).join(", ")}</span>}
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
