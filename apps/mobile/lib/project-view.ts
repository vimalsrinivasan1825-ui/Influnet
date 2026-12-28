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

/** The glossy pictures of the approved design. Each carries its own soft shadow, so 112 of picture sits in a 136 square. */
export const MOMENT_ART: Record<MomentArt, ImageSourcePropType> = {
  deal: require('@/assets/job/deal.webp'),
  money: require('@/assets/job/money.webp'),
  coin: require('@/assets/job/coin.webp'),
  plan: require('@/assets/job/plan.webp'),
  camera: require('@/assets/job/camera.webp'),
  laptop: require('@/assets/job/laptop.webp'),
  gift: require('@/assets/job/gift.webp'),
  rocket: require('@/assets/job/rocket.webp'),
  eyes: require('@/assets/job/eyes.webp'),
  trophy: require('@/assets/job/trophy.webp'),
  chat: require('@/assets/job/chat.webp'),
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
/** Anything Cloudinary keeps as a video, or a file that says so. */
export const isVideoUrl = (url: string) => /\/video\/upload\//i.test(url) || /\.(mp4|mov|m4v|webm)(\?|$)/i.test(url);
/** A still from a Cloudinary video. */
export const videoStill = (url: string) =>
  /res\.cloudinary\.com\/.+\/video\/upload\//i.test(url) ? url.replace('/video/upload/', '/video/upload/so_1,w_800,q_auto/').replace(/\.[a-z0-9]+(\?.*)?$/i, '.jpg') : null;
