import { $, $$, clamp, fmt, h, sys, confirmBox, alertBox, modal, toast } from './util.js';
import { S, emit, on, commit } from './state.js';

export const video = $('#video');
export const P = { ready: false, fps: 25, dur: 0, stopAt: null, hooks: {} };

let pendingSeek = null;
export const now = () => (pendingSeek !== null ? pendingSeek : video.currentTime) || 0;

S.clock = now;

export function seek(t) {
  if (!P.ready) return;
  t = clamp(t, 0, P.dur);
  P.stopAt = null;
  if (video.seeking) { pendingSeek = t; } else { video.currentTime = t; }
  emit('tick', t);
}
video.addEventListener('seeked', () => {
  if (pendingSeek !== null) { const t = pendingSeek; pendingSeek = null; video.currentTime = t; }
  emit('tick', now());
});

export const playing = () => !video.paused;
export function play(stopAt = null) { if (!P.ready) return; P.stopAt = stopAt; video.play().catch(() => {}); }
export function pause() { video.pause(); }
export function playRange(a, b) { seek(a); play(b); }
export function toggle() {
  if (!P.ready) return;
  if (P.hooks.toggle && P.hooks.toggle()) return;
  if (video.paused) play(P.stopAt); else pause(); // une pause ne fait pas oublier la fin de l'action
}
export function step(n) { if (P.hooks.stop) P.hooks.stop(); pause(); seek(now() + n / P.fps); }
export function skip(s) { if (P.hooks.stop) P.hooks.stop(); seek(now() + s); }
export function setRate(r) { video.playbackRate = r; $('#rate').value = String(r); }
export function nudgeRate(d) {
  const o = [...$('#rate').options].map((x) => +x.value);
  setRate(o[clamp(o.indexOf(video.playbackRate) + d, 0, o.length - 1)]);
}

let lastT = -1;
function loop() {
  if (P.ready && !video.paused && !video.seeking) {
    const t = video.currentTime;
    if (P.stopAt !== null && t >= P.stopAt) { const s = P.stopAt; P.stopAt = null; video.pause(); video.currentTime = s; emit('rangeEnd'); }
    if (t !== lastT) { lastT = t; emit('tick', t); }
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

/* Chargement */
export function loadUrl(url) {
  return new Promise((resolve, reject) => {
    const ok = () => { off(); if (!video.videoWidth) reject(new Error('codec')); else resolve(); };
    const ko = () => { off(); reject(new Error('codec')); };
    const off = () => { video.removeEventListener('loadeddata', ok); video.removeEventListener('error', ko); };
    video.addEventListener('loadeddata', ok);
    video.addEventListener('error', ko);
    video.src = url;
  });
}
export function unload() {
  P.ready = false; P.dur = 0; pendingSeek = null;
  video.removeAttribute('src'); video.load();
  showEmpty();
}
function showEmpty() {
  $('#empty').hidden = !!S.project.video;
  $('#controls').style.visibility = P.ready ? '' : 'hidden';
}

/** Ouvre une vidéo dans le projet courant ; propose une conversion si le format n'est pas lisible. */
export async function openVideo(path, { fromProject = false, parts = null } = {}) {
  let info;
  try { info = await sys('probe', path); } catch { return banner(path); }
  if (!info.hasVideo) { await alertBox('Vidéo illisible', 'Ce fichier ne contient pas de vidéo.'); return false; }
  P.ready = false;
  video.pause();
  try { await loadUrl(info.url); } catch {
    const go = await confirmBox('Format à convertir', `« ${info.name} » ne peut pas être lu directement. Ovalyse peut en créer une copie en MP4. L’original n’est pas modifié.`, 'Convertir');
    if (go) {
      const out = await convertWithProgress(path);
      if (out) return openVideo(out, { parts });
    }
    if (S.project.video && S.project.video.path !== path) return openVideo(S.project.video.path, { fromProject: true });
    unload();
    return false;
  }
  $('#banner').hidden = true;
  P.ready = true;
  P.fps = info.fps;
  P.dur = Number.isFinite(video.duration) ? video.duration : info.duration;
  lastT = -1;
  if (!fromProject || S.project.video.path !== path) {
    const old = S.project.video;
    if (!parts && old?.parts && Math.abs(old.duration - P.dur) < 2) parts = old.parts; // même match, fichier déplacé
    S.project.video = { path, name: info.name, duration: P.dur, fps: info.fps, width: video.videoWidth, height: video.videoHeight, ...(parts ? { parts } : {}) };
    commit();
  }
  showEmpty();
  emit('video');
  emit('tick', 0);
  if (!info.audioOk && !fromProject) {
    const codec = info.audioCodec.toUpperCase();
    const go = await confirmBox('Cette vidéo sera muette', `Son format de son (${codec}) n’est pas lisible par l’application. Ovalyse peut créer une copie avec un son lisible. L’image n’est pas recompressée et l’original n’est pas modifié.`, 'Créer la copie', 'Continuer sans le son');
    if (go) {
      const out = await withProgress('Conversion du son', () => sys('convert', path, { audioOnly: true }));
      if (out) return openVideo(out, { parts: S.project.video.parts });
    }
  }
  return true;
}

/* Match en plusieurs fichiers */
const partName = (i, n) => (n === 2 ? ['1re mi-temps', '2e mi-temps'][i] : `Partie ${i + 1}`);
const base = (f) => f.split(/[\\/]/).pop();
function orderDialog(files, title, fixedFirst) {
  let list = [...files];
  return modal((close) => {
    const box = h('div.order');
    const draw = () => box.replaceChildren(...list.map((f, i) => {
      const locked = fixedFirst && i === 0;
      const swap = (d) => { [list[i], list[i + d]] = [list[i + d], list[i]]; draw(); };
      return h('div.order-row', h('b', `${i + 1}.`), h('span', { title: f }, locked ? `${base(f)} (vidéo actuelle)` : base(f)),
        h('button', { type: 'button', 'aria-label': `Monter ${base(f)}`, disabled: locked || i === 0 || (fixedFirst && i === 1), onclick: () => swap(-1) }, '↑'),
        h('button', { type: 'button', 'aria-label': `Descendre ${base(f)}`, disabled: locked || i === list.length - 1, onclick: () => swap(1) }, '↓'));
    }));
    draw();
    return [h('h2', title), h('p', 'Vérifiez l’ordre. Ovalyse crée une seule vidéo à partir de ces fichiers ; les originaux ne sont pas modifiés.'), box,
      h('div.btns', h('button', { onclick: () => close(null) }, 'Annuler'), h('button.primary', { id: 'joinGo', onclick: () => close(list) }, 'Assembler'))];
  });
}
async function assemble(files, firstParts) {
  const r = await withProgress('Assemblage du match', () => sys('join', files));
  if (!r) return false;
  const known = firstParts || [];
  const rest = known.length ? r.durations.slice(1) : r.durations;
  const n = known.length + rest.length;
  const parts = known.map((p) => ({ ...p }));
  let t = known.length ? r.durations[0] : 0;
  for (const d of rest) { parts.push({ start: t, dur: d }); t += d; }
  parts.forEach((p, i) => { p.name = partName(i, n); });
  return openVideo(r.path, { parts });
}
/** Un fichier : ouverture simple. Plusieurs : assemblage dans l'ordre choisi. */
export async function importVideos(files) {
  if (files.length === 1) return openVideo(files[0]);
  const sorted = [...files].sort((a, b) => base(a).localeCompare(base(b), 'fr', { numeric: true }));
  const list = await orderDialog(sorted, 'Assembler le match');
  return list ? assemble(list) : false;
}
/** Ajoute la suite du match : les actions déjà codées gardent leur place. */
export async function appendVideos(files) {
  if (!P.ready) return importVideos(files);
  const cur = S.project.video;
  const list = await orderDialog([cur.path, ...files], 'Ajouter la suite du match', true);
  return list ? assemble(list, cur.parts || [{ start: 0, dur: P.dur }]) : false;
}
function banner(path) {
  P.ready = false;
  video.removeAttribute('src'); video.load();
  showEmpty();
  $('#banner').hidden = false;
  $('#banner').replaceChildren(h('span', { style: 'flex:1' }, `Vidéo introuvable : ${path}`),
    h('button.primary', { onclick: async () => { const f = await sys('pickVideo'); if (f) openVideo(f[0]); } }, 'Localiser la vidéo'));
  return false;
}
export async function withProgress(title, task) {
  const bar = h('progress', { max: 1, value: 0 });
  bar.max = 1;
  const pct = h('p', 'Préparation…');
  window.__progress = (p) => { bar.value = p; pct.textContent = `${Math.round(p * 100)} %`; };
  let close;
  const m = modal((c) => { close = c; return [h('h2', title), pct, bar, h('div.btns', h('button', { onclick: () => sys('cancelJob') }, 'Annuler'))]; }, { locked: true });
  try { return await task(); }
  catch (e) {
    if (e.message !== 'CANCELLED') { close(); await alertBox('Le traitement a échoué', e.message); } else toast('Traitement annulé');
    return null;
  } finally { close(); await m; window.__progress = null; }
}
const convertWithProgress = (path) => withProgress('Conversion de la vidéo', () => sys('convert', path));

/* Commandes */
$('#cPlay').onclick = toggle;
$$('[data-skip]').forEach((b) => { b.onclick = () => skip(+b.dataset.skip); });
$$('[data-step]').forEach((b) => { b.onclick = () => step(+b.dataset.step); });
$('#rate').onchange = (e) => { video.playbackRate = +e.target.value; e.target.blur(); };
$('#vol').oninput = (e) => { video.volume = +e.target.value; };
$('#seek').oninput = (e) => { const [a, b] = span(); if (P.hooks.stop) P.hooks.stop(); seek(a + (b - a) * (+e.target.value / 1000)); };
$('#seek').onchange = (e) => e.target.blur();
$('#cFull').onclick = () => fullscreen();
// Mac : une demande de sortie pendant l'animation d'entrée est perdue, on attend donc qu'elle soit finie.
let entered = 0;
document.addEventListener('fullscreenchange', () => { entered = performance.now(); });
export function fullscreen() {
  if (!document.fullscreenElement) { if (P.ready) $('#stage').requestFullscreen(); return; }
  const wait = window.api.platform === 'darwin' ? entered + 1200 - performance.now() : 0;
  setTimeout(() => { if (document.fullscreenElement) document.exitFullscreen(); }, Math.max(0, wait));
}

const span = () => (P.hooks.span && P.hooks.span()) || [0, P.dur || 1];
let wake;
$('#stage').addEventListener('pointermove', () => { $('#stage').classList.add('awake'); clearTimeout(wake); wake = setTimeout(() => $('#stage').classList.remove('awake'), 2200); });
export function refreshPlayButton() {
  const p = P.hooks.active ? P.hooks.active() || playing() : playing();
  $('#cPlay').classList.toggle('playing', p);
  $('#cPlay').setAttribute('aria-label', p ? 'Pause' : 'Lecture');
}
video.addEventListener('play', refreshPlayButton);
video.addEventListener('pause', refreshPlayButton);
on('tick', (t) => {
  const [a, b] = span();
  const rel = P.hooks.span && P.hooks.span();
  $('#clock').textContent = rel ? `${fmt(Math.max(0, t - a))} / ${fmt(b - a)}` : `${fmt(t)} / ${fmt(P.dur)}`;
  if (document.activeElement !== $('#seek') || playing()) $('#seek').value = String(clamp((t - a) / (b - a || 1), 0, 1) * 1000);
});
on('project', () => {
  $('#banner').hidden = true;
  if (S.project.video) openVideo(S.project.video.path, { fromProject: true }); else unload();
});
showEmpty();
