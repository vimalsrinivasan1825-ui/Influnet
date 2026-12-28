/** Inside every screen: taps travel, scroll positions hold, and words can be edited. */
(() => {
  const up = (m) => parent !== window && parent.postMessage({ v3: true, ...m }, '*');
  const id = location.pathname.split('/').pop().replace('.html', '');
  const first = document.body.innerHTML;
  const scrolls = () => {
    for (const e of document.querySelectorAll('[data-top]')) e.scrollTop = Number(e.dataset.top);
    for (const e of document.querySelectorAll('[data-left]')) e.scrollLeft = Number(e.dataset.left);
  };
  scrolls();
  document.fonts?.ready.then(scrolls);

  let editing = false;
  const TEXT = '[dir="auto"], input, textarea';
  const setEditing = (on) => {
    editing = on;
    for (const e of document.querySelectorAll('[dir="auto"]')) {
      if (e.parentElement.closest('[dir="auto"]')) continue;
      if (on) { e.contentEditable = 'plaintext-only'; e.style.outline = '1px dashed rgba(217,45,127,.45)'; } else { e.removeAttribute('contenteditable'); e.style.removeProperty('outline'); if (!e.getAttribute('style')) e.removeAttribute('style'); }
    }
  };
  /** The words only, so an edit survives the screen being drawn again. */
  const words = () => [...document.querySelectorAll('[dir="auto"]')].filter((e) => !e.parentElement.closest('[dir="auto"]')).map((e) => e.innerText);
  const before = words();
  const put = (list) => [...document.querySelectorAll('[dir="auto"]')].filter((e) => !e.parentElement.closest('[dir="auto"]')).forEach((e, i) => {
    // Only where the words are still the ones that were changed: the screen may have been drawn again since.
    if (list[i] && list[i][0] === before[i]) e.innerText = list[i][1];
  });
  /** Where a thumb can get to from here: not what is behind an open menu or sheet. */
  const reach = () => {
    const all = [...document.querySelectorAll('[data-go]')].map((e) => {
      const b = e.getBoundingClientRect(), x = b.x + b.width / 2, y = b.y + b.height / 2;
      const on = x > 0 && y > 0 && x < innerWidth && y < innerHeight;
      return { to: e.dataset.go, on, free: on && e.contains(document.elementFromPoint(x, y)) };
    });
    const covered = all.filter((l) => l.on && !l.free).length > 3;
    return all.filter((l) => l.free || (!l.on && !covered)).map((l) => l.to);
  };
  /** Is this end of the screen dark, so the clock or the home bar must be white? */
  const dark = (y) => {
    for (const e of document.elementsFromPoint(40, y)) {
      const css = getComputedStyle(e);
      const c = (/gradient/.test(css.backgroundImage) ? css.backgroundImage : css.backgroundColor).match(/rgba?\(([^)]+)\)/)?.[1].split(',').map(Number);
      if (c && (c[3] ?? 1) > 0.35 && css.opacity > 0.35) return c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11 < 130;
    }
    return false;
  };

  document.addEventListener('input', () => {
    const now = words();
    up({ edited: id, words: Object.fromEntries(now.map((w, i) => [i, [before[i], w]]).filter(([, [a, b]]) => a !== b)) });
  });
  document.addEventListener('click', (e) => {
    if (editing) { e.preventDefault(); if (!e.target.closest(TEXT)) e.stopPropagation(); return; }
    const to = e.target.closest('[data-go]')?.dataset.go;
    if (to) { if (parent === window) { if (to === 'back') history.back(); else location.href = `${to}.html`; } else up({ go: to, from: id }); }
  }, true);
  addEventListener('keydown', (e) => { if (!editing && /^Arrow(Left|Right)$/.test(e.key)) up({ key: e.key }); });
  addEventListener('message', ({ data }) => {
    if (!data?.v3) return;
    if (data.editing != null) setEditing(data.editing);
    if (data.words) put(data.words);
    if (data.reset) { document.body.innerHTML = first; scrolls(); setEditing(editing); }
    if (data.save) { const was = editing; setEditing(false); up({ file: `<!doctype html>\n${document.documentElement.outerHTML}\n`, name: `${id}.html` }); setEditing(was); }
  });
  up({ ready: id, dark: dark(20), darkEnd: dark(innerHeight - 10), links: reach() });
})();
