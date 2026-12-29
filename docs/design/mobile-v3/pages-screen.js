/** The new-idea screens only: tabs, switches and choices respond to a tap. */
document.addEventListener('click', (e) => {
  if (document.querySelector('[contenteditable]')) return;
  const tab = e.target.closest('[data-tab]'), sw = e.target.closest('[data-sw]'), one = e.target.closest('[data-one] button'), many = e.target.closest('[data-many] button');
  if (tab) {
    tab.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === tab));
    document.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== tab.dataset.tab; });
  }
  if (sw) { const on = sw.classList.toggle('on'); if (sw.hasAttribute('role')) sw.setAttribute('aria-checked', on); }
  if (one) one.closest('[data-one]').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === one));
  if (many) many.classList.toggle('on');
});
