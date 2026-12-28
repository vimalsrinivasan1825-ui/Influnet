import LogoMark from '@/components/brand/logo-mark';

const DMS = [
  { t: 'Hi dear, collab?', cls: 'left-0 top-0 -rotate-6 sm:-left-4', d: '0.1s' },
  { t: 'price pls', cls: 'right-0 top-8 rotate-3 sm:-right-2', d: '0.25s' },
  { t: 'sent you a mail, pls check', cls: 'bottom-6 left-0 rotate-2 sm:-left-8', d: '0.4s' },
  { t: 'hello??', cls: 'bottom-0 right-2 -rotate-3', d: '0.55s' },
];

// The one thing the campaign asks for, shown happening: "DM for collabs" gets
// crossed out of a bio and the Influnet link takes its place. Sample creator.
export default function BioCard() {
  return (
    <div className="relative mx-auto w-full max-w-[430px] py-20">
      {DMS.map((m) => (
        <span
          key={m.t}
          aria-hidden
          className={`absolute ${m.cls}`}
        >
          <span
            className="anim-rise block rounded-[22px] rounded-bl-md bg-paper-deep px-5 py-3 text-[17px] text-ink-soft"
            style={{ ['--d' as string]: m.d }}
          >
            {m.t}
          </span>
        </span>
      ))}
      <div className="relative rounded-[28px] border border-line bg-card p-6 shadow-[0_40px_80px_-32px_rgba(23,20,29,.45)] sm:p-7">
        <div className="flex items-center gap-4">
          <div className="flex size-16 shrink-0 items-center justify-center rounded-full bg-[#f3dfe8] font-display text-2xl font-extrabold text-[#9e1f62]">
            N
          </div>
          <div>
            <div className="text-lg font-bold">neha.creates</div>
            <div className="text-[15px] text-ink-soft">Fashion and beauty · Chennai</div>
          </div>
        </div>
        <div className="mt-6 text-lg">
          <span className="relative inline-block text-ink-soft">
            DM for paid promotion
            <span aria-hidden className="nodm-strike absolute inset-x-[-4px] top-1/2 h-[3px] rounded-full bg-brand" />
          </span>
        </div>
        <div className="anim-rise" style={{ ['--d' as string]: '1.6s' }}>
          <div className="mt-2 font-display text-[26px] font-bold leading-tight tracking-[-0.02em]">
            #NoDM, only Influnet
          </div>
          <div className="mt-4 flex items-center gap-2.5 rounded-2xl bg-magenta-tint px-4 py-3.5 text-[17px] font-semibold text-brand-deep">
            <LogoMark size={22} />
            influnet.io/neha
          </div>
        </div>
      </div>
    </div>
  );
}
