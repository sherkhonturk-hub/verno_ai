import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { makePrivateDir, openAssistant } from './assistant.mjs';
import { usedModel } from './local-model.mjs';

// Synthetic utterances, independent of the model's training set.
const cases = {
  ru: {
    positive: [
      ['work', 'Вакансии где можно найти?'],
      ['work', 'Подскажите, как лучше устроиться на работу?'],
      ['housing', 'Где можно снять квартиру?'],
      ['housing', 'Комнату в аренду где искать, пожалуйста?'],
    ],
    negative: ['Где не стоит искать вакансии?', 'Где посмотреть вакансии в Казани?',
      'Где снять квартиру? Нет, передумал', 'Где искать вакансии или снять квартиру?',
      'Где искать вакансии без патента?', 'Где снять квартиру, живу у знакомых'],
    modelAbstains: 'Вакансии где можно поискать?',
    yes: 'Да', no: 'Нет',
  },
  uz: {
    positive: [
      ['work', 'Qayerdan bo‘sh ish o‘rinlarini topsam bo‘ladi?'],
      ['work', 'Iltimos, ishga kirish uchun maslahat bering'],
      ['housing', 'Uy ijaraga olishni xohlayman'],
      ['housing', 'Xona ijaraga olmoqchiman'],
    ],
    negative: ['Bo‘sh ish o‘rinlarini qidirmayapman', 'Samarqandda bo‘sh ish o‘rinlarini qayerdan topsam bo‘ladi?',
      'Uy ijaraga olishni xohlayman, yo‘q, fikrimdan qaytdim', 'Ish yoki ijara uy qayerdan topsam bo‘ladi?',
      'Ishga kirish uchun patentsiz maslahat bering', 'Uy ijaraga olishni xohlayman, do‘stim bilan turibman'],
    modelAbstains: 'Ijaraga xonani qayerdan topsam bo‘ladi?',
    yes: 'Ha', no: 'Yo‘q',
  },
  tg: {
    positive: [
      ['work', 'Аз куҷо вакансияҳоро ёфта метавонам?'],
      ['work', 'Барои ба кор даромадан машварат диҳед'],
      ['housing', 'Чӣ хел хонаи иҷора ёбам?'],
      ['housing', 'Ҳуҷраро чӣ тавр ба иҷора гирам?'],
    ],
    negative: ['Вакансияҳоро ёфтан намехоҳам', 'Дар Хуҷанд аз куҷо вакансияҳоро ёфта метавонам?',
      'Ҳуҷраро ба иҷора гирифтан мехостам, аз фикрам гаштам', 'Аз куҷо кор ва хонаи иҷора ёбам?',
      'Барои ёфтани кор бе патент маслиҳат диҳед', 'Ҳуҷраро чӣ тавр ба иҷора гирам, назди хешовандон ҳастам'],
    modelAbstains: 'Лутфан, барои ёфтани кор маслиҳат диҳед',
    yes: 'Ҳа', no: 'Не',
  },
  ky: {
    positive: [
      ['work', 'Кайдан бош иш орундарын тапсам болот?'],
      ['work', 'Вакансияларды кайдан тапсам болот?'],
      ['housing', 'Батирди кантип ижарага алсам болот?'],
      ['housing', 'Кайдан ижарага бөлмө тапсам болот?'],
    ],
    negative: ['Бош иш орундарын издебейм', 'Бишкекте кайдан бош иш орундарын тапсам болот?',
      'Батирди ижарага алгым келген, оюмдан кайттым', 'Кайдан жумуш жана ижарага бөлмө тапсам болот?',
      'Патентсиз жумушка орношуу боюнча кеңеш бериңиз', 'Батирди кантип ижарага алсам болот, тааныштардыкында жашайм'],
    modelAbstains: 'Сураныч, жумушка орношуу боюнча кеңеш бериңиз',
    yes: 'Ооба', no: 'Жок',
  },
};

function fixture(t, lang) {
  const dir = makePrivateDir();
  const now = () => Date.parse('2032-03-01T09:00Z');
  const hybrid = openAssistant(dir, 'A', lang, now, 'hybrid');
  const rules = openAssistant(dir, 'B', lang, now, 'rules');
  const db = new DatabaseSync(join(dir, 'personal.sqlite'), { readOnly: true });
  t.after(() => { db.close(); rules.close(); hybrid.close(); rmSync(dir, { recursive: true, force: true }); });
  const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name").all();
  const consent = db.prepare('SELECT owner, length(nonce) AS bytes FROM consent ORDER BY owner');
  const snapshot = () => Object.fromEntries(tables.map(({ name }) => [name, name === 'consent'
    ? consent.all().map((row) => ({ ...row })) : db.prepare(`SELECT * FROM "${name}" ORDER BY 1`).all()]));
  return { hybrid, rules, snapshot, db };
}

for (const [lang, { positive, negative, modelAbstains, yes, no }] of Object.entries(cases)) {
  for (const [topic, raw] of positive) {
    test(`${lang}: ${topic} phrasing needs confirmation — ${raw}`, (t) => {
      const { hybrid, rules, snapshot, db } = fixture(t, lang);
      const before = snapshot();
      assert.equal(rules.say(raw).code, 'unknown');
      const offer = hybrid.say(raw);
      assert.equal(offer.code, `confirm_${topic}`);
      assert.equal(usedModel(offer), true);
      assert.deepEqual(snapshot(), { ...before, consent: [{ owner: 'A', bytes: 16 }] });
      assert.equal(hybrid.say(no).code, 'kept');
      assert.equal(hybrid.say(yes).code, 'unknown');
      assert.deepEqual(snapshot(), before);
      assert.equal(hybrid.say(raw).code, `confirm_${topic}`);
      assert.equal(hybrid.say(yes).code, 'region');
      assert.deepEqual({ ...db.prepare('SELECT topic, region, question, fact FROM person').get() },
        { topic, region: null, question: 'region', fact: null });
      const accepted = snapshot();
      assert.equal(hybrid.say(yes).code, 'unknown');
      assert.deepEqual(snapshot(), accepted);
    });
  }
  test(`${lang}: the positive grammar does not override model abstention`, (t) => {
    const { hybrid, snapshot } = fixture(t, lang);
    const before = snapshot();
    const result = hybrid.say(modelAbstains);
    assert.equal(result.code, 'unknown');
    assert.equal(usedModel(result), true);
    assert.equal(hybrid.say(yes).code, 'unknown');
    assert.deepEqual(snapshot(), before);
  });
  test(`${lang}: quoted and unsafe near misses cannot propose or write`, (t) => {
    const { hybrid, rules, snapshot } = fixture(t, lang);
    const before = snapshot();
    for (const raw of [...negative, ...positive.flatMap(([, text]) => [`«${text}»`, `'${text}'`])]) {
      assert.equal(rules.say(raw).code, 'unknown', raw);
      assert.equal(hybrid.say(raw).code, 'unknown', raw);
      assert.equal(hybrid.say(yes).code, 'unknown', raw);
      assert.deepEqual(snapshot(), before, raw);
    }
  });
}
