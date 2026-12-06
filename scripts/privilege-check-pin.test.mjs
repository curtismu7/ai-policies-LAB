import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const dir = path.join(root, 'web/src/privilege-check');
const css = fs.readFileSync(path.join(dir, 'privilege-check.css'));
const actual = createHash('sha256').update(css).digest('hex');
const pin = fs.readFileSync(path.join(dir, 'privilege-check.css.sha256'), 'utf8');

test('vendored PrivilegeCheck CSS matches its lab-side pin', () => {
  assert.equal(pin, `${actual}  privilege-check.css\n`, 'regenerate with: shasum -a 256 web/src/privilege-check/privilege-check.css from its directory');
  assert.equal(actual, '1506bdb71d74f06e2aa06fa6a48e913c9e23716454ef55ece383de4d2c7e872b', 'da1b968c snapshot bytes');
});
