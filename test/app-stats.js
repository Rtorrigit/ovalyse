'use strict';
// Statistiques, petit écran, plein écran et récupération.
const fs = require('fs');
const path = require('path');
const { suite, match, DIR } = require('./lib');

suite('stats', async ({ start, ok, near }) => {
  const L = (...n) => n.map((x) => ({ g: { Nous: 'Équipe', Adversaire: 'Équipe', Gagné: 'Résultat', Perdu: 'Résultat', 'À revoir': '' }[x], n: x }));
  const I = (id, code, color, a, b, ...l) => ({ id, code, color, btn: null, start: a, end: b, labels: L(...l), note: '' });
  let o = await start('stats');
  const base = await o.project();
  const file = path.join(DIR, 'stats.ovalyse');
  fs.writeFileSync(file, JSON.stringify({
    ...base,
    video: { path: match(), name: 'match.mp4', duration: 60, parts: [{ name: '1re mi-temps', start: 0, dur: 30 }, { name: '2e mi-temps', start: 30, dur: 30 }] },
    instances: [
      I('m1', 'Mêlée', '#e0913a', 5, 6, 'Nous', 'Gagné'), I('m2', 'Mêlée', '#e0913a', 10, 11, 'Nous', 'Gagné'), I('m3', 'Mêlée', '#e0913a', 35, 36, 'Nous', 'Perdu', 'À revoir'), I('m4', 'Mêlée', '#e0913a', 40, 41, 'Adversaire', 'Gagné'),
      I('t1', 'Touche', '#d9b63c', 20, 21, 'Nous', 'Perdu'), I('p1', 'Possession Nous', '#2f7fd6', 0, 15), I('p2', 'Possession Adv.', '#c8453b', 15, 20),
    ],
  }));
  await o.dialogs(file, null);
  await o.menu('open');
  await o.page.waitForFunction(() => window.__ovalyse.P.ready);
  const { page } = o;
  await page.locator('#mStats').click();
  const row = async (n) => (await page.locator(`tr[data-row="${n}"] td`).allTextContents()).join('|').replace(/\s/g, ' ');
  // Nombre | Durée | Nous Adversaire | Gagné Perdu | À revoir
  ok(await row('Mêlée') === '4|0:04|3|1|3|1|1', `ligne Mêlée ${await row('Mêlée')}`);
  ok(await row('Total') === '7|0:25|4|1|3|2|1', `ligne Total ${await row('Total')}`);
  const share = await page.locator('.share-key').innerText();
  ok(/75 %/.test(share) && /25 %/.test(share), `possession ${share}`);
  await o.shot('13-stats');

  // Clic sur un chiffre : clips, lecture à la suite, playlist
  await page.locator('tr[data-row="Mêlée"] td').nth(4).locator('button').click();
  ok((await page.locator('#stTitle').textContent()) === 'Mêlée, Gagné (3)', await page.locator('#stTitle').textContent());
  await o.shot('14-stats-clips');
  await page.locator('#stPlay').click();
  const seen = [];
  for (const id of ['m1', 'm2', 'm4']) { await page.waitForFunction((x) => document.querySelector('.st-act.now')?.dataset.act === x, id, { timeout: 5000 }); seen.push(id); }
  await page.waitForFunction(() => window.__ovalyse.video.paused && !document.querySelector('.st-act.now'));
  near(await o.st(() => window.__ovalyse.now()), 41, 0.05, 'fin de la lecture à la suite');
  await page.locator('#stAdd').click();
  await page.getByText('Nouvelle playlist…').click();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__ovalyse.S.project.playlists[0]?.clips.length === 3);
  ok(seen.length === 3, 'trois clips lus');

  // Filtres et pourcentages
  await page.locator('#stPart').selectOption({ label: '2e mi-temps' });
  ok(await row('Mêlée') === '2|0:02|1|1|1|1|1', `2e mi-temps ${await row('Mêlée')}`);
  await page.locator('#stPart').selectOption('');
  await page.locator('#stLabel').selectOption({ label: 'Seulement « Nous »' });
  ok(await row('Mêlée') === '3|0:03|3|–|2|1|1', `mêlées à nous ${await row('Mêlée')}`);
  await page.locator('#stPct').click();
  ok(await row('Mêlée') === '3|0:03|100 %|–|67 %|33 %|33 %'.replace(/\s/g, ' '), `pourcentages ${await row('Mêlée')}`);
  const n = (await o.project()).instances.length;
  await page.keyboard.press('Delete');
  await page.keyboard.press('m');
  ok((await o.project()).instances.length === n, 'aucun codage ni suppression par accident dans cet écran');
  const csv = path.join(DIR, 'stats.csv');
  await o.dialogs(null, csv);
  await page.locator('#stCsv').click();
  await page.getByText('Statistiques exportées').waitFor();
  ok(/"Mêlée";3;3,0;3;0;2;1;1/.test(fs.readFileSync(csv, 'utf8')), 'contenu du fichier Excel');

  // Petit écran : tous les boutons visibles ; plein écran : messages visibles
  await page.locator('#mCode').click();
  await o.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1366, 700));
  await page.waitForTimeout(400);
  const vis = await o.st(() => { const c = document.querySelector('.cw').getBoundingClientRect(); const a = [...document.querySelectorAll('.cb')]; return [a.filter((b) => b.getBoundingClientRect().bottom <= c.bottom + 1).length, a.length]; });
  ok(vis[0] === vis[1], `boutons visibles : ${vis}`);
  await o.shot('15-petit-ecran');
  await page.locator('#mStats').click();
  await page.waitForTimeout(200);
  ok(await o.st(() => { const b = document.querySelector('#cFull').getBoundingClientRect(); const s = document.querySelector('#stage').getBoundingClientRect(); return b.right <= s.right && document.querySelector('#cPlay').offsetWidth >= 40; }), 'commandes du lecteur entières');
  await o.shot('16-stats-petit');
  await page.locator('#cFull').click();
  await page.waitForFunction(() => document.fullscreenElement?.contains(document.querySelector('#toasts')));
  await o.menu('fullscreen');
  await page.waitForFunction(() => !document.fullscreenElement && document.body.contains(document.querySelector('#toasts')));

  // Plantage pendant une possession en cours
  await page.locator('#mCode').click();
  await o.seek(45);
  await page.keyboard.press('a');
  await page.keyboard.press('Space');
  await page.waitForTimeout(6000);
  await o.quit();

  // Au redémarrage, ouverture d'un autre projet : les deux travaux existent toujours
  const other = path.join(DIR, 'autre match.ovalyse');
  fs.writeFileSync(other, JSON.stringify({ ...base, instances: [] }));
  const data = o.data;
  for (const f of fs.readdirSync(data)) if (f.endsWith('.ovalyse')) fs.rmSync(path.join(data, f));
  o = await start('stats', { keep: true, args: [other] });
  await o.page.getByText('Travail non enregistré retrouvé').waitFor();
  await o.shot('17-recuperation');
  await o.page.getByRole('button', { name: 'Ouvrir « autre match »' }).click();
  await o.page.waitForFunction((p) => window.__ovalyse.S.path === p, other);
  const kept = fs.readdirSync(data).find((f) => f.endsWith('.ovalyse'));
  const saved = JSON.parse(fs.readFileSync(path.join(data, kept), 'utf8'));
  const pos = saved.instances.at(-1);
  ok(pos.code === 'Possession Nous' && pos.end - pos.start > 1.5, `possession en cours conservée : ${pos.start} à ${pos.end}`);
  await o.quit();
});
