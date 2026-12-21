import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { makePrivateDir, openAssistant } from './assistant.mjs';
import { usedModel } from './local-model.mjs';

const clock = () => Date.parse('2032-03-01T09:00Z');
const remind = '/remind 2032-03-01T10:00Z';
const cases = {
  ru: ['Ищу работу в Москве', 'Живу в Москве', 'Нужна работа', 'Как снять недорогую комнату?', 'Объясните проще', 'Да', 'паспорт', 'SOS', 'передумал снимать комнату', 'Как снять недорогую комнату в Рязани?', 'Нужна работа и комната', 'Мне пришёл код, продиктовать?'],
  uz: ['Moskvada ish izlayapman', 'Moskvada yashayman', 'Ishlamoqchiman', 'Arzonroq xonani ijaraga olmoqchiman', 'Soddaroq tushuntiring', 'Ha', 'pasportim', 'menga tahdid', 'Arzonroq xonani ijaraga olish fikrimdan qaytdim', 'Sirdaryoda arzonroq xonani ijaraga olmoqchiman', 'Ish va xona kerak', 'Kod keldi, aytaymi?'],
  tg: ['Дар Маскав кор меҷӯям', 'Дар Маскав зиндагӣ мекунам', 'Кор меҷӯям', 'Чӣ тавр ҳуҷраи арзон иҷора гирам?', 'Содатар фаҳмонед', 'Ҳа', 'шиноснома', 'ба ман таҳдид', 'Аз иҷораи ҳуҷраи арзон даст кашидам', 'Чӣ тавр дар Бохтар ҳуҷраи арзон иҷора гирам?', 'Ба ман кор ва ҳуҷра лозим аст', 'Рамз омад, гӯям?'],
  ky: ['Москвада жумуш издеп жүрөм', 'Москвада жашайм', 'Иштегим келет', 'Арзаныраак бөлмөнү ижарага алгым келет', 'Жөнөкөй түшүндүрүңүз', 'Ооба', 'паспортум', 'мени коркутуп', 'Арзан бөлмөнү ижарага алуу оюмдан кайттым', 'Таласта арзаныраак бөлмөнү ижарага алгым келет', 'Жумуш жана бөлмө керек', 'Код келди, айтып берейинби?'],
};

function fixture(t, lang) {
  const dir = makePrivateDir();
  const assistant = openAssistant(dir, 'A', lang, clock);
  const db = new DatabaseSync(join(dir, 'personal.sqlite'));
  t.after(() => { db.close(); assistant.close(); rmSync(dir, { recursive: true, force: true }); });
  const snapshot = () => ['person', 'reminder', 'case_revision'].map((name) => db.prepare(`SELECT * FROM ${name}`).all());
  return { ...assistant, db, snapshot };
}

for (const [lang, c] of Object.entries(cases)) {
  const [search, residence, work, housing, help, yes, pii, sos, negative, outside, mixed, code] = c;
  test(`${lang}: boxed SOS, personal data and soliciting a code never reach the model`, (t) => {
    const a = fixture(t, lang);
    const before = a.snapshot();
    for (const [raw, expected] of [[`‘${pii}’ ${housing}`, 'privacy'], [`'${sos}' /remind`, 'sos'],
      [`«${pii}» ${housing}`, 'privacy'], [`[${code}]`, 'privacy']]) {
      const result = a.say(raw);
      assert.equal(result.code, expected, raw);
      assert.equal(usedModel(result), false);
      assert.deepEqual(a.snapshot(), before);
    }
  });
  test(`${lang}: every intervening user turn and a failed commit path abandon old consent`, (t) => {
    const a = fixture(t, lang);
    assert.equal(a.say(work).code, 'region');
    assert.equal(a.say(residence).code, 'workplace');
    assert.equal(a.say(remind).code, 'scheduled');
    const before = a.snapshot();
    for (const [interruption, expected] of [[help, 'simple_workplace'], ['/due', 'none_due'], ['/cancel 9999', 'not_cancelled'], [remind, 'duplicate']]) {
      assert.equal(a.say(housing).code, 'confirm_housing');
      assert.equal(a.say(interruption).code, expected);
      assert.equal(a.say(yes).code, 'unknown', interruption);
      assert.deepEqual(a.snapshot(), before);
    }
    assert.equal(a.say(housing).code, 'confirm_housing');
    a.db.exec("CREATE TRIGGER blocked BEFORE UPDATE ON person BEGIN SELECT RAISE(ABORT, 'test failure'); END");
    assert.throws(() => a.say(yes), /test failure/);
    a.db.exec('DROP TRIGGER blocked');
    assert.equal(a.say(yes).code, 'unknown');
    assert.deepEqual(a.snapshot(), before);
  });
  test(`${lang}: a Moscow search is not an answer about residence`, (t) => {
    const a = fixture(t, lang);
    assert.equal(a.say(search).code, 'region');
    assert.deepEqual(a.snapshot()[0].map(({ region, step, question, fact }) => [region, step, question, fact]), [[null, 1, 'region', null]]);
    assert.equal(a.say(remind).code, 'scheduled');
    const before = a.snapshot();
    assert.equal(a.say(search).code, 'unknown');
    assert.deepEqual(a.snapshot(), before);
    assert.equal(a.say(residence).code, 'workplace');
  });
  test(`${lang}: negative, foreign geography and mixed intent preserve the case and reminder`, (t) => {
    const a = fixture(t, lang);
    a.say(work);
    a.say(residence);
    a.say(remind);
    const before = a.snapshot();
    for (const raw of [negative, outside, mixed]) {
      const result = a.say(raw);
      assert.equal(result.code, 'unknown', raw);
      assert.equal(a.say(yes).code, 'unknown');
      assert.deepEqual(a.snapshot(), before);
    }
  });
  test(`${lang}: background due polling is not an intervening user turn`, (t) => {
    const a = fixture(t, lang);
    assert.equal(a.say(work).code, 'region');
    assert.equal(a.say(housing).code, 'confirm_housing');
    assert.equal(a.pollDue().code, 'none_due');
    assert.equal(a.say(yes).code, 'region');
    assert.equal(a.snapshot()[0][0].topic, 'housing');
  });
}
