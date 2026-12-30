'use strict';
const fs = require('fs');
const path = require('path');
const { suite, match, info, frame, DIR } = require('./lib');

suite('playlist', async ({ start, ok, near }) => {
  const o = await start('playlist');
  const { page } = o;
  await o.video(match());
  for (const [t, n] of [[10, 'Plaquage'], [25, 'Touche'], [40, 'En-avant']]) { await o.seek(t); await o.btn(n).click(); }
  await page.keyboard.press('ControlOrMeta+a');
  await page.locator('#tlAdd').click();
  await page.getByText('Nouvelle playlist…').click();
  await page.keyboard.press('Enter');
  await page.getByText('Ouvrir la playlist').click();
  const clips = async () => (await o.project()).playlists[0].clips;
  const titles = async () => (await clips()).map((c) => c.title.split(' ')[0]).join();
  ok(await titles() === 'Plaquage,Touche,En-avant', 'ordre chronologique');

  // Ordre : glisser le 3e en tête
  const g = await page.locator('.clip .grip').nth(2).boundingBox();
  const f = await page.locator('.clip').first().boundingBox();
  await page.mouse.move(g.x + 5, g.y + 8);
  await page.mouse.down();
  await page.mouse.move(f.x + 30, f.y + 4, { steps: 8 });
  await page.mouse.up();
  ok(await titles() === 'En-avant,Plaquage,Touche', `après glisser : ${await titles()}`);

  // Cocher / décocher
  await page.locator('.clip input').nth(2).click();
  ok((await clips())[2].enabled === false, 'clip décoché');

  // Ajuster : sans modifier l'action codée d'origine
  await page.locator('.clip').nth(1).click();
  const src = (await o.project()).instances[0];
  const h = await page.locator('#trimE').boundingBox();
  await page.mouse.move(h.x + 6, h.y + 10);
  await page.mouse.down();
  await page.mouse.move(h.x + 86, h.y + 10, { steps: 6 });
  await page.mouse.up();
  let c = (await clips())[1];
  ok(c.end > src.end + 0.5, `clip rallongé : ${c.end}`);
  ok((await o.project()).instances[0].end === src.end, 'action d’origine inchangée');
  await page.locator('#clipStart').fill('0:08');
  await page.locator('#clipStart').press('Tab');
  await page.locator('#clipEnd').fill('0:11');
  await page.locator('#clipEnd').press('Tab');
  c = (await clips())[1];
  ok(c.start === 8 && c.end === 11, `saisie des temps ${c.start}-${c.end}`);

  // Dupliquer, couper, retirer, annuler
  await page.locator('#clipDup').click();
  ok((await clips()).length === 4, 'clip dupliqué');
  await o.seek(9.5);
  await page.locator('#clipSplit').click();
  ok((await clips()).length === 5 && (await clips())[2].end === 9.5 && (await clips())[3].start === 9.5, 'clip coupé');
  await page.locator('.clip').nth(3).hover();
  await page.locator('.clip').nth(3).getByText('Retirer').click();
  await page.locator('.clip').nth(2).hover();
  await page.locator('.clip').nth(2).getByText('Retirer').click();
  ok((await clips()).length === 3, 'clips retirés');

  // Dessins à 9 s
  await page.locator('.clip').nth(1).click();
  await o.seek(9);
  const ink = await page.locator('#ink').boundingBox();
  const at = (x, y) => [ink.x + ink.width * x, ink.y + ink.height * y];
  const stroke = async (tool, a, b) => {
    await page.locator(`[data-tool=${tool}]`).click();
    await page.mouse.move(...at(...a));
    await page.mouse.down();
    await page.mouse.move(...at(...b), { steps: 5 });
    await page.mouse.up();
  };
  const tools = [['arrow', [0.1, 0.2], [0.4, 0.3]], ['arrowDash', [0.1, 0.4], [0.4, 0.5]], ['line', [0.1, 0.6], [0.3, 0.6]], ['tbar', [0.1, 0.7], [0.3, 0.75]], ['pen', [0.5, 0.2], [0.6, 0.4]], ['ellipse', [0.6, 0.5], [0.75, 0.6]], ['rect', [0.8, 0.1], [0.95, 0.3]], ['zone', [0.5, 0.7], [0.9, 0.9]]];
  for (const t of tools) await stroke(...t);
  await page.locator('[data-tool=text]').click();
  await page.mouse.click(...at(0.45, 0.05));
  await page.locator('.textedit').fill('Monter ensemble');
  await page.keyboard.press('Enter');
  c = (await clips())[1];
  ok(c.anns.length === 1 && c.anns[0].shapes.length === 9, `9 formes sur un seul dessin : ${c.anns.map((a) => a.shapes.length)}`);
  near(c.anns[0].t, 9, 0.02, 'instant du dessin');
  await page.locator('[data-tool=select]').click();
  await page.mouse.move(...at(0.2, 0.6));
  await page.mouse.down();
  await page.mouse.move(...at(0.2, 0.64), { steps: 4 });
  await page.mouse.up();
  c = (await clips())[1];
  near(c.anns[0].shapes[2].a[1], 0.64, 0.02, 'forme déplacée');
  await o.shot('05-playlist');
  await page.keyboard.press('Delete');
  ok((await clips())[1].anns[0].shapes.length === 8 && (await clips()).length === 3, 'Suppr retire la forme, pas le clip');

  // Lecture : pause sur le dessin puis reprise et enchaînement
  await page.locator('.ann input').fill('1');
  await page.locator('.ann input').press('Tab');
  await page.locator('.clip').nth(1).dblclick();
  await page.waitForFunction(() => window.__ovalyse.E.freeze);
  near(await o.st(() => window.__ovalyse.now()), 9, 0.05, 'arrêt sur le dessin');
  await page.waitForFunction(() => !window.__ovalyse.E.freeze && !window.__ovalyse.video.paused);
  await page.waitForFunction(() => window.__ovalyse.video.paused && !window.__ovalyse.E.active);
  near(await o.st(() => window.__ovalyse.now()), 11, 0.05, 'fin du clip');
  await o.st(() => { const l = window.__ovalyse.S.project.playlists[0].clips; l[0].end = l[0].start + 1; });
  await page.locator('#plPlay').click();
  const second = (await clips())[1].id;
  await page.waitForFunction((id) => window.__ovalyse.S.clipId === id, second);
  await page.waitForFunction(() => window.__ovalyse.E.freeze);
  await page.waitForFunction(() => !window.__ovalyse.E.active, null, { timeout: 15000 });
  ok(await o.st(() => window.__ovalyse.S.clipId) === second, 'le clip décoché n’est pas lu');

  // Export en une seule vidéo
  const out = path.join(DIR, 'export.mp4');
  fs.rmSync(out, { force: true });
  await o.dialogs(null, out);
  await page.locator('#plExport').click();
  await o.shot('06-export');
  await page.locator('#expGo').click();
  await page.getByText('Vidéo exportée').waitFor({ timeout: 45000 });
  const i = info(out);
  near(i.duration, 1 + 3 + 1, 0.15, 'durée export');
  ok(i.hasAudio, 'son présent');
  frame(out, 2.5, path.join(DIR, 'x-gel.png')); // clip 2, pendant la pause
  frame(match(), 9, path.join(DIR, 'x-attendu.png'));
  frame(out, 1.52, path.join(DIR, 'x-lecture.png'));

  // Dessin affiché pendant la lecture, sans pause
  await page.locator('.ann select').selectOption('0');
  const live = path.join(DIR, 'export-lecture.mp4');
  fs.rmSync(live, { force: true });
  await o.dialogs(null, live);
  await page.locator('#plExport').click();
  await page.locator('#expGo').click();
  await page.waitForFunction(() => !document.querySelector('dialog'), null, { timeout: 45000 });
  near(info(live).duration, 1 + 3, 0.15, 'durée sans pause');
  frame(live, 2.5, path.join(DIR, 'x-live-avec.png'));
  frame(live, 3.5, path.join(DIR, 'x-live-sans.png'));

  // Plein écran
  await page.locator('#cFull').click();
  await page.waitForFunction(() => document.fullscreenElement);
  await page.locator('.clip.cur').count();
  await page.keyboard.press('PageUp');
  ok(await o.st(() => window.__ovalyse.S.project.playlists[0].clips[0].id === window.__ovalyse.S.clipId), 'clip précédent en plein écran');
  await page.waitForTimeout(400);
  await o.shot('07-plein-ecran');
  await o.menu('fullscreen');
  await page.waitForFunction(() => !document.fullscreenElement);

  // Export un fichier par clip
  const dir = path.join(DIR, 'separes');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir);
  await o.dialogs(dir, null);
  await page.locator('#plExport').click();
  await page.locator('input[value=separate]').click();
  await page.locator('#expGo').click();
  await page.getByText('2 vidéos exportées').waitFor({ timeout: 45000 });
  ok(fs.readdirSync(dir).join() === '01 - En-avant.mp4,02 - Plaquage.mp4', fs.readdirSync(dir).join());
});
