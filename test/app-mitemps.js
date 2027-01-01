'use strict';
// Matchs en plusieurs fichiers et son illisible.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { suite, media, info, frame, DIR, FF } = require('./lib');

const src = (kind, size = '1280x720', rate = 25) => ['-f', 'lavfi', '-i', `${kind}=size=${size}:rate=${rate}:duration=30`];
const tone = (hz) => ['-f', 'lavfi', '-i', `sine=${hz}:r=48000:d=30`];
const enc = ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', '50'];
const h1 = () => media("mi-temps 1.mp4", [...src('testsrc'), ...tone(440), ...enc, '-c:a', 'aac']);
const h2 = () => media("mi-temps 2 l'autre.mp4", [...src('testsrc2'), ...tone(880), ...enc, '-c:a', 'aac']);
const odd = () => media('prolongation.mp4', [...src('testsrc2', '640x360', 30), ...enc]);
const ac3 = () => media('tele.mp4', [...src('testsrc'), ...tone(440), ...enc, '-c:a', 'ac3']);

/** Ressemblance de deux images, en dB : au-delà de 25, c'est la même image. */
function psnr(a, ta, b, tb) {
  const [x, y] = [path.join(DIR, 'p1.png'), path.join(DIR, 'p2.png')];
  frame(a, ta, x); frame(b, tb, y);
  const r = spawnSync(FF, ['-hide_banner', '-i', x, '-i', y, '-lavfi', '[0:v]scale=1280:720,format=rgb24[a];[1:v]scale=1280:720,format=rgb24[b];[a][b]psnr', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const m = /average:([\d.]+|inf)/.exec(r);
  return m[1] === 'inf' ? 99 : +m[1];
}

suite('mi-temps', async ({ start, ok, near, shows }) => {
  const o = await start('mitemps');
  const { page } = o;
  const out = path.join(DIR, "match complet d'essai.mp4");
  fs.rmSync(out, { force: true });

  // Deux fichiers sélectionnés à l'envers : remis dans l'ordre, puis assemblés sans recompression
  await o.dialogs([h2(), h1()], out);
  await o.menu('importVideo');
  await page.locator('#joinGo').waitFor();
  ok((await page.locator('.order-row span').first().textContent()) === 'mi-temps 1.mp4', 'ordre proposé');
  await o.shot('10-assemblage');
  const t0 = Date.now();
  await page.locator('#joinGo').click();
  await page.waitForFunction(() => window.__ovalyse.P.ready, null, { timeout: 30000 });
  console.log(`assemblage : ${Date.now() - t0} ms`);
  let v = (await o.project()).video;
  near(v.duration, 60, 0.2, 'durée du match');
  ok(v.parts.length === 2 && v.parts[1].name === '2e mi-temps', JSON.stringify(v.parts));
  near(v.parts[1].start, 30, 0.1, 'début de la 2e mi-temps');
  ok(fs.statSync(out).size < (fs.statSync(h1()).size + fs.statSync(h2()).size) * 1.05, 'pas de recompression');
  ok(psnr(out, 12, h1(), 12) > 30, '1re mi-temps intacte');
  const b = v.parts[1].start;
  const q = Math.max(...[-0.04, 0, 0.04].map((d) => psnr(out, b + 10 + d, h2(), 10)));
  ok(q > 30, `2e mi-temps intacte (${q} dB)`);
  ok(info(out).hasAudio, 'son conservé');

  // Coder dans la 2e mi-temps, puis ajouter un fichier d'un autre format
  await o.seek(40);
  await o.btn('Touche').click();
  await shows(async () => `${await page.locator('.tick.part').count()} ${await page.locator('.tl-part').count()}`, '2 1', 'mi-temps visibles sur la timeline');
  await o.shot('11-mitemps');
  const out2 = path.join(DIR, 'avec prolongation.mp4');
  fs.rmSync(out2, { force: true });
  await o.dialogs([odd()], out2);
  await page.locator('#bVideo').click();
  await page.getByText('Ajouter la suite du match').click();
  await page.locator('#joinGo').click();
  await page.waitForFunction(() => window.__ovalyse.P.ready && window.__ovalyse.S.project.video.parts?.length === 3, null, { timeout: 60000 });
  v = (await o.project()).video;
  near(v.duration, 90, 0.4, 'durée avec prolongation');
  ok(v.width === 1280 && v.height === 720, 'taille de la première vidéo');
  const i = (await o.project()).instances;
  ok(i.length === 1 && Math.abs(i[0].start - 35) < 0.05, 'l’action codée n’a pas bougé');
  const q2 = Math.max(...[-0.04, 0, 0.04].map((d) => psnr(out2, v.parts[2].start + 10 + d, odd(), 10)));
  ok(q2 > 25, `prolongation au bon endroit (${q2} dB)`);

  // Refuser d'écraser un original
  await o.dialogs([h1(), h2()], h1());
  await o.menu('importVideo');
  await page.locator('#joinGo').click();
  await page.getByText('autre nom que celui').waitFor();
  await page.getByText('Fermer').click();

  // Son AC3 : copie proposée, image inchangée
  const snd = path.join(DIR, 'tele avec son.mp4');
  fs.rmSync(snd, { force: true });
  await o.dialogs([ac3()], snd);
  await o.menu('importVideo');
  await page.getByText('Cette vidéo sera muette').waitFor();
  await o.shot('12-son');
  await page.getByRole('button', { name: 'Créer la copie' }).click();
  await page.waitForFunction(() => window.__ovalyse.S.project.video.name === 'tele avec son.mp4' && window.__ovalyse.P.ready);
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.__ovalyse.video.webkitAudioDecodedByteCount > 0);
  ok(info(snd).audioCodec === 'aac', 'son converti');
  ok(psnr(snd, 5, ac3(), 5) > 60, 'image inchangée');
});
