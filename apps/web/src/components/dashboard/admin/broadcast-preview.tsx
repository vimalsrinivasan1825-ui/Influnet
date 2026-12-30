"use client";

import { useId, useState } from "react";
import { Camera, ChevronDown, ChevronUp, Flashlight } from "lucide-react";
import { PhoneMock, type Phone } from "@/components/dashboard/admin/phone-mock";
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
  const [phone, setPhone] = useState<Phone>("android");
  const iphone = phone === "iphone";
  const group = useId();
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

      <div role="group" aria-label="Which phone" className="mt-3 mb-4 flex justify-center gap-5 text-[0.8125rem]">
        {([["android", "Android"], ["iphone", "iPhone"]] as const).map(([key, label]) => (
          <label key={key} className="flex cursor-pointer items-center gap-1.5 text-content-soft">
            <input type="radio" name={group} checked={phone === key} onChange={() => setPhone(key)} className="accent-[var(--brand)]" />
            {label}
          </label>
        ))}
      </div>

      <PhoneMock phone={phone} dark>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/phone-preview/${view === "app" ? "app-home" : `wallpaper-${phone}`}.webp`} alt="" className="absolute inset-0 h-full w-full object-cover object-top" />
        {view === "app" ? (
          <div className="absolute inset-0 flex items-center justify-center bg-black/45 p-5">
            {app && <InApp m={m} image={inApp} card={card} />}
          </div>
        ) : (
          <LockScreen phone={phone}>
            {push && <Notification m={m} image={iphone ? null : picture} open={view === "open"} iphone={iphone} />}
          </LockScreen>
        )}
      </PhoneMock>

      <p className="mt-3 text-center text-[0.8125rem] leading-snug text-content-soft" aria-live="polite">{note}</p>
    </div>
  );
}

/** The date moves with the calendar; the time matches the phone's own status bar. */
function LockScreen({ phone, children }: { phone: Phone; children: React.ReactNode }) {
  const today = new Date().toLocaleDateString("en-IN", { weekday: phone === "iphone" ? "long" : "short", day: "numeric", month: phone === "iphone" ? "long" : "short" });
  return (
    <div className="absolute inset-0 bg-gradient-to-b from-black/35 via-transparent to-black/30 text-white">
      {phone === "iphone" ? (
        <>
          <p className="mt-[84px] text-center text-[21px] font-semibold">{today}</p>
          <p className="text-center text-[96px] font-semibold leading-[1.02] tracking-[-0.03em]">9:41</p>
          <div className="absolute inset-x-3 bottom-[118px]">{children}</div>
          <LockButton side="left-[46px]"><Flashlight className="size-6" /></LockButton>
          <LockButton side="right-[46px]"><Camera className="size-6" /></LockButton>
        </>
      ) : (
        <>
          <p className="mt-[88px] text-center text-[92px] font-normal leading-none tracking-[-0.03em]">10:00</p>
          <p className="mb-9 mt-2 text-center text-[17px] font-medium">{today}</p>
          <div className="px-3">{children}</div>
        </>
      )}
    </div>
  );
}

function LockButton({ side, children }: { side: string; children: React.ReactNode }) {
  return <span className={`absolute bottom-[46px] ${side} flex size-[50px] items-center justify-center rounded-full bg-black/35 backdrop-blur-md`}>{children}</span>;
}

/* eslint-disable @next/next/no-img-element */
function Notification({ m, image, open, iphone }: { m: Message; image: string | null; open: boolean; iphone: boolean }) {
  const title = m.title || "Your title";
  const body = m.body || "Your message";
  if (iphone) {
    return (
      <div className="flex items-center gap-3 rounded-[26px] bg-white/75 px-3.5 py-3 text-[#111114] shadow-lg backdrop-blur-2xl">
        <img src="/phone-preview/app-icon.webp" alt="" className="size-[42px] shrink-0 rounded-[10px]" />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <p className="truncate text-[16px] font-semibold leading-tight">{title}</p>
            <span className="shrink-0 text-[13px] text-black/50">now</span>
          </div>
          <p className={`mt-0.5 text-[15.5px] leading-[1.28] ${open ? "" : "line-clamp-4"}`}>{body}</p>
        </div>
      </div>
    );
  }
  const Chevron = open ? ChevronUp : ChevronDown;
  return (
    <div className="rounded-[28px] bg-[#f6f3f7] p-4 text-[#1c1b1f] shadow-lg">
      <div className="flex items-start gap-3.5">
        <img src="/phone-preview/app-icon.webp" alt="" className="mt-0.5 size-9 shrink-0 rounded-full" />
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] text-[#5f5d66]">Influnet · now</p>
          <p className={`mt-0.5 text-[15px] font-semibold leading-tight ${open ? "" : "truncate"}`}>{title}</p>
          <p className={`mt-0.5 text-[14.5px] leading-snug text-[#49464f] ${open && !image ? "" : "truncate"}`}>{body}</p>
        </div>
        {image && !open && <img src={image} alt="" className="mt-0.5 size-12 shrink-0 rounded-xl object-cover" />}
        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-black/[0.07]"><Chevron className="size-4" /></span>
      </div>
      {image && open && <img src={image} alt="" className="mt-3.5 max-h-[320px] w-full rounded-2xl object-cover" />}
    </div>
  );
}

function InApp({ m, image, card }: { m: Message; image: string | null; card: boolean }) {
  const title = m.title || "Your title";
  const body = m.body || "Your message";
  const font = { fontFamily: "var(--font-plus-jakarta), 'Plus Jakarta Sans', sans-serif" };
  if (!card) {
    return (
      <div style={font} className="mb-auto mt-12 w-full rounded-3xl bg-white p-4 text-[#111114]">
        <p className="text-[15px] font-bold">{title}</p>
        <p className="mt-1 text-[13px] leading-snug text-[#5b5b63]">{body}</p>
      </div>
    );
  }
  return (
    <div style={font} className="flex max-h-[760px] w-full flex-col overflow-hidden rounded-3xl bg-white text-[#111114]">
      {image && <img src={image} alt="" className="block min-h-0 w-full object-cover object-top" />}
      <div className="shrink-0 p-5">
        <p className="text-[21px] font-bold leading-tight tracking-[-0.01em]">{title}</p>
        <p className="mt-2 text-[15px] leading-snug text-[#5b5b63]">{body}</p>
        {m.deep_link && <p className="mt-4 rounded-full bg-[#d92d7f] py-3.5 text-center text-[15px] font-bold text-white">{m.cta_label || "Take a look"}</p>}
        <p className="mt-3.5 text-center text-[15px] font-bold text-[#5b5b63]">Not now</p>
      </div>
    </div>
  );
}
