'use strict';
// Logique pure de l'export : découpe d'un clip en segments et arguments ffmpeg.

const EPS = 0.02;

/**
 * clip : { start, end, title?: png, anns: [{ t, dur, freeze, png }] }
 * Renvoie une suite de segments :
 *   { kind:'play', start, dur, overlays:[{png, from, to}] }   (from/to relatifs au segment, null = tout)
 *   { kind:'freeze', t, dur, overlays:[...] }
 */
function planSegments(clip) {
  const anns = (clip.anns || [])
    .filter((a) => a.t >= clip.start - EPS && a.t <= clip.end + EPS && a.dur > 0)
    .sort((a, b) => a.t - b.t);
  const freezes = anns.filter((a) => a.freeze);
  const live = anns.filter((a) => !a.freeze);
  const title = clip.title ? [{ png: clip.title, from: null, to: null }] : [];
  const out = [];

  const play = (s, e) => {
    if (e - s < EPS * 2) return;
    const overlays = [];
    for (const a of live) {
      const from = Math.max(a.t, s);
      const to = Math.min(a.t + a.dur, e);
      if (to - from > EPS) overlays.push({ png: a.png, from: round(from - s), to: round(to - s) });
    }
    out.push({ kind: 'play', start: round(s), dur: round(e - s), overlays: [...overlays, ...title] });
  };

  let cur = clip.start;
  for (const f of freezes) {
    const t = Math.min(Math.max(f.t, clip.start), clip.end);
    play(cur, t);
    out.push({ kind: 'freeze', t: round(t), dur: f.dur, overlays: [{ png: f.png, from: null, to: null }, ...title] });
    cur = t;
  }
  play(cur, clip.end);
  return out;
}

const round = (x) => Math.round(x * 1000) / 1000;
const even = (n) => Math.max(2, Math.round(n / 2) * 2);

/** Taille de sortie : jamais d'agrandissement, dimensions paires. La limite porte sur le petit côté (vidéos verticales). */
function outputSize(w, h, maxHeight) {
  const side = Math.min(w, h);
  const k = maxHeight && side > maxHeight ? maxHeight / side : 1;
  return { W: even(w * k), H: even(h * k) };
}

/** Arguments ffmpeg d'un segment. o = { video, W, H, fps, hasAudio, out, frame? } */
function segmentArgs(seg, o) {
  const a = ['-y', '-hide_banner', '-loglevel', 'error', '-progress', 'pipe:1', '-nostats'];
  const freeze = seg.kind === 'freeze';
  if (freeze) a.push('-loop', '1', '-framerate', String(o.fps), '-t', String(seg.dur), '-i', o.frame);
  else a.push('-ss', String(seg.start), '-t', String(seg.dur), '-i', o.video);
  for (const ov of seg.overlays) a.push('-i', ov.png);
  const silent = freeze || !o.hasAudio;
  if (silent) a.push('-f', 'lavfi', '-t', String(seg.dur), '-i', 'anullsrc=r=48000:cl=stereo');

  const f = [`[0:v:0]scale=${o.W}:${o.H},setsar=1,fps=${o.fps},format=yuv420p[v0]`];
  seg.overlays.forEach((ov, i) => {
    const en = ov.from === null ? '' : `:enable='between(t,${ov.from},${ov.to})'`;
    f.push(`[v${i}][${i + 1}:v]overlay=0:0${en}[v${i + 1}]`);
  });
  const audioIn = silent ? `[${seg.overlays.length + 1}:a]` : '[0:a:0]';
  f.push(`${audioIn}aresample=48000:async=1:first_pts=0,apad[a]`);
  a.push('-filter_complex', f.join(';'), '-map', `[v${seg.overlays.length}]`, '-map', '[a]');
  a.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p');
  a.push('-video_track_timescale', '90000', '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2');
  a.push('-t', String(seg.dur), o.out);
  return a;
}

function safeName(s) {
  const n = String(s || 'clip').replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
  return (n || 'clip').slice(0, 90);
}

/** Lit la sortie de `ffmpeg -i`. */
function parseProbe(txt) {
  const d = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(txt);
  const v = /Stream #.*Video:.*/.exec(txt);
  const a = /Stream #.*Audio:\s*(\w+)/.exec(txt);
  const size = v && /, (\d{2,5})x(\d{2,5})/.exec(v[0]);
  const fps = v && (/([\d.]+)\s*fps/.exec(v[0]) || /([\d.]+)\s*tbr/.exec(v[0]));
  return {
    duration: d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : 0,
    fps: fps && +fps[1] >= 5 && +fps[1] <= 240 ? +fps[1] : 25,
    hasVideo: !!v,
    hasAudio: !!a,
    videoCodec: v ? /Video:\s*(\w+)/.exec(v[0])[1] : '',
    audioCodec: a ? a[1] : '',
    width: size ? +size[1] : 0,
    height: size ? +size[2] : 0,
    rotation: Math.round(Math.abs(+(/rotation of (-?[\d.]+)/.exec(txt) || [0, 0])[1])),
  };
}

/** Arguments ffmpeg pour mettre bout à bout des vidéos de formats différents. infos = résultats de parseProbe. */
function joinArgs(files, infos, out) {
  const turned = infos[0].rotation === 90 || infos[0].rotation === 270;
  const W = even(turned ? infos[0].height : infos[0].width);
  const H = even(turned ? infos[0].width : infos[0].height);
  const f = [];
  files.forEach((_, i) => {
    f.push(`[${i}:v:0]yadif=deint=interlaced,scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${infos[0].fps},format=yuv420p[v${i}]`);
    f.push(infos[i].hasAudio ? `[${i}:a:0]aresample=48000,aformat=channel_layouts=stereo[a${i}]` : `anullsrc=r=48000:cl=stereo,atrim=0:${infos[i].duration}[a${i}]`);
  });
  f.push(`${files.map((_, i) => `[v${i}][a${i}]`).join('')}concat=n=${files.length}:v=1:a=1[v][a]`);
  return ['-y', '-hide_banner', '-loglevel', 'error', '-progress', 'pipe:1', '-nostats', ...files.flatMap((x) => ['-i', x]),
    '-filter_complex', f.join(';'), '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-g', '50',
    '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', out];
}

module.exports = { planSegments, segmentArgs, outputSize, safeName, parseProbe, joinArgs };
