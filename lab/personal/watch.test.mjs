import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { makePrivateDir } from './assistant.mjs';
import { words } from './words.mjs';

const cli = fileURLToPath(new URL('./cli.mjs', import.meta.url));
const at = (time) => `2032-03-01T${time}Z`;
const starts = {
  ru: 'Живу в Москве, ищу работу',
  uz: 'Moskvada yashayman, ish izlayapman',
  tg: 'Дар Маскав зиндагӣ мекунам, кор меҷӯям',
  ky: 'Москвада жашайм, жумуш издеп жүрөм',
};

for (const [lang, start] of Object.entries(starts)) {
  test(`${lang}: watch catches up, delivers while stdin stays open, and stops at EOF`, async (t) => {
    const dir = makePrivateDir();
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    function run(owner, time, input, ...flags) {
      const child = spawnSync(process.execPath, [cli, dir, owner, lang, '--json', '--now', at(time), ...flags], {
        input, encoding: 'utf8', timeout: 5000,
      });
      assert.equal(child.status, 0, child.stderr || String(child.error));
      const [meta, ...messages] = child.stdout.trim().split('\n').map(JSON.parse);
      assert.equal(meta.owner, owner);
      return messages;
    }
    function seed(owner) {
      const [question, scheduled] = run(owner, '09:00', `${start}\n/remind ${at('09:10')}\n`);
      assert.equal(question.code, 'workplace');
      assert.equal(scheduled.code, 'scheduled');
      return { id: scheduled.id, at: scheduled.at, text: question.text };
    }
    const missed = seed('A');
    const otherOwner = seed('B');
    const due = (item) => ({ code: 'due', text: words[lang].due, items: [item] });

    // Override only the child clock; the CLI uses its real timer. mtime updates atomically.
    const clock = join(dir, 'clock');
    writeFileSync(clock, '');
    function setClock(time) {
      const second = Date.parse(at(time)) / 1000;
      utimesSync(clock, second, second);
    }
    setClock('09:15');
    const preload = `import { statSync } from 'node:fs'; Date.now = () => statSync(${JSON.stringify(clock)}).mtimeMs;`;
    const child = spawn(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(preload)}`,
      cli, dir, 'A', 'ru', '--json', '--watch'], { timeout: 8000, stdio: ['pipe', 'pipe', 'inherit'] });
    const closed = once(child, 'close');
    const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
    try {
      const read = async () => {
        const line = await lines.next();
        assert.equal(line.done, false, 'CLI stopped before the expected output');
        return JSON.parse(line.value);
      };
      child.stdin.write(`/remind ${at('09:20')}\n`);
      assert.deepEqual(await read(), { owner: 'A', pid: child.pid, dir });
      assert.deepEqual(await read(), due(missed), 'startup catch-up must precede input replies');
      const scheduled = await read();
      assert.equal(scheduled.code, 'scheduled');
      assert.equal(scheduled.at, at('09:20'));

      await delay(1200); // At least one real poll before the reminder is due; no input is sent.
      setClock('09:20');
      assert.deepEqual(await read(), due({ id: scheduled.id, at: scheduled.at, text: missed.text }));
      await delay(1200); // Empty polls after delivery must also stay silent.
      child.stdin.end();
      assert.deepEqual(await closed, [0, null], 'EOF must let the CLI exit without a live timer');
      assert.equal((await lines.next()).done, true, 'unexpected extra output');
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill();
      await closed;
    }

    assert.deepEqual(run('A', '09:25', '', '--watch'), [], 'restart must not reissue delivered items');
    assert.deepEqual(run('B', '09:25', ''), [], 'without watch there is no automatic delivery');
    assert.deepEqual(run('B', '09:25', '/due\n'), [due(otherOwner)], 'B still has its own reminder');
  });
}
