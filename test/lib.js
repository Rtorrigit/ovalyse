'use strict';
// Lance la vraie application avec un profil isolé et des boîtes de dialogue simulées.
const { _electron } = require('playwright-core');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert/strict');
const FF = require('ffmpeg-static');
const ROOT = path.join(__dirname, '..');
const DIR = path.join(os.tmpdir(), 'ovalyse-tests');
fs.mkdirSync(DIR, { recursive: true });

/** Vidéo de 60 s à 25 im/s ; chaque image est numérotée. */
function media(name, args) {
  const f = path.join(DIR, name);
  if (!fs.existsSync(f)) {
    const tmp = path.join(DIR, `${process.pid}-${name}`);
    execFileSync(FF, ['-y', '-loglevel', 'error', ...args, tmp]);
    fs.renameSync(tmp, f);
  }
  return f;
}
const SRC = ['-f', 'lavfi', '-i', 'testsrc=size=1280x720:rate=25:decimals=2:duration=60'];
const TONE = ['-f', 'lavfi', '-i', 'sine=440:r=48000:d=60'];
const match = () => media('match.mp4', [...SRC, ...TONE, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', '50', '-c:a', 'aac']);
const mute = () => media('muet.mp4', [...SRC, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-t', '20']);
const avi = () => media('ancien.avi', [...SRC, ...TONE, '-c:v', 'mpeg2video', '-q:v', '5', '-c:a', 'mp2', '-t', '10']);

async function launch(name, { keep = false, args = [] } = {}) {
  const data = path.join(DIR, `profil-${name}`);
  if (!keep) fs.rmSync(data, { recursive: true, force: true });
  fs.mkdirSync(data, { recursive: true });
  const exe = process.env.OVALYSE_EXE;
  const app = await _electron.launch({ ...(exe ? { executablePath: exe, args } : { args: [ROOT, ...args] }), env: { ...process.env, OVALYSE_USERDATA: data } });
  let page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.waitForFunction(() => window.__ovalyse);
  const o = {
    app, page, errors, data,
    dialogs: (open, save, box = 0) => app.evaluate(({ dialog }, [a, b, c]) => {
      dialog.showOpenDialog = async () => ({ canceled: !a, filePaths: a ? [].concat(a) : [] });
      dialog.showSaveDialog = async () => ({ canceled: !b, filePath: b });
      dialog.showMessageBox = async () => ({ response: c });
    }, [open, save, box]),
    menu: (cmd) => app.evaluate(({ BrowserWindow }, c) => BrowserWindow.getAllWindows()[0].webContents.send('menu', c), cmd),
    st: (fn, arg) => page.evaluate(fn, arg),
    project: () => page.evaluate(() => JSON.parse(JSON.stringify(window.__ovalyse.S.project))),
    seek: async (t) => { await page.evaluate((x) => window.__ovalyse.seek(x), t); await page.waitForFunction((x) => !window.__ovalyse.video.seeking && Math.abs(window.__ovalyse.video.currentTime - x) < 0.02, t); },
    video: async (f) => { await o.dialogs(f, null); await o.menu('importVideo'); await page.waitForFunction(() => window.__ovalyse.P.ready); },
    btn: (n) => page.locator('.cb', { hasText: new RegExp(`^${n}`) }).first(),
    shot: (n) => page.screenshot({ path: path.join(DIR, `${n}.png`) }),
    /** Mac : la fenêtre a été fermée puis rouverte. */
    adopt: async (p) => { page = o.page = p; await page.waitForFunction(() => window.__ovalyse); },
    quit: async () => { await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {}); },
  };
  return o;
}
async function suite(name, fn) {
  const t0 = Date.now();
  let n = 0;
  const ok = (c, msg) => { assert.ok(c, msg); n++; };
  /** L'écran se redessine juste après le clic : on attend la valeur voulue, 3 s au plus. */
  const shows = async (get, want, msg) => {
    const end = Date.now() + 3000;
    let v = await get();
    while (v !== want && Date.now() < end) { await new Promise((r) => setTimeout(r, 30)); v = await get(); }
    ok(v === want, `${msg} : ${v} au lieu de ${want}`);
  };
  const near = (a, b, tol, msg) => ok(Math.abs(a - b) <= tol, `${msg} : ${a} au lieu de ${b}`);
  const open = [];
  const start = async (...a) => { const o = await launch(...a); open.push(o); return o; };
  try {
    await fn({ start, ok, near, shows });
    for (const o of open) assert.deepEqual(o.errors, [], 'erreurs dans la console');
    console.log(`OK ${name} : ${n} vérifications, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  } catch (e) {
    console.log(`ÉCHEC ${name} après ${n} vérifications : ${e.stack}`);
    for (const o of open) { console.log('console :', o.errors); await o.shot(`echec-${name}`).catch(() => {}); }
    process.exitCode = 1;
  } finally { for (const o of open) await o.quit(); }
}
const info = (f) => { try { execFileSync(FF, ['-hide_banner', '-i', f], { stdio: 'pipe' }); } catch (e) { return require('../electron/plan').parseProbe(String(e.stderr)); } return null; };
const frame = (f, t, out) => execFileSync(FF, ['-y', '-loglevel', 'error', '-ss', String(t), '-i', f, '-frames:v', '1', out]);
module.exports = { suite, media, match, mute, avi, info, frame, DIR, FF };
