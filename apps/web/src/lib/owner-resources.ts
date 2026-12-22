import { z } from 'zod';
import { ownerCrud } from '@/lib/owner-crud';

const text = (max: number) => z.string().trim().max(max);
const optText = (max: number) =>
  text(max).transform((v) => (v === '' ? null : v)).nullable().optional();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Dates look like 2026-12-31').nullable().optional();

export const contacts = ownerCrud({
  table: 'client_contacts',
  singular: 'contact',
  plural: 'contacts',
  orderBy: 'name',
  ascending: true,
  schema: z.object({
    kind: z.enum(['client', 'other']),
    name: text(120).min(1, 'A name is required'),
    company: optText(120),
    phone: optText(40),
    email: optText(200),
    notes: optText(2000),
  }),
});

export const personalProjects = ownerCrud({
  table: 'personal_projects',
  singular: 'project',
  plural: 'projects',
  orderBy: 'updated_at',
  schema: z.object({
    title: text(160).min(1, 'A title is required'),
    description: optText(4000),
    contact_id: z.string().uuid().nullable().optional(),
    customer_name: optText(160),
    budget: z.number().min(0).nullable().optional(),
    status: z.enum(['planning', 'active', 'on_hold', 'completed', 'cancelled']).optional(),
    start_date: day,
    due_date: day,
    platforms: z.array(text(40).min(1)).max(12).optional(),
  }),
  // A contact must be the caller's own; RLS would hide another user's, but the
  // FK would still accept the id, so say no here rather than store a dangling link.
  async validate(body, { supabase, userId }) {
    if (!body.contact_id) return null;
    const { data } = await supabase
      .from('client_contacts').select('id').eq('id', body.contact_id).eq('owner_user_id', userId).maybeSingle();
    return data ? null : 'That contact does not exist';
  },
});

export const reminders = ownerCrud({
  table: 'shoot_reminders',
  singular: 'reminder',
  plural: 'reminders',
  orderBy: 'remind_at',
  ascending: true,
  schema: z.object({
    title: text(160).min(1, 'A title is required'),
    note: optText(1000),
    location: optText(200),
    remind_at: z.string().datetime({ offset: true }),
    project_id: z.number().int().positive().nullable().optional(),
    personal_project_id: z.string().uuid().nullable().optional(),
    done: z.boolean().optional(),
  }),
  async validate(body, { supabase, userId }) {
    if (body.project_id && body.personal_project_id) return 'Pick one project, not both';
    if (body.personal_project_id) {
      const { data } = await supabase
        .from('personal_projects').select('id').eq('id', body.personal_project_id).eq('owner_user_id', userId).maybeSingle();
      if (!data) return 'That project does not exist';
    }
    if (body.project_id) {
      // RLS on campaign_projects only shows participants, so a row back means it is theirs.
      const { data } = await supabase.from('campaign_projects').select('id').eq('id', body.project_id).maybeSingle();
      if (!data) return 'That project does not exist';
    }
    return null;
  },
});
