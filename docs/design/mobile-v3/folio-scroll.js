/**
 * Heavier scrolling. The page answers every small scroll at once, but it has a top speed, so a hard
 * scroll cannot throw it several sections away. Nothing snaps and nothing is held back for later.
 * The scrollbar, tabbing and links work as usual. With motion turned off, normal scrolling stays.
 */
window.folioScroll = ({ sideways = false } = {}) => {
  if (matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  const TOP = 0.95;   // fastest, in screens a second
  const LEAD = 0.32;  // how far ahead of the page a scroll may run, in screens: this is the glide after you stop
  const PULL = 0.75;  // how much of the scroll is used
  let now = scrollY, to = now, raf = 0, last = 0, touching = false;
  const end = () => document.documentElement.scrollHeight - innerHeight;
  const run = (t) => {
    const s = Math.min(0.05, Math.max(0.001, (t - last) / 1000)); last = t;
    if (Math.abs(scrollY - now) > 3) now = to = scrollY; // moved by a link or the scrollbar
    const most = TOP * innerHeight * s, d = (to - now) * (1 - Math.exp(-s * (touching ? 16 : 8)));
    now += Math.max(-most, Math.min(most, d));
    if (Math.abs(to - now) < 0.4 && !touching) { now = to; scrollTo(0, now); raf = 0; return; }
    scrollTo(0, now); raf = requestAnimationFrame(run);
  };
  const push = (px, lead = LEAD) => {
    if (!raf) { now = to = scrollY; last = performance.now(); raf = requestAnimationFrame(run); }
    const far = lead * innerHeight; to = Math.max(0, Math.min(end(), now + Math.max(-far, Math.min(far, to + px - now))));
  };
  const inside = (e) => e.target.closest?.('input,textarea,select,[contenteditable="true"]');

  addEventListener('wheel', (e) => {
    if (e.ctrlKey) return; // that is a zoom
    const side = Math.abs(e.deltaX) > Math.abs(e.deltaY); if (side && !sideways) return;
    e.preventDefault(); push((side ? e.deltaX : e.deltaY) * (e.deltaMode === 1 ? 32 : 1) * PULL);
  }, { passive: false });

  let x = 0, y = 0, way = null, v = 0, at = 0;
  addEventListener('touchstart', (e) => { way = e.touches.length > 1 || inside(e) ? 'no' : null; x = e.touches[0].clientX; y = e.touches[0].clientY; v = 0; at = e.timeStamp; if (raf) to = now; }, { passive: true });
  addEventListener('touchmove', (e) => {
    if (way === 'no' || e.touches.length > 1) return;
    const a = e.touches[0], dx = x - a.clientX, dy = y - a.clientY;
    if (!way) { if (Math.hypot(dx, dy) < 4) return; way = Math.abs(dx) > Math.abs(dy) ? (sideways ? 'x' : 'no') : 'y'; if (way === 'no') return; touching = true; }
    if (e.cancelable) e.preventDefault();
    const d = (way === 'x' ? dx : dy) * 0.9, s = Math.max(1, e.timeStamp - at); x = a.clientX; y = a.clientY; at = e.timeStamp;
    v = v * 0.6 + (d / s) * 0.4; push(d, 0.6);
  }, { passive: false });
  const lift = (e) => { if (!touching) return; touching = false; if (e.timeStamp - at < 80) push(v * 170, 0.6); };
  addEventListener('touchend', lift); addEventListener('touchcancel', lift);

  addEventListener('keydown', (e) => {
    if (inside(e) || e.metaKey || e.ctrlKey || e.altKey || (e.key === ' ' && e.target.closest?.('button,a'))) return;
    const n = { ArrowDown: 0.14, ArrowUp: -0.14, PageDown: 0.7, PageUp: -0.7, ' ': e.shiftKey ? -0.7 : 0.7, ...(sideways ? { ArrowRight: 0.2, ArrowLeft: -0.2 } : {}) }[e.key];
    if (n) { e.preventDefault(); push(n * innerHeight, 0.7); }
  });
};
