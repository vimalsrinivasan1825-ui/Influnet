/** What the project screens share: the row the API returns, who is on the other side, the picture. */
import type { ImageSourcePropType } from 'react-native';
import type { MomentArt, MomentProject } from '@influnet/core';

export interface ProjectRow extends MomentProject {
  id: string;
  description?: string | null;
  created_at?: string | null;
  updated_at: string;
  owner?: { name?: string } | null;
  counterparty?: { name?: string } | null;
}

export { projectPartner as partnerOf, type ProjectPartner as Partner } from '@influnet/core';

/** The road's own pictures, filling their square. Drawn by scripts/road-art.mjs. */
export const MOMENT_ART: Record<MomentArt, ImageSourcePropType> = {
  deal: require('@/assets/road/deal-card.webp'),
  money: require('@/assets/road/money-card.webp'),
  coin: require('@/assets/road/coin-card.webp'),
  plan: require('@/assets/road/plan-card.webp'),
  camera: require('@/assets/road/camera-card.webp'),
  laptop: require('@/assets/road/laptop-card.webp'),
  gift: require('@/assets/road/gift-card.webp'),
  rocket: require('@/assets/road/rocket-card.webp'),
  eyes: require('@/assets/road/eyes-card.webp'),
  trophy: require('@/assets/road/trophy-card.webp'),
  chat: require('@/assets/road/chat-card.webp'),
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
