import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const journey = fileURLToPath(new URL('./doc-journey.mjs', import.meta.url));
test('standalone document journey exercises both owner assignments and four CLI languages', () => {
  const result = spawnSync(process.execPath, [journey], {
    env: { TMPDIR: tmpdir() }, encoding: 'utf8', timeout: 35000,
  });
  assert.equal(result.status, 0, result.stderr || String(result.error));
  assert.match(result.stdout, /ММЦ: A \(ru\).*Госуслуги: B \(uz\)/u);
  assert.match(result.stdout, /ММЦ: B \(tg\).*Госуслуги: A \(ky\)/u);
  assert.equal(result.stdout.match(/PID \d+/g)?.length, 18);
  assert.equal(result.stdout.match(/integrity_check=ok/g)?.length, 2);
  assert.match(result.stdout, /PASS: оба распределения/u);
});
