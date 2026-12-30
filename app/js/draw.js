import { $, h, uid, clamp, r3, drag, toast } from './util.js';
import { S, on, commit, render, clip } from './state.js';
import { P, video, now, seek, pause, playing } from './player.js';
import { drawShape, bounds, hit, moveShape, fontPx } from './shapes.js';
import { E, stopEngine } from './engine.js';

const ink = $('#ink');
const ctx = ink.getContext('2d');
const TOOLS = [['select', 'Sélection'], ['arrow', 'Flèche'], ['arrowDash', 'Pointillés'], ['line', 'Ligne'], ['tbar', 'Blocage'], ['pen', 'Crayon'], ['ellipse', 'Cercle'], ['rect', 'Rectangle'], ['zone', 'Zone'], ['text', 'Texte']];
const COLORS = [['#ffd83d', 'Jaune'], ['#ff4d3d', 'Rouge'], ['#38a3ff', 'Bleu'], ['#53d769', 'Vert'], ['#ffffff', 'Blanc'], ['#111111', 'Noir']];
const D = { tool: 'select', color: COLORS[0][0], width: 5, draft: null };

export const nearTol = () => 0.5 / P.fps + 0.002;
export const annAt = (c, t) => c?.anns.find((a) => Math.abs(a.t - t) <= nearTol());
export const curAnn = () => clip()?.anns.find((a) => a.id === S.annId);
const shapeSel = () => curAnn()?.shapes.find((s) => s.id === S.shapeId);

/* ---------- Affichage ---------- */
function place() {
  const box = $('#screen');
  if (!P.ready) { ink.width = 0; return; }
  const k = Math.min(box.clientWidth / video.videoWidth, box.clientHeight / video.videoHeight);
  const w = video.videoWidth * k;
  const hh = video.videoHeight * k;
  Object.assign(ink.style, { left: `${(box.clientWidth - w) / 2}px`, top: `${(box.clientHeight - hh) / 2}px`, width: `${w}px`, height: `${hh}px` });
  ink.width = Math.round(w * devicePixelRatio);
  ink.height = Math.round(hh * devicePixelRatio);
  paint();
}
new ResizeObserver(place).observe($('#screen'));
on('video', place);

export function visibleAnns(t) {
  const c = clip();
  if (!c) return [];
  if (E.freeze) return c.anns.filter((a) => a.id === E.freeze);
  const live = c.anns.filter((a) => !a.freeze && t >= a.t - nearTol() && t <= a.t + a.dur);
  if (playing()) return live;
  const here = annAt(c, t);
  return here && !live.includes(here) ? [...live, here] : live;
}
export function paint() {
  const W = ink.width;
  const H = ink.height;
  ctx.clearRect(0, 0, W, H);
  if (S.mode !== 'playlist' || !W) return;
  for (const a of visibleAnns(now())) for (const s of a.shapes) drawShape(ctx, s, W, H);
  if (D.draft) drawShape(ctx, D.draft, W, H);
  const s = shapeSel();
  if (s && !playing() && !E.freeze && D.tool === 'select' && annAt(clip(), now())?.id === S.annId) {
    const b = bounds(ctx, s, W, H);
    const m = 6 * devicePixelRatio;
    ctx.save();
    ctx.strokeStyle = '#fff';
    ctx.setLineDash([m, m]);
    ctx.lineWidth = devicePixelRatio;
    ctx.strokeRect(b.x - m, b.y - m, b.x2 - b.x + 2 * m, b.y2 - b.y + 2 * m);
    ctx.setLineDash([]);
    ctx.fillStyle = '#fff';
    if (s.b) for (const p of [s.a, s.b]) { ctx.beginPath(); ctx.arc(p[0] * W, p[1] * H, m, 0, 7); ctx.fill(); }
    ctx.restore();
  }
}
on('tick', paint);
on('paint', paint);
video.addEventListener('pause', paint);

on('render', () => {
  const live = S.mode === 'playlist' && !!clip() && P.ready;
  ink.classList.toggle('live', live);
  ink.style.cursor = D.tool === 'select' ? 'default' : D.tool === 'text' ? 'text' : 'crosshair';
  if (S.mode === 'playlist') toolbar(live);
  paint();
});
function toolbar(live) {
  const apply = (k, v) => { D[k] = v; const s = shapeSel(); if (s && D.tool === 'select') { s[k] = v; commit(); } else render(); };
  $('#drawbar').replaceChildren(
    ...TOOLS.map(([id, label]) => h('button', { class: D.tool === id ? 'on' : '', disabled: !live, 'data-tool': id, 'aria-pressed': String(D.tool === id), onclick: () => setTool(id) }, label)),
    h('span.sep'),
    ...COLORS.map(([v, n]) => h('button.sw', { class: D.color === v ? 'on' : '', style: `background:${v}`, title: n, 'aria-label': n, disabled: !live, onclick: () => apply('color', v) })),
    h('span.sep'),
    h('select', { 'aria-label': 'Épaisseur', disabled: !live, onchange: (e) => apply('width', +e.target.value) }, [[3, 'Fin'], [5, 'Moyen'], [9, 'Épais']].map(([v, n]) => h('option', { value: v, selected: D.width === v }, n))));
}
export function setTool(id) { D.tool = id; if (id !== 'select') S.shapeId = null; render(); }

/* ---------- Création ---------- */
/** Annotation à l'instant courant ; créée au besoin. */
function ensureAnn() {
  const c = clip();
  let t = now();
  if (t < c.start || t > c.end) { t = clamp(t, c.start, c.end); seek(t); toast('Le dessin est placé dans les limites du clip.'); }
  let a = annAt(c, t);
  if (!a) { a = { id: uid(), t: r3(t), dur: 3, freeze: true, shapes: [] }; c.anns.push(a); c.anns.sort((x, y) => x.t - y.t); }
  S.annId = a.id;
  return a;
}
function addShape(s) {
  const a = ensureAnn();
  a.shapes.push(s);
  S.shapeId = s.id;
  commit();
}
const at = (e) => { const r = ink.getBoundingClientRect(); return [clamp((e.clientX - r.left) / r.width, 0, 1), clamp((e.clientY - r.top) / r.height, 0, 1)]; };

let lastDown = { t: 0, id: null };
ink.addEventListener('pointerdown', (e) => {
  if (e.button || !clip()) return;
  if ($('.textedit')) return; // la validation du texte en cours suffit
  if (playing() || E.freeze) { stopEngine(); pause(); if (D.tool === 'select') return; }
  const p = at(e);
  if (D.tool === 'select') return pick(e, p);
  if (D.tool === 'text') { e.preventDefault(); return editText(p, null); }
  const s = { id: uid(), type: D.tool, color: D.color, width: D.width };
  if (D.tool === 'pen') s.pts = [p]; else { s.a = p; s.b = p; }
  drag(e, (_x, _y, ev) => {
    const q = at(ev);
    if (s.pts) s.pts.push(q); else s.b = q;
    D.draft = s;
    paint();
  }, (moved) => { D.draft = null; if (moved) addShape(s); else paint(); });
});

function pick(e, p) {
  const W = ink.width;
  const H = ink.height;
  const tol = 9 * devicePixelRatio;
  const a = annAt(clip(), now()) || visibleAnns(now())[0];
  if (!a) return;
  const cur = a.shapes.find((s) => s.id === S.shapeId);
  const near = (q) => q && Math.hypot((q[0] - p[0]) * W, (q[1] - p[1]) * H) < tol * 1.3;
  if (cur?.b) {
    const end = near(cur.b) ? 'b' : near(cur.a) ? 'a' : null;
    if (end) { drag(e, (_x, _y, ev) => { cur[end] = at(ev); paint(); }, () => commit()); return; }
  }
  const s = [...a.shapes].reverse().find((x) => hit(ctx, x, p[0] * W, p[1] * H, W, H, tol));
  S.annId = a.id;
  S.shapeId = s?.id || null;
  render();
  paint();
  if (!s) return;
  if (s.type === 'text' && lastDown.id === s.id && e.timeStamp - lastDown.t < 400) { e.preventDefault(); return editText(s.a, s); }
  lastDown = { t: e.timeStamp, id: s.id };
  let q0 = p;
  drag(e, (_x, _y, ev) => { const q = at(ev); moveShape(s, q[0] - q0[0], q[1] - q0[1]); q0 = q; paint(); }, (moved) => { if (moved) commit(); });
}

function editText(p, s) {
  const r = ink.getBoundingClientRect();
  const o = $('#screen').getBoundingClientRect();
  const size = fontPx({ width: s?.width || D.width }, r.height);
  const inp = h('input.textedit', { type: 'text', value: s?.text || '', 'aria-label': 'Texte à afficher', style: `left:${r.left - o.left + p[0] * r.width}px;top:${r.top - o.top + p[1] * r.height}px;font-size:${size}px;color:${s?.color || D.color}` });
  $('#screen').append(inp);
  setTimeout(() => { inp.focus(); inp.select(); });
  let done = false;
  const end = (ok) => {
    if (done) return;
    done = true;
    const v = inp.value.trim();
    inp.remove();
    if (!ok) return;
    if (s) { if (v) s.text = v; else removeShape(s.id); commit(); } else if (v) addShape({ id: uid(), type: 'text', color: D.color, width: D.width, a: p, text: v });
  };
  inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') end(true); if (e.key === 'Escape') { e.preventDefault(); end(false); } });
  inp.addEventListener('blur', () => end(true));
}

function removeShape(id) {
  const c = clip();
  const a = c?.anns.find((x) => x.shapes.some((s) => s.id === id));
  if (!a) return false;
  a.shapes = a.shapes.filter((s) => s.id !== id);
  if (!a.shapes.length) { c.anns = c.anns.filter((x) => x !== a); S.annId = null; }
  S.shapeId = null;
  return true;
}
/** Supprime la forme sélectionnée. Renvoie false s'il n'y en a pas. */
export function removeSelectedShape() {
  if (!shapeSel() || !removeShape(S.shapeId)) return false;
  commit();
  return true;
}
export function removeAnn(id) {
  const c = clip();
  c.anns = c.anns.filter((a) => a.id !== id);
  if (S.annId === id) { S.annId = null; S.shapeId = null; }
  commit();
}
