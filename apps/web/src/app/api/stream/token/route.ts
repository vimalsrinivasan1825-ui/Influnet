import { refuseSuspended } from '@/lib/api';
import { NextResponse } from 'next/server';
import { ensureStreamUser } from '@/lib/stream';
import { logger } from '@/lib/logger';

export async function POST(req: Request) {
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return Response.json({ error: 'Missing Authorization header' }, { status: 401 });
    }

    const { createClient } = await import('@supabase/supabase-js');
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: authHeader } } }
    );

    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const refused = await refuseSuspended(req, user.id);
    if (refused) return refused;

    // Fetch user profile for display name
    const { data: profile } = await supabase
      .from('profiles')
      .select('name')
      .eq('id', user.id)
      .single();

    const name = (profile as { name?: string } | null)?.name || user.email?.split('@')[0] || 'User';

    // Upsert user into Stream and get a token
    const { token } = await ensureStreamUser(user.id, name);

    return NextResponse.json({ token, userId: user.id, name });
  } catch (err) {
    // Through the logger: printed whole, a Stream error shows our Stream token.
    logger.error('[Stream Token] failed', { err });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
