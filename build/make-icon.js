'use strict';
// Dessine build/icon.png (ballon de rugby et triangle de lecture).
const { _electron } = require('playwright-core');
const fs = require('fs');
const path = require('path');
(async () => {
  const app = await _electron.launch({ args: [path.join(__dirname, '..')], env: { ...process.env, OVALYSE_USERDATA: path.join(require('os').tmpdir(), 'ovalyse-icone') } });
  const page = await app.firstWindow();
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 1024;
    const g = c.getContext('2d');
    g.fillStyle = '#1d2124';
    g.beginPath(); g.roundRect(64, 64, 896, 896, 200); g.fill();
    g.translate(512, 512);
    g.rotate(-Math.PI / 5);
    g.fillStyle = '#f2b134';
    g.beginPath(); g.moveTo(-390, 0); g.bezierCurveTo(-230, -300, 230, -300, 390, 0); g.bezierCurveTo(230, 300, -230, 300, -390, 0); g.fill();
    g.strokeStyle = '#1d2124'; g.lineWidth = 26;
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(s * 235, -178); g.quadraticCurveTo(s * 165, 0, s * 235, 178); g.stroke(); }
    g.rotate(Math.PI / 5);
    g.fillStyle = '#1d2124';
    g.beginPath(); g.moveTo(-72, -112); g.lineTo(122, 0); g.lineTo(-72, 112); g.closePath(); g.fill();
    return c.toDataURL('image/png').split(',')[1];
  });
  fs.writeFileSync(path.join(__dirname, 'icon.png'), Buffer.from(b64, 'base64'));
  await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {});
})();
