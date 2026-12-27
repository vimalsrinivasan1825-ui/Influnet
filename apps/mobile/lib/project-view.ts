/** What the project screens share: the row the API returns, who is on the other side, the picture. */
import type { ImageSourcePropType } from 'react-native';
import { otherParticipant, projectSide, type MomentArt, type MomentProject } from '@influnet/core';
import { ART } from '@/lib/topic-art';

export interface ProjectRow extends MomentProject {
  id: string;
  description?: string | null;
  created_at?: string | null;
  updated_at: string;
  owner?: { name?: string } | null;
  counterparty?: { name?: string } | null;
}

export interface Partner {
  id: string | null;
  /** As they wrote it. */
  name: string;
  /** For buttons and sentences: a creator's first name, a brand's whole name. */
  short: string;
  deleted: boolean;
}

/** "Kavi Handlooms Pvt Ltd" reads as "Kavi Handlooms" in a button. */
const LEGAL = /[\s,]+(pvt\.?|private|public|ltd\.?|limited|llp|inc\.?)(?=[\s,.]|$)/gi;

export function partnerOf(p: ProjectRow, me: string | null | undefined): Partner {
  const brand = projectSide(p, me) === 'business';
  const o = otherParticipant(brand, p.owner_user_id, p.counterparty_user_id, p.owner, p.counterparty);
  return { ...o, short: o.deleted ? 'them' : brand ? o.name.split(/\s+/)[0] : o.name.replace(LEGAL, '').trim() || o.name };
}

export const MOMENT_ART: Record<MomentArt, ImageSourcePropType> = {
  deal: require('@/assets/home3d/proposal.webp'),
  money: require('@/assets/home3d/money.webp'),
  coin: ART.coin,
  plan: require('@/assets/home3d/todo.webp'),
  camera: ART.camera,
  rocket: ART.rocket,
  eyes: require('@/assets/home3d/views.webp'),
  trophy: ART.trophy,
  chat: ART.chat,
};

/** An update posted on a project, from /api/projects/[id]/stage-entries, oldest first. */
export interface ProjectEntry {
  id: string;
  stage_key: string;
  author: { id: string; name: string | null } | null;
  body: string | null;
  link_url: string | null;
  file_name: string | null;
  file_url: string | null;
  kind?: 'update' | 'submission' | 'change';
  created_at: string;
}

export const isImageUrl = (url: string) => /\.(jpe?g|png|webp|gif|heic)(\?|$)/i.test(url);
