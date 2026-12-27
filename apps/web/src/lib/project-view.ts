import type { MomentProject, ProjectPartner } from '@influnet/core';

/** A project as /api/projects and /api/projects/[id] send it. */
export interface ProjectRow extends MomentProject {
  id: string;
  title: string;
  description?: string | null;
  deliverables?: string | null;
  due_date?: string | null;
  created_at: string;
  updated_at: string;
  conversation_id?: string | null;
  owner?: { name?: string | null; role?: string | null } | null;
  counterparty?: { name?: string | null; role?: string | null } | null;
}

export const rupees = (n: number | string | null | undefined) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

export const shortDay = (d: string) => new Date(d.length > 10 ? d : `${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

/** "Riya · ₹40,000" */
export const projectMeta = (p: ProjectRow, partner: ProjectPartner) => [partner.name, p.budget ? rupees(p.budget) : null].filter(Boolean).join(' · ');
