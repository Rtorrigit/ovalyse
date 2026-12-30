export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const uid = () => crypto.randomUUID().slice(0, 13);
export const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
export const r3 = (x) => Math.round(x * 1000) / 1000;

/** h('div.classe', {attributs}, enfants...) */
export function h(tag, attrs, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  if (attrs && (attrs instanceof Node || typeof attrs !== 'object' || Array.isArray(attrs))) { kids.unshift(attrs); attrs = null; }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className += ` ${v}`;
    else if (k === 'style') el.style.cssText = v;
    else if (['value', 'checked', 'selected', 'disabled'].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false));
  return el;
}

export function fmt(t, dec = 1) {
  t = Math.max(0, t || 0);
  const k = 10 ** dec;
  t = Math.floor(t * k + 1e-6) / k;
  const H = Math.floor(t / 3600);
  const M = Math.floor(t / 60) % 60;
  const s = (t % 60).toFixed(dec).padStart(dec ? 3 + dec : 2, '0');
  return H ? `${H}:${String(M).padStart(2, '0')}:${s}` : `${M}:${s}`;
}
/** Accepte « 75 », « 1:15 », « 1:02:03,5 ». */
export function parseTime(s) {
  const p = String(s).trim().replace(',', '.').split(':');
  if (!p.length || p.length > 3 || p.some((x) => !/^\d+(\.\d+)?$/.test(x))) return null;
  return p.reduce((a, x) => a * 60 + +x, 0);
}
export const secs = (x) => `${x.toFixed(1).replace('.', ',')} s`;

export function fgFor(hex) {
  const n = parseInt(hex.slice(1), 16);
  const lin = [n >> 16, (n >> 8) & 255, n & 255].map((c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2] > 0.2 ? '#14171a' : '#ffffff';
}

export function toast(msg, action) {
  const el = h('div.toast', msg);
  if (action) el.append(h('button', { onclick: () => { el.remove(); action.fn(); } }, action.label));
  $('#toasts').append(el);
  while ($('#toasts').children.length > 3) $('#toasts').firstChild.remove();
  setTimeout(() => el.remove(), action ? 6000 : 3500);
}

let openMenu = null;
export function closeMenu() { if (openMenu) { openMenu.remove(); openMenu = null; } }
export function menu(anchor, items) {
  closeMenu();
  const m = h('div.menu', { role: 'menu' }, items.map((i) => h('button', { role: 'menuitem', class: i.danger ? 'danger' : '', onclick: () => { closeMenu(); i.fn(); } }, i.label)));
  (document.fullscreenElement || document.body).append(m);
  const r = anchor.getBoundingClientRect();
  m.style.left = `${clamp(r.left, 6, innerWidth - m.offsetWidth - 6)}px`;
  m.style.top = r.bottom + m.offsetHeight + 8 > innerHeight ? `${Math.max(6, r.top - m.offsetHeight - 4)}px` : `${r.bottom + 4}px`;
  openMenu = m;
  m.querySelector('button')?.focus();
}
addEventListener('pointerdown', (e) => { if (openMenu && !openMenu.contains(e.target)) closeMenu(); }, true);

/** Dialogue générique. build(close) renvoie le contenu ; résout avec la valeur passée à close (null si Échap). */
export function modal(build, { locked } = {}) {
  return new Promise((resolve) => {
    const d = h('dialog');
    let done = false;
    const close = (v = null) => { if (done) return; done = true; d.close(); d.remove(); resolve(v); };
    d.addEventListener('cancel', (e) => { e.preventDefault(); if (!locked) close(null); });
    d.append(...[build(close, d)].flat());
    (document.fullscreenElement || document.body).append(d);
    d.showModal();
  });
}
export const askText = (title, value = '', okLabel = 'Valider') => modal((close) => {
  const inp = h('input', { type: 'text', value, autofocus: true });
  setTimeout(() => inp.select());
  return h('form', { onsubmit: (e) => { e.preventDefault(); if (inp.value.trim()) close(inp.value.trim()); } },
    h('h2', title), h('div.fields', inp),
    h('div.btns', h('button', { type: 'button', onclick: () => close(null) }, 'Annuler'), h('button.primary', okLabel)));
});
export const confirmBox = (title, text, okLabel, cancelLabel = 'Annuler') => modal((close) => [
  h('h2', title), h('p', text),
  h('div.btns', h('button', { onclick: () => close(false) }, cancelLabel), h('button.primary', { autofocus: true, onclick: () => close(true) }, okLabel)),
]);
export const alertBox = (title, text) => modal((close) => [h('h2', title), h('p', text), h('div.btns', h('button.primary', { autofocus: true, onclick: () => close(true) }, 'Fermer'))]);

/** Appel au processus principal : lève une erreur lisible en cas d'échec. */
export async function sys(fn, ...a) {
  const r = await window.api[fn](...a);
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

/** Suivi d'un glisser jusqu'au relâchement. */
export function drag(e, move, up) {
  const x0 = e.clientX;
  const y0 = e.clientY;
  let moved = false;
  const mv = (ev) => {
    if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return;
    moved = true;
    move(ev.clientX - x0, ev.clientY - y0, ev);
  };
  const end = (ev) => {
    removeEventListener('pointermove', mv);
    removeEventListener('pointerup', end);
    removeEventListener('pointercancel', end);
    if (up) up(moved, ev);
  };
  addEventListener('pointermove', mv);
  addEventListener('pointerup', end);
  addEventListener('pointercancel', end);
}
