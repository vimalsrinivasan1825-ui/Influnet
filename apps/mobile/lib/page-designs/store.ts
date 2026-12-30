/**
 * Whether page designs are open to the signed-in creator. The server decides
 * everything (migration 255): which designs there are, which one is on the page
 * and what the public page draws. This only remembers the yes or no, so a tap can
 * choose between the designs screen and today's section editor without waiting.
 */
import { create } from 'zustand';
import type { DesignKind, DesignPerson } from '@influnet/core/page-designs';
import { endpoints } from '@/lib/api';
import { useSession } from '@/lib/session';

/** What `GET /api/page-designs` answers. */
export interface DesignsAnswer {
  enabled: boolean;
  instagram_verified?: boolean;
  photo?: boolean;
  active?: DesignKind | null;
  /** Stars left to spend. */
  stars?: { left: number };
  designs?: { key: DesignKind; stars: number | null; available: boolean; owned: boolean }[];
  person?: DesignPerson | null;
}

export const useDesigns = create<{ open: boolean }>(() => ({ open: false }));

/** False until the server says yes, so the section editor opens as it always has. */
export const designsOpen = () => useDesigns.getState().open;

let asked: string | null = null;
async function ask() {
  const { session, profile } = useSession.getState();
  const id = session && profile?.role === 'influencer' ? profile.id : null;
  if (id === asked) return;
  asked = id;
  useDesigns.setState({ open: false });
  if (!id) return;
  const res = await endpoints.pageDesigns<DesignsAnswer>();
  if (asked !== id) return;
  if (res.ok) useDesigns.setState({ open: !!res.data?.enabled });
  // A server without page designs answers 404, which is a "no". Anything else is asked again.
  else if (res.status !== 404) asked = null;
}
useSession.subscribe(() => void ask());
void ask();
