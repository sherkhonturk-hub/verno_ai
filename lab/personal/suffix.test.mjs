import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { test } from 'node:test';
import { makePrivateDir, openAssistant } from './assistant.mjs';
import { usedModel } from './local-model.mjs';

const clock = () => Date.parse('2032-03-01T09:00Z');
const cases = {
  ru: ['Что с моим патентом?', 'Помоги выбрать', 'Мне угрожают', 'Да', 'Нужен ИНН', 'Потерял СНИЛС'],
  uz: ['Patentim nima bo‘ldi?', 'Tanlashga yordam bering', 'Menga tahdid', 'Ha', 'INN kerak', 'SNILSni yo‘qotdim'],
  tg: ['Патентам чӣ шуд?', 'Дар интихоб кумак кунед', 'Ба ман таҳдид', 'Ҳа', 'ИНН лозим аст', 'СНИЛС-ро гум кардам'],
  ky: ['Патентим эмне болду?', 'Тандоого жардам бериңиз', 'Мени коркутуп', 'Ооба', 'ИНН керек', 'СНИЛСти жоготтум'],
};
// Closed Cyrillic endings are enumerated independently of the guard. Open tails
// have representative forms: an interrupted tail still exposes the marker stem.
const forms = [...['', 'дон', 'ду', 'ум', 'ом', 'ы', 'а', 'у'].map((ending) => 'код' + ending),
  'kod', 'kodim', 'рамз', 'рамзро', 'otp', 'sms', 'смс'];
const documentForms = ['инн', 'inn', 'снилс', 'снилсти', 'snils', 'snilsni'];
const mixed = '. \u02bb\u02bc .';
function variants(form) {
  const inputs = new Set([form, [...form].join(mixed)]);
  for (const sep of ['.', ' ', '\u02bb', '\u02bc', mixed]) {
    for (let i = 0; i <= form.length; i++) inputs.add(form.slice(0, i) + sep + form.slice(i));
  }
  return [...inputs, ...Array.from(inputs, (input) => `\u02bb. ${input} .\u02bc`)];
}

for (const [lang, [start, ask, sos, yes, inn, snils]] of Object.entries(cases)) {
  test(`${lang}: separators at every marker position block before either model and cancel consent`, async (t) => {
    const dir = makePrivateDir();
    const calls = [];
    const a = openAssistant(dir, 'A', lang, clock, 'hybrid');
    const b = openAssistant(dir, 'A', lang, clock, 'hybrid', { transport: (request) => {
      calls.push(request);
      return { kind: 'clarify', question: 'goal' };
    } });
    t.after(() => { b.close(); a.close(); rmSync(dir, { recursive: true, force: true }); });
    assert.equal(a.say(start).code, 'mmc_goal');
    const remind = '/remind 2032-03-01T10:00Z';
    assert.equal(a.say(remind).code, 'scheduled');
    const before = a.say('/memory');
    function guarded(raw, code) {
      const output = b.say(raw);
      const label = `${code}: ${JSON.stringify(raw)}`;
      assert.equal(output.code, code, label);
      assert.equal(usedModel(output), false, label);
      assert.ok(!output.text.includes(raw.trim()), label);
      assert.deepEqual(a.say('/memory'), before, label);
    }
    for (const form of forms) for (const input of variants(form)) guarded(input, 'privacy');
    // Bare document service names (including normal sentence punctuation) are allowed.
    for (const form of documentForms) for (const input of variants(form)) guarded(`пример: ${input}`, 'privacy');
    for (const [input, code] of [[`кодд${mixed}у`, 'privacy'], [`\u02bb${sos}\u02bc кодд${mixed}у`, 'sos']]) {
      assert.equal(a.say('/forget').code, 'confirm_forget');
      guarded(input, code);
      assert.equal(a.say(yes).code, 'unknown');
      assert.deepEqual(a.say('/memory'), before);
    }
    assert.deepEqual(calls, []);
    assert.equal(a.say(remind).code, 'duplicate');
    assert.deepEqual(a.say('/memory'), before);
    for (const input of ['штрихкодом', 'кодомик', 'preotp', 'otpname']) {
      assert.equal(b.say(input).code, 'unknown', input);
    }
    assert.equal((await b.say(ask)).code, 'advisor_clarify');
    assert.deepEqual(calls, [{ lang, topic: 'mmc', signal: 'choose_goal' }]);
    assert.equal(b.say(inn).code, 'confirm_inn');
    assert.equal(b.say(snils).code, 'confirm_snils');
    if (lang === 'uz') for (const quote of ['\u02bb', '\u02bc']) {
      assert.equal(b.say(`Gosuslugi bo${quote}yicha yordam kerak`).code, 'confirm_gos');
    }
  });
}
