// Lecture des playlists : enchaîne les clips cochés et s'arrête sur chaque dessin.
import { S, on, emit, clip, playlist, render } from './state.js';
import { P, now, seek, play, pause, playing, refreshPlayButton } from './player.js';

export const E = { active: false, all: false, freeze: null, timer: null, prev: 0 };

function setFreeze(a) {
  clearTimeout(E.timer);
  E.freeze = a ? a.id : null;
  if (a) {
    pause();
    E.timer = setTimeout(() => { E.freeze = null; E.prev = now(); play(); emit('paint'); }, a.dur * 1000);
  }
  emit('paint');
  refreshPlayButton();
}
export function stopEngine() {
  const was = E.active;
  E.active = false;
  E.all = false;
  setFreeze(null);
  return was;
}
/** from : 'start' relit le clip depuis son début ; sinon reprend à la position courante. */
export function playClip(id, { all = false, from = 'start' } = {}) {
  setFreeze(null);
  if (S.clipId !== id) { S.clipId = id; S.annId = null; S.shapeId = null; }
  const c = clip();
  if (!c) return;
  E.all = all;
  E.active = true;
  if (from === 'start') { seek(c.start); E.prev = c.start - 0.001; } else E.prev = now() + 0.001;
  const first = from === 'start' && c.anns.find((a) => a.freeze && a.t <= c.start + 0.001 && a.t >= c.start - 0.02);
  if (first) { E.prev = c.start + 0.001; setFreeze(first); } else play();
  render();
}
export const enabledClips = () => playlist()?.clips.filter((c) => c.enabled) || [];
export function playAll(fromId) {
  const l = enabledClips();
  const c = l.find((x) => x.id === fromId) || l[0];
  if (c) playClip(c.id, { all: true });
}
export function neighbour(d, onlyEnabled) {
  const l = onlyEnabled ? enabledClips() : playlist()?.clips || [];
  const i = l.findIndex((c) => c.id === S.clipId);
  return l[i + d];
}

P.hooks.active = () => S.mode === 'playlist' && E.active;
P.hooks.stop = () => { if (S.mode === 'playlist') { const p = playing(); stopEngine(); if (p) pause(); } };
P.hooks.span = () => { const c = S.mode === 'playlist' && clip(); return c ? [c.start, c.end] : null; };
P.hooks.toggle = () => {
  if (S.mode !== 'playlist') return false;
  const c = clip();
  if (!c) return true;
  if (E.active) { E.active = false; setFreeze(null); pause(); refreshPlayButton(); return true; }
  const t = now();
  const inside = t >= c.start - 0.02 && t < c.end - 0.05;
  playClip(c.id, { all: E.all, from: inside && t > c.start + 0.02 ? 'here' : 'start' });
  return true;
};

on('tick', (t) => {
  if (S.mode !== 'playlist' || !E.active || E.freeze || !playing()) return;
  const c = clip();
  if (!c) return stopEngine();
  if (t < c.start - 0.1) return; // positionnement en cours
  const a = c.anns.filter((x) => x.freeze && x.t > E.prev && x.t <= Math.min(t, c.end) + 0.001).sort((x, y) => x.t - y.t)[0];
  if (a) { pause(); seek(a.t); E.prev = a.t + 0.001; setFreeze(a); return; }
  E.prev = Math.max(E.prev, t);
  if (t < c.end - 0.01) return;
  const next = E.all && neighbour(1, true);
  if (next) return playClip(next.id, { all: true });
  stopEngine();
  pause();
  seek(c.end);
});
