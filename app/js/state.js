import { uid, sys } from './util.js';

export const DESIGN_W = 480; // largeur de référence de la fenêtre de codage

export function rugbyTemplate() {
  const out = [];
  let y = 0;
  const title = (name) => { out.push({ id: uid(), type: 'title', name, color: '#888888', x: 0, y, w: 480, h: 20 }); y += 22; };
  const row = (cells) => {
    const w = (480 - 8 * (cells.length - 1)) / cells.length;
    cells.forEach((c, i) => out.push({ id: uid(), type: 'code', mode: 'timed', lead: 5, lag: 5, key: '', group: '', x: Math.round(i * (w + 8)), y, w: Math.round(w), h: 34, ...c }));
    y += 38;
  };
  const T = (name, color, lead, lag, key = '') => ({ name, color, mode: 'timed', lead, lag, key });
  const G = (name, color, key = '', group = '', lead = 0) => ({ name, color, mode: 'toggle', lead, lag: 0, key, group });
  const L = (name, group, color) => ({ name, color, type: 'label', group });
  title('Possession');
  row([G('Possession Nous', '#2f7fd6', 'A', 'possession'), G('Possession Adv.', '#c8453b', 'Z', 'possession')]);
  title('Phases de jeu');
  row([T('Mêlée', '#e0913a', 5, 12, 'M'), T('Touche', '#d9b63c', 5, 12, 'T'), T('Ruck', '#b98a5e', 3, 5, 'R'), G('Maul', '#a8703a', 'U', '', 2)]);
  row([T('Coup d’envoi', '#8c8fd9', 3, 15, 'C'), T('Jeu au pied', '#7a6fd0', 4, 8, 'K'), T('Tir au but', '#a58be0', 5, 10, 'B')]);
  title('Attaque');
  row([T('Lancement', '#4aa3a2', 3, 15, 'L'), T('Franchissement', '#3fb27f', 6, 8, 'F'), G('Entrée 22 m', '#5fc08a', 'V', '', 3), T('Essai', '#8fce4a', 15, 5, 'E')]);
  title('Défense');
  row([T('Plaquage', '#5b9bd5', 4, 4, 'P'), T('Plaq. manqué', '#d65f7c', 5, 5, 'Q'), T('Grattage', '#4f8fb0', 4, 5, 'G'), T('Turnover', '#c96bb8', 6, 8, 'N')]);
  title('Discipline');
  row([T('Pénalité pour', '#6fb36b', 8, 5, 'S'), T('Pénalité contre', '#e06a4e', 8, 5, 'D'), T('En-avant', '#c9834f', 6, 4, 'X'), T('Carton', '#f0d23c', 10, 5, 'J')]);
  title('Labels : précisent la dernière action');
  row([L('Nous', 'Équipe', '#2f7fd6'), L('Adversaire', 'Équipe', '#c8453b'), L('Gagné', 'Résultat', '#3fb27f'), L('Perdu', 'Résultat', '#e06a4e')]);
  row([L('Nos 22 m', 'Zone', '#9aa3a8'), L('Nos 22 – 50', 'Zone', '#9aa3a8'), L('50 – 22 adv.', 'Zone', '#9aa3a8'), L('22 m adv.', 'Zone', '#9aa3a8')]);
  row([L('Gauche', 'Couloir', '#b7a6d9'), L('Centre', 'Couloir', '#b7a6d9'), L('Droite', 'Couloir', '#b7a6d9'), L('À revoir', '', '#f2b134')]);
  return out;
}

export const emptyProject = () => ({ format: 1, video: null, buttons: rugbyTemplate(), instances: [], playlists: [] });

/** Complète un projet lu sur disque, pour ne jamais planter sur un champ absent. */
export function normalize(p) {
  if (!p || typeof p !== 'object' || !Array.isArray(p.instances) || !Array.isArray(p.buttons)) throw new Error('Ce fichier n’est pas un projet Ovalyse.');
  p.playlists = Array.isArray(p.playlists) ? p.playlists : [];
  for (const i of p.instances) { i.id ||= uid(); i.labels ||= []; i.note ||= ''; }
  for (const l of p.playlists) for (const c of (l.clips ||= [])) { c.id ||= uid(); c.anns ||= []; c.note ||= ''; }
  p.buttons = normalizeButtons(p.buttons);
  return p;
}
export function normalizeButtons(list) {
  if (!Array.isArray(list)) throw new Error('Ce fichier n’est pas une fenêtre de codage Ovalyse.');
  return list.filter((b) => b && b.name).map((b) => ({ type: 'code', mode: 'timed', lead: 5, lag: 5, key: '', group: '', color: '#5b9bd5', x: 0, y: 0, w: 114, h: 44, ...b, id: b.id || uid() }));
}

export const S = {
  project: emptyProject(),
  path: null,
  dirty: false,
  mode: 'code',
  tab: 'buttons',
  selection: new Set(), // ids d'actions
  running: new Map(),   // id bouton -> action en cours
  target: null,         // action qui reçoit les labels
  editing: false,
  button: null,         // bouton sélectionné en édition
  playlistId: null,
  clipId: null,
  annId: null,
  shapeId: null,
  clock: () => 0,       // position de lecture, fournie par le lecteur
};

const subs = {};
export const on = (ev, fn) => { (subs[ev] ||= []).push(fn); };
export const emit = (ev, ...a) => { for (const f of subs[ev] || []) f(...a); };

/* Un rendu déclenché pendant un appui souris est repoussé au relâchement : sinon le bouton visé
   serait remplacé entre l'appui et le relâchement, et le clic serait perdu. */
let down = false;
let pending = false;
addEventListener('pointerdown', () => { down = true; }, true);
const release = () => { down = false; if (pending) setTimeout(() => { if (pending && !changing) { pending = false; draw(); } }); };
addEventListener('pointerup', release, true);
addEventListener('pointercancel', release, true);
addEventListener('blur', release);
/* Même chose quand on valide un champ : on attend que le curseur soit arrivé dans le champ suivant,
   puis on le remet au même endroit après le rendu. */
let changing = false;
addEventListener('change', () => { changing = true; setTimeout(() => { changing = false; if (pending && !down) { pending = false; draw(); } }); }, true);
const FIELDS = 'input,select,textarea';
function draw() {
  const el = document.activeElement;
  const panel = el?.matches?.(FIELDS) && el.closest('.panel');
  const rank = panel ? [...panel.querySelectorAll(FIELDS)].indexOf(el) : -1;
  emit('render');
  if (!panel || el.isConnected) return;
  const next = (el.id && document.getElementById(el.id)) || panel.querySelectorAll(FIELDS)[rank];
  if (!next) return;
  next.focus({ preventScroll: true });
  if (next.type === 'text' || next.type === 'number') next.select();
}
export function render() { if (down || changing) pending = true; else { pending = false; draw(); } }

let last = JSON.stringify(S.project);
let undoStack = [];
let redoStack = [];
let timer = null;

function setDirty(d) { S.dirty = d; emit('dirty'); }

export function saveRecovery() {
  clearTimeout(timer);
  timer = null;
  return sys('saveRecovery', { path: S.path, project: S.project, running: [...S.running.values()], at: S.clock() }).catch(() => {});
}
function scheduleRecovery() { clearTimeout(timer); timer = setTimeout(saveRecovery, 1500); }
// Une action en cours n'est pas encore dans le projet : on note régulièrement où elle en est.
setInterval(() => { if (S.running.size) saveRecovery(); }, 4000);

/** Projet récupéré après un arrêt brutal, actions en cours comprises. */
export function fromRecovery(rec) {
  const p = normalize(rec.project);
  for (const r of rec.running || []) {
    const [a, b] = [Math.min(r.start, rec.at), Math.max(r.start, rec.at)];
    p.instances.push({ ...r, start: a, end: Math.max(b, a + 0.2) });
  }
  return p;
}
export function cancelRecovery() { clearTimeout(timer); timer = null; }

/** À appeler après chaque modification du projet. */
export function commit() {
  const s = JSON.stringify(S.project);
  if (s !== last) {
    undoStack.push(last);
    if (undoStack.length > 100) undoStack.shift();
    redoStack = [];
    last = s;
    setDirty(true);
    scheduleRecovery();
  } else if (S.running.size) scheduleRecovery();
  render();
}
function travel(from, to) {
  if (!from.length) return false;
  to.push(last);
  last = from.pop();
  S.project = JSON.parse(last);
  prune();
  setDirty(true);
  scheduleRecovery();
  emit('travel');
  render();
  return true;
}
export const undo = () => travel(undoStack, redoStack);
export const redo = () => travel(redoStack, undoStack);
export const canUndo = () => undoStack.length > 0;
export const canRedo = () => redoStack.length > 0;

function prune() {
  const ids = new Set(S.project.instances.map((i) => i.id));
  S.selection = new Set([...S.selection].filter((i) => ids.has(i)));
  if (S.target && !ids.has(S.target) && ![...S.running.values()].some((r) => r.id === S.target)) S.target = null;
  if (!playlist()) S.playlistId = S.project.playlists[0]?.id || null;
  if (!clip()) { S.clipId = null; S.annId = null; S.shapeId = null; }
}

export function setProject(p, path, dirty = false) {
  cancelRecovery();
  S.project = p;
  S.path = path;
  S.selection.clear();
  S.running.clear();
  S.target = null;
  S.button = null;
  S.editing = false;
  S.playlistId = p.playlists[0]?.id || null;
  S.clipId = p.playlists[0]?.clips[0]?.id || null;
  S.annId = null;
  S.shapeId = null;
  last = JSON.stringify(p);
  undoStack = [];
  redoStack = [];
  setDirty(dirty);
  emit('project');
  render();
}
export function markSaved(path) { S.path = path; cancelRecovery(); last = JSON.stringify(S.project); setDirty(false); }

export const inst = (id) => S.project.instances.find((i) => i.id === id);
export const playlist = () => S.project.playlists.find((p) => p.id === S.playlistId);
export const clip = () => playlist()?.clips.find((c) => c.id === S.clipId);
export const byStart = (a, b) => a.start - b.start || a.end - b.end;
export const selected = () => S.project.instances.filter((i) => S.selection.has(i.id)).sort(byStart);
export const labelText = (i) => i.labels.map((l) => l.n).join(', ');
