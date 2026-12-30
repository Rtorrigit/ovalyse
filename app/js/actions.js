import { $, h, uid, fmt, secs, menu, askText, toast, sys, parseTime, r3 } from './util.js';
import { S, commit, render, emit, inst, selected, byStart, labelText } from './state.js';
import { P, now, seek, playRange } from './player.js';
import { toggleLabel } from './codewindow.js';

/* ---------- Opérations sur la sélection ---------- */
export function select(ids, add = false) {
  if (!add) S.selection.clear();
  for (const id of ids) S.selection.add(id);
  if (ids.length === 1) S.target = ids[0];
  render();
}
export function removeSelected() {
  const n = S.selection.size;
  if (!n) return;
  S.project.instances = S.project.instances.filter((i) => !S.selection.has(i.id));
  if (S.selection.has(S.target)) S.target = null;
  S.selection.clear();
  commit();
  toast(n > 1 ? `${n} actions supprimées` : 'Action supprimée', { label: 'Annuler', fn: () => emit('undo') });
}
export function duplicateSelected() {
  const copies = selected().map((i) => ({ ...structuredClone(i), id: uid() }));
  if (!copies.length) return;
  S.project.instances.push(...copies);
  S.selection = new Set(copies.map((c) => c.id));
  commit();
  toast(copies.length > 1 ? `${copies.length} actions dupliquées` : 'Action dupliquée');
}
/** Place le début ou la fin des actions sélectionnées à la position de lecture. */
export function setEdge(edge) {
  const list = selected();
  if (list.length !== 1) return;
  const i = list[0];
  const t = r3(now());
  if (edge === 'start' ? t > i.end - 0.2 : t < i.start + 0.2) return toast(edge === 'start' ? 'Le début doit être avant la fin.' : 'La fin doit être après le début.');
  i[edge] = t;
  commit();
}

const toClip = (i) => ({ id: uid(), src: i.id, title: labelText(i) ? `${i.code} – ${labelText(i)}` : i.code, color: i.color, start: i.start, end: i.end, note: i.note, enabled: true, anns: [] });
function addTo(pl, list) {
  const clips = list.map(toClip);
  pl.clips.push(...clips);
  S.playlistId = pl.id;
  S.clipId = clips[0].id;
  S.annId = null;
  commit();
  toast(`${clips.length} clip${clips.length > 1 ? 's' : ''} dans « ${pl.name} »`, { label: 'Ouvrir la playlist', fn: () => emit('mode', 'playlist') });
}
export function playlistMenu(anchor) {
  const list = selected();
  if (!list.length) return;
  menu(anchor, [
    ...S.project.playlists.map((p) => ({ label: `${p.name} (${p.clips.length})`, fn: () => addTo(p, list) })),
    { label: 'Nouvelle playlist…', fn: async () => {
      const name = await askText('Nouvelle playlist', `Playlist ${S.project.playlists.length + 1}`, 'Créer');
      if (!name) return;
      const p = { id: uid(), name, clips: [] };
      S.project.playlists.push(p);
      addTo(p, list);
    } },
  ]);
}

/* ---------- Liste des actions ---------- */
const F = { text: '', code: '', label: '' };
let scroll = 0;
const matches = (i) => (!F.code || i.code === F.code) && (!F.label || i.labels.some((l) => l.n === F.label))
  && (!F.text || `${i.code} ${labelText(i)} ${i.note}`.toLowerCase().includes(F.text.toLowerCase()));

export function actionsPanel() {
  scroll = $('#actList')?.scrollTop ?? scroll;
  const all = S.project.instances;
  if (!all.length) return [h('div.hint', 'Les actions codées apparaîtront ici. Vous pourrez les filtrer, les cocher et les envoyer vers une playlist.')];
  const codes = [...new Set(all.map((i) => i.code))].sort((a, b) => a.localeCompare(b, 'fr'));
  const labels = [...new Set(all.flatMap((i) => i.labels.map((l) => l.n)))].sort((a, b) => a.localeCompare(b, 'fr'));
  if (!codes.includes(F.code)) F.code = '';
  if (!labels.includes(F.label)) F.label = '';
  const list = all.filter(matches).sort(byStart);
  const allSel = list.length > 0 && list.every((i) => S.selection.has(i.id));
  const pick = (k, any, opts) => h('select', { 'aria-label': any, id: `f_${k}`, onchange: (e) => { F[k] = e.target.value; render(); } },
    h('option', { value: '' }, any), opts.map((o) => h('option', { value: o, selected: F[k] === o }, o)));
  const search = h('input', { type: 'search', placeholder: 'Rechercher', value: F.text, oninput: (e) => {
    F.text = e.target.value;
    const p = e.target.selectionStart;
    render();
    const n = $('.filters input'); n.focus(); n.setSelectionRange(p, p);
  } });
  const rows = h('div.scroll', { id: 'actList' }, list.map((i) => h('div.act', {
    class: S.selection.has(i.id) ? 'sel' : '', 'data-act': i.id,
    onclick: (e) => {
      if (e.target.type === 'checkbox') return;
      if (e.detail === 2) return playRange(i.start, i.end);
      if (e.ctrlKey || e.metaKey) { toggleSel(i.id); return; }
      seek(i.start);
      select([i.id]);
    },
  }, h('input', { type: 'checkbox', 'aria-label': `Sélectionner ${i.code}`, checked: S.selection.has(i.id), onchange: () => toggleSel(i.id) }),
  h('span.dot', { style: `background:${i.color}` }),
  h('span.t', h('b', i.code), labelText(i) ? h('span.dim', `  ${labelText(i)}`) : null, i.note ? h('span.dim', `  « ${i.note} »`) : null),
  h('span.num', fmt(i.start, 0)), h('span.num.dim', secs(i.end - i.start)))));
  setTimeout(() => { rows.scrollTop = scroll; });
  const one = S.selection.size === 1 ? inst([...S.selection][0]) : null;
  return [
    h('div.filters', search, pick('code', 'Tous les codes', codes), pick('label', 'Tous les labels', labels)),
    h('div.row', { style: 'padding:0 10px 6px' },
      h('label.inline', h('input', { type: 'checkbox', id: 'selAll', checked: allSel, onchange: () => {
        for (const i of list) if (allSel) S.selection.delete(i.id); else S.selection.add(i.id);
        render();
      } }), `Tout sélectionner (${list.length})`), h('div.spacer'),
      h('button.primary', { disabled: !S.selection.size, id: 'actAdd', onclick: (e) => playlistMenu(e.currentTarget) }, 'Ajouter à une playlist')),
    rows,
    one ? detail(one) : null,
  ].filter(Boolean);
}
function toggleSel(id) {
  if (S.selection.has(id)) S.selection.delete(id); else { S.selection.add(id); S.target = id; }
  render();
}

export function timeField(value, apply, id) {
  return h('input', { type: 'text', id, value: fmt(value), style: 'width:86px', class: 'num', onchange: (e) => {
    const t = parseTime(e.target.value);
    if (t === null || apply(r3(Math.min(t, P.dur || t))) === false) { toast('Temps non valide. Exemple : 12:34,5'); e.target.value = fmt(value); return; }
    commit();
  } });
}
function detail(i) {
  const groups = new Map();
  for (const b of S.project.buttons) if (b.type === 'label') { if (!groups.has(b.group)) groups.set(b.group, []); groups.get(b.group).push(b); }
  return h('div.detail',
    h('div.row', h('b', i.code), h('div.spacer'),
      h('label.inline', 'Début', timeField(i.start, (t) => (t < i.end - 0.1 ? (i.start = t, true) : false))),
      h('label.inline', 'Fin', timeField(i.end, (t) => (t > i.start + 0.1 ? (i.end = t, true) : false)))),
    [...groups.values()].map((bs) => h('div.chips', bs.map((b) => h('button', { class: i.labels.some((l) => l.n === b.name && l.g === b.group) ? 'on' : '', onclick: () => { toggleLabel(i, b); commit(); } }, b.name)))),
    h('textarea', { rows: 2, placeholder: 'Note', 'aria-label': 'Note', onchange: (e) => { i.note = e.target.value.trim(); commit(); } }, i.note));
}

export async function exportCsv() {
  if (!S.project.instances.length) return toast('Aucune action à exporter.');
  const groups = [...new Set(S.project.instances.flatMap((i) => i.labels.map((l) => l.g)))].sort();
  // Une cellule commençant par = + - @ serait lue comme une formule par Excel.
  const q = (v) => { let s = String(v); if (/^[=+\-@]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
  const n = (x) => x.toFixed(2).replace('.', ',');
  const lines = [['N°', 'Code', 'Début', 'Fin', 'Début (s)', 'Fin (s)', 'Durée (s)', ...groups.map((g) => g || 'Autres labels'), 'Note'].map(q).join(';')];
  [...S.project.instances].sort(byStart).forEach((i, k) => lines.push([k + 1, q(i.code), fmt(i.start), fmt(i.end), n(i.start), n(i.end), n(i.end - i.start),
    ...groups.map((g) => q(i.labels.filter((l) => l.g === g).map((l) => l.n).join(', '))), q(i.note)].join(';')));
  const f = await sys('saveText', `\ufeff${lines.join('\r\n')}`, 'Actions.csv', 'Tableau CSV', 'csv');
  if (f) toast('Actions exportées', { label: 'Afficher le fichier', fn: () => sys('reveal', f) });
}
