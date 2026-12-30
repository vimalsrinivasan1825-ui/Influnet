/** Scrolling down walks sideways along the wall. */
(() => {
  const $ = (s) => document.querySelector(s), walk = $('.walk'), track = $('.track'), room = $('.room'), coin = $('.coin3'), ped = $('.ped');
  const still = matchMedia('(prefers-reduced-motion:reduce)').matches;
  let far = 0, x = null, last = 0, raf = 0;
  const size = () => { far = track.scrollWidth - innerWidth; walk.style.height = `${far + innerHeight}px`; };
  const draw = (t) => {
    raf = requestAnimationFrame(draw);
    const k = Math.min(6, (t - last) / 16.7); last = t;
    const to = Math.min(far, Math.max(0, scrollY)); x = x == null || still ? to : x + (to - x) * (1 - 0.6 ** k);
    track.style.transform = `translate3d(${-x}px,0,0)`;
    room.style.setProperty('--x', `${-x * 1.12}px`); room.style.setProperty('--p', far ? x / far : 0);
    const r = ped.getBoundingClientRect(); // The badge turns to face you as you reach it.
    if (r.right > 0 && r.left < innerWidth) coin.style.transform = `rotateY(${((r.left + r.width / 2 - innerWidth / 2) / innerWidth) * 330 + (still ? 0 : Math.sin(t / 1500) * 12)}deg)`;
  };
  folioScroll({ sideways: true }); // up and down, or sideways
  addEventListener('resize', size); addEventListener('load', size);
  document.addEventListener('visibilitychange', () => { cancelAnimationFrame(raf); if (!document.hidden) raf = requestAnimationFrame(draw); });
  (document.fonts?.ready ?? Promise.resolve()).then(() => { size(); raf = requestAnimationFrame(draw); });
})();
