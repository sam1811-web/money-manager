// Every file the page loads must be stored for offline use, and must exist.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

test('offline: the stored file list matches the page', () => {
  const list = [...read('sw.js').match(/const FILES = \[([\s\S]*?)\]/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const used = [...read('index.html').matchAll(/(?:src|href)="([^"#]+)"/g)].map((m) => m[1]);
  // The iPhone home-screen icon is kept by the phone, so the app doesn't store it.
  for (const f of used.filter((x) => x !== 'icons/180.png')) assert.ok(list.includes(f), `${f} is missing from sw.js`);
  const icons = JSON.parse(read('manifest.webmanifest')).icons.map((i) => i.src);
  for (const f of [...list.filter((x) => x !== './'), ...icons]) assert.ok(fs.existsSync(path.join(root, f)), `${f} does not exist`);
});
