'use strict';
const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { pathToFileURL } = require('url');
const ff = require('./ffmpeg');

const isMac = process.platform === 'darwin';
if (process.env.OVALYSE_USERDATA) app.setPath('userData', process.env.OVALYSE_USERDATA);

let win = null;
let state = { dirty: false, title: 'Ovalyse' };
let closing = false;
let entering = false; // plein écran : animation d'entrée en cours
let quitting = false; // Mac : fermer la fenêtre ne quitte pas l'application, Cmd+Q si
let pendingFile = process.argv.slice(1).find((a) => a.endsWith('.ovalyse')) || null;

const VIDEO_EXT = ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi', 'mts', 'm2ts', 'ts', 'mpg', 'mpeg', 'wmv', 'flv', 'vob', 'mxf'];
const recovery = () => path.join(app.getPath('userData'), 'recuperation.json');

/** Écriture atomique : un plantage pendant l'enregistrement n'abîme pas le fichier existant. */
async function writeSafe(file, text) {
  const tmp = `${file}.${process.pid}.tmp`;
  await fsp.writeFile(tmp, text, 'utf8');
  await fsp.rename(tmp, file);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1480, height: 920, minWidth: 1080, minHeight: 680,
    backgroundColor: '#15181a', show: false, title: 'Ovalyse',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  win.loadFile(path.join(__dirname, '..', 'app', 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('close', async (e) => {
    if (closing || !state.dirty) return;
    e.preventDefault();
    send('close-request');
  });
  // Mac : le passage en plein écran est animé ; une sortie demandée avant la fin laisserait l'image agrandie.
  win.on('enter-html-full-screen', () => { entering = isMac; });
  win.on('enter-full-screen', () => { entering = false; });
  win.webContents.on('before-input-event', (e, i) => {
    if (!entering || i.key !== 'Escape') return;
    e.preventDefault();
    if (i.type === 'keyDown' && !i.isAutoRepeat) send('fullscreen');
  });
  win.on('leave-full-screen', () => { entering = false; send('fullscreen-left'); });
  win.on('closed', () => { win = null; ff.cancel(); });
}
const send = (cmd) => win && win.webContents.send('menu', cmd);

function buildMenu() {
  const item = (label, cmd, accelerator) => ({ label, accelerator, click: () => send(cmd) });
  const sep = { type: 'separator' };
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(isMac ? [{ label: 'Ovalyse', submenu: [{ role: 'about', label: 'À propos d’Ovalyse' }, sep, { role: 'hide', label: 'Masquer' }, { role: 'hideOthers', label: 'Masquer les autres' }, sep, { role: 'quit', label: 'Quitter Ovalyse' }] }] : []),
    { label: 'Fichier', submenu: [
      item('Nouveau projet', 'new', 'CmdOrCtrl+N'),
      item('Ouvrir un projet…', 'open', 'CmdOrCtrl+O'),
      sep,
      item('Enregistrer', 'save', 'CmdOrCtrl+S'),
      item('Enregistrer sous…', 'saveAs', 'CmdOrCtrl+Shift+S'),
      sep,
      item('Importer une ou plusieurs vidéos…', 'importVideo', 'CmdOrCtrl+I'),
      item('Ajouter une vidéo à la suite…', 'appendVideo'),
      item('Exporter la playlist en vidéo…', 'exportVideo', 'CmdOrCtrl+E'),
      item('Exporter les actions en CSV…', 'exportCsv'),
      sep,
      item('Enregistrer la fenêtre de codage…', 'saveTemplate'),
      item('Charger une fenêtre de codage…', 'loadTemplate'),
      item('Revenir au modèle rugby', 'resetTemplate'),
      ...(isMac ? [] : [sep, { role: 'quit', label: 'Quitter' }]),
    ] },
    { label: 'Édition', submenu: [
      item('Annuler', 'undo', 'CmdOrCtrl+Z'),
      item('Rétablir', 'redo', isMac ? 'Cmd+Shift+Z' : 'Ctrl+Y'),
      sep,
      { role: 'cut', label: 'Couper' }, { role: 'copy', label: 'Copier' }, { role: 'paste', label: 'Coller' }, { role: 'selectAll', label: 'Tout sélectionner' },
    ] },
    { label: 'Affichage', submenu: [
      item('Codage', 'modeCode', 'CmdOrCtrl+1'),
      item('Playlists', 'modePlaylist', 'CmdOrCtrl+2'),
      item('Statistiques', 'modeStats', 'CmdOrCtrl+3'),
      sep,
      item('Vidéo en plein écran', 'fullscreen', isMac ? 'Ctrl+Cmd+F' : 'F11'),
      { role: 'toggleDevTools', label: 'Outils de développement', visible: !app.isPackaged },
    ] },
    ...(isMac ? [{ label: 'Fenêtre', submenu: [{ role: 'minimize', label: 'Placer dans le Dock' }, { role: 'close', label: 'Fermer' }] }] : []),
    { label: 'Aide', submenu: [item('Raccourcis clavier', 'help', 'F1')] },
  ]));
}

const handle = (ch, fn) => ipcMain.handle(ch, async (_e, ...a) => {
  try { return { ok: true, value: await fn(...a) }; }
  catch (err) { return { ok: false, error: String(err && err.message || err) }; }
});
const progress = (p) => { if (win) { win.webContents.send('progress', p); win.setProgressBar(p >= 1 ? -1 : p); } };

handle('pickVideo', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Importer une ou plusieurs vidéos', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Vidéos', extensions: VIDEO_EXT }, { name: 'Tous les fichiers', extensions: ['*'] }] });
  return r.canceled || !r.filePaths.length ? null : r.filePaths;
});
handle('probe', async (file) => {
  await fsp.access(file);
  const info = await ff.probe(file);
  return { ...info, audioOk: ff.readableAudio(info), url: pathToFileURL(file).href, name: path.basename(file) };
});
handle('join', async (files) => {
  const p = path.parse(files[0]);
  const r = await dialog.showSaveDialog(win, { title: 'Enregistrer le match assemblé', defaultPath: path.join(p.dir, `${p.name} - match complet.mp4`), filters: [{ name: 'MP4', extensions: ['mp4'] }] });
  if (r.canceled) return null;
  if (files.some((f) => path.resolve(f).toLowerCase() === path.resolve(r.filePath).toLowerCase())) throw new Error('Choisissez un autre nom que celui d’une des vidéos d’origine.');
  try { return { path: r.filePath, ...(await ff.join(files, r.filePath, progress)) }; } finally { win && win.setProgressBar(-1); }
});
handle('convert', async (file, opts) => {
  const p = path.parse(file);
  const r = await dialog.showSaveDialog(win, { title: 'Enregistrer la vidéo convertie', defaultPath: path.join(p.dir, `${p.name} - ${opts?.audioOnly ? 'avec son' : 'converti'}.mp4`), filters: [{ name: 'MP4', extensions: ['mp4'] }] });
  if (r.canceled) return null;
  if (path.resolve(r.filePath) === path.resolve(file)) throw new Error('Choisissez un autre nom que celui de la vidéo d’origine.');
  try { await ff.convert(file, r.filePath, progress, opts); } finally { win && win.setProgressBar(-1); }
  return r.filePath;
});

async function readProject(file) {
  const project = JSON.parse(await fsp.readFile(file, 'utf8'));
  // Si le projet et la vidéo ont été déplacés ensemble, on retrouve la vidéo à côté du projet.
  if (project.video && !fs.existsSync(project.video.path) && project.video.rel) {
    const alt = path.resolve(path.dirname(file), project.video.rel);
    if (fs.existsSync(alt)) project.video.path = alt;
  }
  return { file, project };
}
handle('openProject', async (file) => {
  if (!file) {
    const r = await dialog.showOpenDialog(win, { title: 'Ouvrir un projet', properties: ['openFile'], filters: [{ name: 'Projet Ovalyse', extensions: ['ovalyse'] }] });
    if (r.canceled) return null;
    file = r.filePaths[0];
  }
  return readProject(file);
});
handle('saveProject', async (project, file, suggested) => {
  if (!file) {
    const r = await dialog.showSaveDialog(win, { title: 'Enregistrer le projet', defaultPath: suggested, filters: [{ name: 'Projet Ovalyse', extensions: ['ovalyse'] }] });
    if (r.canceled) return null;
    file = r.filePath;
  }
  if (project.video) project.video.rel = path.relative(path.dirname(file), project.video.path);
  await writeSafe(file, JSON.stringify(project));
  await fsp.rm(recovery(), { force: true });
  return file;
});
handle('saveRecovery', (data) => writeSafe(recovery(), JSON.stringify(data)));
handle('loadRecovery', async () => (fs.existsSync(recovery()) ? JSON.parse(await fsp.readFile(recovery(), 'utf8')) : null));
/** Met de côté un travail récupéré, sous forme de projet normal, pour pouvoir en ouvrir un autre. */
handle('archiveRecovery', async (project) => {
  const dir = process.env.OVALYSE_USERDATA || app.getPath('documents');
  const stamp = new Date().toLocaleString('sv-SE').replace(/:/g, '-');
  const file = path.join(dir, `Ovalyse - travail récupéré ${stamp}.ovalyse`);
  await writeSafe(file, JSON.stringify(project));
  await fsp.rm(recovery(), { force: true });
  return file;
});
handle('clearRecovery', () => fsp.rm(recovery(), { force: true }));

handle('saveText', async (text, suggested, name, ext) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: suggested, filters: [{ name, extensions: [ext] }] });
  if (r.canceled) return null;
  await writeSafe(r.filePath, text);
  return r.filePath;
});
handle('openText', async (name, ext) => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name, extensions: [ext] }] });
  return r.canceled ? null : fsp.readFile(r.filePaths[0], 'utf8');
});
handle('pickExport', async (mode, suggested) => {
  if (mode === 'single') {
    const r = await dialog.showSaveDialog(win, { title: 'Exporter la playlist', defaultPath: suggested, filters: [{ name: 'Vidéo MP4', extensions: ['mp4'] }] });
    return r.canceled ? null : r.filePath;
  }
  const r = await dialog.showOpenDialog(win, { title: 'Dossier où enregistrer les clips', properties: ['openDirectory', 'createDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});
handle('exportClips', async (spec) => {
  if (spec.mode === 'single' && path.resolve(spec.out) === path.resolve(spec.video)) throw new Error('Choisissez un autre nom que celui de la vidéo du match.');
  try { return await ff.exportClips(spec, progress); } finally { win && win.setProgressBar(-1); }
});
handle('cancelJob', () => ff.cancel());
handle('fullscreenReady', async () => { for (let i = 0; i < 80 && entering; i++) await new Promise((r) => setTimeout(r, 50)); });
handle('reveal', (f) => shell.showItemInFolder(f));
handle('askSave', async () => (await dialog.showMessageBox(win, {
  type: 'warning', message: 'Enregistrer les modifications du projet ?', detail: 'Sans enregistrement, les dernières modifications seront perdues.',
  buttons: ['Enregistrer', 'Ne pas enregistrer', 'Annuler'], defaultId: 0, cancelId: 2, noLink: true,
})).response);
handle('startupFile', () => { const f = pendingFile; pendingFile = null; return f; });

ipcMain.on('state', (_e, s) => {
  state = s;
  if (!win) return;
  win.setTitle(s.title);
  if (isMac) win.setDocumentEdited(s.dirty);
});
ipcMain.on('stay', () => { quitting = false; });
ipcMain.on('closeNow', () => { closing = true; if (win) win.close(); });

app.on('open-file', (e, file) => { e.preventDefault(); if (win) send(`open:${file}`); else pendingFile = file; });

if (!process.env.OVALYSE_USERDATA && !app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_e, argv) => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
    const f = argv.find((a) => a.endsWith('.ovalyse'));
    if (f) send(`open:${f}`);
  });
  app.whenReady().then(() => {
    buildMenu();
    createWindow();
    app.on('activate', () => { if (!win) { closing = false; state.dirty = false; createWindow(); } });
  });
  app.on('before-quit', () => { quitting = true; });
  app.on('window-all-closed', () => { if (!isMac || quitting) app.quit(); });
}
