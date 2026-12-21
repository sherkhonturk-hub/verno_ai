import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { makePrivateDir, openAssistant } from './assistant.mjs';
import { GUARD_WINDOW, inputLines } from './input-lines.mjs';
import { usedModel } from './local-model.mjs';

const clock = () => Date.parse('2032-03-01T09:00Z');
const cases = {
  ru: ['К.О.Д', 'Нужен ИНН', 'Мне угрожают', 'Да', 'код', 'инн', 'снилс'],
  uz: ['K․O․D', 'INN kerak', 'Menga tahdid', 'Ha', 'kod', 'inn', 'snils'],
  tg: ['Р·А·М·З', 'ИНН лозим аст', 'Ба ман таҳдид', 'Ҳа', 'рамз', 'инн', 'снилс'],
  ky: ['К—О—Д', 'ИНН керек', 'Мени коркутуп', 'Ооба', 'коду', 'инн', 'снилс'],
};
function fixture(t, lang) {
  const dir = makePrivateDir();
  const calls = [];
  const bot = openAssistant(dir, 'A', lang, clock, 'hybrid', { transport: (request) => { calls.push(request); } });
  t.after(() => { bot.close(); rmSync(dir, { recursive: true, force: true }); });
  return { ...bot, calls };
}
function guarded(bot, input, code, forbidden) {
  const result = bot.say(input);
  assert.equal(result.code, code);
  assert.equal(usedModel(result), false);
  assert.ok(result.text.length < 512 && !result.text.includes(forbidden));
}
for (const [lang, [splitCode, name, sos, yes, code, inn, snils]] of Object.entries(cases)) {
  test(`${lang}: modifier apostrophes at either edge and inside markers block both models`, (t) => {
    const a = fixture(t, lang);
    assert.equal(a.say(name).code, 'inn_goal');
    const remind = '/remind 2032-03-01T10:00Z';
    assert.equal(a.say(remind).code, 'scheduled');
    const before = a.say('/memory').memory;
    for (const mark of [code, inn, snils, 'sms', 'смс', 'otp']) {
      for (const quote of ['\u02bb', '\u02bc']) {
        const split = [...mark].join(quote);
        for (const suspect of [`${quote}${mark}`, `${mark}${quote}`, `${quote}${mark}${quote}`,
          split, `${quote}${split}${quote}`]) {
          guarded(a, suspect, 'privacy', suspect);
          assert.deepEqual(a.say('/memory').memory, before);
        }
      }
    }
    guarded(a, `\u02bb${sos}\u02bc \u02bc${code}\u02bb`, 'sos', sos);
    guarded(a, yes, 'unknown', yes);
    assert.equal(a.say(remind).code, 'duplicate');
    assert.deepEqual(a.say('/memory').memory, before);
    assert.deepEqual(a.calls, []);
  });

  if (lang === 'uz') test('uz: modifier apostrophes inside Uzbek service phrases keep their spelling', (t) => {
    for (const quote of ['\u02bb', '\u02bc']) {
      const a = fixture(t, lang);
      guarded(a, `Gosuslugi bo${quote}yicha yordam kerak`, 'gos_goal', 'bo' + quote);
      assert.deepEqual(a.calls, []);
    }
  });

  test(`${lang}: split code markers stay private but safe service names still work`, (t) => {
    const a = fixture(t, lang);
    const before = a.say('/memory').memory;
    for (const input of [`«${splitCode}»`, 'S.M.S', 'O/T/P', 'И.Н.Н: маркер']) {
      guarded(a, input, 'privacy', input);
      assert.deepEqual(a.say('/memory').memory, before);
    }
    assert.equal(a.say(name).code, 'inn_goal');
    const named = a.say('/memory').memory;
    guarded(a, `${name}: маркер`, 'privacy', 'маркер');
    assert.deepEqual(a.say('/memory').memory, named);
    assert.deepEqual(a.calls, []);
  });

  test(`${lang}: overlong input prioritizes crisis and cannot run a command or reach either model`, (t) => {
    const a = fixture(t, lang);
    assert.equal(a.say(name).code, 'inn_goal');
    assert.equal(a.say('/remind 2032-03-01T10:00Z').code, 'scheduled');
    const before = a.say('/memory').memory;
    const pad = '!'.repeat(70_000);
    for (const [raw, expected] of [[`${sos}${'!'.repeat(510)}`, 'sos'],
      [`${pad}${sos}`, 'sos'], [`${sos} ${splitCode}${pad}`, 'sos'],
      [`${splitCode}${pad}`, 'privacy'], [`/forget${pad}`, 'input_too_long']]) {
      guarded(a, raw, expected, splitCode);
      assert.equal(a.say(yes).code, 'unknown');
      assert.deepEqual(a.say('/memory').memory, before);
    }
    assert.deepEqual(a.calls, []);
  });
}

test('stream retains only bounded windows and keeps split CRLF and UTF-8 framing', async () => {
  const head = 'H'.repeat(GUARD_WINDOW);
  const tail = 'T'.repeat(GUARD_WINDOW);
  const token = Buffer.from('ҳа');
  const stream = Readable.from([Buffer.from(head), Buffer.from('middle'.repeat(100_000)),
    Buffer.from(`${tail}\r`), Buffer.from('\n'), token.subarray(0, 1), token.subarray(1)]);
  assert.deepEqual(await Array.fromAsync(inputLines(stream)), [`${head}\n${tail}`, 'ҳа']);
});

test('CLI rejects a multi-chunk line once, preserves crisis at its ends and resumes framing at CRLF', (t) => {
  const dir = makePrivateDir();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cli = fileURLToPath(new URL('./cli.mjs', import.meta.url));
  const pad = '!'.repeat(130_000);
  const result = spawnSync(process.execPath, [cli, dir, 'A', 'ru', '--json', '--now', '2032-03-01T09:00Z'], {
    input: `SOS${pad}\r\n${pad}Мне угрожают\r\n/forget${pad}\nДа\r/memory`, encoding: 'utf8', timeout: 5000,
  });
  assert.equal(result.status, 0, result.stderr);
  const [, ...outputs] = result.stdout.trim().split('\n').map(JSON.parse);
  assert.deepEqual(outputs.map(({ code }) => code), ['sos', 'sos', 'input_too_long', 'unknown', 'memory']);
  assert.equal(outputs.at(-1).memory.case, null);
  assert.ok(result.stdout.length < 4000);
});
