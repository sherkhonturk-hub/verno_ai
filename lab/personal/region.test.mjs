import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { makePrivateDir, openAssistant } from './assistant.mjs';

const due = '2032-03-01T09:20Z';
function fixture(t) {
  const dir = makePrivateDir();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return {
    session(owner, lang, fn, at = '2032-03-01T09:00Z') {
      const bot = openAssistant(dir, owner, lang, () => Date.parse(at));
      try { return fn(bot.say); } finally { bot.close(); }
    },
    row(owner) {
      const db = new DatabaseSync(join(dir, 'personal.sqlite'), { readOnly: true });
      try { return db.prepare('SELECT * FROM person WHERE owner = ?').get(owner); }
      finally { db.close(); }
    },
  };
}

const cases = {
  ru: {
    start: 'Хочу работать', outsideStart: 'Хочу работать в Тульской области', inCity: 'Живу в Москве, хочу работать',
    outsideWork: 'Рабочее место в Тульской области', outsideSwitch: 'Хочу заселиться в Тульской области',
    outside: ['В Тульской области', 'В Ярославской области', 'В области Тулы', 'В Москве и в Тульской области'],
    short: 'В области', named: ['В Московской области', 'В Подмосковье'],
    yes: 'Да', next: 'Что дальше?',
    housing: 'Живу в Подмосковье, нужна помощь с заселением', work: 'Требуется консультация по трудоустройству', host: 'Живу у брата',
  },
  uz: {
    start: 'Ishlamoqchiman', outsideStart: 'Toshkent viloyatida ishlamoqchiman', inCity: 'Moskvada yashayman, ishlamoqchiman',
    outsideWork: 'Ish joyim Toshkent viloyatida', outsideSwitch: 'Samarqand viloyatida uyga joylashmoqchiman',
    outside: ['Toshkent viloyatida', 'Navoiy viloyatida'],
    short: 'Viloyatda', named: ['Moskva viloyatida'],
    yes: 'Ha', next: 'Keyin nima qilay?',
    housing: 'Moskva viloyatida yashayman, joylashish uchun yordam kerak', work: 'Ishga kirish bo‘yicha maslahat kerak', host: 'Akamnikida yashayman',
  },
  tg: {
    start: 'Кор меҷӯям', outsideStart: 'Дар вилояти Хатлон кор меҷӯям', inCity: 'Дар Маскав зиндагӣ мекунам, кор меҷӯям',
    outsideWork: 'Ҷойи кор дар вилояти Хатлон', outsideSwitch: 'Дар вилояти Суғд мехоҳам ҷойгир шавам',
    outside: ['Дар вилояти Хатлон', 'Дар вилояти Суғд', 'Дар Маскав ва вилояти Хатлон'],
    short: 'Дар вилоят', named: ['Дар вилояти Маскав'],
    yes: 'Ҳа', next: 'Баъд чӣ кор кунам?',
    housing: 'Дар вилояти Маскав зиндагӣ мекунам, савол дар бораи ҷойгиршавӣ', work: 'Дар бораи ба кор даромадан машварат лозим аст', host: 'Дар хонаи бародарам зиндагӣ мекунам',
  },
  ky: {
    start: 'Иштегим келет', outsideStart: 'Чүй облусунда иштегим келет', inCity: 'Москвада жашайм, иштегим келет',
    outsideWork: 'Иш ордум Чүй облусунда', outsideSwitch: 'Ош облусунда жайгашкым келет',
    outside: ['Чүй облусунда', 'Нарын облусунда'],
    short: 'Облусунда', named: ['Москва облусунда'],
    yes: 'Ооба', next: 'Кийинки кадам?',
    housing: 'Москва облусунда жашайм, жайгашууга жардам керек', work: 'Жумушка орношуу боюнча кеңеш керек', host: 'Агамдыкында жашайм',
  },
};

for (const [lang, c] of Object.entries(cases)) {
  test(`${lang}: unsupported named region cannot create a route`, (t) => {
    const f = fixture(t);
    f.session('A', lang, (say) => assert.equal(say(c.outsideStart).code, 'unknown'));
    assert.equal(f.row('A'), undefined);
  });

  test(`${lang}: unsupported named region preserves the workplace step and reminder across owners`, (t) => {
    const f = fixture(t);
    const reminder = f.session('A', lang, (say) => {
      assert.equal(say(c.inCity).code, 'workplace');
      return say(`/remind ${due}`);
    });
    assert.equal(reminder.code, 'scheduled');
    const before = f.row('A');
    const bAnswer = f.session('B', lang, (say) => {
      assert.equal(say(c.inCity).code, 'workplace');
      const answer = say(c.named[0]);
      assert.equal(answer.code, 'work_mo');
      return answer;
    });
    f.session('A', lang, (say) => {
      assert.equal(say(c.outsideWork).code, 'unknown');
      assert.equal(say(c.outsideSwitch).code, 'unknown');
      assert.equal(say(c.yes).code, 'unknown');
      assert.equal(say(c.next).code, 'workplace');
    });
    assert.deepEqual(f.row('A'), before);
    f.session('B', lang === 'ru' ? 'uz' : 'ru', (say) => {
      assert.equal(say('/due').code, 'none_due');
      assert.equal(say(c.outsideWork).code, 'unknown');
      assert.deepEqual(say(c.next), bAnswer);
    }, due);
    assert.equal(f.row('B').fact, 'work_mo');
    f.session('A', lang, (say) => {
      const answer = say('/due');
      assert.equal(answer.code, 'due');
      assert.deepEqual(answer.items, [{ id: reminder.id, at: due, text: say(c.next).text }]);
    }, due);
  });

  test(`${lang}: region question refuses other names and accepts contextual shorthand or explicit MO`, (t) => {
    const f = fixture(t);
    f.session('A', lang, (say) => {
      assert.equal(say(c.short).code, 'unknown');
      assert.equal(say(c.start).code, 'region');
      for (const outside of c.outside) assert.equal(say(outside).code, 'unknown', outside);
      assert.equal(say(c.next).code, 'region');
      assert.equal(f.row('A').region, null);
      assert.equal(say(c.short).code, 'workplace');
    });
    assert.equal(f.row('A').region, 'mo');
    for (const [i, named] of c.named.entries()) {
      const owner = 'BC'[i];
      f.session(owner, lang, (say) => {
        assert.equal(say(c.start).code, 'region');
        assert.equal(say(named).code, 'workplace');
      });
      assert.equal(f.row(owner).region, 'mo');
    }
  });

  test(`${lang}: unseen housing, employment and family-host paraphrases`, (t) => {
    const f = fixture(t);
    f.session('A', lang, (say) => {
      assert.equal(say(c.housing).code, 'host');
      assert.equal(say(c.host).code, 'host_family');
    });
    assert.equal(f.row('A').fact, 'host_family');
    f.session('B', lang, (say) => assert.equal(say(c.work).code, 'region'));
    assert.equal(f.row('B').topic, 'work');
  });
}
