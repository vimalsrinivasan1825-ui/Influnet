import type { CSSProperties } from 'react';
import { beforeGst, formatPrice, gstLine, periodWord, type Entitlements } from '@influnet/core';
import { cn } from '@/lib/utils';

/** Same movement as the app's (components/pro/offer-price.tsx): struck out, lifted away, replaced. */
function Swap({ was, now }: { was: string; now: string }) {
  return (
    <span className="relative inline-grid justify-items-start whitespace-nowrap">
      <span className="offer-was relative col-start-1 row-start-1">{was}</span>
      <span className="col-start-1 row-start-1 inline-flex text-[#8A5A08]">
        {now.split('').map((c, i) => (
          <span key={i} className="offer-letter whitespace-pre" style={{ '--i': i } as CSSProperties}>{c}</span>
        ))}
      </span>
      <span aria-hidden className="pointer-events-none absolute left-1/2 top-1/2">
        {Array.from({ length: 10 }, (_, i) => {
          const angle = (i / 10) * Math.PI * 2 + (i % 2 ? 0.25 : 0);
          return (
            <span
              key={i}
              className={cn('offer-spark absolute rounded-[2px] bg-[#DFA02A]', i % 3 ? 'size-1.5' : 'size-2')}
              style={{ '--x': `${Math.round(Math.cos(angle) * (i % 2 ? 110 : 84))}px`, '--y': `${Math.round(Math.sin(angle) * (i % 2 ? 50 : 38))}px` } as CSSProperties}
            />
          );
        })}
      </span>
    </span>
  );
}

/** The special price for Pro. The CSS is `.offer-*` in globals.css. */
export function OfferPrice({ price, offer, name }: { price: Entitlements['price']; offer: NonNullable<Entitlements['offer']>; name?: string }) {
  const was = formatPrice(beforeGst(price), price.currency);
  const now = formatPrice(beforeGst(offer), offer.currency);
  const length = periodWord(offer.days);
  const heading = name ? `Specially for you, ${name}` : 'Specially for you';
  const once = length === 'year' ? 'One payment, a whole year of Pro.' : `One payment, ${length} of Pro.`;
  const usual = `It is usually ${was} a month.`;
  const gst = gstLine(offer);
  return (
    <div className="shrink-0 text-[#6B4A05]">
      <p className="sr-only">{`${heading}. ${now} for ${length === 'year' ? 'a year' : length}. ${gst ? `${gst}. ` : ''}${once} ${usual}`}</p>
      <div aria-hidden>
        <p className="text-sm font-bold text-[#8A5A08]">{heading}</p>
        <p className="mt-1 flex items-baseline whitespace-nowrap text-4xl font-semibold tracking-tight text-[#4A3405] sm:text-5xl">
          {was === now ? now : <Swap was={was} now={now} />}
          <span className="mx-2 font-normal opacity-45">/</span>
          <Swap was="month" now={length} />
        </p>
        <div className="offer-foot mt-2 text-sm">
          {gst && <p className="font-semibold text-[#4A3405]">{gst}</p>}
          <p className="font-semibold text-[#4A3405]">{once}</p>
          <p>{usual}</p>
        </div>
      </div>
    </div>
  );
}
