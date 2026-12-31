import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireProjectParticipant } from '@/lib/project-access';
import { enforceRateLimit } from '@/lib/rate-limit';
import { deliverEmail } from '@/lib/email/policy';
import { profileNames, nameOf } from '@/lib/email/context';

// Helper for error responses. Server-side details are logged, never returned
// to the client, to avoid leaking DB internals.
function jsonError(status: number, message: string, details?: any) {
  if (details) console.error(`[reviews ${status}] ${message}:`, details);
  return NextResponse.json({ error: message }, { status });
}

export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return jsonError(401, 'Missing Authorization header');

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: authHeader } } }
    );

    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) return jsonError(401, 'Unauthorized');

    const access = await requireProjectParticipant(supabase, id, user.id);
    if (!access.ok) return access.res;

    // Fetch reviews for the project
    const { data: reviews, error } = await supabase
      .from('reviews')
      .select(`
        id, rating, comment, created_at,
        from_user:profiles!reviews_from_user_id_fkey(id, name, role)
      `)
      .eq('project_id', id)
      .order('created_at', { ascending: false });

    if (error) return jsonError(500, 'Database error', error);

    return NextResponse.json({ reviews });
  } catch (error: any) {
    return jsonError(500, 'Internal Server Error', error.message);
  }
}

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return jsonError(401, 'Missing Authorization header');

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: authHeader } } }
    );

    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) return jsonError(401, 'Unauthorized');

    // A review is published on a public profile and can't be edited afterwards,
    // so it gets the same guards every other write path has. This one had
    // neither: no length cap (every other free-text field is capped — change
    // requests and proposal notes at 4000/2000) and no rate limit, on an
    // endpoint that writes a permanent, public rating.
    const limited = await enforceRateLimit(req, {
      bucket: 'reviews:create', limit: 10, windowMs: 60_000, key: user.id,
    });
    if (limited) return limited;

    const body = await req.json().catch(() => ({}));
    const { rating, comment, quality_score, communication_score, timeliness_score, professionalism_score } = body;

    if (typeof rating !== 'number' || !Number.isInteger(rating) || rating < 1 || rating > 5) {
      return jsonError(400, 'Rating must be an integer between 1 and 5');
    }
    if (comment !== undefined && comment !== null && typeof comment !== 'string') {
      return jsonError(400, 'Comment must be a string');
    }
    if (typeof comment === 'string' && comment.length > 2000) {
      return jsonError(400, 'Keep your review under 2000 characters.');
    }

    // Validate optional criteria scores (1–5 integer, or null)
    const validScore = (v: unknown) => v === null || v === undefined || (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 5);
    if (!validScore(quality_score) || !validScore(communication_score) || !validScore(timeliness_score) || !validScore(professionalism_score)) {
      return jsonError(400, 'Criteria scores must be integers between 1 and 5');
    }

    // Check project status and access
    const { data: project, error: projErr } = await supabase
      .from('campaign_projects')
      .select('status, owner_user_id, counterparty_user_id, title')
      .eq('id', id)
      .single();

    if (projErr || !project) return jsonError(404, 'Project not found');
    if (project.status !== 'completed') return jsonError(400, 'Can only review completed projects');

    if (project.owner_user_id !== user.id && project.counterparty_user_id !== user.id) {
      return jsonError(403, 'Forbidden');
    }

    // Determine target user. Gone after migration 161 → no review target: a
    // review of someone who no longer exists cannot be written (FK would fail
    // anyway), and the UI hides the review block when the party is gone.
    const to_user_id = project.owner_user_id === user.id ? project.counterparty_user_id : project.owner_user_id;
    if (!to_user_id) return jsonError(409, 'The other participant no longer has an account.');

    // Create review
    const { data: review, error: insertErr } = await supabase
      .from('reviews')
      .insert({
        project_id: id,
        from_user_id: user.id,
        to_user_id,
        rating,
        comment: comment || null,
        quality_score: quality_score ?? null,
        communication_score: communication_score ?? null,
        timeliness_score: timeliness_score ?? null,
        professionalism_score: professionalism_score ?? null,
      })
      .select()
      .single();

    if (insertErr) {
      if (insertErr.code === '23505') { // unique violation
        return jsonError(400, 'You have already reviewed this project');
      }
      return jsonError(500, 'Failed to insert review', insertErr);
    }

    // A review is permanent and public, and the person it is about was never
    // told it existed. deliverEmail() rather than notifyUser() because
    // `notifications.type` has no value for a review.
    if (to_user_id) {
      try {
        const names = await profileNames([to_user_id, user.id]);
        await deliverEmail({
          userId: to_user_id,
          templateId: 'review_received',
          // One review per project per reviewer is already enforced by the
          // unique index above, so the pair is a stable key.
          dedupeKey: `review:${id}:${user.id}`,
          data: {
            recipientName: nameOf(names, to_user_id),
            reviewerName: nameOf(names, user.id),
            projectName: (project as { title?: string }).title || 'your project',
            rating,
            comment: comment || null,
            profileUrl: '/dashboard/profile',
          },
        });
      } catch (emailErr) {
        console.error('[reviews] review email failed:', emailErr);
      }
    }

    return NextResponse.json({ review });
  } catch (error: any) {
    return jsonError(500, 'Internal Server Error', error.message);
  }
}
