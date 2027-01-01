'use strict';
// Prépare les vidéos d'essai puis lance les parcours : trois à la fois, un seul sur les petites machines en ligne.
const { spawn } = require('child_process');
const path = require('path');
const { match, mute, avi } = require('./lib');
match(); mute(); avi();
const wanted = process.argv.slice(2);
const list = ['long', 'playlist', 'stats', 'mitemps', 'projet', 'codage'].filter((n) => !wanted.length || wanted.includes(n));
const one = (n) => new Promise((r) => {
  const p = spawn(process.execPath, [path.join(__dirname, `app-${n}.js`)], { stdio: 'inherit' });
  const t = setTimeout(() => { console.log(`ÉCHEC ${n} : délai dépassé`); p.kill(); }, process.env.CI ? 400000 : 100000);
  p.on('close', (c) => { clearTimeout(t); r(c); });
});
let failed = false;
const worker = async () => { while (list.length) if (await one(list.shift())) failed = true; };
Promise.all(Array.from({ length: process.env.CI ? 1 : 3 }, worker)).then(() => process.exit(failed ? 1 : 0));
