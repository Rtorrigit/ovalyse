'use strict';
// Match de 80 minutes : navigation, zoom et export loin dans la vidéo.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { suite, match, info, frame, DIR, FF } = require('./lib');

suite('long', async ({ start, ok, near }) => {
  const f = path.join(DIR, 'match-80min.mp4');
  if (!fs.existsSync(f)) execFileSync(FF, ['-y', '-loglevel', 'error', '-stream_loop', '79', '-i', match(), '-c', 'copy', f]);
  const o = await start('long');
  const { page } = o;
  await o.video(f);
  near(await o.st(() => window.__ovalyse.P.dur), 4800, 5, 'durée');
  const names = ['Mêlée', 'Touche', 'Ruck', 'Plaquage', 'Essai', 'Carton'];
  let worst = 0;
  for (let i = 0; i < 12; i++) {
    const t0 = Date.now();
    await o.seek(200 + i * 380);
    worst = Math.max(worst, Date.now() - t0);
    await o.btn(names[i % 6]).click();
  }
  console.log(`saut le plus lent : ${worst} ms`);
  ok(worst < 1500, 'navigation rapide');
  ok((await o.project()).instances.length === 12, '12 actions');
  await o.shot('08-long');
  await page.locator('#zoom').fill('100');
  await page.waitForTimeout(100);
  const x = await o.st(() => { const r = document.querySelector('.tl-ph').getBoundingClientRect(); return r.left > 170 && r.left < innerWidth; });
  ok(x, 'curseur visible après zoom maximal');
  ok(await page.locator('.tick').count() < 60, 'règle légère');
  await o.shot('09-long-zoom');
  await page.locator('.inst').last().scrollIntoViewIfNeeded();
  await page.keyboard.press('ControlOrMeta+a');
  await page.locator('#tlAdd').click();
  await page.getByText('Nouvelle playlist…').click();
  await page.keyboard.press('Enter');
  await page.locator('#mList').click();
  const out = path.join(DIR, 'export-long.mp4');
  fs.rmSync(out, { force: true });
  await o.dialogs(null, out);
  const want = (await o.project()).playlists[0].clips.reduce((s, c) => s + c.end - c.start, 0);
  await page.locator('#plExport').click();
  const t0 = Date.now();
  await page.locator('#expGo').click();
  await page.getByText('Vidéo exportée').waitFor({ timeout: 150000 });
  console.log(`export de ${Math.round(want)} s de clips en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  near(info(out).duration, want, 0.6, 'durée export');
  frame(out, want - 1, path.join(DIR, 'x-long.png'));

  // Annuler un export ne laisse pas de fichier
  const no = path.join(DIR, 'export-annule.mp4');
  fs.rmSync(no, { force: true });
  await o.dialogs(null, no);
  await page.locator('#plExport').click();
  await page.locator('#expGo').click();
  await page.locator('dialog progress').waitFor();
  await page.waitForTimeout(700);
  await page.locator('dialog').getByRole('button', { name: 'Annuler' }).click();
  await page.getByText('Traitement annulé').waitFor();
  ok(!fs.existsSync(no) && !fs.existsSync(`${no}.partiel.mp4`), 'aucun fichier après annulation');
});
