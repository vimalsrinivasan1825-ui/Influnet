/** What the project screens share: the row the API returns, who is on the other side, the picture. */
import type { ImageSourcePropType } from 'react-native';
import type { MomentArt, MomentProject } from '@influnet/core';
import { ART } from '@/lib/topic-art';

export interface ProjectRow extends MomentProject {
  id: string;
  description?: string | null;
  created_at?: string | null;
  updated_at: string;
  owner?: { name?: string } | null;
  counterparty?: { name?: string } | null;
}

export { projectPartner as partnerOf, type ProjectPartner as Partner } from '@influnet/core';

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
