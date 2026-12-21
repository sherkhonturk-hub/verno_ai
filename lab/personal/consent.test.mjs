import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { closeSync, openSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { makePrivateDir, openAssistant, SESSION_TTL_MS } from './assistant.mjs';

const start = Date.parse('2032-03-01T09:00Z');
const remind = '/remind 2032-03-01T10:00Z';
const phrases = {
  ru: ['Как снять недорогую комнату?', 'Нужна работа', 'Да', 'Нет'],
  uz: ['Arzonroq xonani ijaraga olmoqchiman', 'Ishlamoqchiman', 'Ha', 'Yo‘q'],
  tg: ['Чӣ тавр ҳуҷраи арзон иҷора гирам?', 'Кор меҷӯям', 'Ҳа', 'Не'],
  ky: ['Арзаныраак бөлмөнү ижарага алгым келет', 'Иштегим келет', 'Ооба', 'Жок'],
};
function fixture(t, lang) {
  const dir = makePrivateDir();
  const path = join(dir, 'personal.sqlite');
  let time = start;
  const bots = new Set();
  t.after(() => { for (const bot of bots) bot.close(); rmSync(dir, { recursive: true, force: true }); });
  return { dir, path, shift: (ms) => { time += ms; }, open(owner = 'A', clock = () => time) {
    const bot = openAssistant(dir, owner, lang, clock);
    bots.add(bot);
    return { ...bot, close() { bot.close(); bots.delete(bot); } };
  } };
}
const code = (bot, input, expected) => assert.equal(bot.say(input).code, expected, input);

for (const [lang, [offer, work, yes, no]] of Object.entries(phrases)) {
  test(`${lang}: no-case offer cannot survive create/forget ABA or an intervening no-write turn`, (t) => {
    const f = fixture(t, lang);
    const a = f.open();
    const other = f.open();
    code(a, offer, 'confirm_housing');
    code(other, work, 'region');
    code(other, '/forget', 'confirm_forget');
    code(other, yes, 'forgotten');
    code(a, yes, 'unknown');
    for (const [input, expected] of [[no, 'unknown'], ['/help', 'doc_help'], ['…', 'unknown'], [yes, 'unknown']]) {
      code(a, offer, 'confirm_housing');
      code(other, input, expected);
      code(a, yes, 'unknown');
      assert.equal(a.say('/memory').memory.case, null);
    }
  });

  test(`${lang}: refusal/replacement consume shared consent; foreign input and background polling do not`, (t) => {
    const f = fixture(t, lang);
    const a = f.open();
    const other = f.open();
    const foreign = f.open('B');
    code(a, work, 'region');
    code(a, remind, 'scheduled');
    const before = a.say('/memory').memory;
    code(a, '/forget', 'confirm_forget');
    code(other, no, 'unknown');
    code(a, yes, 'unknown');
    assert.deepEqual(a.say('/memory').memory, before);
    code(a, '/forget', 'confirm_forget');
    code(other, '/forget', 'confirm_forget');
    code(a, yes, 'unknown'); // The replacement nonce cannot authorize the old session.
    code(other, yes, 'unknown'); // A's intervening input consumed the replacement, too.
    code(other, '/forget', 'confirm_forget');
    code(foreign, no, 'unknown');
    assert.equal(a.pollDue().code, 'none_due');
    code(other, yes, 'forgotten');
    code(a, yes, 'unknown');
    code(other, yes, 'unknown');
    assert.deepEqual(other.say('/memory').memory, { case: null, parent: null, reports: [], reminders: [] });
  });
}

test('rollback of a turn does not revive consent, and ordinary no-offer input does not write', (t) => {
  const f = fixture(t, 'ru');
  const a = f.open();
  const bad = f.open('A', () => { throw new Error('test clock failure'); });
  const db = new DatabaseSync(f.path);
  t.after(() => db.close());
  const version = () => db.prepare('PRAGMA data_version').get().data_version;
  const before = version();
  code(a, '/help', 'doc_help');
  code(a, '…', 'unknown');
  assert.equal(version(), before);
  code(a, '/forget', 'memory_empty');
  code(a, 'Как снять недорогую комнату?', 'confirm_housing');
  assert.throws(() => bad.say('…'), /test clock failure/);
  code(a, 'Да', 'unknown');
  assert.equal(a.say('/memory').memory.case, null);
});

test('opening version 2 fails without rewriting the database', (t) => {
  const f = fixture(t, 'ru');
  closeSync(openSync(f.path, 'wx', 0o600));
  const db = new DatabaseSync(f.path);
  t.after(() => db.close());
  db.exec('CREATE TABLE legacy (code TEXT); INSERT INTO legacy VALUES (\'synthetic\'); PRAGMA user_version=2');
  assert.throws(() => f.open(), { code: 'UNSUPPORTED_LAB_DATABASE' });
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 2);
  assert.equal(db.prepare('SELECT code FROM legacy').get().code, 'synthetic');
});

test('expiry boundary, clock rollback and graceful reopen cannot accept old consent', (t) => {
  const f = fixture(t, 'ru');
  let a = f.open();
  const offer = phrases.ru[0];
  code(a, offer, 'confirm_housing');
  f.shift(SESSION_TTL_MS);
  code(a, 'Да', 'unknown');
  code(a, offer, 'confirm_housing');
  f.shift(-1);
  code(a, 'Да', 'unknown');
  code(a, offer, 'confirm_housing');
  a.close();
  a = f.open();
  code(a, 'Да', 'unknown');
  code(a, offer, 'confirm_housing');
  code(a, 'Да', 'region');
});

const cli = fileURLToPath(new URL('./cli.mjs', import.meta.url));
async function session(t, dir) {
  const proc = spawn(process.execPath, [cli, dir, 'A', 'ru', '--json', '--now', '2032-03-01T09:00Z'],
    { stdio: ['pipe', 'pipe', 'inherit'], timeout: 6000 });
  const exited = once(proc, 'exit');
  t.after(async () => { proc.kill('SIGKILL'); await exited; });
  const lines = createInterface({ input: proc.stdout })[Symbol.asyncIterator]();
  const read = async () => JSON.parse((await lines.next()).value);
  const meta = await read();
  return { pid: meta.pid, async say(input) { proc.stdin.write(`${input}\n`); return (await read()).code; },
    async crash() { proc.kill('SIGKILL'); await exited; } };
}

test('two live CLI processes share cancellation; a crashed session cannot grant consent after restart', { timeout: 9000 }, async (t) => {
  const dir = makePrivateDir();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const a = await session(t, dir);
  const b = await session(t, dir);
  assert.notEqual(a.pid, b.pid);
  assert.equal(await a.say('Нужна работа'), 'region');
  assert.equal(await a.say(remind), 'scheduled');
  assert.equal(await a.say('/forget'), 'confirm_forget');
  assert.equal(await b.say('Нет'), 'unknown');
  assert.equal(await a.say('Да'), 'unknown');
  assert.equal(await a.say('/forget'), 'confirm_forget');
  await a.crash();
  const restarted = await session(t, dir);
  assert.notEqual(restarted.pid, a.pid);
  assert.equal(await restarted.say('Да'), 'unknown');
  assert.equal(await restarted.say('Что дальше?'), 'region');
  assert.equal(await restarted.say('/forget'), 'confirm_forget');
  assert.equal(await restarted.say('Да'), 'forgotten');
});
