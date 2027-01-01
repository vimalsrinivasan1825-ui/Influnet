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
  /** The setup list is filled in, which the topic designs ask for (migration 299). */
  profile_done?: boolean;
  active?: DesignKind | null;
  /** Stars left to spend. */
  stars?: { left: number };
  designs?: { key: DesignKind; stars: number | null; available: boolean; owned: boolean; niche?: string | null }[];
  person?: DesignPerson | null;
}

export const useDesigns = create<{ open: boolean }>(() => ({ open: false }));

/** False until the server says yes, so the section editor opens as it always has. */
export const designsOpen = () => useDesigns.getState().open;

let asked: string | null = null;
async function ask(again = false) {
  const { session, profile } = useSession.getState();
  const id = session && profile?.role === 'influencer' ? profile.id : null;
  if (id === asked && !again) return;
  if (id !== asked) useDesigns.setState({ open: false });
  asked = id;
  if (!id) return;
  const res = await endpoints.pageDesigns<DesignsAnswer>();
  if (asked !== id) return;
  if (res.ok) useDesigns.setState({ open: !!res.data?.enabled });
  // A server without page designs answers 404, which is a "no". Anything else is asked again.
  else if (res.status !== 404) asked = null;
}
/** Settings asks each time it opens, so switching designs on reaches an app that is already running. */
export const checkDesigns = () => void ask(true);
useSession.subscribe(() => void ask());
void ask();
