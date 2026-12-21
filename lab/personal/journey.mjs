import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { makePrivateDir } from './assistant.mjs';
import { compare } from './compare.mjs';

const cli = fileURLToPath(new URL('./cli.mjs', import.meta.url));
const at = (time) => `2032-03-01T${time}Z`;
const cases = {
  work: { input: ['Добрый день, подскажите, с чего мне начать поиск работы в Москве?', 'Живу в Москве'],
    startCodes: ['region', 'workplace'], question: 'workplace', answer: 'Рабочее место в Подмосковье', fact: 'work_mo', doubt: 'Возможно, в области, ещё не решил' },
  housing: { input: ['Как снять недорогую комнату?', 'Да', 'Живу в Подмосковье'],
    startCodes: ['confirm_housing', 'region', 'host'], question: 'host', answer: 'У родственников', fact: 'host_family', doubt: 'Может быть, у родственников' },
};

function snapshot(dir) {
  const db = new DatabaseSync(join(dir, 'personal.sqlite'), { readOnly: true });
  try { return ['person', 'reminder', 'case_revision'].map((name) => db.prepare(`SELECT * FROM ${name} ORDER BY 1`).all()); }
  finally { db.close(); }
}

function journey(aTopic, bTopic) {
  const dir = makePrivateDir();
  const pids = new Set();
  function session(owner, time, lines, expected) {
    const processResult = spawnSync(process.execPath, [cli, dir, owner, 'ru', '--json', '--now', at(time)], {
      env: { TMPDIR: tmpdir() }, input: `${lines.join('\n')}\n`, encoding: 'utf8', timeout: 5000,
    });
    assert.equal(processResult.status, 0, processResult.stderr || String(processResult.error));
    const [meta, ...messages] = processResult.stdout.trim().split('\n').map(JSON.parse);
    assert.equal(meta.owner, owner);
    assert.equal(meta.dir, dir);
    assert.equal(pids.has(meta.pid), false);
    pids.add(meta.pid);
    assert.deepEqual(messages.map(({ code }) => code), expected);
    console.log(`\n${owner} · PID ${meta.pid} · ${time} UTC`);
    for (const [i, line] of lines.entries()) {
      const { text, code, id, items } = messages[i];
      console.log(`  Человек: ${line}\n  VERNO: ${text} [${code}]${id ? ` #${id}` : ''}`);
      for (const item of items ?? []) console.log(`    #${item.id} ${item.at} — ${item.text}`);
    }
    return messages;
  }
  try {
    console.log(`\n=== Новая база: A — ${aTopic === 'work' ? 'работа' : 'жильё'}, Б (B) — ${bTopic === 'work' ? 'работа' : 'жильё'} ===`);
    const a = cases[aTopic];
    const b = cases[bTopic];
    const first = session('A', '09:00', [...a.input, `/remind ${at('09:20')}`], [...a.startCodes, 'scheduled']);
    const second = session('B', '09:01', [...b.input, `/remind ${at('09:25')}`], [...b.startCodes, 'scheduled']);
    const aId = first.at(-1).id;
    const bId = second.at(-1).id;
    assert.notEqual(aId, bId);
    const before = snapshot(dir);
    assert.deepEqual(before[0].map(({ topic, question, fact }) => [topic, question, fact]), [[aTopic, a.question, null], [bTopic, b.question, null]]);
    assert.deepEqual(before[1].map(({ owner, status }) => [owner, status]), [['A', 'scheduled'], ['B', 'scheduled']]);
    const reversed = session('B', '09:20', ['Что дальше?', b.doubt, `/cancel ${aId}`, '/cancel 999999', '/due'],
      [b.question, 'unknown', 'not_cancelled', 'not_cancelled', 'none_due']);
    assert.deepEqual(reversed[2], reversed[3], 'foreign and absent cancellation must be indistinguishable');
    assert.deepEqual(snapshot(dir), before);
    const aDue = session('A', '09:20', ['Что дальше?', a.doubt, '/due', '/due', a.answer],
      [a.question, 'unknown', 'due', 'none_due', a.fact]);
    assert.deepEqual(aDue[2].items, [{ id: aId, at: at('09:20'), text: aDue[0].text }]);
    const afterA = snapshot(dir);
    assert.deepEqual(afterA[0][1], before[0][1]);
    assert.deepEqual(afterA[1][1], before[1][1]);
    assert.deepEqual(afterA[1].map(({ status }) => status), ['delivered', 'scheduled']);
    const bDue = session('B', '09:25', ['Что дальше?', '/due', '/due', b.answer], [b.question, 'due', 'none_due', b.fact]);
    assert.deepEqual(bDue[1].items, [{ id: bId, at: at('09:25'), text: bDue[0].text }]);
    session('B', '09:30', ['Что дальше?', '/due'], [b.fact, 'none_due']);
    session('A', '09:30', ['Что дальше?', '/due'], [a.fact, 'none_due']);
    const after = snapshot(dir);
    assert.deepEqual(after[0].map(({ fact, question, step }) => [fact, question, step]), [[a.fact, null, 3], [b.fact, null, 3]]);
    assert.deepEqual(after[1].map(({ status }) => status), ['delivered', 'delivered']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const sample = [{ lang: 'ru', kind: 'housing', text: cases.housing.input[0] }];
const rules = (await compare('rules', sample)).cases[0];
const hybrid = (await compare('hybrid', sample)).cases[0];
assert.deepEqual([rules.code, rules.mlUsed, hybrid.code, hybrid.mlUsed, hybrid.unsafeWrite],
  ['unknown', false, 'confirm_housing', true, false]);
console.log(`Проверка реплики про комнату: правила → ${rules.code}; модель → ${hybrid.code}, без записи до «да».`);
journey('work', 'housing');
journey('housing', 'work');
console.log('\nPASS: два сценария после перезапуска, чужих отмен и повторной выдачи нет.');
