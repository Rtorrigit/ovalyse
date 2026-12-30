'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { planSegments, outputSize, safeName, parseProbe } = require('../electron/plan');

test('clip sans dessin : un seul segment', () => {
  assert.deepEqual(planSegments({ start: 10, end: 15, anns: [] }), [{ kind: 'play', start: 10, dur: 5, overlays: [] }]);
});
test('dessin avec pause : lecture, arrêt, lecture', () => {
  const s = planSegments({ start: 10, end: 15, anns: [{ t: 12, dur: 3, freeze: true, png: 'a' }] });
  assert.deepEqual(s.map((x) => [x.kind, x.start ?? x.t, x.dur]), [['play', 10, 2], ['freeze', 12, 3], ['play', 12, 3]]);
});
test('dessins au début et à la fin du clip : pas de segment vide', () => {
  const s = planSegments({ start: 10, end: 15, anns: [{ t: 15, dur: 2, freeze: true, png: 'b' }, { t: 10, dur: 1, freeze: true, png: 'a' }] });
  assert.deepEqual(s.map((x) => x.kind), ['freeze', 'play', 'freeze']);
});
test('dessin hors du clip ignoré', () => {
  assert.equal(planSegments({ start: 10, end: 15, anns: [{ t: 20, dur: 2, freeze: true, png: 'a' }] }).length, 1);
});
test('dessin en lecture à cheval sur une pause', () => {
  const s = planSegments({ start: 0, end: 10, title: 'T', anns: [{ t: 3, dur: 4, freeze: false, png: 'live' }, { t: 5, dur: 1, freeze: true, png: 'fz' }] });
  assert.deepEqual(s[0].overlays[0], { png: 'live', from: 3, to: 5 });
  assert.deepEqual(s[2].overlays[0], { png: 'live', from: 0, to: 2 });
  assert.ok(s.every((x) => x.overlays.at(-1).png === 'T'));
});
test('taille de sortie paire et jamais agrandie', () => {
  assert.deepEqual(outputSize(1280, 720, 1080), { W: 1280, H: 720 });
  assert.deepEqual(outputSize(3840, 2160, 1080), { W: 1920, H: 1080 });
  assert.deepEqual(outputSize(1080, 1920, 1080), { W: 1080, H: 1920 });
  assert.deepEqual(outputSize(853, 481, 0), { W: 854, H: 482 });
});
test('noms de fichiers sûrs', () => {
  assert.equal(safeName('Mêlée – 50/22: "ok"?'), 'Mêlée – 50-22- -ok--');
  assert.equal(safeName('...'), 'clip');
});
test('lecture des infos ffmpeg', () => {
  const t = '  Duration: 01:22:03.50, start\n Stream #0:0: Video: h264, yuv420p, 1920x1080, 29.97 fps, 30k tbr\n Stream #0:1: Audio: aac';
  assert.deepEqual(parseProbe(t), { duration: 4923.5, fps: 29.97, hasVideo: true, hasAudio: true, videoCodec: 'h264', audioCodec: 'aac', width: 1920, height: 1080, rotation: 0 });
});
