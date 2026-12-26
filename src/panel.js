// Two small things of the side panel: a text that is changed where it stands, and the hover texts.
import { plainText } from './chat.js';

/**
 * A button that looks like plain text with a pen, and a field in the very same place (style.css, .edit).
 * Click or Enter opens it; Enter or a click elsewhere saves; Escape, or an empty field, keeps the old text.
 */
export function editable(box, save) {
  const button = box.querySelector('button'), field = box.querySelector('input'), text = box.querySelector('.text'), mark = box.querySelector('.mark'), pen = box.querySelector('.icon'), what = field.getAttribute('aria-label'); let value = '', open = false, byKey = false;
  const close = (keep) => {
    if (!open) return; open = false; const said = plainText(field.value, field.maxLength); button.classList.remove('open'); field.hidden = true;
    if (keep && said && said !== value) { value = text.textContent = said; save(said); }
  };
  button.onclick = (e) => { open = true; byKey = e.detail === 0; field.value = value; field.hidden = false; button.classList.add('open'); field.focus(); field.setSelectionRange(0, value.length, 'backward'); };   // backward: a long text stays at its beginning
  field.onkeydown = (e) => { if (e.isComposing || !['Enter', 'Escape'].includes(e.key)) return; e.preventDefault(); close(e.key === 'Enter'); if (byKey) button.focus(); };                      // by keyboard: stay there
  field.onblur = () => close(true);
  return {
    get open() { return open; },
    show(now, { can = true, after = '' } = {}) {
      if (open && !can) close(false); if (open) return;
      value = now; if (text.textContent !== now) text.textContent = now; if (mark.textContent !== after) mark.textContent = after;
      button.disabled = !can; pen.toggleAttribute('hidden', !can); const label = `${what}: ${now}${can ? '. Change it' : ''}`; if (button.getAttribute('aria-label') !== label) button.setAttribute('aria-label', label);
    },
  };
}

/**
 * The hover text of whatever has a `data-tip`, and the whole of a name that is cut (`data-whole`). The browser's own comes
 * late, looks like another program, and never comes for the keyboard.
 */
export function tips(tip, panel) {
  let on = null, timer = null, shownAt = 0;
  const of = (e) => { const x = e.target.closest?.('[data-tip], [data-whole]'); return x && (x.dataset.tip || x.scrollWidth > x.clientWidth) ? x : null; };
  const hide = () => { clearTimeout(timer); if (!tip.hidden) shownAt = Date.now(); on = null; tip.hidden = true; };
  const show = (x) => {
    on = x; tip.textContent = x.dataset.tip || x.textContent; tip.hidden = false; const b = x.getBoundingClientRect(), p = panel.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = `${Math.round(Math.max(p.left + 10, Math.min(p.right - 10 - w, b.left + b.width / 2 - w / 2)))}px`; tip.style.top = `${Math.round(b.bottom + 7 + h > innerHeight - 6 ? b.top - 7 - h : b.bottom + 7)}px`;
  };
  panel.addEventListener('pointerover', (e) => { const x = of(e); if (x === on || e.pointerType === 'touch') return; hide(); on = x; if (x) timer = setTimeout(show, Date.now() - shownAt < 300 ? 0 : 350, x); });
  for (const type of ['pointerleave', 'pointerdown', 'focusout']) panel.addEventListener(type, hide);
  panel.addEventListener('scroll', hide, true); panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
  panel.addEventListener('focusin', (e) => { const x = of(e); if (x?.matches(':focus-visible')) { hide(); show(x); } });
}
