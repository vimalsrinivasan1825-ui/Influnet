"use client";

import { useEffect, useRef, useState } from "react";

/**
 * A realistic phone to preview things in. The iPhone is the one from the v3
 * prototype (docs/design/mobile-v3); the Android phone is its flat-sided match.
 * Both are drawn, so they stay sharp and carry no mock-up licence. Screens are
 * laid out at the phone's true size and scaled down, so text keeps its real
 * proportions.
 */
export type Phone = "iphone" | "android";

const SIZE = { iphone: { w: 393, h: 852, pad: 13, screen: 55 }, android: { w: 393, h: 852, pad: 12, screen: 40 } };
const TITANIUM = "linear-gradient(90deg,#6E6A64 0%,#D4CFC8 2.2%,#9A958E 6%,#B9B4AD 50%,#9A958E 94%,#D4CFC8 97.8%,#6E6A64 100%)";
const GRAPHITE = "linear-gradient(90deg,#1B1B1E 0%,#7b7b84 1.8%,#3a3a40 5%,#4a4a51 50%,#3a3a40 95%,#7b7b84 98.2%,#1B1B1E 100%)";
const BUTTONS = {
  iphone: [["left", 162, 34], ["left", 226, 64], ["left", 302, 64], ["right", 248, 104]],
  android: [["right", 196, 60], ["right", 292, 112]],
} as const;

export function PhoneMock({ phone, dark, children }: { phone: Phone; dark: boolean; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const s = SIZE[phone];
  const outer = { w: s.w + 2 * s.pad, h: s.h + 2 * s.pad };
  const [scale, setScale] = useState(0.66);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = new ResizeObserver(([entry]) => setScale(Math.min(1, entry.contentRect.width / (outer.w + 8))));
    fit.observe(el);
    return () => fit.disconnect();
  }, [outer.w]);

  const metal = phone === "iphone" ? TITANIUM : GRAPHITE;
  const ink = dark ? "#fff" : "#0C0C12";
  return (
    <div ref={box} aria-hidden="true" className="mx-auto w-full max-w-[290px]">
      <div style={{ height: outer.h * scale }}>
        <div className="relative origin-top-left" style={{ width: outer.w, height: outer.h, marginLeft: 4 * scale, transform: `scale(${scale})` }}>
          {BUTTONS[phone].map(([side, top, height]) => (
            <span key={`${side}${top}`} className="absolute w-[5px] rounded-sm" style={{ [side]: -3, top, height, background: metal, boxShadow: "0 0 0 .5px rgba(0,0,0,.35)" }} />
          ))}
          <div
            className="relative h-full p-1"
            style={{
              borderRadius: s.screen + s.pad, background: metal,
              boxShadow: "inset 0 0 0 .6px rgba(255,255,255,.55),inset 0 1.5px 1px rgba(255,255,255,.35),inset 0 -1.5px 1px rgba(0,0,0,.25),0 0 0 .6px rgba(0,0,0,.35),0 50px 90px -30px rgba(15,15,30,.55),0 18px 36px -18px rgba(15,15,30,.35)",
            }}
          >
            <div className="h-full bg-[#020203]" style={{ borderRadius: s.screen + s.pad - 4, padding: s.pad - 4, boxShadow: "inset 0 0 0 1px #1c1c20,inset 0 0 0 2px #050506" }}>
              <div
                className="relative isolate h-full overflow-hidden bg-white"
                style={{
                  borderRadius: s.screen,
                  fontFamily: phone === "iphone" ? "-apple-system,'SF Pro Text',Inter,system-ui,sans-serif" : "'Google Sans',Roboto,Inter,system-ui,sans-serif",
                }}
              >
                {children}
                <StatusBar phone={phone} ink={ink} />
                {phone === "iphone" ? (
                  <span className="absolute left-1/2 top-[11px] z-20 h-[37px] w-[125px] -translate-x-1/2 rounded-[20px] bg-black">
                    <Lens className="absolute right-[13px] top-3" />
                  </span>
                ) : (
                  <span className="absolute left-1/2 top-[14px] z-20 flex size-6 -translate-x-1/2 items-center justify-center rounded-full bg-black"><Lens /></span>
                )}
                <span className="absolute bottom-2 left-1/2 z-20 h-[5px] -translate-x-1/2 rounded-full opacity-90" style={{ width: phone === "iphone" ? 140 : 108, background: ink }} />
                <span className="pointer-events-none absolute inset-0 z-30" style={{ background: "linear-gradient(118deg,rgba(255,255,255,.10) 0%,rgba(255,255,255,0) 32%,rgba(255,255,255,0) 70%,rgba(255,255,255,.04) 100%)" }} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Lens({ className = "" }: { className?: string }) {
  return <span className={`block size-3 rounded-full ${className}`} style={{ background: "radial-gradient(circle at 35% 35%,#2a3550 0%,#0d1220 45%,#000 70%)" }} />;
}

function StatusBar({ phone, ink }: { phone: Phone; ink: string }) {
  const ios = phone === "iphone";
  return (
    <div className={`absolute inset-x-0 top-0 z-10 flex items-center justify-between ${ios ? "h-[58px] px-9" : "h-[52px] px-6"}`} style={{ color: ink }}>
      <span className={ios ? "pl-2 text-[17px] font-semibold tracking-[-0.01em]" : "text-[15px] font-medium"}>{ios ? "9:41" : "10:00"}</span>
      <span className="flex items-center gap-1.5">
        <svg width="18" height="12" viewBox="0 0 19 12" fill="currentColor">
          <rect y="8" width="3.2" height="4" rx="1" /><rect x="5" y="5.5" width="3.2" height="6.5" rx="1" />
          <rect x="10" y="3" width="3.2" height="9" rx="1" /><rect x="15" width="3.2" height="12" rx="1" />
        </svg>
        <svg width="17" height="12" viewBox="0 0 17 12" fill="currentColor">
          <path d="M8.5 2.6c2.3 0 4.4.9 6 2.4l1.2-1.2A10.2 10.2 0 0 0 8.5.9 10.2 10.2 0 0 0 1.3 3.8L2.5 5a8.6 8.6 0 0 1 6-2.4Zm0 3.4c1.4 0 2.6.5 3.6 1.4l1.2-1.2a6.8 6.8 0 0 0-9.6 0l1.2 1.2c1-.9 2.2-1.4 3.6-1.4Zm0 3.4c.5 0 .9.2 1.2.5L8.5 11.1 7.3 9.9c.3-.3.7-.5 1.2-.5Z" />
        </svg>
        {ios ? (
          <svg width="27" height="13" viewBox="0 0 27 13">
            <rect x=".5" y=".5" width="23" height="12" rx="3.8" fill="none" stroke="currentColor" opacity=".4" />
            <rect x="2" y="2" width="20" height="9" rx="2.5" fill="currentColor" />
            <path d="M25 4.5v4c.8-.3 1.3-1.1 1.3-2s-.5-1.7-1.3-2Z" fill="currentColor" opacity=".45" />
          </svg>
        ) : (
          <svg width="9" height="15" viewBox="0 0 9 15" fill="currentColor"><path d="M3 0h3v1.5h1.5A1.5 1.5 0 0 1 9 3v10.5A1.5 1.5 0 0 1 7.5 15h-6A1.5 1.5 0 0 1 0 13.5V3a1.5 1.5 0 0 1 1.5-1.5H3V0Z" /></svg>
        )}
      </span>
    </div>
  );
}
