import { $, h, uid, clamp, r3, fgFor, fmt, toast, drag, sys, confirmBox } from './util.js';
import { S, on, commit, render, inst, DESIGN_W, rugbyTemplate, normalizeButtons } from './state.js';
import { P, now } from './player.js';
import { actionsPanel } from './actions.js';

const side = $('#side');
const GRID = 8;
const RESERVED = ['I', 'O', ' '];

/* ---------- Codage ---------- */
function make(b, start, end) {
  return { id: uid(), btn: b.id, code: b.name, color: b.color, start: r3(start), end: r3(end), labels: [], note: '' };
}
function finish(btnId, t) {
  const r = S.running.get(btnId);
  if (!r) return;
  S.running.delete(btnId);
  // Si on est revenu en arrière avant d'arrêter, on remet les bornes dans l'ordre.
  let [a, b] = [r.start, t];
  if (b < a) [a, b] = [b, a];
  if (b - a < 0.2) b = Math.min(P.dur, a + 0.2);
  S.project.instances.push({ ...r, start: r3(a), end: r3(b) });
}
export function finishAll() {
  if (!S.running.size) return;
  for (const id of [...S.running.keys()]) finish(id, now());
  commit();
}

export function press(b) {
  if (!P.ready) return toast('Importez d’abord une vidéo.');
  const t = now();
  if (b.type === 'label') return applyLabel(b);
  if (b.type !== 'code') return;
  if (b.mode === 'toggle') {
    if (S.running.has(b.id)) finish(b.id, t);
    else {
      if (b.group) for (const o of S.project.buttons) if (o.group === b.group && o.id !== b.id) finish(o.id, t);
      const r = make(b, Math.max(0, t - (+b.lead || 0)), t);
      S.running.set(b.id, r);
      S.target = r.id;
    }
  } else {
    const a = Math.max(0, t - (+b.lead || 0));
    const i = make(b, a, Math.max(a + 0.2, Math.min(P.dur, t + (+b.lag || 0))));
    S.project.instances.push(i);
    S.target = i.id;
  }
  commit();
}
export const targetInst = () => inst(S.target) || [...S.running.values()].find((r) => r.id === S.target);

export function toggleLabel(i, b) {
  const k = i.labels.findIndex((l) => l.n === b.name && l.g === b.group);
  if (k >= 0) i.labels.splice(k, 1);
  else {
    if (b.group) i.labels = i.labels.filter((l) => l.g !== b.group); // un seul label par groupe
    i.labels.push({ g: b.group || '', n: b.name });
  }
}
function applyLabel(b) {
  const i = targetInst();
  if (!i) return toast('Codez ou sélectionnez une action avant d’ajouter un label.');
  toggleLabel(i, b);
  commit();
}

export function hotkey(e) {
  const k = /^Digit\d$/.test(e.code) ? e.code.slice(5) : e.key.length === 1 ? e.key.toUpperCase() : '';
  if (!k) return false;
  const b = S.project.buttons.find((x) => x.key && x.key === k && x.type !== 'title');
  if (!b || S.editing) return false;
  press(b);
  return true;
}

/* ---------- Édition des boutons ---------- */
const snap = (x) => Math.round(x / GRID) * GRID;
function addButton(type) {
  const bottom = S.project.buttons.reduce((m, b) => Math.max(m, b.y + b.h), 0);
  const base = { id: uid(), x: 0, y: snap(bottom + GRID), w: 112, h: 44, key: '', group: '' };
  const b = type === 'title' ? { ...base, type, name: 'Titre', color: '#888888', w: DESIGN_W, h: 24 }
    : type === 'label' ? { ...base, type, name: 'Nouveau label', color: '#9aa3a8' }
      : { ...base, type: 'code', name: 'Nouveau bouton', color: '#5b9bd5', mode: 'timed', lead: 5, lag: 5 };
  S.project.buttons.push(b);
  S.button = b.id;
  commit();
  setTimeout(() => { $('.cw')?.scrollTo(0, 1e6); const f = $('#bName'); f?.focus(); f?.select(); });
}
function editForm(b) {
  const set = (k, v) => { b[k] = v; commit(); };
  const num = (k) => h('input', { type: 'number', min: 0, max: 600, step: 0.5, value: b[k], id: `b_${k}`, onchange: (e) => set(k, clamp(+e.target.value || 0, 0, 600)) });
  const rename = (e) => {
    const v = e.target.value.trim();
    if (!v) { e.target.value = b.name; return; }
    // Les actions déjà codées et leurs labels suivent le nouveau nom.
    if (b.type === 'label') for (const i of S.project.instances) for (const l of i.labels) if (l.n === b.name && l.g === b.group) l.n = v;
    for (const i of S.project.instances) if (i.btn === b.id) i.code = v;
    set('name', v);
  };
  const setKey = (e) => {
    const v = e.target.value.trim().toUpperCase().slice(-1);
    const other = v && S.project.buttons.find((x) => x.id !== b.id && x.key === v);
    if (RESERVED.includes(v)) { toast(`La touche ${v} est déjà utilisée par l’application.`); e.target.value = b.key; return; }
    if (other) { other.key = ''; toast(`La touche ${v} était attribuée à « ${other.name} » : elle passe à ce bouton.`); }
    set('key', v);
  };
  const setGroup = (e) => {
    const v = e.target.value.trim();
    if (b.type === 'label') for (const i of S.project.instances) for (const l of i.labels) if (l.n === b.name && l.g === b.group) l.g = v;
    set('group', v);
  };
  const color = h('input', { type: 'color', value: b.color, id: 'bColor', onchange: (e) => { for (const i of S.project.instances) if (i.btn === b.id) i.color = e.target.value; set('color', e.target.value); } });
  return h('div.form',
    h('label', { for: 'bName' }, 'Nom'), h('input', { type: 'text', id: 'bName', value: b.name, onchange: rename }),
    b.type === 'title' ? null : [h('label', { for: 'bColor' }, 'Couleur'), color],
    b.type === 'code' ? [
      h('label', { for: 'bMode' }, 'Type'),
      h('select', { id: 'bMode', class: 'span3', onchange: (e) => set('mode', e.target.value) },
        h('option', { value: 'timed', selected: b.mode === 'timed' }, 'Durée prédéfinie : un seul clic'),
        h('option', { value: 'toggle', selected: b.mode === 'toggle' }, 'Clic pour démarrer, clic pour arrêter')),
      h('label', { for: 'b_lead' }, 'Secondes avant'), num('lead'),
      b.mode === 'timed' ? [h('label', { for: 'b_lag' }, 'Secondes après'), num('lag')] : [h('span'), h('span')],
    ] : null,
    b.type === 'title' ? null : [
      h('label', { for: 'bKey' }, 'Touche'), h('input', { type: 'text', id: 'bKey', value: b.key, maxlength: 1, onchange: setKey }),
      (b.type === 'label' || b.mode === 'toggle') ? [h('label', { for: 'bGroup', title: 'Dans un même groupe, un seul bouton peut être actif à la fois' }, 'Groupe exclusif'), h('input', { type: 'text', id: 'bGroup', value: b.group, onchange: setGroup })] : null,
    ],
    h('div.row.full',
      h('button', { onclick: () => { const c = { ...b, id: uid(), key: '', name: `${b.name} (copie)`, y: b.y + b.h + GRID }; S.project.buttons.push(c); S.button = c.id; commit(); } }, 'Dupliquer'),
      h('button.danger', { onclick: () => removeButton() }, 'Supprimer')));
}
export function removeButton() {
  if (!S.button) return;
  S.project.buttons = S.project.buttons.filter((x) => x.id !== S.button);
  S.running.delete(S.button);
  S.button = null;
  commit();
}

function startEditDrag(e, b, el, scale) {
  if (e.button) return;
  S.button = b.id;
  const resize = e.target.classList.contains('rs');
  const o = { x: b.x, y: b.y, w: b.w, h: b.h };
  drag(e, (dx, dy) => {
    dx /= scale; dy /= scale;
    if (resize) { b.w = clamp(snap(o.w + dx), 40, DESIGN_W - b.x); b.h = clamp(snap(o.h + dy), 24, 400); }
    else { b.x = clamp(snap(o.x + dx), 0, DESIGN_W - b.w); b.y = Math.max(0, snap(o.y + dy)); }
    Object.assign(el.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px` });
  }, () => commit());
  render();
}

/* ---------- Modèles ---------- */
export async function saveTemplate() {
  const f = await sys('saveText', JSON.stringify({ format: 'ovalyse-boutons', buttons: S.project.buttons }, null, 1), 'Fenêtre de codage.ovaboutons', 'Fenêtre de codage', 'ovaboutons');
  if (f) toast('Fenêtre de codage enregistrée');
}
export async function loadTemplate() {
  const txt = await sys('openText', 'Fenêtre de codage', 'ovaboutons');
  if (!txt) return;
  let d;
  try { d = JSON.parse(txt); } catch { throw new Error('Ce fichier n’est pas une fenêtre de codage Ovalyse.'); }
  replaceButtons(normalizeButtons(d.buttons));
  toast('Fenêtre de codage chargée');
}
export async function resetTemplate() {
  if (await confirmBox('Revenir au modèle rugby ?', 'Vos boutons seront remplacés par ceux du modèle. Les actions déjà codées sont conservées.', 'Remplacer')) replaceButtons(rugbyTemplate());
}
function replaceButtons(list) {
  finishAll();
  S.project.buttons = list;
  S.button = null;
  for (const i of S.project.instances) i.btn = list.find((b) => b.type === 'code' && b.name === i.code)?.id || null;
  commit();
}

/* ---------- Rendu ---------- */
let scroll = 0;
on('render', () => {
  if (S.mode !== 'code') return;
  scroll = $('.cw')?.scrollTop ?? scroll;
  const tab = (id, label) => h('button.tab', { role: 'tab', 'aria-selected': String(S.tab === id), onclick: () => { S.tab = id; render(); } }, label);
  const head = h('div.tabs', { role: 'tablist' }, tab('buttons', 'Boutons'), tab('actions', `Actions (${S.project.instances.length})`), h('div.spacer'),
    S.tab === 'buttons' && S.editing ? [h('button', { onclick: () => addButton('code') }, '+ Bouton'), h('button', { onclick: () => addButton('label') }, '+ Label'), h('button', { onclick: () => addButton('title') }, '+ Titre')] : null,
    S.tab === 'buttons' ? h('button', { id: 'bEdit', class: S.editing ? 'primary' : '', onclick: () => { S.editing = !S.editing; S.button = null; render(); } }, S.editing ? 'Terminer' : 'Modifier les boutons') : null);
  side.replaceChildren(head, ...(S.tab === 'actions' ? actionsPanel() : codeWindow()));
  const cw = $('.cw');
  if (cw) { layout(); cw.scrollTop = scroll; }
});

function codeWindow() {
  const tgt = targetInst();
  const box = h('div.cw', { class: S.editing ? 'editing' : '' });
  const inner = h('div.cw-in');
  const height = S.project.buttons.reduce((m, b) => Math.max(m, b.y + b.h), 0) + (S.editing ? 80 : 12);
  inner.style.width = `${DESIGN_W}px`;
  inner.style.height = `${height}px`;
  for (const b of S.project.buttons) {
    const onL = b.type === 'label' && tgt?.labels.some((l) => l.n === b.name && l.g === b.group);
    const el = h('button.cb', {
      class: `${b.type}${S.running.has(b.id) ? ' running' : ''}${onL ? ' on' : ''}${S.editing && S.button === b.id ? ' sel' : ''}`,
      'data-id': b.id, tabindex: S.editing || b.type === 'title' ? -1 : 0,
      style: `left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;--c:${b.color};--fg:${fgFor(b.color)};background:${b.color};color:${fgFor(b.color)}`,
    }, h('span', b.name));
    if (b.type === 'code') el.append(h('small', { 'data-run': b.id }, b.mode === 'timed' ? `−${b.lead} s / +${b.lag} s` : S.running.has(b.id) ? 'en cours' : 'début / fin'));
    if (b.key) el.append(h('span.key', b.key));
    if (S.editing) {
      el.append(h('span.rs'));
      el.addEventListener('pointerdown', (e) => startEditDrag(e, b, el, scaleOf()));
    } else if (b.type !== 'title') {
      // Au moment de l'appui (et non au relâchement), pour un repère de temps précis.
      el.addEventListener('pointerdown', (e) => { if (!e.button) press(b); });
      el.addEventListener('click', (e) => { if (e.detail === 0) press(b); }); // clavier
    }
    inner.append(el);
  }
  box.append(inner);
  if (S.editing) {
    const b = S.project.buttons.find((x) => x.id === S.button);
    return [box, b ? editForm(b) : h('div.foot.dim', 'Glissez un bouton pour le déplacer, son coin pour le redimensionner. Cliquez dessus pour le régler.')];
  }
  return [box, h('div.foot', tgt
    ? [h('span.dot', { style: `background:${tgt.color}` }), h('span', { style: 'flex:1;min-width:0' }, h('b', tgt.code), ` à ${fmt(tgt.start, 0)}`, tgt.labels.length ? ` : ${tgt.labels.map((l) => l.n).join(', ')}` : h('span.dim', ' : les labels s’ajoutent ici'))]
    : h('span.dim', 'Lancez la vidéo puis cliquez sur un bouton pour coder une action.'))];
}
const scaleOf = () => { const c = $('.cw'); return c ? c.clientWidth / DESIGN_W : 1; };
function layout() {
  const c = $('.cw');
  if (!c) return;
  const inner = c.firstChild;
  const k = scaleOf();
  inner.style.transform = `scale(${k})`;
  inner.style.marginBottom = `${(k - 1) * inner.offsetHeight}px`;
}
new ResizeObserver(layout).observe(side);

on('tick', (t) => {
  if (S.mode !== 'code' || !S.running.size) return;
  for (const [id, r] of S.running) { const el = $(`[data-run="${id}"]`); if (el) el.textContent = fmt(Math.abs(t - r.start), 0); }
});
