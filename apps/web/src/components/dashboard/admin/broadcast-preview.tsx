"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { shownPictures, type Pictures } from "@/lib/broadcast-pictures";

interface Message extends Pictures {
  title: string;
  body: string;
  cta_label?: string | null;
  deep_link?: string | null;
  channels: string[];
  in_app_style?: string;
}

const VIEWS = [["closed", "Closed"], ["open", "Pulled open"], ["app", "In the app"]] as const;
type View = (typeof VIEWS)[number][0];

/** What a phone shows for this broadcast, drawn from the same rules that send it. */
export function BroadcastPreview({ message: m }: { message: Message }) {
  const push = m.channels.includes("push");
  const app = m.channels.includes("in_app");
  const [view, setView] = useState<View>(push || !app ? "closed" : "app");
  const [iphone, setIphone] = useState(false);
  const { push: picture, pushIsWide, inApp } = shownPictures(m);
  const on = view === "app" ? app : push;
  const card = !!inApp || (m.in_app_style ?? "modal") === "modal";

  const note = !on
    ? `${view === "app" ? "In-app" : "Push notification"} is off, so nobody sees this.`
    : view === "app"
      ? inApp ? "The whole poster shows, with your words under it." : "No poster is on, so only your words show."
      : iphone
        ? "iPhone notifications show words only."
        : !picture
          ? "No notification picture is on."
          : view === "closed"
            ? pushIsWide ? "Android shows the middle square of your wide picture here." : "Your small picture."
            : pushIsWide ? "Your whole wide picture." : "Android shows the small picture large here.";

  return (
    <div>
      <div role="group" aria-label="Which view" className="grid grid-cols-3 gap-1 rounded-xl bg-surface-muted p-1">
        {VIEWS.map(([key, label]) => (
          <button
            key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)}
            className={`h-8 rounded-lg text-[0.8125rem] font-semibold transition-colors ${view === key ? "bg-surface-card text-content shadow-sm" : "text-content-muted hover:text-content"}`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="mx-auto mt-4 h-[540px] w-full max-w-[290px] overflow-hidden rounded-[2.25rem] border-[6px] border-[#17171b] bg-[#17171b]" aria-hidden="true">
        <div className={`relative flex h-full flex-col rounded-[1.8rem] ${view === "app" ? "bg-[#f4f1f3]" : "bg-gradient-to-b from-[#4b3a5e] to-[#241d33]"}`}>
          <p className={`pt-3 text-center text-xs font-semibold ${view === "app" ? "text-[#17171b]" : "text-white"}`}>10:00</p>
          {view !== "app" && <p className="mt-6 text-center text-5xl font-light text-white">10:00</p>}
          <div className={`${on ? "" : "opacity-30"} ${view === "app" ? "absolute inset-0 flex items-center justify-center rounded-[1.8rem] bg-black/45 p-3" : "mt-7 px-2.5"}`}>
            {view === "app" ? <InApp m={m} image={inApp} card={card} /> : <Notification m={m} image={iphone ? null : picture} open={view === "open"} iphone={iphone} />}
          </div>
        </div>
      </div>

      <p className="mt-3 text-center text-[0.8125rem] leading-snug text-content-soft" aria-live="polite">{note}</p>
      {view !== "app" && (
        <div className="mt-2 flex justify-center gap-4 text-[0.8125rem]">
          {[["Android", false], ["iPhone", true]].map(([label, value]) => (
            <label key={String(label)} className="flex cursor-pointer items-center gap-1.5 text-content-soft">
              <input type="radio" name="preview-phone" checked={iphone === value} onChange={() => setIphone(value as boolean)} className="accent-[var(--brand)]" />
              {label}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

function Notification({ m, image, open, iphone }: { m: Message; image: string | null; open: boolean; iphone: boolean }) {
  const Chevron = open ? ChevronUp : ChevronDown;
  return (
    <div className="rounded-3xl bg-white p-3 text-[#17171b]">
      <div className="flex items-start gap-2.5">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icon.png" alt="" className={`size-8 shrink-0 object-cover ${iphone ? "rounded-lg" : "rounded-full"}`} />
        <div className="min-w-0 flex-1">
          <p className="text-[0.6875rem] text-[#6b6b74]">Influnet · now</p>
          <p className={`text-[0.8125rem] font-semibold leading-tight ${open ? "" : "truncate"}`}>{m.title || "Your title"}</p>
          <p className={`mt-0.5 text-xs leading-snug text-[#4b4b53] ${open && !image ? "" : iphone ? "line-clamp-3" : "truncate"}`}>{m.body || "Your message"}</p>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {image && !open && <img src={image} alt="" className="size-11 shrink-0 rounded-lg object-cover" />}
        {!iphone && <Chevron className="mt-0.5 size-3.5 shrink-0 text-[#6b6b74]" />}
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {image && open && <img src={image} alt="" className="mt-2.5 max-h-56 w-full rounded-2xl object-cover" />}
    </div>
  );
}

function InApp({ m, image, card }: { m: Message; image: string | null; card: boolean }) {
  const words = (
    <>
      <p className={card ? "text-base font-semibold leading-tight" : "text-[0.8125rem] font-semibold"}>{m.title || "Your title"}</p>
      <p className="mt-1 text-xs leading-snug text-[#4b4b53]">{m.body || "Your message"}</p>
    </>
  );
  if (!card) return <div className="mb-auto mt-8 w-full rounded-2xl bg-white p-3 text-[#17171b]">{words}</div>;
  return (
    <div className="max-h-full w-full overflow-hidden rounded-2xl bg-white text-[#17171b]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {image && <img src={image} alt="" className="block w-full" />}
      <div className="p-3.5">
        {words}
        {m.deep_link && <p className="mt-3 rounded-full bg-brand py-2 text-center text-xs font-semibold text-white">{m.cta_label || "Take a look"}</p>}
        <p className="mt-2 text-center text-xs font-semibold text-[#6b6b74]">Not now</p>
      </div>
    </div>
  );
}
