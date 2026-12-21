import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { makePrivateDir, SESSION_TTL_MS } from './assistant.mjs';
import { documentWords } from './document-words.mjs';

const cli = fileURLToPath(new URL('./cli.mjs', import.meta.url));
const roles = {
  mmc: {
    ru: ['Я уже подал заявление в московский ММЦ', 'Что дальше?', 'Результат открылся'],
    tg: ['Ба ММЦ-и Маскав ариза супоридам', 'Баъд чӣ кор кунам?', 'Натиҷа кушода шуд'],
  },
  gos: {
    uz: ['Gosuslugi bo‘yicha yordam kerak', 'Hisob ochyapman', 'SNILS tasdig‘ini yo‘qotdim va kira olmayapman', 'Ha', 'Keyin nima qilay?', 'Shaxsan', 'Uddaladim'],
    ky: ['Госуслуги боюнча жардам керек', 'Аккаунт ачып жатам', 'СНИЛС ырастоосун жоготтум жана кире албай жатам', 'Ооба', 'Кийинки кадам?', 'Жеке баруу', 'Ийгиликтүү болду'],
  },
};
const initial = { A: '2032-03-01T08:00Z', B: '2032-03-01T08:03Z' };
const due = { B: '2032-03-02T13:00Z', A: '2032-03-03T07:30Z' };
const after = '2032-03-03T08:00Z';
const tables = ['person', 'reminder', 'case_revision', 'suspended', 'document_report'];
const pids = new Set();

function journey(mmc, gos) {
  const dir = makePrivateDir();
  const path = join(dir, 'personal.sqlite');
  const [submitted, mmcNext, saw] = roles.mmc[mmc.lang];
  const [start, create, lost, yes, gosNext, inperson, done] = roles.gos[gos.lang];
  const steps = {
    [mmc.owner]: { ...mmc, next: mmcNext, ask: 'mmc_status', resumed: 'mmc_reported' },
    [gos.owner]: { ...gos, next: gosNext, ask: 'snils_offline', resumed: 'gos_create' },
  };
  function session(owner, time, turns, expected, watch = false) {
    const { lang } = steps[owner];
    const result = spawnSync(process.execPath, [cli, dir, owner, lang, '--json', '--now', time, ...(watch ? ['--watch'] : [])], {
      env: { TMPDIR: tmpdir() }, input: `${turns.join('\n')}\n`, encoding: 'utf8', timeout: 5000,
    });
    assert.equal(result.status, 0, result.stderr || String(result.error));
    const [meta, ...messages] = result.stdout.trim().split('\n').map(JSON.parse);
    assert.equal(meta.owner, owner);
    assert.equal(meta.dir, dir);
    assert.ok(Number.isInteger(meta.pid) && meta.pid > 0 && !pids.has(meta.pid));
    pids.add(meta.pid);
    assert.deepEqual(messages.map(({ code }) => code), expected);
    console.log(`\n${owner} (${lang}) · PID ${meta.pid} · ${time}`);
    for (const [index, response] of messages.entries()) {
      const input = turns[index - Number(watch)];
      if (input) console.log(`  Человек: ${input}`);
      console.log(`  VERNO${input ? '' : ' (таймер)'}: ${response.text} [${response.code}]${response.id ? ` #${response.id} · ${response.at}` : ''}`);
      for (const item of response.items ?? []) console.log(`    #${item.id} · ${item.at} · ${item.text}`);
    }
    return messages;
  }
  function read(run) {
    const db = new DatabaseSync(path, { readOnly: true });
    try { return run(db); } finally { db.close(); }
  }
  const snapshot = (owner) => read((db) => Object.fromEntries(tables.map((table) =>
    [table, db.prepare(`SELECT * FROM ${table} WHERE owner = ? ORDER BY 1, 2`).all(owner)])));
  try {
    assert.equal(existsSync(path), false);
    console.log(`\n=== Новая база · ММЦ: ${mmc.owner} (${mmc.lang}) · Госуслуги: ${gos.owner} (${gos.lang}) ===`);
    const first = {};
    for (const owner of ['A', 'B']) {
      const isMmc = owner === mmc.owner;
      const input = isMmc ? [submitted] : [start, create, lost, yes];
      const states = isMmc ? ['mmc_status'] : ['gos_goal', 'gos_create', 'confirm_snils', 'snils_offline'];
      const replies = session(owner, initial[owner], [...input, `/remind ${due[owner]}`, '/memory'], [...states, 'scheduled', 'memory']);
      const [, reminder, view] = replies.slice(-3);
      first[owner] = { id: reminder.id, text: replies.at(-3).text, memory: view.memory };
      assert.deepEqual(view.memory.reminders, [{ id: reminder.id, at: due[owner] }]);
      assert.equal(view.memory.case.question, steps[owner].ask);
      assert.equal(view.memory.case.region, null);
      assert.equal(view.memory.case.fact, isMmc ? 'submitted_moscow' : 'lost_no_login');
      assert.equal(view.memory.parent?.question ?? null, isMmc ? null : 'gos_create');
      assert.deepEqual(view.memory.reports, []);
    }
    assert.notEqual(first.A.id, first.B.id);
    assert.notEqual(due.A, due.B);
    const untouchedA = snapshot('A');
    for (const owner of ['B', 'A']) {
      assert.ok(Date.parse(due[owner]) - Date.parse(initial[owner]) > SESSION_TTL_MS);
      const { ask, next, lang } = steps[owner];
      const isMmc = owner === mmc.owner;
      const other = owner === 'A' ? 'B' : 'A';
      const reply = isMmc ? [saw] : [inperson, done];
      const result = session(owner, due[owner], [next, `/cancel ${first[other].id}`, '/cancel 999999', '/due', ...reply],
        ['due', ask, 'not_cancelled', 'not_cancelled', 'none_due', ...(isMmc ? ['mmc_reported'] : ['snils_inperson', 'returned'])], true);
      assert.equal(result[1].text, documentWords[lang][ask]);
      assert.equal(result[1].text, first[owner].text);
      assert.deepEqual(result[0].items, [{ id: first[owner].id, at: due[owner], text: result[1].text }]);
      assert.deepEqual(result[2], result[3]);
      if (owner === 'B') assert.deepEqual(snapshot('A'), untouchedA);
      if (!isMmc) assert.ok(result.at(-1).text.endsWith(documentWords[lang].gos_create));
    }
    for (const owner of ['B', 'A']) {
      const { next, resumed } = steps[owner];
      const [view] = session(owner, after, ['/memory', next, '/due'], ['memory', resumed, 'none_due']);
      assert.equal(view.memory.parent, null);
      assert.deepEqual(view.memory.reports, [owner === mmc.owner ? 'mmc_reported' : 'snils_reported']);
      assert.deepEqual(view.memory.reminders, []);
      if (owner === gos.owner) assert.deepEqual(view.memory.case, first[owner].memory.parent);
      else assert.equal(view.memory.case.fact, 'user_saw_mmc_result');
      assert.deepEqual(snapshot(owner).reminder.map(({ status }) => status), ['delivered']);
    }
    const beforeForget = snapshot(mmc.owner);
    session(gos.owner, after, ['/forget', yes], ['confirm_forget', 'forgotten']);
    assert.ok(Object.values(snapshot(gos.owner)).every((rows) => rows.length === 0));
    assert.deepEqual(snapshot(mmc.owner), beforeForget);
    const [gone] = session(gos.owner, after, ['/memory', '/due', yes], ['memory', 'none_due', 'unknown']);
    assert.deepEqual(gone.memory, { case: null, parent: null, reports: [], reminders: [] });
    session(mmc.owner, after, [mmcNext, '/due'], ['mmc_reported', 'none_due']);
    read((db) => {
      assert.deepEqual(db.prepare('PRAGMA integrity_check').all().map(({ integrity_check }) => integrity_check), ['ok']);
      assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    });
    console.log('\nPASS: точные вопросы после перезапуска, раздельные напоминания, отмены и удаление; integrity_check=ok; foreign_key_check=ok');
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

journey({ owner: 'A', lang: 'ru' }, { owner: 'B', lang: 'uz' });
journey({ owner: 'B', lang: 'tg' }, { owner: 'A', lang: 'ky' });
console.log('\nPASS: оба распределения владельцев, четыре языка, без предзаписи данных.');
