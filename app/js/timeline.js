import { $, $$, h, clamp, r3, fgFor, fmt, drag } from './util.js';
import { S, on, commit, render, inst, labelText, byStart } from './state.js';
import { P, now, seek, playing, playRange } from './player.js';
import { select, removeSelected, duplicateSelected, setEdge, playlistMenu } from './actions.js';

const HEAD = 170;
const MAX_PPS = 60;
const bottom = $('#bottom');
let pps = 0; // pixels par seconde ; 0 = toute la vidéo visible
let box;
let inner;
let ph;
let keep = { x: 0, y: 0 };

const viewW = () => Math.max(100, (box?.clientWidth || 800) - HEAD);
const fitPps = () => viewW() / (P.dur || 1);
const curPps = () => Math.max(pps, fitPps());
const trackW = () => curPps() * (P.dur || 1);
const pct = (t) => `${(t / (P.dur || 1)) * 100}%`;

/* ---------- Rendu ---------- */
on('render', () => {
  if (S.mode !== 'code') { box = null; return; }
  if (box) keep = { x: box.scrollLeft, y: box.scrollTop };
  const n = S.selection.size;
  const bar = h('div.tl-bar',
    n ? [
      h('b', n > 1 ? `${n} actions sélectionnées` : inst([...S.selection][0])?.code || ''),
      h('button.primary', { id: 'tlAdd', onclick: (e) => playlistMenu(e.currentTarget) }, 'Ajouter à une playlist'),
      h('button', { id: 'tlDup', onclick: duplicateSelected }, 'Dupliquer'),
      n === 1 ? [h('button', { title: 'Raccourci : I', onclick: () => setEdge('start') }, 'Début ici'), h('button', { title: 'Raccourci : O', onclick: () => setEdge('end') }, 'Fin ici')] : null,
      h('button.danger', { title: 'Suppr', onclick: removeSelected }, 'Supprimer'),
    ] : h('span.dim', S.project.instances.length ? 'Cliquez sur une action pour la sélectionner, ou tracez un cadre pour en prendre plusieurs. Tirez ses bords pour l’ajuster.' : 'Timeline'),
    h('div.spacer'),
    h('label.inline', 'Zoom', h('input', { type: 'range', id: 'zoom', min: 0, max: 100, value: zoomValue(), oninput: (e) => { setZoom(sliderPps(+e.target.value)); } })),
    h('button', { onclick: () => { setZoom(0); $('#zoom').value = 0; } }, 'Tout voir'));

  ph = h('div.tl-ph');
  inner = h('div.tl-in', h('div.tl-ruler', h('div.tl-head'), h('div.tl-track', { id: 'ruler' })), ph);
  for (const row of rows()) inner.append(rowEl(row));
  for (const p of (S.project.video?.parts || []).slice(1)) inner.append(h('div.tl-part', { style: `left:calc(${HEAD}px + (100% - ${HEAD}px) * ${p.start / (P.dur || 1)})` }));
  if (!S.project.instances.length && !S.running.size) inner.append(h('div.hint', P.ready ? 'Aucune action pour l’instant. Chaque bouton cliqué crée une action ici.' : 'Importez une vidéo pour commencer.'));
  box = h('div.tl', { id: 'tl', onscroll: ruler }, inner);
  inner.addEventListener('pointerdown', down);
  box.addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    setZoom(curPps() * (e.deltaY < 0 ? 1.25 : 0.8), e.clientX);
    $('#zoom').value = zoomValue();
  }, { passive: false });
  bottom.replaceChildren(bar, box);
  size();
  box.scrollLeft = keep.x;
  box.scrollTop = keep.y;
  place(now());
});

function rows() {
  const map = new Map();
  for (const b of S.project.buttons) if (b.type === 'code' && !map.has(b.name)) map.set(b.name, { code: b.name, color: b.color, list: [] });
  const add = (i) => { if (!map.has(i.code)) map.set(i.code, { code: i.code, color: i.color, list: [] }); map.get(i.code).list.push(i); };
  S.project.instances.forEach(add);
  for (const r of S.running.values()) add(r);
  return [...map.values()].filter((r) => r.list.length);
}
function rowEl(r) {
  const run = new Set([...S.running.values()].map((x) => x.id));
  const done = r.list.filter((i) => !run.has(i.id));
  return h('div.tl-row', { 'data-code': r.code },
    h('div.tl-head', { title: 'Sélectionner toutes ces actions' }, h('span.dot', { style: `background:${r.color}` }), h('span.n', r.code), h('span.dim.num', String(done.length))),
    h('div.tl-track', r.list.sort(byStart).map((i) => {
      const live = run.has(i.id);
      return h('div.inst', {
        class: `${S.selection.has(i.id) ? 'sel' : ''}${live ? ' running' : ''}`, 'data-id': i.id,
        title: `${i.code}, ${fmt(i.start)} à ${fmt(i.end)}${labelText(i) ? `\n${labelText(i)}` : ''}${i.note ? `\n${i.note}` : ''}`,
        style: `left:${pct(i.start)};width:${pct((live ? Math.max(now(), i.start) : i.end) - i.start)};background:${i.color};color:${fgFor(i.color)}`,
      }, labelText(i), live ? null : [h('i.l'), h('i.r')]);
    })));
}

/* ---------- Zoom et règle ---------- */
const sliderPps = (v) => (v <= 0 ? 0 : fitPps() * (Math.max(MAX_PPS, fitPps() * 2) / fitPps()) ** (v / 100));
const zoomValue = () => (pps <= fitPps() ? 0 : clamp(Math.log(pps / fitPps()) / Math.log(Math.max(MAX_PPS, fitPps() * 2) / fitPps()), 0, 1) * 100);
function setZoom(v, clientX) {
  const r = box.getBoundingClientRect();
  const ax = clientX ? clientX - r.left - HEAD : viewW() / 2;
  const t = clientX ? (box.scrollLeft + ax) / curPps() : now();
  pps = v <= fitPps() ? 0 : Math.min(v, Math.max(MAX_PPS, fitPps() * 2));
  size();
  box.scrollLeft = t * curPps() - ax;
  place(now());
}
function size() { if (inner) { inner.style.width = `${HEAD + trackW()}px`; ruler(); } }
function ruler() {
  const el = $('#ruler');
  if (!el || !P.dur) return;
  const k = curPps();
  const stepS = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800].find((s) => s * k >= 70) || 3600;
  const a = Math.floor(box.scrollLeft / k / stepS) * stepS;
  const b = Math.min(P.dur, (box.scrollLeft + viewW()) / k);
  const ticks = [];
  for (let t = a; t <= b; t += stepS) ticks.push(h('span.tick', { style: `left:${t * k}px` }, fmt(t, stepS < 1 ? 1 : 0)));
  for (const p of S.project.video?.parts || []) ticks.push(h('span.tick.part', { style: `left:${p.start * k}px` }, p.name));
  el.replaceChildren(...ticks);
}
new ResizeObserver(() => { if (box) { size(); place(now()); } }).observe(bottom);
on('video', () => { pps = 0; keep = { x: 0, y: 0 }; render(); });

function place(t) {
  if (!ph) return;
  ph.hidden = !P.ready;
  const x = t * curPps();
  ph.style.left = `${HEAD + x}px`;
  for (const r of S.running.values()) {
    const el = $(`.inst[data-id="${r.id}"]`, inner);
    if (el) { el.style.left = pct(Math.min(r.start, t)); el.style.width = pct(Math.abs(t - r.start)); }
  }
}
on('tick', (t) => {
  if (S.mode !== 'code' || !box) return;
  place(t);
  const x = t * curPps() - box.scrollLeft;
  if (playing() && (x < 0 || x > viewW() - 20)) box.scrollLeft = t * curPps() - viewW() * 0.15;
});

/* ---------- Souris ---------- */
const timeAt = (clientX) => clamp((clientX - box.getBoundingClientRect().left - HEAD + box.scrollLeft) / curPps(), 0, P.dur);

function down(e) {
  if (e.button || !P.ready) return;
  const head = e.target.closest('.tl-head');
  if (head) {
    const code = head.parentElement.dataset.code;
    if (code) select(S.project.instances.filter((i) => i.code === code).map((i) => i.id), e.ctrlKey || e.metaKey);
    return;
  }
  if (e.target.closest('#ruler')) {
    seek(timeAt(e.clientX));
    drag(e, (_x, _y, ev) => seek(timeAt(ev.clientX)));
    return;
  }
  const el = e.target.closest('.inst');
  if (el) return onInst(e, el);
  rubber(e);
}

let lastClick = { id: null, t: 0 };
function onInst(e, el) {
  const i = inst(el.dataset.id);
  if (!i) return;
  if (e.target.tagName === 'I') {
    const edge = e.target.classList.contains('l') ? 'start' : 'end';
    const from = i[edge];
    drag(e, (dx) => {
      const t = from + dx / curPps();
      i[edge] = r3(edge === 'start' ? clamp(t, 0, i.end - 0.2) : clamp(t, i.start + 0.2, P.dur));
      el.style.left = pct(i.start);
      el.style.width = pct(i.end - i.start);
      seek(i[edge]);
    }, (moved) => { if (moved) { S.selection = new Set([i.id]); S.target = i.id; commit(); } });
    return;
  }
  // pointerdown n'indique pas le nombre de clics : on repère le double-clic nous-mêmes.
  const dbl = lastClick.id === i.id && e.timeStamp - lastClick.t < 400;
  lastClick = { id: i.id, t: e.timeStamp };
  if (dbl) return playRange(i.start, i.end);
  if (e.ctrlKey || e.metaKey || e.shiftKey) {
    if (S.selection.has(i.id)) S.selection.delete(i.id); else S.selection.add(i.id);
    render();
    return;
  }
  seek(i.start);
  select([i.id]);
}

function rubber(e) {
  const add = e.ctrlKey || e.metaKey || e.shiftKey;
  const r = inner.getBoundingClientRect();
  const x0 = e.clientX - r.left;
  const y0 = e.clientY - r.top;
  const host = inner;
  let el = null;
  drag(e, (_dx, _dy, ev) => {
    if (!el) { el = h('div.rubber'); host.append(el); }
    const q = host.getBoundingClientRect();
    const x = Math.max(HEAD, ev.clientX - q.left);
    const y = ev.clientY - q.top;
    Object.assign(el.style, { left: `${Math.min(x, x0)}px`, top: `${Math.min(y, y0)}px`, width: `${Math.abs(x - x0)}px`, height: `${Math.abs(y - y0)}px` });
  }, (moved) => {
    if (!moved) { if (!add) S.selection.clear(); seek(timeAt(e.clientX)); render(); return; }
    const a = el.getBoundingClientRect();
    const ids = $$('.inst:not(.running)', host).filter((n) => { const b = n.getBoundingClientRect(); return b.right > a.left && b.left < a.right && b.bottom > a.top && b.top < a.bottom; }).map((n) => n.dataset.id);
    el.remove();
    select(ids, add);
  });
}
