'use strict';
const fs = require('fs');
const path = require('path');
const { suite, match, mute, avi, info, DIR } = require('./lib');

suite('projet', async ({ start, ok, near }) => {
  // Enregistrer, rouvrir
  const file = path.join(DIR, 'essai.ovalyse');
  fs.rmSync(file, { force: true });
  let o = await start('projet');
  await o.video(match());
  await o.seek(20);
  await o.btn('Touche').click();
  await o.dialogs(null, file);
  await o.menu('save');
  await o.page.getByText('Projet enregistré').waitFor();
  ok(await o.st(() => !window.__ovalyse.S.dirty), 'plus de modification en attente');
  await o.menu('new');
  await o.page.waitForFunction(() => !window.__ovalyse.S.project.instances.length);
  await o.dialogs(file, null);
  await o.menu('open');
  await o.page.waitForFunction(() => window.__ovalyse.S.project.instances.length === 1 && window.__ovalyse.P.ready);

  // Fermeture brutale : le travail non enregistré est récupéré
  await o.seek(40);
  await o.btn('Essai').click();
  await o.page.waitForTimeout(2200);
  await o.quit();
  o = await start('projet', { keep: true });
  await o.page.waitForFunction(() => window.__ovalyse.S.project.instances.length === 2 && window.__ovalyse.P.ready);
  ok(await o.st(() => window.__ovalyse.S.dirty), 'récupération signalée comme non enregistrée');

  // Fermeture normale : proposition d'enregistrer
  await o.dialogs(null, null, 0);
  const closed = o.app.waitForEvent('close');
  if (process.platform === 'darwin') await o.app.evaluate(({ app }) => { app.quit(); });
  else await o.app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].close(); });
  await closed;
  ok(JSON.parse(fs.readFileSync(file, 'utf8')).instances.length === 2, 'enregistré à la fermeture');

  // Mac : le bouton rouge ferme la fenêtre, l'icône du Dock la rouvre, et Cmd+Q refusé laisse tout en place
  if (process.platform === 'darwin') {
    o = await start('projet-mac');
    const shut = o.page.waitForEvent('close');
    await o.app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].close(); });
    await shut;
    const again = o.app.waitForEvent('window');
    await o.app.evaluate(({ app }) => { app.emit('activate'); });
    await o.adopt(await again);
    await o.video(match());
    await o.btn('Essai').click();
    await o.page.waitForFunction(() => window.__ovalyse.S.dirty);
    await o.page.waitForTimeout(300);
    await o.dialogs(null, null, 2);
    await o.app.evaluate(({ app }) => { app.quit(); });
    await o.page.waitForTimeout(1000);
    ok(await o.st(() => window.__ovalyse.S.project.instances.length) === 1, 'rien de perdu après « Annuler »');
    await o.quit();
  }

  // Projet et vidéo déplacés ensemble ; puis vidéo absente
  const d = path.join(DIR, 'deplace');
  fs.rmSync(d, { recursive: true, force: true });
  fs.mkdirSync(d);
  const prj = JSON.parse(fs.readFileSync(file, 'utf8'));
  prj.video.path = 'Z:\\absent\\match.mp4';
  prj.video.rel = 'match.mp4';
  fs.copyFileSync(match(), path.join(d, 'match.mp4'));
  fs.writeFileSync(path.join(d, 'p.ovalyse'), JSON.stringify(prj));
  o = await start('projet2', { args: [path.join(d, 'p.ovalyse')] });
  await o.page.waitForFunction(() => window.__ovalyse.P.ready);
  ok((await o.project()).video.path === path.join(d, 'match.mp4'), 'vidéo retrouvée à côté du projet');
  prj.video.rel = 'rien.mp4';
  fs.writeFileSync(path.join(d, 'q.ovalyse'), JSON.stringify(prj));
  await o.menu(`open:${path.join(d, 'q.ovalyse')}`);
  await o.page.getByText('Vidéo introuvable').waitFor();
  await o.dialogs(match(), null, 1);
  await o.page.getByText('Localiser la vidéo').click();
  await o.page.waitForFunction(() => window.__ovalyse.P.ready);
  ok((await o.project()).instances.length === 2, 'actions conservées après localisation');

  // Fichier de projet abîmé
  fs.writeFileSync(path.join(d, 'casse.ovalyse'), '{"x":1}');
  await o.menu(`open:${path.join(d, 'casse.ovalyse')}`);
  await o.page.getByText('n’est pas un projet Ovalyse').waitFor();
  await o.page.getByText('Fermer').click();

  // Format non lisible : conversion
  await o.menu('new');
  await o.page.waitForFunction(() => !window.__ovalyse.S.project.instances.length);
  const conv = path.join(DIR, 'converti.mp4');
  fs.rmSync(conv, { force: true });
  await o.dialogs(avi(), conv);
  await o.menu('importVideo');
  await o.page.getByRole('button', { name: 'Convertir' }).click();
  await o.page.waitForFunction(() => window.__ovalyse.P.ready, null, { timeout: 40000 });
  near(info(conv).duration, 10, 0.2, 'durée convertie');

  // Vidéo sans son : export
  await o.video(mute());
  await o.page.waitForFunction(() => window.__ovalyse.S.project.video.name === 'muet.mp4');
  await o.seek(8);
  await o.btn('Ruck').click();
  await o.page.keyboard.press('ControlOrMeta+a');
  await o.page.locator('#tlAdd').click();
  await o.page.getByText('Nouvelle playlist…').click();
  await o.page.keyboard.press('Enter');
  await o.page.locator('#mList').click();
  const out = path.join(DIR, 'export-muet.mp4');
  fs.rmSync(out, { force: true });
  await o.dialogs(null, out);
  await o.page.locator('#plExport').click();
  await o.page.locator('#expGo').click();
  await o.page.getByText('Vidéo exportée').waitFor({ timeout: 40000 });
  near(info(out).duration, 8, 0.15, 'export sans son');
  o.errors.splice(0, o.errors.length, ...o.errors.filter((e) => !/ERR_FILE_NOT_FOUND|Failed to load resource/.test(e)));
});
