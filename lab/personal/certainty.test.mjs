import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { makePrivateDir } from './assistant.mjs';
import { words } from './words.mjs';

const cli = fileURLToPath(new URL('./cli.mjs', import.meta.url));
const at = (time) => `2032-03-01T${time}Z`;
const due = at('10:00');
const later = at('10:10');
const codes = (messages) => messages.map(({ code }) => code);
const privateText = 'synthetic-person@example.invalid';

function fixture(t, lang) {
  const dir = makePrivateDir();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return {
    run(owner, time, ...lines) {
      const child = spawnSync(process.execPath, [cli, dir, owner, lang, '--json', '--now', at(time)], {
        input: `${lines.join('\n')}\n`, encoding: 'utf8', timeout: 5000,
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
        return { person: person ? { ...person } : null, reminders: reminders.map((row) => ({ ...row })) };
      } finally { db.close(); }
    },
  };
}

const cases = {
  ru: {
    housing: 'Живу в Подмосковье, нужно жильё', work: 'Живу в Москве, ищу работу', start: 'Нужна работа',
    change: 'Живу в области, вопрос про заселение', yes: 'Да', next: 'Что дальше?', sos: 'Мне угрожают',
    hostNo: 'У родственников жить нельзя', uncertain: 'Рабочее место в Москве пока под вопросом',
    cancelled: 'Рабочее место в Москве отменили, теперь в Туле',
    host: 'Живу у родственников.', workplace: 'Рабочее место в Москве.', region: 'Я живу в Подмосковье.',
    badHost: ['У родственников?', 'Сосед живёт у родственников', 'У родственников или у собственника', 'У родственников — уточняю'],
    badWork: ['Рабочее место в Москве?', 'Рабочее место в Москве, а живу в Подмосковье', 'Рабочее место в Москве или Туле', 'Я живу в Москве', 'В области / Москва', 'Рабочее место друга в Москве'],
    badRegion: ['В Москве?', 'В Москве, наверное', 'Рабочее место в Москве', 'Ищу работу в Москве?', 'Мой брат в Москве', 'В Москве или Подмосковье', 'Место жительства в Москве отменилось'],
    unknown: 'фиолетовые пингвины', mixedRequest: 'Вопрос про заселение в области, но это не точно',
  },
  uz: {
    housing: 'Moskva viloyatida yashayman, joylashish uchun yordam kerak', work: 'Moskvada yashayman, ish izlayapman', start: 'Ishlamoqchiman',
    change: 'Viloyatda yashayman, joylashish haqida savol', yes: 'Ha', next: 'Keyin nima qilay?', sos: 'Menga tahdid qilishyapti',
    hostNo: 'Qarindoshlar bilan yashab bo‘lmaydi', uncertain: 'Ish joyim Moskvada ekani hozircha noma’lum',
    cancelled: 'Ish joyim Moskvada bekor qilindi, endi Tulada',
    host: 'Qarindoshimnikida.', workplace: 'Ish joyim Moskvada.', region: 'Men Moskva viloyatida yashayman.',
    badHost: ['Qarindoshimnikida?', 'Do‘stim qarindoshimnikida yashaydi', 'Uy egasinikida yoki qarindoshimnikida', 'Qarindoshimnikida, lekin hali aniq emas'],
    badWork: ['Ish joyim Moskvada?', 'Ish joyim Moskvada, lekin viloyatda yashayman', 'Ish joyim Moskvada yoki Tulada', 'Men Moskvada yashayman', 'Moskvada / viloyatda', 'Do‘stimning ish joyi Moskvada'],
    badRegion: ['Moskvada?', 'Balki Moskvadaman', 'Ish joyim Moskvada', 'Moskvada ish izlayapman?', 'Do‘stim Moskvada', 'Moskva yoki Moskva viloyati', 'Moskvadagi turar joy bekor bo‘ldi'],
    unknown: 'binafsha pingvinlar', mixedRequest: 'Viloyatda joylashish haqida savol, lekin hali noma’lum',
  },
  tg: {
    housing: 'Дар вилояти Маскав зиндагӣ мекунам, савол дар бораи ҷойгиршавӣ', work: 'Дар Маскав зиндагӣ мекунам, кор меҷӯям', start: 'Кор меҷӯям',
    change: 'Дар вилояти Маскав зиндагӣ мекунам, савол дар бораи ҷойгиршавӣ', yes: 'Ҳа', next: 'Баъд чӣ кор кунам?', sos: 'Ба ман таҳдид мекунанд',
    hostNo: 'Бо хешовандонам зиндагӣ карда наметавонам', uncertain: 'Ҷойи кор дар Маскав ҳоло зери суол аст',
    cancelled: 'Ҷойи кор дар Маскав бекор шуд, ҳоло дар Тула аст',
    host: 'Назди хешовандон.', workplace: 'Ҷойи кор дар Маскав.', region: 'Ман дар вилояти Маскав зиндагӣ мекунам.',
    badHost: ['Назди хешовандон?', 'Дӯстам назди хешовандон зиндагӣ мекунад', 'Назди хешовандон ё соҳиби хона', 'Назди хешовандон, шояд'],
    badWork: ['Ҷойи кор дар Маскав?', 'Ҷойи кор дар Маскав, аммо дар вилоят зиндагӣ мекунам', 'Ҷойи кор дар Маскав ё Тула', 'Ман дар Маскав зиндагӣ мекунам', 'Дар Маскав / дар вилоят', 'Ҷойи кори дӯстам дар Маскав'],
    badRegion: ['Дар Маскав?', 'Шояд дар Маскав', 'Ҷойи кор дар Маскав', 'Дар Маскав кор меҷӯям?', 'Дӯстам дар Маскав', 'Дар Маскав ё вилояти Маскав', 'Ҷойи зист дар Маскав бекор шуд'],
    unknown: 'пингвинҳои бунафш', mixedRequest: 'Дар вилояти Маскав савол дар бораи ҷойгиршавӣ, аммо ҳанӯз маълум нест',
  },
  ky: {
    housing: 'Москва облусунда жашайм, жайгашуу боюнча суроо', work: 'Москвада жашайм, жумуш издеп жүрөм', start: 'Иштегим келет',
    change: 'Москва облусунда жашайм, жайгашуу боюнча суроо', yes: 'Ооба', next: 'Кийинки кадам?', sos: 'Мени коркутуп жатышат',
    hostNo: 'Туугандарым менен жашай албайм', uncertain: 'Иш ордум Москвада экени азырынча белгисиз',
    cancelled: 'Иш ордум Москвада жокко чыгарылды, эми Тулада',
    host: 'Туугандардыкында.', workplace: 'Иш ордум Москвада.', region: 'Мен Москва облусунда жашайм.',
    badHost: ['Туугандардыкында?', 'Досум туугандардыкында жашайт', 'Туугандардыкында же үй ээси менен', 'Туугандардыкында, балким'],
    badWork: ['Иш ордум Москвада?', 'Иш ордум Москвада, бирок облуста жашайм', 'Иш ордум Москвада же Тулада', 'Мен Москвада жашайм', 'Москвада / облусунда', 'Досумдун иш орду Москвада'],
    badRegion: ['Москвада?', 'Балким Москвада', 'Иш ордум Москвада', 'Москвада жумуш издеп жүрөм?', 'Досум Москвада', 'Москвада же Москва облусунда', 'Москвадагы турак жай жокко чыгарылды'],
    unknown: 'кызгылт көк пингвиндер', mixedRequest: 'Москва облусунда жайгашуу боюнча суроо, бирок азырынча белгисиз',
  },
};

for (const [lang, c] of Object.entries(cases)) {
  const w = words[lang];
  const clarification = (question) => ({ code: 'unknown', text: `${w.unknown} ${w[question]}` });
  for (const [name, question, start, rejected, more, positive, result, topic, region] of [
    ['host denial', 'host', c.housing, c.hostNo, c.badHost, c.host, 'host_family', 'housing', 'mo'],
    ['workplace uncertainty', 'workplace', c.work, c.uncertain, c.badWork, c.workplace, 'work_moscow', 'work', 'moscow'],
    ['workplace cancellation', 'workplace', c.work, c.cancelled, [], c.workplace, 'work_moscow', 'work', 'moscow'],
    ['region question', 'region', c.start, c.badRegion[0], c.badRegion.slice(1), c.region, 'workplace', 'work', null],
  ]) {
    test(`${lang}: ${name} leaves SQLite question and reminder intact across CLI restarts`, (t) => {
      const f = fixture(t, lang);
      const [bQuestion, bReminder] = f.run('B', '09:00', question === 'host' ? c.work : c.housing, `/remind ${later}`);
      assert.equal(bQuestion.code, question === 'host' ? 'workplace' : 'host');
      assert.equal(bReminder.code, 'scheduled');
      const bBefore = f.stored('B');
      const [prompt, reminder, refusal] = f.run('A', '09:00', start, `/remind ${due}`, rejected);
      assert.equal(prompt.code, question);
      assert.equal(reminder.code, 'scheduled');
      const pending = {
        person: { owner: 'A', lang, topic, region, step: region ? 2 : 1, question, fact: null },
        reminders: [{ id: reminder.id, due_at: Date.parse(due), status: 'scheduled' }],
      };
      assert.deepEqual({ code: refusal.code, ...f.stored('A') }, { code: 'unknown', ...pending }, rejected);
      assert.deepEqual(refusal, clarification(question));

      const retries = [...more, c.unknown, `${positive.slice(0, -1)}？`];
      const resumed = f.run('A', '09:20', c.next, ...retries, `${positive} ${privateText}`, `${c.sos} ${privateText}`, '/due');
      assert.deepEqual(resumed, [prompt, ...retries.map(() => clarification(question)),
        { code: 'privacy', text: w.privacy }, { code: 'sos', text: w.sos }, { code: 'none_due', text: w.none_due }]);
      assert.deepEqual(f.stored('A'), pending);
      assert.deepEqual(f.stored('B'), bBefore);
      assert.deepEqual(codes(f.run('B', '10:00', c.next, '/due')), [bQuestion.code, 'none_due']);

      const [again, delivered, duplicate, answer] = f.run('A', '10:00', c.next, '/due', '/due', positive);
      assert.deepEqual(again, prompt);
      assert.deepEqual(delivered, { code: 'due', text: w.due, items: [{ id: reminder.id, at: due, text: prompt.text }] });
      assert.equal(duplicate.code, 'none_due');
      assert.deepEqual(answer, { code: result, text: w[result] });
      assert.deepEqual(f.stored('A'), {
        person: { ...pending.person, region: region ?? 'mo', step: region ? 3 : 2,
          question: region ? null : 'workplace', fact: region ? result : null },
        reminders: [{ ...pending.reminders[0], status: 'delivered' }],
      });
      assert.deepEqual(codes(f.run('A', '10:10', c.next, '/due')), [result, 'none_due']);
      assert.deepEqual(f.run('B', '10:10', '/due', '/due')[0].items, [{ id: bReminder.id, at: later, text: bQuestion.text }]);
    });
  }

  test(`${lang}: uncertain input or questioned yes invalidates an old switch proposal`, (t) => {
    const f = fixture(t, lang);
    const messages = f.run('A', '09:00', c.work, `/remind ${due}`,
      c.change, c.unknown, c.yes,
      c.change, `${c.yes}?`, c.yes,
      c.mixedRequest, c.yes, c.next, c.change);
    assert.deepEqual(codes(messages), ['workplace', 'scheduled', 'confirm_housing', 'unknown', 'unknown',
      'confirm_housing', 'unknown', 'unknown', 'unknown', 'unknown', 'workplace', 'confirm_housing']);
    for (const i of [3, 4, 6, 7, 8, 9]) assert.deepEqual(messages[i], clarification('workplace'));
    assert.equal(f.stored('A').person.question, 'workplace');
    assert.equal(f.stored('A').reminders[0].status, 'scheduled');
    const [stale, prompt, reminder, finished] = f.run('A', '10:00', c.yes, c.next, '/due', c.workplace);
    assert.deepEqual(stale, clarification('workplace'));
    assert.equal(prompt.code, 'workplace');
    assert.deepEqual(reminder.items, [{ id: messages[1].id, at: due, text: prompt.text }]);
    assert.equal(finished.code, 'work_moscow');
    assert.equal(f.stored('A').person.fact, 'work_moscow');
  });
}
