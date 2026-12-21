import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { makePrivateDir, openAssistant } from './assistant.mjs';
import { canPropose, statement } from './intent.mjs';
import { predict, usedModel } from './local-model.mjs';

// Synthetic minimal pairs: affirmative request, negation, and a request plus a fact.
const cases = {
  ru: { yes: 'Да', pairs: [
    ['work', 'Где лучше искать свежие вакансии?', 'Где лучше не искать свежие вакансии?',
      'Где лучше искать свежие вакансии, я уже работаю'],
    ['housing', 'Где сейчас можно снять недорогую квартиру?', 'Где сейчас нельзя снять недорогую квартиру?',
      'Где сейчас можно снять недорогую квартиру, я студент'],
  ], extra: [ ['work', 'Помогите найти работу, пожалуйста'], ['work', 'Как быстрее устроиться на работу?'],
    ['housing', 'Квартиру где лучше снять?'], ['housing', 'Хочу арендовать комнату'] ],
  rejected: ['Где лучше искать свежие вакансии в Москве?', 'Где моему другу искать свежие вакансии?',
    'Может быть, снять квартиру?', 'Где снять квартиру и найти работу?', 'Где можно снять чужую квартиру?'] },
  uz: { yes: 'Ha', pairs: [
    ['work', 'Qayerdan bo‘sh ish o‘rinlarini qidirsam bo‘ladi?', 'Qayerdan bo‘sh ish o‘rinlarini qidirmasam bo‘ladi?',
      'Qayerdan bo‘sh ish o‘rinlarini qidirsam bo‘ladi, men talabaman'],
    ['housing', 'Qayerdan ijaraga arzonroq uy topsam bo‘ladi?', 'Qayerdan ijaraga arzonroq uy topmasam bo‘ladi?',
      'Qayerdan ijaraga arzonroq uy topsam bo‘ladi, yolg‘iz yashayman'],
  ], extra: [ ['work', 'Ish topishga yordam bering'], ['work', 'Qayerdan yangi vakansiyalarni topsam bo‘ladi?'],
    ['housing', 'Arzonroq xonani ijaraga olishni xohlayman'], ['housing', 'Uy ijaraga olsam bo‘ladimi?'] ],
  rejected: ['Moskvada qayerdan ijaraga arzonroq uy topsam bo‘ladi?', 'Do‘stimga ish topishga yordam bering',
    'Balki uy ijaraga olsam bo‘ladimi?', 'Ish va ijaraga uy qayerdan topsam bo‘ladi?', 'Arzonroq xonamni ijaraga bermoqchiman'] },
  tg: { yes: 'Ҳа', pairs: [
    ['work', 'Вакансияҳои навро аз куҷо пайдо кунам?', 'Вакансияҳои навро аз куҷо пайдо накунам?',
      'Вакансияҳои навро аз куҷо пайдо кунам, ман донишҷӯ ҳастам'],
    ['housing', 'Чӣ хел хонаи арзони иҷора ёбам?', 'Чӣ хел хонаи арзони иҷора наёбам?',
      'Чӣ хел хонаи арзони иҷора ёбам, танҳо зиндагӣ мекунам'],
  ], extra: [ ['work', 'Аз куҷо вакансияҳоро зуд ёбам?'], ['work', 'Лутфан, барои ёфтани кор кумак кунед'],
    ['housing', 'Ба иҷора хона чӣ тавр гирам?'], ['housing', 'Чӣ хел манзилро ба иҷора гирам?'] ],
  rejected: ['Дар Маскав чӣ хел хонаи арзони иҷора ёбам?', 'Барои бародарам кор ёфтан кумак кунед',
    'Шояд чӣ хел хонаи иҷора ёбам?', 'Аз куҷо вакансияҳо ва хонаи арзони иҷора ёбам?', 'Чӣ хел хонаамро ба иҷора диҳам?'] },
  ky: { yes: 'Ооба', pairs: [
    ['work', 'Кайдан жаңы вакансияларды тапсам болот?', 'Кайдан жаңы вакансияларды таппасам болот?',
      'Кайдан жаңы вакансияларды тапсам болот, мен студентмин'],
    ['housing', 'Кайдан ижарага арзан бөлмө тапсам болот?', 'Кайдан ижарага арзан бөлмө таппасам болот?',
      'Кайдан ижарага арзан бөлмө тапсам болот, жалгыз жашайм'],
  ], extra: [ ['work', 'Кайдан бош жумуш орундарын тапсам болот?'], ['work', 'Жумушка орношууга жардам бериңиз'],
    ['housing', 'Кантип батирди ижарага алсам болот?'], ['housing', 'Бөлмөнү ижарага алсам болобу?'] ],
  rejected: ['Москвада кайдан ижарага арзан бөлмө тапсам болот?', 'Досума жумуш табууга жардам бериңиз',
    'Балким, бөлмөнү ижарага алсам болобу?', 'Кайдан жумуш жана ижарага арзан бөлмө тапсам болот?', 'Батиримди ижарага кантип берсем болот?'] },
};

function fixture(t, lang) {
  const dir = makePrivateDir();
  const clock = () => Date.parse('2032-03-01T09:00Z');
  const hybrid = openAssistant(dir, 'A', lang, clock, 'hybrid');
  const rules = openAssistant(dir, 'B', lang, clock, 'rules');
  const db = new DatabaseSync(join(dir, 'personal.sqlite'), { readOnly: true });
  t.after(() => { db.close(); rules.close(); hybrid.close(); rmSync(dir, { recursive: true, force: true }); });
  const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name").all();
  const snapshot = () => Object.fromEntries(tables.map(({ name }) => [name, db.prepare(name === 'consent'
    ? 'SELECT owner, length(nonce) AS bytes FROM consent ORDER BY owner'
    : `SELECT * FROM "${name}" ORDER BY 1`).all().map((row) => ({ ...row }))]));
  return { hybrid, rules, snapshot };
}

const topics = ['work', 'housing'];
for (const [lang, { yes, pairs, extra, rejected }] of Object.entries(cases)) {
  for (const [topic, raw] of [...pairs, ...extra]) {
    test(`${lang}: grammar recognizes only ${topic} — ${raw}`, () => {
      for (const key of topics) assert.equal(canPropose(statement(raw), lang, key), key === topic);
    });
  }
  for (const [topic, raw] of pairs) {
    test(`${lang}: independent model hit needs grammar and then explicit yes — ${topic}`, (t) => {
      assert.equal(predict(statement(raw), lang), topic, 'fixed model must provide a hypothesis for this RED witness');
      const { hybrid, rules, snapshot } = fixture(t, lang);
      const before = snapshot();
      assert.equal(rules.say(raw).code, 'unknown');
      const offer = hybrid.say(raw);
      assert.equal(usedModel(offer), true);
      assert.equal(offer.code, `confirm_${topic}`);
      assert.deepEqual(snapshot(), { ...before, consent: [{ owner: 'A', bytes: 16 }] });
      assert.equal(hybrid.say(yes).code, 'region');
      const after = snapshot();
      assert.deepEqual(after.person.map(({ topic, region, question, fact }) => ({ topic, region, question, fact })),
        [{ topic, region: null, question: 'region', fact: null }]);
      assert.deepEqual(after.consent, []);
      assert.equal(hybrid.say(yes).code, 'unknown');
      assert.deepEqual(snapshot(), after);
    });
  }
  test(`${lang}: extra grammar coverage is independent of model abstention`, (t) => {
    const { hybrid, rules, snapshot } = fixture(t, lang);
    const fresh = snapshot();
    for (const [topic, raw] of extra) {
      assert.equal(rules.say(raw).code, 'unknown', raw);
      const predicted = predict(statement(raw), lang);
      const result = hybrid.say(raw);
      assert.equal(usedModel(result), true, raw);
      if (predicted === topic) {
        assert.equal(result.code, `confirm_${topic}`, raw);
        assert.deepEqual(snapshot(), { ...fresh, consent: [{ owner: 'A', bytes: 16 }] });
        // An unrelated turn consumes the grant without writing a case.
        assert.equal(hybrid.say('…').code, 'unknown');
      } else {
        t.diagnostic(`${raw} → model ${predicted ?? 'abstains'}; no offer`);
        assert.equal(result.code, 'unknown', raw);
        assert.equal(hybrid.say(yes).code, 'unknown');
      }
      assert.deepEqual(snapshot(), fresh, raw);
    }
  });
  test(`${lang}: negation, facts, quoted requests and other substitutions never get consent`, (t) => {
    const { hybrid, rules, snapshot } = fixture(t, lang);
    const before = snapshot();
    const nearMisses = pairs.flatMap(([, raw, negative, factual]) => [negative, factual, `«${raw}»`, `ʼ${raw}ʼ`]);
    for (const raw of [...nearMisses, ...rejected]) {
      for (const topic of topics) assert.equal(canPropose(statement(raw), lang, topic), false, raw);
      assert.equal(rules.say(raw).code, 'unknown', raw);
      assert.equal(hybrid.say(raw).code, 'unknown', raw);
      assert.deepEqual(snapshot(), before, raw);
      assert.equal(hybrid.say(yes).code, 'unknown', raw);
      assert.deepEqual(snapshot(), before, raw);
    }
  });
}
