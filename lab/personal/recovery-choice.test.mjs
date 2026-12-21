import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { test } from 'node:test';
import { makePrivateDir, openAssistant } from './assistant.mjs';
import { documentWords } from './document-words.mjs';
import { words } from './words.mjs';

const clock = () => Date.parse('2032-03-01T09:00Z');
const cases = {
  ru: ['Можно кое-что спросить?', 'Да', 'Документы'],
  uz: ['Bir savolim bor', 'Ha', 'Hujjatlar'],
  tg: ['Як савол дорам', 'Ҳа', 'Ҳуҷҷатҳо'],
  ky: ['Бир суроом бар', 'Ооба', 'Документтер'],
};
const empty = { case: null, parent: null, reports: [], reminders: [] };
for (const mode of ['hybrid', 'rules']) for (const [lang, [unclear, yes, documents]] of Object.entries(cases)) {
  test(`${lang}/${mode}: empty-case recovery shows two usable choices without opening a case`, (t) => {
    const dir = makePrivateDir();
    const handles = [];
    t.after(() => { for (const bot of handles) bot.close(); rmSync(dir, { recursive: true, force: true }); });
    for (const [index, topic] of ['work', 'housing'].entries()) {
      const bot = openAssistant(dir, index === 0 ? 'A' : 'B', lang, clock, mode);
      handles.push(bot);
      const recovery = bot.say(unclear);
      assert.equal(recovery.code, 'unknown');
      assert.deepEqual(bot.say(yes), recovery, 'yes is not consent to an option');
      assert.deepEqual(bot.say('/memory').memory, empty);
      assert.ok(recovery.text.includes(documents), recovery.text);
      const help = recovery.text.match(/\/help\b/u)?.[0];
      assert.equal(help, '/help');
      assert.deepEqual(bot.say(help), { code: 'doc_help', text: documentWords[lang].doc_help });
      assert.deepEqual(bot.say('/memory').memory, empty);
      const displayed = bot.say(unclear);
      assert.deepEqual(displayed, recovery);
      const options = [...displayed.text.matchAll(/«([^«»]+)»/gu)].map(([, phrase]) => phrase);
      assert.equal(options.length, 2, displayed.text);
      assert.deepEqual(bot.say(options[index]), { code: 'region', text: words[lang].region });
      const active = { ...empty, case: { topic, step: 1, question: 'region', fact: null, region: null } };
      assert.deepEqual(bot.say('/memory').memory, active);
      const question = { code: 'unknown', text: `${words[lang].unknown} ${words[lang].region}` };
      assert.deepEqual(bot.say(unclear), question);
      assert.deepEqual(bot.say(yes), question);
      assert.deepEqual(bot.say('/memory').memory, active);
    }
  });
}
