import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const dir = path.join(root, 'web/src/top-menu');
const sha = (file) => createHash('sha256').update(fs.readFileSync(path.join(dir, file))).digest('hex');

for (const pin of ['top-menu.sha256', 'top-menu.css.sha256']) test(`every required vendored TopMenu file matches ${pin}`, () => {
  const pins = Object.fromEntries(fs.readFileSync(path.join(dir, pin), 'utf8').split('\n')
    .filter((line) => /^[0-9a-f]{64}\s/.test(line)).map((line) => line.trim().split(/\s+/).reverse()));
  assert.deepEqual(Object.keys(pins).sort(), pin === 'top-menu.sha256' ? ['ReleaseNotes.jsx', 'ShellBar.jsx', 'TopMenu.jsx', 'pageScroll.js', 'top-menu.css'] : ['top-menu.css']);
  for (const [file, hash] of Object.entries(pins)) assert.equal(sha(file), hash, `${file} matches top-menu.sha256`);
  assert.equal(sha('top-menu.css'), '104829406a66f06fb57269963c0c386a31572af316b5b898f02e8bd258edc4ee', 'canonical ShellBar-era bytes');
});
