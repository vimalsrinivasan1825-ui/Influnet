'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

export interface Viewer {
  id: string;
  role: string | null;
  /** A business only: 'approved', 'pending_review' or 'rejected'. Null when it could not be read. */
  approval: string | null;
}

/** Who is signed in. Undefined until known. */
export function useViewer(): Viewer | undefined {
  const [viewer, setViewer] = useState<Viewer>();
  useEffect(() => {
    void (async () => {
      const sb = createClient();
      const { data: { user } } = await sb.auth.getUser();
      if (!user) return;
      const { data } = await sb.from('profiles').select('role').eq('id', user.id).single();
      const role = (data as { role: string } | null)?.role ?? (user.user_metadata?.role as string | undefined) ?? null;
      // Direct reads of business_profiles are revoked (migration 053).
      const biz = role === 'business_owner' ? (await sb.rpc('get_own_business_profile')).data as { approval_status?: string } | null : null;
      setViewer({ id: user.id, role, approval: biz?.approval_status ?? null });
    })();
  }, []);
  return viewer;
}
