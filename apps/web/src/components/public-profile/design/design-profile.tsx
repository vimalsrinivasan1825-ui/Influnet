/** A creator's public page in their chosen design (migration 255). Drawn on the server. */
import type { CSSProperties } from 'react';
import { Archivo, Bodoni_Moda, Young_Serif } from 'next/font/google';
import { nicheDesign, type DesignKind } from '@influnet/core/page-designs';
import { display } from '../editorial/fonts';
import { DESIGN_CSS } from './design-css';
import { NICHE_BASE_CSS, NICHE_CSS } from './niche-css';
import { NICHE_FONT } from './niche-fonts';
import { DesignBehaviour } from './design-behaviour';

/** One design uses each of these, so it is fetched only when such a page asks. */
const serif = Bodoni_Moda({ subsets: ['latin'], weight: ['500'], variable: '--pf-serif', display: 'swap', preload: false });
const wide = Archivo({ subsets: ['latin'], axes: ['wdth'], variable: '--pf-wide', display: 'swap', preload: false });
const slab = Young_Serif({ subsets: ['latin'], weight: ['400'], variable: '--pf-slab', display: 'swap', preload: false });

const PAPER: Partial<Record<DesignKind, string>> = { studio: '#F2F2F4', cover: '#FFFFFF', bento: '#F4F1E9', night: '#0C100F', post: '#EFE4D2' };

export default function DesignProfile({ design, html, username, profileUrl }: { design: DesignKind; html: string; username: string | null; profileUrl: string }) {
  const niche = nicheDesign(design);
  const style = { '--ipd-sans': 'var(--pf-display)', '--ipd-serif': 'var(--pf-serif), serif', '--ipd-wide': 'var(--pf-wide), var(--pf-display)', '--ipd-slab': 'var(--pf-slab), serif', background: niche?.paper ?? PAPER[design], ...(niche ? { '--nf': NICHE_FONT[niche.key] } : null) } as CSSProperties;
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: niche ? NICHE_BASE_CSS + NICHE_CSS[niche.key] : DESIGN_CSS }} />
      {/* The HTML is ours: every word a person typed is escaped in renderDesign. */}
      <div id="ipd" className={`ipd ${display.variable} ${serif.variable} ${wide.variable} ${slab.variable}`} style={style} dangerouslySetInnerHTML={{ __html: html }} />
      <DesignBehaviour username={username} profileUrl={profileUrl} />
    </>
  );
}
