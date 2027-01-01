import { $, h, sys, toast, modal, alertBox, confirmBox, clamp, drag, closeMenu, menu } from './util.js';
import { S, on, emit, render, undo, redo, canUndo, canRedo, setProject, markSaved, emptyProject, normalize, clip, playlist, cancelRecovery, saveRecovery, fromRecovery } from './state.js';
import { P, video, importVideos, appendVideos, toggle, skip, step, nudgeRate, fullscreen, leaveFullscreen, pause, seek, now } from './player.js';
import { finishAll, hotkey, removeButton, saveTemplate, loadTemplate, resetTemplate } from './codewindow.js';
import { removeSelected, duplicateSelected, setEdge, exportCsv, select } from './actions.js';
import './timeline.js';
import { stopQueue } from './stats.js';
import { stopEngine, playClip, neighbour, E } from './engine.js';
import { removeSelectedShape, setTool } from './draw.js';
import { openClip, removeClip, duplicateClip, nudgeClip, setClipEdge } from './playlist.js';
import { exportDialog } from './exporter.js';

/* ---------- Projet ---------- */
const nameOf = (p) => (p ? p.split(/[\\/]/).pop().replace(/\.ovalyse$/, '') : 'Projet sans titre');
async function save(as = false) {
  document.activeElement?.blur?.(); // valide le champ en cours de saisie
  finishAll();
  const base = S.project.video?.name?.replace(/\.[^.]+$/, '') || 'Projet';
  const f = await sys('saveProject', S.project, as ? null : S.path, S.path || `${base}.ovalyse`);
  if (!f) return false;
  markSaved(f);
  toast('Projet enregistré');
  return true;
}
/** Renvoie false si l'utilisateur annule. */
async function mayLeave() {
  finishAll();
  if (!S.dirty) return true;
  const r = await sys('askSave');
  if (r === 0) return save();
  return r === 1;
}
async function load(file) {
  if (!(await mayLeave())) return;
  const r = await sys('openProject', file);
  if (!r) return;
  setProject(normalize(r.project), r.file);
  await sys('clearRecovery');
}
async function pickVideo() {
  const f = await sys('pickVideo');
  if (f) await importVideos(f);
}
async function addVideo() {
  const f = await sys('pickVideo');
  if (f) await appendVideos(f);
}

function setMode(m) {
  if (S.mode === m) return;
  if (S.mode === 'code') finishAll();
  stopEngine();
  stopQueue();
  pause();
  S.mode = m;
  document.body.dataset.mode = m;
  if (m === 'playlist') {
    if (!clip()) S.clipId = playlist()?.clips[0]?.id || null;
    openClip(S.clipId);
  } else render();
  emit('tick', now());
}
on('mode', setMode);
on('undo', () => { stopEngine(); undo(); });
on('travel', () => { if (P.ready) S.project.video = loaded; });
let loaded = null;
on('video', () => { loaded = S.project.video; });

const commands = {
  new: async () => { if (await mayLeave()) { setProject(emptyProject(), null); await sys('clearRecovery'); } },
  open: () => load(),
  save: () => save(),
  saveAs: () => save(true),
  importVideo: pickVideo,
  appendVideo: addVideo,
  exportVideo: exportDialog,
  exportCsv,
  saveTemplate, loadTemplate, resetTemplate,
  undo: () => { if (isField(document.activeElement)) document.execCommand('undo'); else { stopEngine(); undo(); } },
  redo: () => { if (isField(document.activeElement)) document.execCommand('redo'); else { stopEngine(); redo(); } },
  modeCode: () => setMode('code'),
  modePlaylist: () => setMode('playlist'),
  modeStats: () => setMode('stats'),
  fullscreen,
  'fullscreen-left': leaveFullscreen,
  help,
  'close-request': async () => {
    if (!(await mayLeave())) { window.api.stay(); return; }
    cancelRecovery();
    await sys('clearRecovery');
    window.api.closeNow();
  },
};
async function runCmd(c) {
  if ($('dialog') && c !== 'close-request' && c !== 'fullscreen-left') return;
  try { await (c.startsWith('open:') ? load(c.slice(5)) : commands[c]()); } catch (e) { await alertBox('Opération impossible', e.message); }
}
window.api.onMenu(runCmd);
window.api.onProgress((p) => window.__progress?.(p));

const mac = window.api.platform === 'darwin';
document.body.classList.toggle('mac', mac);
const ctrl = mac ? 'Cmd' : 'Ctrl';
function help() {
  const rows = [['Espace', 'Lecture / pause'], ['← →', 'Reculer / avancer de 5 s'], ['Maj + ← →', 'Image précédente / suivante'], ['↑ ↓', 'Vitesse de lecture'], ['Lettres des boutons', 'Coder une action ou poser un label'], ['I / O', 'Début / fin de l’action ou du clip à la position de lecture'], [mac ? 'Effacer (⌫)' : 'Suppr', 'Supprimer la sélection'], [`${ctrl} + D`, 'Dupliquer'], [`${ctrl} + A`, 'Sélectionner toutes les actions'], [`${ctrl} + molette`, 'Zoomer la timeline'], [mac ? 'fn + ↑ ↓' : 'Page ↑ / ↓', 'Clip précédent / suivant'], [mac ? 'Option + ↑ ↓' : 'Alt + ↑ ↓', 'Déplacer le clip dans la playlist'], [mac ? 'Ctrl + Cmd + F' : 'F11', 'Plein écran']];
  return modal((close) => [h('h2', 'Raccourcis clavier'), h('table', rows.map(([a, b]) => h('tr', h('td', a), h('td', b)))), h('div.btns', h('button.primary', { autofocus: true, onclick: () => close() }, 'Fermer'))]);
}

if (mac) { $('#bUndo').title = 'Annuler (Cmd+Z)'; $('#bRedo').title = 'Rétablir (Cmd+Maj+Z)'; }
$('#mCode').onclick = () => setMode('code');
$('#mList').onclick = () => setMode('playlist');
$('#mStats').onclick = () => setMode('stats');
$('#bUndo').onclick = () => runCmd('undo');
$('#bRedo').onclick = () => runCmd('redo');
$('#eVideo').onclick = () => runCmd('importVideo');
$('#bVideo').onclick = (e) => (P.ready ? menu(e.currentTarget, [
  { label: 'Ajouter la suite du match (2e mi-temps)…', fn: () => runCmd('appendVideo') },
  { label: 'Remplacer la vidéo…', fn: () => runCmd('importVideo') },
]) : runCmd('importVideo'));
$('#eOpen').onclick = () => runCmd('open');
$('#bSave').onclick = () => runCmd('save');

function chrome() {
  $('#mCode').setAttribute('aria-selected', String(S.mode === 'code'));
  $('#mList').setAttribute('aria-selected', String(S.mode === 'playlist'));
  $('#mStats').setAttribute('aria-selected', String(S.mode === 'stats'));
  $('#projName').textContent = nameOf(S.path);
  $('#projState').textContent = S.dirty ? 'non enregistré' : '';
  $('#bUndo').disabled = !canUndo();
  $('#bRedo').disabled = !canRedo();
  $('#bVideo').textContent = S.project.video ? 'Vidéo du match' : 'Importer une vidéo';
  window.api.setState({ dirty: S.dirty, title: `${nameOf(S.path)}${S.dirty ? ' •' : ''} – Ovalyse` });
}
on('render', chrome);
on('dirty', chrome);

/* ---------- Clavier ---------- */
const isField = (el) => !!el && (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'range'].includes(el.type)));
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeMenu();
  if ($('dialog') || $('.menu') || isField(e.target)) return;
  const mod = e.ctrlKey || e.metaKey;
  const pl = S.mode === 'playlist';
  const code = S.mode === 'code';
  const go = (fn) => { e.preventDefault(); fn(); };
  if (mod && !e.altKey) {
    if (e.key.toLowerCase() === 'd') return go(pl ? () => duplicateClip() : code ? duplicateSelected : () => {});
    if (e.key.toLowerCase() === 'a' && code) return go(() => select(S.project.instances.map((i) => i.id)));
    return;
  }
  if (e.altKey) {
    if (pl && e.key === 'ArrowUp') return go(() => nudgeClip(-1));
    if (pl && e.key === 'ArrowDown') return go(() => nudgeClip(1));
    return;
  }
  switch (e.key) {
    case ' ': return go(toggle);
    case 'ArrowLeft': return go(() => (e.shiftKey ? step(-1) : skip(-5)));
    case 'ArrowRight': return go(() => (e.shiftKey ? step(1) : skip(5)));
    case 'ArrowUp': return go(() => nudgeRate(1));
    case 'ArrowDown': return go(() => nudgeRate(-1));
    case 'PageDown': case 'PageUp': if (pl) go(() => { const d = e.key === 'PageDown' ? 1 : -1; const all = E.all; const n = neighbour(d, all); if (n) { if (E.active) playClip(n.id, { all }); else openClip(n.id); } }); return;
    case 'Delete': case 'Backspace': return go(() => { if (pl) { if (!removeSelectedShape()) removeClip(); } else if (!code) return; else if (S.editing) removeButton(); else removeSelected(); });
    case 'Escape': if (pl) setTool('select'); else if (code) { S.selection.clear(); render(); } return;
    default:
  }
  if (e.repeat || !(pl || code)) return;
  const k = e.key.toLowerCase();
  if (k === 'i' || k === 'o') { const edge = k === 'i' ? 'start' : 'end'; return go(() => (pl ? setClipEdge(edge, now()) : setEdge(edge))); }
  if (!pl && hotkey(e)) e.preventDefault();
});
// Un bouton cliqué ne doit pas garder le clavier : Espace doit toujours commander la lecture.
addEventListener('click', (e) => { if (e.detail > 0 && !isField(document.activeElement) && document.activeElement !== document.body && !$('dialog') && !$('.menu')) document.activeElement.blur(); });

/* ---------- Glisser-déposer ---------- */
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', async (e) => {
  e.preventDefault();
  const files = [...e.dataTransfer.files].map((f) => window.api.pathForFile(f));
  if (!files.length || $('dialog')) return;
  const p = files.find((f) => f.endsWith('.ovalyse'));
  if (p) runCmd(`open:${p}`); else await importVideos(files);
});

// En plein écran, seul le lecteur est affiché : les messages doivent s'y trouver.
document.addEventListener('fullscreenchange', () => (document.fullscreenElement || document.body).append($('#toasts')));

/* ---------- Taille des panneaux ---------- */
const css = document.documentElement.style;
for (const k of ['side', 'bottom']) { const v = localStorage.getItem(k); if (v) css.setProperty(`--${k}`, v); }
$('#splitV').onpointerdown = (e) => { const w = $('#side').offsetWidth; drag(e, (dx) => css.setProperty('--side', `${clamp(w - dx, 300, innerWidth - 480)}px`), () => localStorage.setItem('side', css.getPropertyValue('--side'))); };
$('#splitH').onpointerdown = (e) => { const y = $('#bottom').offsetHeight; drag(e, (_dx, dy) => css.setProperty('--bottom', `${clamp(y - dy, 130, innerHeight - 330)}px`), () => localStorage.setItem('bottom', css.getPropertyValue('--bottom'))); };

/* ---------- Démarrage ---------- */
addEventListener('beforeunload', () => { if (S.dirty || S.running.size) saveRecovery(); });
window.__ovalyse = { S, P, E, video, seek, now }; // accès pour les tests
render();
(async () => {
  try {
    const f = await sys('startupFile');
    const rec = await sys('loadRecovery').catch(() => null);
    if (rec?.project) {
      const p = fromRecovery(rec);
      const other = f && f.toLowerCase() !== (rec.path || '').toLowerCase();
      const go = other ? await confirmBox('Travail non enregistré retrouvé', `Ovalyse s’est arrêté sans enregistrer « ${nameOf(rec.path)} ». Voulez-vous reprendre ce travail, ou ouvrir le projet demandé ? Dans les deux cas, rien n’est perdu.`, 'Reprendre ce travail', `Ouvrir « ${nameOf(f)} »`) : true;
      if (go === false) {
        const saved = await sys('archiveRecovery', p);
        await load(f);
        toast('Le travail retrouvé est enregistré dans Documents', { label: 'Afficher', fn: () => sys('reveal', saved) });
      } else {
        setProject(p, rec.path, true);
        saveRecovery();
        toast('Travail non enregistré récupéré');
      }
    } else if (f) await load(f);
    else setProject(emptyProject(), null);
  } catch (e) { await alertBox('Ouverture impossible', e.message); }
})();
