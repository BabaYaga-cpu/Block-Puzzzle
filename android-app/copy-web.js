// Copies the game from the repository root into www/, where Capacitor picks it up.
const fs = require('node:fs');
const path = require('node:path');

const FILES = ['index.html', 'battle.js', 'battle-online.js', 'missions.js', 'bpads.js', 'bpiap.js', 'bpaccount.js', 'build-config.js'];
const www = path.join(__dirname, 'www');

fs.rmSync(www, { recursive: true, force: true });
fs.mkdirSync(www);
for (const file of FILES) fs.copyFileSync(path.join(__dirname, '..', file), path.join(www, file));
console.log('Copied ' + FILES.join(', ') + ' into www/');
