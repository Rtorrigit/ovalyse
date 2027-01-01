'use strict';
const fs = require('fs');
const path = require('path');
const { suite, match, DIR } = require('./lib');

suite('codage', async ({ start, ok, near, shows }) => {
  const o = await start('codage');
  const { page } = o;
  await o.shot('01-accueil');
  await o.video(match());
  near(await o.st(() => window.__ovalyse.P.dur), 60, 0.1, 'durée');

  // Bouton à durée prédéfinie
  await o.seek(20);
  await o.btn('Mêlée').click();
  let p = await o.project();
  ok(p.instances.length === 1, 'une action');
  near(p.instances[0].start, 15, 0.05, 'début mêlée');
  near(p.instances[0].end, 32, 0.05, 'fin mêlée');

  // Labels : un seul par groupe
  await o.btn('Gagné').click();
  await o.btn('Perdu').click();
  await o.btn('Nous').click();
  p = await o.project();
  ok(p.instances[0].labels.map((l) => l.n).join() === 'Perdu,Nous', `labels ${JSON.stringify(p.instances[0].labels)}`);

  // Bouton marche/arrêt pendant la lecture, puis groupe exclusif
  await o.seek(30);
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.__ovalyse.video.currentTime > 30.2);
  await o.btn('Possession Nous').click();
  await shows(() => page.locator('.cb.running').count(), 1, 'bouton en cours');
  await page.waitForTimeout(1200);
  await o.btn('Possession Adv.').click();
  p = await o.project();
  ok(p.instances.length === 2, 'la possession adverse arrête la nôtre');
  near(p.instances[1].end - p.instances[1].start, 1.3, 0.6, 'durée possession');
  await page.waitForTimeout(700);
  await o.btn('Possession Adv.').click();
  await page.keyboard.press('Space');
  p = await o.project();
  ok(p.instances.length === 3, 'arrêt au second clic');
  await shows(() => page.locator('.cb.running').count(), 0, 'plus de bouton en cours');

  // Raccourci clavier
  await o.seek(45);
  await page.keyboard.press('p');
  p = await o.project();
  ok(p.instances[3].code === 'Plaquage', 'raccourci P');
  await o.shot('02-codage');

  // Timeline : sélection, bord tiré, début/fin, duplication, suppression, annuler
  const id = p.instances[0].id;
  const el = page.locator(`.inst[data-id="${id}"]`);
  await el.click();
  ok(await o.st(() => window.__ovalyse.S.selection.size) === 1, 'sélection');
  const b = await page.locator(`.inst[data-id="${id}"] i.r`).boundingBox();
  await page.mouse.move(b.x + 2, b.y + 8);
  await page.mouse.down();
  await page.mouse.move(b.x + 60, b.y + 8, { steps: 6 });
  await page.mouse.up();
  p = await o.project();
  ok(p.instances[0].end > 33, `bord droit rallongé : ${p.instances[0].end}`);
  await o.seek(17);
  await page.keyboard.press('i');
  await o.seek(28);
  await page.keyboard.press('o');
  p = await o.project();
  near(p.instances[0].start, 17, 0.03, 'début ici');
  near(p.instances[0].end, 28, 0.03, 'fin ici');
  await page.locator('#tlDup').click();
  ok((await o.project()).instances.length === 5, 'dupliquée');
  await page.keyboard.press('Delete');
  ok((await o.project()).instances.length === 4, 'supprimée');
  await page.keyboard.press('ControlOrMeta+z');
  await o.menu('undo');
  await page.waitForFunction(() => window.__ovalyse.S.project.instances.length !== 4);
  await o.menu('redo');
  await page.waitForFunction(() => window.__ovalyse.S.project.instances.length === 4);

  // Double-clic : lit l'action et s'arrête à la fin
  const pl = p.instances.find((i) => i.code === 'Plaquage');
  await o.st((x) => { const i = window.__ovalyse.S.project.instances.find((y) => y.id === x); i.end = i.start + 1; }, pl.id);
  await page.locator(`.inst[data-id="${pl.id}"]`).dblclick();
  await page.waitForFunction(() => !window.__ovalyse.video.paused);
  await page.waitForFunction(() => window.__ovalyse.video.paused);
  near(await o.st(() => window.__ovalyse.video.currentTime), pl.start + 1, 0.05, 'arrêt en fin d’action');

  // Zoom et cadre de sélection
  await page.locator('#zoom').fill('60');
  await shows(() => o.st(() => document.querySelector('.tl-in').offsetWidth > document.querySelector('.tl').clientWidth * 1.5), true, 'zoom');
  await page.getByText('Tout voir').click();
  const tl = await page.locator('#tl').boundingBox();
  await page.mouse.move(tl.x + tl.width - 20, tl.y + 24);
  await page.mouse.down();
  await page.mouse.move(tl.x + 175, tl.y + 140, { steps: 5 });
  await page.mouse.up();
  ok(await o.st(() => window.__ovalyse.S.selection.size) >= 3, 'cadre de sélection');

  // Modification des boutons
  await page.locator('#bEdit').click();
  await page.getByText('+ Bouton', { exact: true }).click();
  await page.locator('#bName').fill('Ballon porté');
  await page.locator('#bName').press('Tab');
  await page.waitForTimeout(50);
  await page.locator('#b_lag').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('9');
  await page.keyboard.press('Tab');
  await page.waitForTimeout(50);
  await page.keyboard.type('w');
  await page.keyboard.press('Tab');
  await page.waitForTimeout(50);
  let nb = (await o.project()).buttons.at(-1);
  ok(nb.name === 'Ballon porté' && nb.lag === 9 && nb.key === 'W', `nouveau bouton ${JSON.stringify(nb)}`);
  await o.btn('Mêlée').scrollIntoViewIfNeeded();
  const m = await o.btn('Mêlée').boundingBox();
  await page.mouse.move(m.x + 20, m.y + 10);
  await page.mouse.down();
  await page.mouse.move(m.x + 120, m.y + 60, { steps: 5 });
  await page.mouse.up();
  const moved = (await o.project()).buttons.find((x) => x.name === 'Mêlée');
  ok(moved.x > 60 && moved.y > 110, `bouton déplacé ${moved.x},${moved.y}`);
  await page.locator('#bName').fill('Mêlée fermée');
  await page.locator('#bName').press('Tab');
  ok((await o.project()).instances[0].code === 'Mêlée fermée', 'les actions suivent le nouveau nom');
  await page.locator('#bMode').selectOption('toggle');
  await o.shot('03-edition-boutons');
  await page.locator('#bEdit').click();
  await o.seek(50);
  await page.keyboard.press('w');
  ok((await o.project()).instances.at(-1).code === 'Ballon porté', 'le nouveau bouton code');

  // Liste, filtres, note, envoi vers une playlist
  await page.getByRole('tab', { name: /^Actions/ }).click();
  await page.locator('#f_code').selectOption('Plaquage');
  await shows(() => page.locator('.act').count(), 1, 'filtre par code');
  await page.locator('.act').click();
  await page.locator('.detail textarea').fill('Bon placement');
  await page.locator('.detail .chips button', { hasText: 'Adversaire' }).click();
  const pq = (await o.project()).instances.find((i) => i.code === 'Plaquage');
  ok(pq.note === 'Bon placement' && pq.labels[0]?.n === 'Adversaire', `note et label en un seul clic ${JSON.stringify(pq)}`);
  await page.locator('#f_code').selectOption('');
  await page.locator('#selAll').click();
  await o.shot('04-liste');
  await page.locator('#actAdd').click();
  await page.getByText('Nouvelle playlist…').click();
  await page.locator('dialog input').fill('Causerie');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__ovalyse.S.project.playlists.length === 1);
  p = await o.project();
  ok(p.playlists[0].clips.length === p.instances.length, 'toutes les actions dans la playlist');

  // Match entier : 1 000 actions doivent rester fluides
  const ms = await o.st(() => {
    const S = window.__ovalyse.S;
    const keep = S.project.instances;
    S.project.instances = Array.from({ length: 1000 }, (_, i) => ({ ...keep[i % keep.length], id: `t${i}`, start: (i * 7) % 55, end: ((i * 7) % 55) + 3 }));
    const t = performance.now();
    document.querySelector('.tabs .tab').click();
    document.body.offsetHeight;
    const d = performance.now() - t;
    S.project.instances = keep;
    document.querySelectorAll('.tabs .tab')[1].click();
    return d;
  });
  console.log(`affichage de 1000 actions : ${Math.round(ms)} ms`);
  ok(ms < 250, 'fluidité');

  // CSV
  const csv = path.join(DIR, 'actions.csv');
  await o.dialogs(null, csv);
  await o.menu('exportCsv');
  await page.getByText('Actions exportées').waitFor();
  const txt = fs.readFileSync(csv, 'utf8');
  ok(txt.startsWith('\ufeff"N°"') && txt.includes('Bon placement') && txt.split('\r\n').length === p.instances.length + 1, 'contenu CSV');

  // Modèle de boutons
  const tpl = path.join(DIR, 'modele.ovaboutons');
  await o.dialogs(tpl, tpl);
  await o.menu('saveTemplate');
  await page.getByText('Fenêtre de codage enregistrée').waitFor();
  const before = (await o.project()).buttons.length;
  await o.menu('loadTemplate');
  await page.getByText('Fenêtre de codage chargée').waitFor();
  ok((await o.project()).buttons.length === before, 'modèle rechargé');
});
