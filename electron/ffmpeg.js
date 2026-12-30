'use strict';
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const { planSegments, segmentArgs, outputSize, safeName, parseProbe, joinArgs } = require('./plan');

const BIN = require('ffmpeg-static').replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep);

let current = null; // { proc, cancelled }

function run(args, { onTime, job, okCodes = [0] } = {}) {
  return new Promise((resolve, reject) => {
    if (job && job.cancelled) return reject(new Error('CANCELLED'));
    const p = spawn(BIN, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    if (job) job.proc = p;
    let err = '';
    let buf = '';
    p.stdout.on('data', (d) => {
      buf += d;
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const l of lines) {
        const m = /^out_time_us=(\d+)/.exec(l);
        if (m && onTime) onTime(+m[1] / 1e6);
      }
    });
    p.stderr.on('data', (d) => { err = (err + d).slice(-20000); });
    p.on('error', reject);
    p.on('close', (code) => {
      if (job && job.cancelled) return reject(new Error('CANCELLED'));
      if (okCodes.includes(code)) resolve(err);
      else reject(new Error(err.trim().split('\n').slice(-4).join('\n') || `ffmpeg a échoué (code ${code})`));
    });
  });
}

async function probe(file) {
  return parseProbe(await run(['-hide_banner', '-i', file], { okCodes: [0, 1] }));
}

function startJob() {
  if (current) throw new Error('Un traitement vidéo est déjà en cours.');
  current = { proc: null, cancelled: false };
  return current;
}
function cancel() {
  if (!current) return;
  current.cancelled = true;
  if (current.proc) current.proc.kill();
}

// Sons que l'application sait lire ; les autres (AC3, DTS, MP2…) doivent être convertis.
const READABLE_AUDIO = ['aac', 'mp3', 'opus', 'vorbis', 'flac'];
const readableAudio = (i) => !i.hasAudio || READABLE_AUDIO.includes(i.audioCodec) || i.audioCodec.startsWith('pcm_');

/** Empreinte des réglages d'encodage : deux fichiers identiques sur ce point s'assemblent sans perte. */
function signature(file) {
  return new Promise((resolve) => {
    execFile(BIN, ['-loglevel', 'error', '-i', file, '-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy', '-frames:v', '1', '-frames:a', '1', '-f', 'framemd5', '-'],
      { windowsHide: true, maxBuffer: 1e7 }, (e, out) => resolve(e ? `illisible ${file}` : out.split(/\r?\n/).filter((l) => l.startsWith('#') && !l.startsWith('#software')).join('\n')));
  });
}

/** Met plusieurs vidéos bout à bout. Copie directe si possible, sinon conversion. Renvoie la durée de chaque partie. */
async function join(files, output, onProgress) {
  const job = startJob();
  const tmp = output + '.partiel.mp4';
  let dir;
  try {
    const infos = [];
    for (const f of files) infos.push(await probe(f));
    const k = infos.findIndex((i) => !i.hasVideo || !i.duration);
    if (k >= 0) throw new Error(`« ${path.basename(files[k])} » n’est pas une vidéo lisible.`);
    const total = infos.reduce((s, i) => s + i.duration, 0);
    const need = files.reduce((s, f) => s + fs.statSync(f).size, 0);
    const disk = await fsp.statfs(path.dirname(output));
    if (disk.bavail * disk.bsize < need * 1.05) throw new Error(`Espace disque insuffisant : il faut environ ${Math.ceil(need / 1e9)} Go libres.`);
    const onTime = (t) => onProgress(Math.min(0.99, t / total));

    const sigs = [];
    for (const f of files) sigs.push(await signature(f));
    let copied = false;
    if (sigs.every((s) => s === sigs[0]) && ['h264', 'hevc'].includes(infos[0].videoCodec) && infos.every((i) => !i.rotation)) {
      dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ovalyse-'));
      const list = path.join(dir, 'liste.txt');
      await fsp.writeFile(list, files.map((f) => `file '${path.resolve(f).replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'));
      try {
        await run(['-y', '-hide_banner', '-loglevel', 'error', '-progress', 'pipe:1', '-nostats', '-f', 'concat', '-safe', '0', '-i', list, '-map', '0:v:0', '-map', '0:a:0?',
          '-c:v', 'copy', ...(infos[0].videoCodec === 'hevc' ? ['-tag:v', 'hvc1'] : []), ...(readableAudio(infos[0]) && !infos[0].audioCodec.startsWith('pcm_') ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '160k']),
          '-movflags', '+faststart', tmp], { job, onTime });
        copied = Math.abs((await probe(tmp)).duration - total) < files.length; // sinon : assemblage douteux, on convertit
      } catch (e) { if (e.message === 'CANCELLED') throw e; }
    }
    if (!copied) await run(joinArgs(files, infos, tmp), { job, onTime });
    await fsp.rename(tmp, output);
    onProgress(1);
    return { durations: infos.map((i) => i.duration), copied };
  } catch (e) {
    await fsp.rm(tmp, { force: true });
    throw e;
  } finally {
    current = null;
    if (dir) await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

async function convert(input, output, onProgress, { audioOnly = false } = {}) {
  const job = startJob();
  const tmp = output + '.partiel.mp4';
  try {
    const info = await probe(input);
    await run([
      '-y', '-hide_banner', '-loglevel', 'error', '-progress', 'pipe:1', '-nostats', '-i', input,
      '-map', '0:v:0', '-map', '0:a:0?',
      ...(audioOnly ? ['-c:v', 'copy', ...(info.videoCodec === 'hevc' ? ['-tag:v', 'hvc1'] : [])]
        : ['-vf', 'yadif=deint=interlaced,scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p', '-g', '50']),
      '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', tmp,
    ], { job, onTime: (t) => info.duration && onProgress(Math.min(1, t / info.duration)) });
    await fsp.rename(tmp, output);
  } catch (e) {
    await fsp.rm(tmp, { force: true });
    throw e;
  } finally { current = null; }
}

/**
 * job : { video, out, mode:'single'|'separate', width, height, maxHeight, clips:[{ name, start, end, title?:Uint8Array, anns:[{t,dur,freeze,png:Uint8Array}] }] }
 * En mode 'separate', out est un dossier.
 */
async function exportClips(spec, onProgress) {
  const job = startJob();
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ovalyse-'));
  const written = [];
  try {
    const info = await probe(spec.video);
    const { W, H } = outputSize(spec.width, spec.height, spec.maxHeight);
    const base = { video: spec.video, W, H, fps: info.fps, hasAudio: info.hasAudio };
    let n = 0;
    const png = async (bytes) => {
      const f = path.join(dir, `ov${n++}.png`);
      await fsp.writeFile(f, bytes);
      return f;
    };
    const clips = [];
    for (const c of spec.clips) {
      const anns = [];
      for (const a of c.anns || []) anns.push({ ...a, png: await png(a.png) });
      const end = info.duration ? Math.min(c.end, info.duration) : c.end;
      clips.push({ name: c.name, segs: planSegments({ start: c.start, end, title: c.title ? await png(c.title) : null, anns }) });
    }
    const total = clips.reduce((s, c) => s + c.segs.reduce((x, g) => x + g.dur, 0), 0) || 1;
    let done = 0;

    const render = async (seg) => {
      const out = path.join(dir, `seg${n++}.mov`);
      let frame;
      if (seg.kind === 'freeze') {
        frame = path.join(dir, `frame${n++}.png`);
        // Au tout dernier instant de la vidéo, il peut ne plus y avoir d'image : on recule un peu.
        // L'écran montre l'image commencée avant t ; ffmpeg prend la suivante. On vise donc une demi-image plus tôt.
        const at = (Math.floor(seg.t * info.fps + 0.01) - 0.5) / info.fps;
        for (const back of [0, 0.1, 0.5]) {
          await run(['-y', '-loglevel', 'error', '-ss', String(Math.max(0, at - back)), '-i', spec.video, '-frames:v', '1', '-vf', `scale=${W}:${H},setsar=1`, frame], { job });
          if (fs.existsSync(frame)) break;
        }
      }
      await run(segmentArgs(seg, { ...base, out, frame }), { job, onTime: (t) => onProgress(Math.min(0.99, (done + Math.min(t, seg.dur)) / total)) });
      done += seg.dur;
      return out;
    };
    const join = async (files, out) => {
      const list = path.join(dir, `list${n++}.txt`);
      await fsp.writeFile(list, files.map((f) => `file '${path.basename(f)}'`).join('\n'));
      const tmp = out + '.partiel.mp4';
      try {
        await run(['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', tmp], { job });
        await fsp.rename(tmp, out);
      } catch (e) { await fsp.rm(tmp, { force: true }); throw e; }
      written.push(out);
    };

    if (spec.mode === 'single') {
      const files = [];
      for (const c of clips) for (const s of c.segs) files.push(await render(s));
      if (!files.length) throw new Error('Aucune image à exporter.');
      await join(files, spec.out);
    } else {
      let i = 0;
      for (const c of clips) {
        i++;
        const files = [];
        for (const s of c.segs) { files.push(await render(s)); }
        if (!files.length) continue;
        const stem = path.join(spec.out, `${String(i).padStart(2, '0')} - ${safeName(c.name)}`);
        let out = `${stem}.mp4`;
        for (let k = 2; fs.existsSync(out); k++) out = `${stem} (${k}).mp4`; // n'écrase jamais un fichier existant
        await join(files, out);
        for (const f of files) await fsp.rm(f, { force: true });
      }
    }
    onProgress(1);
    return written;
  } finally {
    current = null;
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

module.exports = { probe, readableAudio, join, convert, exportClips, cancel, BIN };
