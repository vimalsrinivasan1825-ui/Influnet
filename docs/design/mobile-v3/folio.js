/** Moves the portfolio website with the scroll. One loop, and it rests when nothing changes. */
(() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const still = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const cl = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  /** Where v is between a and b, 0 to 1, eased at both ends. */
  const at = (v, a, b) => { const t = cl((v - a) / (b - a)); return t * t * (3 - 2 * t); };
  const out = (t) => 1 - (1 - t) ** 3;

  // Names fill the width of the screen, whatever the name is.
  const fit = () => {
    const wide = innerWidth >= 900;
    for (const e of $$('[data-fit]')) {
      const s = e.firstElementChild, own = e.dataset.fit;
      e.style.fontSize = '100px'; s.style.transform = '';
      const room = innerWidth * (wide && own === 'half' ? 0.31 : 0.93), size = 100 * room / s.scrollWidth;
      const cap = own === 'half' ? innerHeight * (wide ? 0.62 : e.classList.contains('n2') ? 0.17 : 0.26) : innerHeight * (own === 'num' ? 0.4 : e.classList.contains('word') ? (wide ? 0.17 : 0.22) : 0.62);
      e.style.fontSize = `${Math.min(size, cap)}px`;
    }
    // On a wide screen the two names sit on one line, so they are one size.
    const two = $$('.hero [data-fit]');
    if (wide) { const z = Math.min(...two.map((e) => parseFloat(e.style.fontSize))); two.forEach((e) => { e.style.fontSize = `${z}px`; }); }
  };

  // Digits
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('seen'); io.unobserve(e.target); } }), { threshold: 0.25 });
  $$('.odo,[data-up],.bars').forEach((e) => io.observe(e));

  const hero = $('section.hero'), stage = $('.stage'), wheel = $('.wheel');
  const joined = stage.classList.contains('joined'), face = $('.face'), lvl = $('.lvl'), stars = $$('.sts>div');
  const coin = $('.coin'), medal = $('.medal'), sheen = $('.sheen');
  const orbs = $$('.orb div'), tells = $$('.tell div'), cases = $$('.case'), fans = $$('.fan div'), words = $$('.said blockquote span');
  const prog = (e) => { const r = e.getBoundingClientRect(); return cl(-r.top / (r.height - innerHeight)); };
  const near = (e) => { const r = e.getBoundingClientRect(); return r.bottom > -80 && r.top < innerHeight + 80; };

  // The badge can be spun by hand; it keeps turning, slows down and comes back to face you.
  let hand = 0, speed = 0, held = null;
  medal.addEventListener('pointerdown', (e) => { held = e.clientX; medal.setPointerCapture(e.pointerId); });
  medal.addEventListener('pointermove', (e) => { if (held == null) return; speed = (e.clientX - held) * 0.7; hand += speed; held = e.clientX; });
  const drop = () => { held = null; }; medal.addEventListener('pointerup', drop); medal.addEventListener('pointercancel', drop);

  // Dust in the light
  const cv = $('.motes'), cx = cv.getContext('2d'), glow = getComputedStyle(document.body).getPropertyValue('--glow').trim();
  let dust = [];
  const size = () => {
    const k = Math.min(devicePixelRatio, 2); cv.width = innerWidth * k; cv.height = innerHeight * k; cx.setTransform(k, 0, 0, k, 0, 0);
    dust = Array.from({ length: innerWidth < 900 ? 46 : 90 }, () => ({ x: Math.random(), y: Math.random(), r: 0.6 + Math.random() * 1.9, v: 0.00012 + Math.random() * 0.0004, p: Math.random() * 6.3 }));
    fit();
  };

  $$('[data-to]').forEach((e) => e.addEventListener('click', () => scrollTo(0, $(e.dataset.to).offsetTop)));

  let front = -1, tone, raf = 0, last = 0, ang = null;
  const draw = (now) => {
    raf = requestAnimationFrame(draw);
    // Counted in sixtieths of a second, so a slow phone settles as fast as a quick one.
    const k60 = Math.min(6, (now - last) / 16.7), t = still ? 0 : now; last = now;
    const y = scrollY;

    if (hero && near(hero)) {
      const p = prog(hero);
      $('.n1 span').style.transform = `translateY(${p * -14}%) scale(${1 + p * 0.12})`;
      $('.n2 span').style.transform = `translateY(${p * 26}%)`;
      $('.man').style.transform = `translateX(-50%) scale(${1 + p * 0.1})`;
      $('.down').style.opacity = at(p, 0.45, 1);
    }

    if (near(stage)) {
      // The first part of the scroll belongs to the photo, when the photo is on the coin.
      const lead = joined ? innerHeight * 0.75 : 0, gone = -stage.getBoundingClientRect().top;
      const h = joined ? cl(gone / lead) : 1, q = cl((gone - lead) / (stage.offsetHeight - innerHeight - lead));
      const p = still ? (h < 1 ? 0 : 0.75) : q;
      if (joined) {
        const f = $('.front'), a = 1 - at(h, 0.4, 1);
        f.style.opacity = a; f.style.visibility = a ? '' : 'hidden'; f.style.pointerEvents = a > 0.5 ? '' : 'none';
        $('.n1 span').style.transform = `translateY(${h * -48}%)`; $('.n2 span').style.transform = `translateY(${h * 60}%)`;
      }
      const on = joined ? Math.max(at(h, 0.5, 1) * 0.8, at(p, 0, 0.1)) : at(p, 0.03, 0.16), show = joined ? at(p, 0.04, 0.48) : out(cl((p - 0.12) / 0.4)), name = at(p, 0.46, 0.6);
      $('.beam').style.opacity = on * 0.9;
      $('.beam').style.transform = `translateX(-50%) rotate(${(1 - on) * -16 + Math.sin(t / 3400) * 1.6}deg)`;
      $('.halo').style.opacity = show * (0.62 + Math.sin(t / 1300) * 0.08);
      $('.rays').style.opacity = at(p, 0.34, 0.56);
      $('.pool').style.opacity = show * 0.75;
      if (held == null) { hand += speed * k60; speed *= 0.955 ** k60; if (Math.abs(speed) < 0.6) { const home = Math.round(hand / 360) * 360; hand += (home - hand) * (1 - 0.965 ** k60); } }
      const idle = Math.sin(t / 1500) * (joined ? Math.max(12 * (1 - h), 16 * name) : 16 * name);
      // One gentle turn. It has a top speed, so a fast flick of the thumb never makes it whirl.
      const want = (1 - show) * (joined ? -180 : -360), step = (want - ang) * (1 - 0.86 ** k60), most = 3.2 * k60;
      ang = ang == null || still ? want : ang + cl(step, -most, most);
      const base = ang, photo = joined && base < -90;
      if (joined) { face.style.visibility = photo ? 'visible' : 'hidden'; lvl.style.visibility = photo ? 'hidden' : 'visible'; }
      const turn = base + hand + idle + (p - 0.5) * 34 * name;
      const far = joined ? 0.78 + 0.22 * at(p, 0.12, 0.5) : 0.16 + show * 0.84, dip = joined ? (1 - h) * innerHeight * (innerWidth < 900 ? 0.065 : 0.08) : (1 - show) * 34;
      medal.style.transform = `translate(-50%,-50%) translateY(${dip + Math.sin(t / 1900) * 5}px) scale(${(far + p * 0.07)})`;
      medal.style.opacity = (joined ? 1 : at(p, 0.1, 0.17));
      coin.style.transform = `rotateX(${Math.sin(t / 2300) * 5}deg) rotateY(${turn}deg)`;
      const flat = Math.cos(turn * Math.PI / 180);
      sheen.style.opacity = cl(Math.abs(flat) * 1.1);
      sheen.style.backgroundPosition = `${50 + Math.sin(turn * Math.PI / 180) * 130 + Math.sin(t / 1500) * 20}% 0`;
      const w = $('.word span'); w.style.transform = `translateY(${(1 - name) * 40}%) scale(${1.12 - name * 0.12 + Math.max(0, p - 0.6) * 0.05})`; w.style.opacity = name * 0.94;
      const cap = $('.cap'); cap.style.opacity = at(p, 0.6, 0.7); cap.style.transform = `translateY(${(1 - at(p, 0.6, 0.72)) * 24}px)`;
      $$('.pips .on').forEach((e, i) => { e.style.transform = `scaleX(${at(p, 0.62 + i * 0.012, 0.67 + i * 0.012)})`; });
      cx.clearRect(0, 0, innerWidth, innerHeight); cx.fillStyle = glow;
      for (const m of dust) {
        m.y -= m.v * (still ? 0 : 1); if (m.y < -0.02) m.y = 1.02;
        const X = (m.x + Math.sin(t / 5200 + m.p) * 0.03) * innerWidth, Y = m.y * innerHeight, lit = cl(1.25 - Math.abs(X - innerWidth / 2) / (innerWidth * (0.14 + m.y * 0.42)));
        cx.globalAlpha = on * lit * (0.45 + Math.sin(t / 700 + m.p) * 0.35); cx.beginPath(); cx.arc(X, Y, m.r, 0, 7); cx.fill();
      }
    }

    if (wheel && near(wheel)) {
      const n = orbs.length, raw = cl(prog(wheel) * 1.06 - 0.03) * (n - 1), f = raw - Math.sin(raw * 2 * Math.PI) / (2 * Math.PI) * 0.55, R = Math.min(innerWidth * 0.52, 430);
      orbs.forEach((e, i) => {
        const a = (i - f) * 2 * Math.PI / Math.max(n, 4), z = Math.cos(a), s = 0.36 + (z + 1) * 0.32;
        e.style.transform = `translate(-50%,-50%) translate(${Math.sin(a) * R}px,${(1 - z) * -34}px) scale(${s})`;
        e.style.zIndex = Math.round(z * 50) + 50; e.style.filter = `brightness(${0.34 + (z + 1) * 0.33})`; e.style.opacity = cl(1.35 + z);
      });
      const now = Math.round(f);
      if (now !== front) {
        front = now; tells.forEach((e, i) => e.classList.toggle('on', i === now));
        const im = $('img', orbs[now]); im.classList.remove('spin'); void im.offsetWidth; im.classList.add('spin');
        $('.orb').style.setProperty('--tone', orbs[now].dataset.tone);
      }
    }

    // Each star turns once on its way in, one after the other.
    if (stars[0] && near(stars[0].parentElement)) {
      const p = still ? 1 : cl((innerHeight * 0.95 - stars[0].parentElement.getBoundingClientRect().top) / (innerHeight * 0.6));
      stars.forEach((e, i) => { const s = out(cl(p * 1.9 - i * 0.2)); e.style.opacity = cl(s * 2); e.style.transform = `translateY(${(1 - s) * 90 + Math.abs(i - 2) * 9}px) rotate(${(i - 2) * 7}deg) rotateY(${(1 - s) * -360 + Math.sin(t / 1300 + i * 0.7) * 13}deg) scale(${(0.5 + s * 0.5) * (i === 2 ? 1.16 : 1)})`; });
    }

    cases.forEach((e, i) => {
      if (!near(e)) return;
      const next = cases[i + 1], r = next ? cl(1 - (next.getBoundingClientRect().top) / innerHeight) : 0;
      $('.in', e).style.transform = still ? '' : `scale(${1 - r * 0.07})`;
      $('.im img', e).style.transform = still ? '' : `translateY(${-13 * cl(1 - e.getBoundingClientRect().top / innerHeight)}%)`;
    });

    if (fans[0] && near(fans[0])) {
      const r = $('.fan').getBoundingClientRect(), p = still ? 1 : out(cl((innerHeight * 0.92 - r.top) / (innerHeight * 0.62))), mid = (fans.length - 1) / 2, wide = innerWidth >= 900;
      fans.forEach((e, i) => { const d = i - mid; e.style.transform = `translateX(calc(-50% + ${d * p * (wide ? 150 : innerWidth * 0.115)}px)) rotate(${d * p * (wide ? 6.5 : 9)}deg)`; e.style.zIndex = 9 - Math.abs(d); });
    }

    if (words[0] && near(words[0].parentElement)) {
      const r = words[0].parentElement.getBoundingClientRect(), p = still ? 1 : cl((innerHeight * 0.8 - r.top) / (r.height + innerHeight * 0.2));
      words.forEach((e, i) => { e.style.opacity = 0.2 + 0.8 * cl(p * words.length * 1.1 - i); });
    }

    $('.go').classList.toggle('in', y > innerHeight * 1.2 && $('.bye').getBoundingClientRect().top > innerHeight * 0.9);
    // The clock on the prototype's phone has to stay readable over light and dark parts.
    const under = $$('[data-light]').some((e) => { const r = e.getBoundingClientRect(); return r.top < 30 && r.bottom > 30; });
    if (under !== tone) { tone = under; if (parent !== window) parent.postMessage({ v3: true, tone: under ? 'light' : 'dark' }, '*'); }
  };
  folioScroll();
  addEventListener('resize', size);
  document.addEventListener('visibilitychange', () => { cancelAnimationFrame(raf); if (!document.hidden) raf = requestAnimationFrame(draw); });
  (document.fonts?.ready ?? Promise.resolve()).then(() => { size(); raf = requestAnimationFrame(draw); });
})();
