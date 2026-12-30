import { $, $$, h, uid, clamp, r3, fmt, secs, menu, askText, confirmBox, toast, drag } from './util.js';
import { S, on, emit, commit, render, clip, playlist } from './state.js';
import { P, now, seek, pause } from './player.js';
import { timeField } from './actions.js';
import { E, stopEngine, playClip, playAll, enabledClips } from './engine.js';
import { removeAnn } from './draw.js';
import { exportDialog } from './exporter.js';

export const clipLen = (c) => c.end - c.start + c.anns.filter((a) => a.freeze && a.t >= c.start - 0.02 && a.t <= c.end + 0.02).reduce((s, a) => s + a.dur, 0);

export function openClip(id) {
  stopEngine();
  pause();
  S.clipId = id;
  S.annId = null;
  S.shapeId = null;
  win = null;
  const c = clip();
  if (c) seek(c.start);
  render();
}

/* ---------- Opérations ---------- */
async function newPlaylist() {
  const name = await askText('Nouvelle playlist', `Playlist ${S.project.playlists.length + 1}`, 'Créer');
  if (!name) return;
  const p = { id: uid(), name, clips: [] };
  S.project.playlists.push(p);
  S.playlistId = p.id;
  S.clipId = null;
  commit();
}
const copyClip = (c) => ({ ...structuredClone(c), id: uid(), anns: c.anns.map((a) => ({ ...structuredClone(a), id: uid(), shapes: a.shapes.map((s) => ({ ...structuredClone(s), id: uid() })) })) });
export function duplicateClip(id = S.clipId) {
  const l = playlist()?.clips;
  const i = l?.findIndex((c) => c.id === id) ?? -1;
  if (i < 0) return;
  const c = copyClip(l[i]);
  l.splice(i + 1, 0, c);
  commit();
  openClip(c.id);
}
export function removeClip(id = S.clipId) {
  const p = playlist();
  const i = p?.clips.findIndex((c) => c.id === id) ?? -1;
  if (i < 0) return;
  p.clips.splice(i, 1);
  commit();
  if (id === S.clipId) openClip((p.clips[i] || p.clips[i - 1])?.id || null);
  toast('Clip retiré de la playlist', { label: 'Annuler', fn: () => emit('undo') });
}
/** Coupe le clip en deux à la position de lecture ; chaque dessin reste dans sa moitié. */
function splitClip() {
  const c = clip();
  const t = r3(now());
  if (t < c.start + 0.2 || t > c.end - 0.2) return toast('Placez la lecture à l’intérieur du clip pour le couper.');
  const b = copyClip(c);
  b.start = t;
  b.anns = b.anns.filter((a) => a.t >= t);
  c.end = t;
  c.anns = c.anns.filter((a) => a.t < t);
  const l = playlist().clips;
  l.splice(l.indexOf(c) + 1, 0, b);
  win = null;
  commit();
  toast('Clip coupé en deux');
}
export function moveClip(id, to) {
  const l = playlist().clips;
  const from = l.findIndex((c) => c.id === id);
  if (from < 0 || to < 0 || to >= l.length || to === from) return;
  l.splice(to, 0, ...l.splice(from, 1));
  commit();
}
export function nudgeClip(d) { const l = playlist()?.clips || []; moveClip(S.clipId, l.findIndex((c) => c.id === S.clipId) + d); }
export function setClipEdge(edge, t) {
  const c = clip();
  if (!c) return;
  c[edge] = r3(edge === 'start' ? clamp(t, 0, c.end - 0.2) : clamp(t, c.start + 0.2, P.dur || t));
  seek(c[edge]);
  win = null;
  commit();
}

/* ---------- Colonne des playlists ---------- */
let scroll = 0;
on('render', () => {
  if (S.mode !== 'playlist') return;
  scroll = $('#clips')?.scrollTop ?? scroll;
  const p = playlist();
  const all = S.project.playlists;
  const root = $('#lists');
  if (!p) {
    root.replaceChildren(h('div.hint', h('p', 'Aucune playlist. Créez-en une ici, ou sélectionnez des actions dans l’onglet Codage puis « Ajouter à une playlist ».'), h('button.primary', { onclick: newPlaylist }, 'Nouvelle playlist')));
  } else {
    const on1 = enabledClips();
    const every = p.clips.length > 0 && on1.length === p.clips.length;
    root.replaceChildren(
      h('div.pl-pick',
        h('div.row',
          h('select', { 'aria-label': 'Playlist', id: 'plSel', onchange: (e) => { S.playlistId = e.target.value; openClip(playlist().clips[0]?.id || null); } }, all.map((x) => h('option', { value: x.id, selected: x.id === p.id }, x.name))),
          h('button', { title: 'Nouvelle playlist', onclick: newPlaylist }, 'Nouvelle'),
          h('button', { 'aria-label': 'Autres actions sur la playlist', onclick: (e) => menu(e.currentTarget, [
            { label: 'Renommer…', fn: async () => { const n = await askText('Renommer la playlist', p.name); if (n) { p.name = n; commit(); } } },
            { label: 'Dupliquer', fn: () => { const c = { id: uid(), name: `${p.name} (copie)`, clips: p.clips.map(copyClip) }; all.push(c); S.playlistId = c.id; commit(); openClip(c.clips[0]?.id || null); } },
            { label: 'Supprimer…', danger: true, fn: async () => { if (await confirmBox('Supprimer la playlist ?', `« ${p.name} » et ses ${p.clips.length} clips seront retirés. Les actions codées sont conservées.`, 'Supprimer')) { S.project.playlists = all.filter((x) => x !== p); S.playlistId = S.project.playlists[0]?.id || null; commit(); openClip(playlist()?.clips[0]?.id || null); } } },
          ]) }, '⋯')),
        h('div.row',
          h('label.inline', h('input', { type: 'checkbox', id: 'clipAll', checked: every, onchange: () => { for (const c of p.clips) c.enabled = !every; commit(); } }), `${on1.length} sur ${p.clips.length} cochés`),
          h('div.spacer'), h('span.dim.num', `Durée ${fmt(on1.reduce((s, c) => s + clipLen(c), 0), 0)}`))),
      p.clips.length ? h('div.scroll', { id: 'clips' }, p.clips.map((c, i) => clipRow(c, i))) : h('div.hint', 'Playlist vide. Dans l’onglet Codage, sélectionnez des actions puis « Ajouter à une playlist ».'),
      h('div.pl-foot',
        h('button', { id: 'plPlay', disabled: !on1.length || !P.ready, onclick: () => playAll() }, 'Lire la playlist'),
        h('button.primary', { id: 'plExport', disabled: !on1.length || !P.ready, onclick: exportDialog }, 'Exporter en vidéo')));
    const l = $('#clips');
    if (l) l.scrollTop = scroll;
    const cur = $('.clip.cur');
    if (cur && E.active) cur.scrollIntoView({ block: 'nearest' });
  }
  inspector();
  trimBar();
});

function clipRow(c, i) {
  const el = h('div.clip', { class: `${c.id === S.clipId ? 'cur' : ''}${c.enabled ? '' : ' off'}`, 'data-clip': c.id, onclick: (e) => {
    if (e.target.closest('button,input,.grip')) return;
    if (e.detail === 2) return playClip(c.id);
    openClip(c.id);
  } },
  h('span.grip', { title: 'Glisser pour changer l’ordre', onpointerdown: (e) => dragClip(e, c, el) }, '⋮⋮'),
  h('input', { type: 'checkbox', checked: c.enabled, 'aria-label': `Inclure ${c.title}`, onchange: () => { c.enabled = !c.enabled; commit(); } }),
  h('div', { style: 'min-width:0' }, h('div.t', h('span.dot', { style: `background:${c.color};margin-right:6px` }), `${i + 1}. ${c.title}`),
    h('div.m', `${fmt(c.start, 0)}, ${secs(clipLen(c))}${c.anns.length ? `, ${c.anns.length} dessin${c.anns.length > 1 ? 's' : ''}` : ''}`)),
  h('div.ops', h('button', { title: 'Dupliquer le clip', onclick: () => duplicateClip(c.id) }, 'Copier'), h('button.danger', { title: 'Retirer de la playlist', onclick: () => removeClip(c.id) }, 'Retirer')));
  return el;
}
function dragClip(e, c, el) {
  e.preventDefault();
  let to = null;
  drag(e, (_dx, _dy, ev) => {
    el.classList.add('dragging');
    const box = $('#clips');
    const r = box.getBoundingClientRect();
    if (ev.clientY < r.top + 30) box.scrollTop -= 12; else if (ev.clientY > r.bottom - 30) box.scrollTop += 12;
    const items = $$('.clip', box);
    items.forEach((n) => n.classList.remove('drop-before', 'drop-after'));
    to = items.findIndex((n) => { const b = n.getBoundingClientRect(); return ev.clientY < b.top + b.height / 2; });
    if (to < 0) { to = items.length; items.at(-1).classList.add('drop-after'); } else items[to].classList.add('drop-before');
  }, (moved) => {
    if (!moved || to === null) return;
    const from = playlist().clips.findIndex((x) => x.id === c.id);
    moveClip(c.id, to > from ? to - 1 : to);
    render();
  });
}

/* ---------- Réglages du clip ---------- */
function inspector() {
  const c = clip();
  const side = $('#side');
  if (!c) return side.replaceChildren(h('div.hint', 'Choisissez un clip pour l’ajuster et dessiner dessus.'));
  side.replaceChildren(h('div.insp',
    h('label.f', 'Titre du clip', h('input', { type: 'text', id: 'clipTitle', value: c.title, onchange: (e) => { c.title = e.target.value.trim() || c.title; commit(); } })),
    h('label.f', 'Note', h('textarea', { rows: 3, onchange: (e) => { c.note = e.target.value.trim(); commit(); } }, c.note)),
    h('div.row',
      h('label.f', 'Début', timeField(c.start, (t) => (t < c.end - 0.1 ? (c.start = t, win = null, true) : false), 'clipStart')),
      h('label.f', 'Fin', timeField(c.end, (t) => (t > c.start + 0.1 ? (c.end = t, win = null, true) : false), 'clipEnd'))),
    h('div.row.wrap', h('button', { id: 'clipDup', onclick: () => duplicateClip() }, 'Dupliquer'), h('button', { id: 'clipSplit', onclick: splitClip }, 'Couper ici')),
    h('h3', 'Dessins'),
    c.anns.length ? c.anns.map((a) => {
      const out = a.t < c.start - 0.02 || a.t > c.end + 0.02;
      return h('div.ann', { class: a.id === S.annId ? 'cur' : '', 'data-ann': a.id, onclick: (e) => { if (e.target.closest('button,input,select')) return; stopEngine(); pause(); S.annId = a.id; S.shapeId = null; seek(a.t); render(); } },
        h('span.num', { style: 'flex:1' }, out ? 'Hors du clip' : `à ${fmt(a.t - c.start)}`),
        h('input', { type: 'number', min: 0.5, max: 60, step: 0.5, value: a.dur, style: 'width:58px', 'aria-label': 'Durée en secondes', title: 'Durée en secondes', onchange: (e) => { a.dur = clamp(+e.target.value || 3, 0.5, 60); commit(); } }),
        h('select', { 'aria-label': 'Affichage', style: 'width:84px', onchange: (e) => { a.freeze = e.target.value === '1'; commit(); } }, h('option', { value: '1', selected: a.freeze }, 'Pause'), h('option', { value: '0', selected: !a.freeze }, 'En lecture')),
        h('button.danger', { 'aria-label': 'Supprimer ce dessin', title: 'Supprimer ce dessin', onclick: () => removeAnn(a.id) }, '×'));
    }) : h('div.dim', 'Mettez en pause au bon moment, choisissez un outil au-dessus de la vidéo et dessinez. La lecture s’arrêtera 3 s sur le dessin.')));
}

/* ---------- Barre d'ajustement ---------- */
let win = null; // fenêtre de temps affichée autour du clip
on('project', () => { win = null; });
on('travel', () => { win = null; });
function trimBar() {
  const c = clip();
  const root = $('#bottom');
  if (!c || !P.ready) return root.replaceChildren(h('div.hint', c ? 'Vidéo non chargée.' : 'Aucun clip sélectionné.'));
  if (!win || win.id !== c.id) { const pad = Math.max(8, (c.end - c.start) * 0.6); win = { id: c.id, a: Math.max(0, c.start - pad), b: Math.min(P.dur, c.end + pad) }; }
  const at = (t) => `${((t - win.a) / (win.b - win.a)) * 100}%`;
  const reg = h('div.trim-reg');
  const hs = h('div.trim-h.s', { title: 'Début du clip', id: 'trimS' });
  const he = h('div.trim-h.e', { title: 'Fin du clip', id: 'trimE' });
  const len = h('b.num');
  const lay = () => { reg.style.left = at(c.start); reg.style.width = `${((c.end - c.start) / (win.b - win.a)) * 100}%`; hs.style.left = at(c.start); he.style.left = at(c.end); len.textContent = secs(c.end - c.start); };
  const bar = h('div.trim-bar', { id: 'trim' }, reg, c.anns.filter((a) => a.t >= win.a && a.t <= win.b).map((a) => h('div.trim-m', { style: `left:${at(a.t)}`, title: 'Dessin' })), hs, he, h('div.trim-ph'));
  const timeAt = (x) => { const r = bar.getBoundingClientRect(); return clamp(win.a + ((x - r.left) / r.width) * (win.b - win.a), win.a, win.b); };
  bar.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    stopEngine();
    pause();
    const edge = e.target === hs ? 'start' : e.target === he ? 'end' : null;
    if (!edge) { seek(timeAt(e.clientX)); drag(e, (_x, _y, ev) => seek(timeAt(ev.clientX))); return; }
    const from = c[edge];
    const k = (win.b - win.a) / bar.clientWidth;
    drag(e, (dx) => {
      c[edge] = r3(edge === 'start' ? clamp(from + dx * k, win.a, c.end - 0.2) : clamp(from + dx * k, c.start + 0.2, win.b));
      lay();
      seek(c[edge]);
    }, (moved) => { if (moved) { win = null; commit(); } });
  });
  const b = (label, fn, title) => h('button', { onclick: fn, title }, label);
  root.replaceChildren(h('div.trim',
    h('div.row', h('span.dim', 'Début'), b('−1 s', () => setClipEdge('start', c.start - 1), 'Rallonger au début'), b('+1 s', () => setClipEdge('start', c.start + 1), 'Raccourcir au début'), b('Ici', () => setClipEdge('start', now()), 'Début à la position de lecture (I)'),
      h('div.spacer'), len, h('div.spacer'),
      h('span.dim', 'Fin'), b('−1 s', () => setClipEdge('end', c.end - 1), 'Raccourcir à la fin'), b('+1 s', () => setClipEdge('end', c.end + 1), 'Rallonger à la fin'), b('Ici', () => setClipEdge('end', now()), 'Fin à la position de lecture (O)')),
    bar));
  lay();
  head(now());
}
function head(t) {
  const el = $('.trim-ph');
  if (!el || !win) return;
  const x = (t - win.a) / (win.b - win.a);
  el.hidden = x < 0 || x > 1;
  el.style.left = `${x * 100}%`;
}
on('tick', (t) => { if (S.mode === 'playlist') head(t); });
