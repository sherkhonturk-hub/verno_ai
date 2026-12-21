import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { makePrivateDir } from './assistant.mjs';
import { words } from './words.mjs';

const cli = fileURLToPath(new URL('./cli.mjs', import.meta.url));
const at = (time) => `2032-03-01T${time}Z`;
const codes = (messages) => messages.map(({ code }) => code);

function fixture(t, lang) {
  const dir = makePrivateDir();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return {
    run(owner, time, ...lines) {
      const child = spawnSync(process.execPath, [cli, dir, owner, lang, '--json', '--now', at(time)], {
        env: { TMPDIR: tmpdir() }, input: `${lines.join('\n')}\n`, encoding: 'utf8', timeout: 5000,
      });
      assert.equal(child.status, 0, child.stderr || String(child.error));
      const [meta, ...messages] = child.stdout.trim().split('\n').map(JSON.parse);
      assert.equal(meta.owner, owner);
      assert.equal(messages.length, lines.length);
      return messages;
    },
    stored(owner) {
      const db = new DatabaseSync(join(dir, 'personal.sqlite'), { readOnly: true });
      try {
        const person = db.prepare('SELECT * FROM person WHERE owner = ?').get(owner);
        const reminders = db.prepare('SELECT id, due_at, status FROM reminder WHERE owner = ? ORDER BY id').all(owner);
        return { person: { ...person }, reminders: reminders.map((row) => ({ ...row })) };
      } finally { db.close(); }
    },
  };
}

const cases = {
  ru: {
    work: ['Нужна работа', 'Я в Москве, хочу устроиться на работу', 'Ищу работу в Подмосковье', 'Рабочее место в Подмосковье'],
    housing: ['Нужно жильё', 'Я в Подмосковье, хочу заселиться', 'Хочу заселиться в Москве', 'Живу у родственников'],
    next: 'Что дальше?', yes: 'Да', no: 'Нет', sos: 'Мне угрожают', doubt: ', наверное', negation: 'Нет, не так: ',
  },
  uz: {
    work: ['Ishlamoqchiman', 'Moskvada yashayman, ish izlayapman', 'Moskva viloyatida ish izlayapman', 'Ish joyim Moskva viloyatida'],
    housing: ['Turar joy kerak', 'Moskva viloyatida yashayman, joylashish uchun yordam kerak', 'Moskvada joylashish uchun yordam kerak', 'Qarindoshimnikida'],
    next: 'Keyin nima qilay?', yes: 'Ha', no: 'Yo‘q', sos: 'Menga tahdid qilishyapti', doubt: ', lekin hali aniq emas', negation: 'Yo‘q, unday emas: ',
  },
  tg: {
    work: ['Ба ман кор лозим аст', 'Дар Маскав зиндагӣ мекунам, кор меҷӯям', 'Дар вилояти Маскав кор меҷӯям', 'Ҷойи кор дар вилояти Маскав'],
    housing: ['Ҷойи зист лозим аст', 'Дар вилояти Маскав зиндагӣ мекунам, савол дар бораи ҷойгиршавӣ', 'Дар Маскав савол дар бораи ҷойгиршавӣ', 'Назди хешовандон'],
    next: 'Баъд чӣ кор кунам?', yes: 'Ҳа', no: 'Не', sos: 'Ба ман таҳдид мекунанд', doubt: ', шояд', negation: 'Не, ин тавр нест: ',
  },
  ky: {
    work: ['Мага жумуш керек', 'Москвада жашайм, жумуш издеп жүрөм', 'Москва облусунда жумуш издеп жүрөм', 'Иш ордум Москва облусунда'],
    housing: ['Турак жай керек', 'Москва облусунда жашайм, жайгашуу боюнча суроо', 'Москвада жайгашуу боюнча суроо', 'Туугандардыкында'],
    next: 'Кийинки кадам?', yes: 'Ооба', no: 'Жок', sos: 'Мени коркутуп жатышат', doubt: ', балким', negation: 'Жок, андай эмес: ',
  },
};

const route = {
  work: { region: 'moscow', question: 'workplace', fact: 'work_mo', other: 'housing' },
  housing: { region: 'mo', question: 'host', fact: 'host_family', other: 'work' },
};
const reminder = (id, time, status) => ({ id, due_at: Date.parse(at(time)), status });

for (const [lang, c] of Object.entries(cases)) {
  const w = words[lang];
  const reply = (code) => ({ code, text: w[code] });
  const clarify = (question) => ({ code: 'unknown', text: `${w.unknown} ${w[question]}` });
  const delivery = (id, time, code) => ({ ...reply('due'), items: [{ id, at: at(time), text: w[code] }] });

  for (const [topic, { region, question, fact, other }] of Object.entries(route)) {
    const [start, known, conflicting, answer] = c[topic];
    const [, otherKnown, , otherAnswer] = c[other];
    const person = { owner: 'A', lang, topic, region: null, step: 1, question: 'region', fact: null };

    test(`${lang}/${topic}: same-topic intake closes only region and expires only its own old reminder`, (t) => {
      const f = fixture(t, lang);
      const bFact = route[other].fact;
      const b = f.run('B', '09:00', otherKnown, otherAnswer, `/remind ${at('10:00')}`);
      assert.deepEqual(codes(b), [route[other].question, bFact, 'scheduled']);
      const bBefore = f.stored('B');

      const [initial, old, advanced] = f.run('A', '09:00', start, `/remind ${at('10:00')}`, known);
      assert.deepEqual(initial, reply('region'));
      assert.equal(old.code, 'scheduled');
      assert.deepEqual(advanced, reply(question));
      const pending = { ...person, region, step: 2, question };
      const stale = reminder(old.id, '10:00', 'stale');
      assert.deepEqual(f.stored('A'), { person: pending, reminders: [stale] });
      assert.deepEqual(f.stored('B'), bBefore);

      const [retry, current, next] = f.run('A', '09:20', conflicting, `/remind ${at('10:10')}`, c.next);
      assert.deepEqual(retry, clarify(question));
      assert.equal(current.code, 'scheduled');
      assert.deepEqual(next, reply(question));
      assert.deepEqual(f.stored('A'), { person: pending, reminders: [stale, reminder(current.id, '10:10', 'scheduled')] });

      assert.deepEqual(f.run('A', '10:00', '/due'), [reply('none_due')]);
      assert.deepEqual(f.run('B', '10:00', '/due', '/due'), [delivery(b[2].id, '10:00', bFact), reply('none_due')]);
      assert.deepEqual(f.stored('B'), { person: bBefore.person, reminders: [reminder(b[2].id, '10:00', 'delivered')] });
      assert.deepEqual(f.run('A', '10:10', '/due', c.next, answer), [delivery(current.id, '10:10', question), reply(question), reply(fact)]);
      assert.deepEqual(f.run('A', '10:11', conflicting, c.next, '/due'), [reply(fact), reply(fact), reply('none_due')]);
      assert.deepEqual(f.stored('A'), {
        person: { ...pending, step: 3, question: null, fact }, reminders: [stale, reminder(current.id, '10:10', 'delivered')],
      });
    });

    test(`${lang}/${topic}: guarded intake and an unconfirmed switch cannot close region`, (t) => {
      const f = fixture(t, lang);
      const msg = f.run('A', '09:00', start, `/remind ${at('10:00')}`,
        start, `${known}?`, `${known}${c.doubt}`, `${c.negation}${known}`,
        `${known} synthetic@example.invalid`, `${c.sos} ${known}`, otherKnown, c.next, c.yes, otherKnown, c.no, c.yes, otherKnown);
      assert.deepEqual(codes(msg.slice(0, 2)), ['region', 'scheduled']);
      assert.deepEqual(msg.slice(2), [clarify('region'), clarify('region'), clarify('region'), clarify('region'),
        reply('privacy'), reply('sos'), reply(`confirm_${other}`), reply('region'), clarify('region'), reply(`confirm_${other}`), reply('kept'), clarify('region'), reply(`confirm_${other}`)]);
      assert.deepEqual(f.stored('A'), { person, reminders: [reminder(msg[1].id, '10:00', 'scheduled')] });

      assert.deepEqual(f.run('A', '10:00', c.yes, '/due', c.next, otherKnown, c.yes, c.next), [
        clarify('region'), delivery(msg[1].id, '10:00', 'region'), reply('region'),
        reply(`confirm_${other}`), reply(route[other].question), reply(route[other].question),
      ]);
      assert.deepEqual(f.stored('A'), {
        person: { ...person, topic: other, region: route[other].region, step: 2, question: route[other].question },
        reminders: [reminder(msg[1].id, '10:00', 'delivered')],
      });
    });
  }
}
