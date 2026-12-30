// Tableau codes × labels : chaque chiffre ouvre les actions correspondantes.
import { $, h, fmt, secs, sys, toast } from './util.js';
import { S, on, render, byStart, labelText } from './state.js';
import { P, playRange, pause } from './player.js';
import { playlistMenu } from './actions.js';

const F = { part: '', label: '', pct: false };
let cell = null;  // { code, g, n } ; code ou label absent = total de la ligne ou de la colonne
let queue = null; // { ids, i } : lecture à la suite
let current = null;

const key = (l) => `${l.g}\u0000${l.n}`;
const has = (i, k) => i.labels.some((l) => key(l) === k);
const len = (list) => list.reduce((s, i) => s + i.end - i.start, 0);
const parts = () => S.project.video?.parts || [];

/* ---------- Calculs ---------- */
function data() {
  const all = S.project.instances;
  const part = parts()[+F.part];
  const inPart = F.part !== '' && part ? all.filter((i) => i.start >= part.start && i.start < part.start + part.dur) : all;
  const list = F.label ? inPart.filter((i) => has(i, F.label)) : inPart;

  // Lignes et colonnes suivent la fenêtre de codage ; ce qui n'y est plus vient à la fin.
  const rows = new Map();
  for (const b of S.project.buttons) if (b.type === 'code') rows.set(b.name, b.color);
  for (const i of all) if (!rows.has(i.code)) rows.set(i.code, i.color);
  const used = new Set(all.map((i) => i.code));
  const labels = new Map();
  for (const b of S.project.buttons) if (b.type === 'label') labels.set(key({ g: b.group, n: b.name }), { g: b.group, n: b.name });
  for (const i of all) for (const l of i.labels) if (!labels.has(key(l))) labels.set(key(l), l);
  const usedL = new Set(all.flatMap((i) => i.labels.map(key)));
  const groups = new Map();
  for (const [k, l] of labels) if (usedL.has(k)) { if (!groups.has(l.g)) groups.set(l.g, []); groups.get(l.g).push(l); }
  return { all, list, groups, codes: [...rows].filter(([c]) => used.has(c)).map(([code, color]) => ({ code, color })) };
}
/** Part de temps entre boutons d'un même groupe exclusif, par exemple la possession. */
function shares(list) {
  const groups = new Map();
  for (const b of S.project.buttons) if (b.type === 'code' && b.mode === 'toggle' && b.group) { if (!groups.has(b.group)) groups.set(b.group, []); groups.get(b.group).push(b); }
  return [...groups].filter(([, bs]) => bs.length > 1).map(([name, bs]) => {
    const items = bs.map((b) => ({ name: b.name, color: b.color, t: len(list.filter((i) => i.code === b.name)) }));
    return { name: name[0].toUpperCase() + name.slice(1), items, total: items.reduce((s, x) => s + x.t, 0) };
  }).filter((x) => x.total > 0);
}
const inCell = (list) => list.filter((i) => (!cell.code || i.code === cell.code) && (cell.n === undefined || has(i, key(cell)))).sort(byStart);
const percent = (n, d) => (d ? `${Math.round((n / d) * 100)} %` : '–');

/* ---------- Lecture ---------- */
export function stopQueue() { queue = null; current = null; }
function playAt(i) {
  const a = S.project.instances.find((x) => x.id === queue?.ids[i]);
  if (!a) { stopQueue(); mark(); return; }
  queue.i = i;
  current = a.id;
  playRange(a.start, a.end);
  mark();
}
on('rangeEnd', () => { if (S.mode === 'stats' && queue) playAt(queue.i + 1); });
function mark() {
  for (const el of document.querySelectorAll('.st-act')) {
    const is = el.dataset.act === current;
    el.classList.toggle('now', is);
    if (is) el.scrollIntoView({ block: 'nearest' });
  }
}

/* ---------- Rendu ---------- */
on('render', () => {
  if (S.mode !== 'stats') return;
  const wrap = $('.mx-wrap');
  const pos = wrap ? [wrap.scrollLeft, wrap.scrollTop] : [0, 0];
  if (F.part !== '' && !parts()[+F.part]) F.part = '';
  const d = data();
  if (F.label && ![...d.groups.values()].flat().some((l) => key(l) === F.label)) { F.label = ''; return render(); }
  const root = $('#bottom');
  if (!d.all.length) {
    root.replaceChildren(h('div.hint', 'Codez des actions et ajoutez-leur des labels : le tableau se remplit tout seul.'));
    $('#side').replaceChildren();
    return;
  }
  root.replaceChildren(filters(d), ...shares(d.list).map(shareBar), h('div.mx-wrap', table(d)));
  $('.mx-wrap').scrollTo(...pos);
  sidePanel(d);
});

function filters(d) {
  const set = (k) => (e) => { F[k] = e.target.value; stopQueue(); render(); };
  return h('div.st-bar',
    parts().length > 1 ? h('select', { id: 'stPart', 'aria-label': 'Période', onchange: set('part') }, h('option', { value: '' }, 'Tout le match'), parts().map((p, i) => h('option', { value: i, selected: F.part === String(i) }, p.name))) : null,
    h('select', { id: 'stLabel', 'aria-label': 'Filtrer par label', onchange: set('label') }, h('option', { value: '' }, 'Toutes les actions'),
      [...d.groups].map(([g, ls]) => h('optgroup', { label: g || 'Autres labels' }, ls.map((l) => h('option', { value: key(l), selected: F.label === key(l) }, `Seulement « ${l.n} »`))))),
    h('label.inline', h('input', { type: 'checkbox', id: 'stPct', checked: F.pct, onchange: (e) => { F.pct = e.target.checked; render(); } }), 'En pourcentage'),
    h('div.spacer'),
    h('button', { id: 'stCsv', onclick: () => exportCsv(d) }, 'Exporter pour Excel'));
}
function shareBar(s) {
  return h('div.share', h('h3', s.name),
    h('div.share-bar', s.items.filter((x) => x.t > 0).map((x) => h('i', { style: `flex:${x.t} 0 0;background:${x.color}`, title: `${x.name} : ${percent(x.t, s.total)}, ${fmt(x.t, 0)}` }))),
    h('div.share-key', s.items.map((x) => h('span', h('span.dot', { style: `background:${x.color}` }), x.name, h('b.num', percent(x.t, s.total)), h('span.dim.num', fmt(x.t, 0))))));
}

/** Valeur affichée : nombre, ou part dans le groupe de labels de la ligne. */
function values(list, g, labels) {
  const n = labels.map((l) => list.filter((i) => has(i, key(l))).length);
  const base = g ? n.reduce((a, b) => a + b, 0) : list.length;
  return n.map((x) => ({ n: x, text: F.pct ? (x ? percent(x, base) : '–') : String(x || '–') }));
}
function table(d) {
  const groups = [...d.groups];
  const pick = (c) => () => { cell = c; stopQueue(); pause(); S.selection = new Set(inCell(d.list).map((i) => i.id)); render(); };
  const isCur = (c) => cell && cell.code === c.code && cell.n === c.n && (c.n === undefined || cell.g === c.g);
  const max = Math.max(1, ...d.codes.flatMap(({ code }) => { const l = d.list.filter((i) => i.code === code); return groups.flatMap(([g, ls]) => values(l, g, ls).map((v) => v.n)); }));
  const td = (v, c, cls, title, heat) => h('td', { class: `${cls}${v.n && isCur(c) ? ' cur' : ''}`, style: heat && v.n ? `background:rgba(242,177,52,${(0.08 + 0.34 * (v.n / max)).toFixed(2)})` : '' },
    v.n ? h('button', { title, onclick: pick(c) }, v.text) : h('span.zero', v.text));
  const row = (name, color, list, code) => h('tr', { class: code ? '' : 'sum', 'data-row': name },
    h('th.first', { scope: 'row', class: code && isCur({ code }) ? 'cur' : '' }, h('button', { onclick: pick({ code }), disabled: !list.length }, color ? h('span.dot', { style: `background:${color}` }) : null, name)),
    td({ n: list.length, text: String(list.length || '–') }, { code }, 'g', `${name} : ${list.length}`),
    h('td.dim', { style: 'padding:0 8px' }, list.length ? fmt(len(list), 0) : '–'),
    groups.map(([g, ls]) => values(list, g, ls).map((v, i) => td(v, { code, g, n: ls[i].n }, i ? '' : 'g', `${name}, ${ls[i].n} : ${v.n}`, !!code))));
  return h('table.mx',
    h('thead',
      h('tr', h('th.first'), h('th.g', { colspan: 2 }), groups.map(([g, ls]) => h('th.g', { colspan: ls.length, scope: 'colgroup' }, g || 'Autres labels'))),
      h('tr', h('th.first', 'Action'), h('th.g', 'Nombre'), h('th', 'Durée'), groups.map(([g, ls]) => ls.map((l, i) => h('th', { scope: 'col', class: i ? '' : 'g' }, l.n))))),
    h('tbody', d.codes.map(({ code, color }) => row(code, color, d.list.filter((i) => i.code === code), code)), row('Total', null, d.list, undefined)));
}

function sidePanel(d) {
  const side = $('#side');
  if (!cell) return side.replaceChildren(h('div.hint', 'Cliquez sur un chiffre du tableau pour voir les actions correspondantes.'));
  const list = inCell(d.list);
  S.selection = new Set(list.map((i) => i.id));
  const title = [cell.code || 'Toutes les actions', cell.n].filter(Boolean).join(', ');
  side.replaceChildren(
    h('div.st-bar', h('b', { id: 'stTitle' }, `${title} (${list.length})`), h('div.spacer'),
      h('button', { id: 'stPlay', disabled: !list.length || !P.ready, onclick: () => { queue = { ids: list.map((i) => i.id), i: 0 }; playAt(0); } }, 'Lire à la suite'),
      h('button.primary', { id: 'stAdd', disabled: !list.length, onclick: (e) => playlistMenu(e.currentTarget) }, 'Ajouter à une playlist')),
    list.length ? h('div.scroll', list.map((i) => h('div.act.st-act', { 'data-act': i.id, class: i.id === current ? 'now' : '', title: 'Lire cette action', onclick: () => { queue = null; current = i.id; playRange(i.start, i.end); mark(); } },
      h('span.dot', { style: `background:${i.color}` }),
      h('span.t', h('b', i.code), labelText(i) ? h('span.dim', `  ${labelText(i)}`) : null, i.note ? h('span.dim', `  « ${i.note} »`) : null),
      h('span.num', fmt(i.start, 0)), h('span.num.dim', secs(i.end - i.start))))) : h('div.hint', 'Aucune action avec ces filtres.'));
}

async function exportCsv(d) {
  const q = (v) => { let s = String(v); if (/^[=+\-@]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
  const labels = [...d.groups].flatMap(([g, ls]) => ls.map((l) => ({ g, n: l.n })));
  const line = (name, list) => [q(name), list.length, len(list).toFixed(1).replace('.', ','), ...labels.map((l) => list.filter((i) => has(i, key(l))).length)].join(';');
  const rows = [['Action', 'Nombre', 'Durée (s)', ...labels.map((l) => (l.g ? `${l.g} : ${l.n}` : l.n))].map(q).join(';'),
    ...d.codes.map(({ code }) => line(code, d.list.filter((i) => i.code === code))), line('Total', d.list)];
  const f = await sys('saveText', `\ufeff${rows.join('\r\n')}`, 'Statistiques.csv', 'Tableau CSV', 'csv').catch((e) => { toast(e.message); return null; });
  if (f) toast('Statistiques exportées', { label: 'Afficher le fichier', fn: () => sys('reveal', f) });
}
on('project', () => { cell = null; F.part = ''; F.label = ''; stopQueue(); });
