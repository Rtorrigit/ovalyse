import { h, modal, sys, toast, fmt } from './util.js';
import { S, playlist } from './state.js';
import { P, pause, withProgress } from './player.js';
import { stopEngine, enabledClips } from './engine.js';
import { toPng } from './shapes.js';
import { clipLen } from './playlist.js';

const last = { mode: 'single', height: '1080', titles: true };

export async function exportDialog() {
  const clips = enabledClips();
  if (!P.ready || !clips.length) return toast('Cochez au moins un clip dans une playlist.');
  stopEngine();
  pause();
  const v = S.project.video;
  const opt = await modal((close) => {
    const f = h('form', { onsubmit: (e) => { e.preventDefault(); const d = new FormData(f); close({ mode: d.get('mode'), height: d.get('height'), titles: d.has('titles') }); } },
      h('h2', 'Exporter en vidéo'),
      h('p', `${clips.length} clip${clips.length > 1 ? 's' : ''} coché${clips.length > 1 ? 's' : ''}, ${fmt(clips.reduce((s, c) => s + clipLen(c), 0), 0)} au total. Les dessins sont intégrés à la vidéo.`),
      h('div.fields',
        h('label', h('input', { type: 'radio', name: 'mode', value: 'single', checked: last.mode === 'single' }), 'Une seule vidéo, clips à la suite'),
        h('label', h('input', { type: 'radio', name: 'mode', value: 'separate', checked: last.mode === 'separate' }), 'Un fichier par clip'),
        h('label', h('input', { type: 'checkbox', name: 'titles', checked: last.titles }), 'Afficher le titre du clip à l’image'),
        h('label', 'Qualité', h('select', { name: 'height' }, [['0', `Originale (${v.width} × ${v.height})`], ['1080', '1080p maximum'], ['720', '720p maximum, fichier plus léger']].map(([a, b]) => h('option', { value: a, selected: last.height === a }, b))))),
      h('div.btns', h('button', { type: 'button', onclick: () => close(null) }, 'Annuler'), h('button.primary', { id: 'expGo' }, 'Choisir où enregistrer')));
    return f;
  });
  if (!opt) return;
  Object.assign(last, opt);
  const out = await sys('pickExport', opt.mode, `${playlist().name.replace(/[<>:"/\\|?*]/g, '-')}.mp4`);
  if (!out) return;
  const files = await withProgress('Export de la playlist', async () => {
    // Même calcul de taille que côté ffmpeg, pour des calques à la dimension exacte.
    const max = +opt.height;
    const short = Math.min(v.width, v.height);
    const k = max && short > max ? max / short : 1;
    const even = (n) => Math.max(2, Math.round(n / 2) * 2);
    const W = even(v.width * k);
    const H = even(v.height * k);
    const list = [];
    for (const c of clips) {
      const anns = [];
      for (const a of c.anns) if (a.shapes.length) anns.push({ t: a.t, dur: a.dur, freeze: a.freeze, png: await toPng(W, H, { shapes: a.shapes }) });
      list.push({ name: c.title, start: c.start, end: c.end, anns, title: opt.titles ? await toPng(W, H, { title: c.title, color: c.color }) : null });
    }
    return sys('exportClips', { video: v.path, out, mode: opt.mode, width: v.width, height: v.height, maxHeight: max, clips: list });
  });
  if (files?.length) toast(files.length > 1 ? `${files.length} vidéos exportées` : 'Vidéo exportée', { label: 'Afficher dans le dossier', fn: () => sys('reveal', files[0]) });
}
