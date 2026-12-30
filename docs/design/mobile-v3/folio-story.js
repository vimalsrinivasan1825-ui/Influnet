/** Plays the chapters. Tap right for next, left for back, hold to pause. */
(() => {
  const st = document.querySelector('.st'), chs = [...document.querySelectorAll('.ch')], us = [...document.querySelectorAll('.bar u')], pz = document.querySelector('.pz');
  const still = matchMedia('(prefers-reduced-motion:reduce)').matches;
  let i = -1, done = 0, last = 0, held = false, stop = still, down = 0;
  const go = (n) => {
    i = Math.max(0, Math.min(chs.length - 1, n)); done = 0;
    chs.forEach((c, k) => c.classList.toggle('on', k === i));
    us.forEach((u, k) => { u.style.transform = `scaleX(${k < i ? 1 : 0})`; });
    const ink = /c-lt|c-st/.test(chs[i].className); st.classList.toggle('ink', ink);
    if (parent !== window) parent.postMessage({ v3: true, tone: ink ? 'light' : 'dark' }, '*');
  };
  const tick = (t) => {
    const dt = Math.min(100, t - last); last = t;
    if (!held && !stop) {
      done = Math.min(1, done + dt / ('long' in chs[i].dataset ? 11000 : 5500)); us[i].style.transform = `scaleX(${done})`;
      if (done === 1 && !('last' in chs[i].dataset)) go(i + 1);
    }
    requestAnimationFrame(tick);
  };
  const hold = (v) => { held = v; st.classList.toggle('hold', v || (stop && !still)); };
  st.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) return; down = performance.now(); hold(true); });
  st.addEventListener('pointerup', (e) => {
    if (!down) return; const quick = performance.now() - down < 280; down = 0; hold(false);
    if (quick) { const r = st.getBoundingClientRect(); go(i + (e.clientX - r.left < r.width * 0.33 ? -1 : 1)); }
  });
  st.addEventListener('pointercancel', () => { down = 0; hold(false); });
  pz.addEventListener('click', () => { stop = !stop; pz.setAttribute('aria-label', stop ? 'Play' : 'Pause'); pz.classList.toggle('off', stop); hold(false); });
  addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') go(i + 1); if (e.key === 'ArrowLeft') go(i - 1); });
  addEventListener('contextmenu', (e) => e.preventDefault());
  (document.fonts?.ready ?? Promise.resolve()).then(() => { go(0); requestAnimationFrame(tick); });
})();
