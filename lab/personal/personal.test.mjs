import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const cli = fileURLToPath(new URL('./cli.mjs', import.meta.url));
const at = (time) => `2032-03-01T${time}Z`;
function fixture(t) {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'verno-personal-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.equal(statSync(dir).mode & 0o777, 0o700);
  return dir;
}
function run(dir, owner, lang, time, ...lines) {
  const child = spawnSync(process.execPath, [cli, dir, owner, lang, '--json', '--now', at(time)], {
    encoding: 'utf8', input: `${lines.join('\n')}\n`, timeout: 5000,
  });
  assert.equal(child.status, 0, child.stderr || String(child.error));
  const [meta, ...messages] = child.stdout.trim().split('\n').map(JSON.parse);
  assert.equal(meta.owner, owner);
  assert.match(String(meta.pid), /^\d+$/);
  assert.equal(messages.length, lines.length);
  return { pid: meta.pid, messages };
}
const codes = ({ messages }) => messages.map(({ code }) => code);

test('empty file store → two separate conversations → real restarts after TTL → different next steps', (t) => {
  const dir = fixture(t);
  const a = run(dir, 'A', 'ru', '09:00', 'Я в Москве, хочу устроиться на работу',
    `/remind ${at('09:20')}`, `/remind ${at('09:20')}`, `/remind ${at('10:00')}`, '/due');
  const b = run(dir, 'B', 'ru', '09:00', 'Я в Московской области, вопрос про заселение и учёт',
    `/remind ${at('09:35')}`, '/due');
  assert.deepEqual(codes(a), ['workplace', 'scheduled', 'duplicate', 'scheduled', 'none_due']);
  assert.deepEqual(codes(b), ['host', 'scheduled', 'none_due']);
  assert.notEqual(a.pid, b.pid);
  const aId = a.messages[1].id;
  const bId = b.messages[1].id;
  assert.match(a.messages[0].text, /работать/i);
  assert.match(b.messages[0].text, /кого/i);
  const afterB = run(dir, 'B', 'ru', '09:20', 'Что дальше?', `/cancel ${aId}`, '/due');
  const afterA = run(dir, 'A', 'ru', '09:20', 'Что дальше?', '/due', '/due');
  assert.equal(new Set([a.pid, b.pid, afterA.pid, afterB.pid]).size, 4);
  assert.deepEqual(codes(afterB), ['host', 'not_cancelled', 'none_due']);
  assert.deepEqual(codes(afterA), ['workplace', 'due', 'none_due']);
  assert.deepEqual(afterA.messages[1].items.map(({ id, at: when }) => [id, when]), [[aId, at('09:20')]]);
  const finishA = run(dir, 'A', 'ru', '09:35', '/due', 'Рабочее место в Москве', 'Что дальше?');
  const finishB = run(dir, 'B', 'ru', '09:35', '/due', 'У родственников', 'Что дальше?');
  assert.deepEqual(codes(finishA), ['none_due', 'work_moscow', 'work_moscow']);
  assert.deepEqual(codes(finishB), ['due', 'host_family', 'host_family']);
  assert.deepEqual(finishB.messages[0].items.map(({ id }) => id), [bId]);
  assert.match(finishA.messages[1].text, /работодател/i);
  assert.match(finishB.messages[1].text, /родственник/i);
  assert.deepEqual(codes(run(dir, 'A', 'ru', '10:00', '/due')), ['none_due']);
  assert.deepEqual(codes(run(dir, 'B', 'ru', '10:00', '/due')), ['none_due']);
});

test('strict dates, independent owner, own cancellation, and stale tasks after a confirmed switch', (t) => {
  const dir = fixture(t);
  const a = run(dir, 'A', 'ru', '09:00', '/remind 2032-03-01T09:30Z', 'Живу в Москве, хочу работать',
    '/remind 2032-02-30T09:30Z', '/remind 2032-03-01T24:00Z', '/remind 2032-03-01T09:30+03:00',
    `/remind ${at('09:00')}`, '/remind 2032-02-29T23:59Z', `/remind ${at('09:30')}`, `/remind ${at('09:40')}`);
  assert.deepEqual(codes(a), ['no_route', 'workplace', 'bad_date', 'bad_date', 'bad_date', 'bad_date', 'bad_date', 'scheduled', 'scheduled']);
  const own = a.messages[7].id;
  const stale = a.messages[8].id;
  const b = run(dir, 'B', 'ru', '09:01', 'Живу в Москве, хочу устроиться на работу', `/remind ${at('09:30')}`);
  assert.deepEqual(codes(b), ['workplace', 'scheduled']);
  const change = 'Живу в области, вопрос про заселение';
  assert.deepEqual(codes(run(dir, 'A', 'ru', '09:02', `/cancel ${own}`, `/cancel ${own}`, change, 'что дальше?', 'да', change, 'нет', 'что дальше?', change, 'да', 'что дальше?', `/cancel ${stale}`)),
    ['cancelled', 'not_cancelled', 'confirm_housing', 'workplace', 'unknown', 'confirm_housing', 'kept', 'workplace', 'confirm_housing', 'host', 'host', 'not_cancelled']);
  assert.deepEqual(codes(run(dir, 'A', 'ru', '10:00', '/due')), ['none_due']);
  assert.deepEqual(codes(run(dir, 'B', 'ru', '10:00', '/due')), ['due']);
});

test('proposal expires at TTL without erasing the durable pending question', async (t) => {
  const dir = fixture(t);
  const { openAssistant, parseMinute, SESSION_TTL_MS } = await import('./assistant.mjs');
  assert.notEqual(parseMinute('2032-02-29T23:59Z'), null);
  assert.equal(parseMinute('2031-02-29T23:59Z'), null);
  let time = Date.parse(at('09:00'));
  const agent = openAssistant(dir, 'A', 'ru', () => time);
  t.after(() => agent.close());
  assert.equal(agent.say('Живу в Москве, хочу работать').code, 'workplace');
  assert.equal(agent.say('Вопрос про заселение в области').code, 'confirm_housing');
  time += SESSION_TTL_MS;
  assert.equal(agent.say('да').code, 'unknown');
  assert.equal(agent.say('Что дальше?').code, 'workplace');
});

test('only the confirmed case persists; region intake and a proposal lost on restart', (t) => {
  const dir = fixture(t);
  const first = run(dir, 'A', 'ru', '09:00', 'Нужна работа', 'Что дальше?', 'Я в Москве', 'Вопрос про заселение');
  assert.deepEqual(codes(first), ['region', 'region', 'workplace', 'confirm_housing']);
  const second = run(dir, 'A', 'ru', '09:01', 'да', 'Что дальше?', 'В Подмосковье');
  assert.notEqual(first.pid, second.pid);
  assert.deepEqual(codes(second), ['unknown', 'workplace', 'work_mo']);
});

test('unknown, contradictory, PII and SOS do not advance or persist raw text', (t) => {
  const dir = fixture(t);
  const marker = 'synthetic-person@example.invalid';
  const result = run(dir, 'A', 'ru', '09:00', 'Расскажи про фиолетовых пингвинов', 'хочу работать и заселиться',
    'Живу в Москве, хочу работать', 'не в Москве', 'и в Москве, и в области',
    `В Москве ${marker}`, 'Нужно жильё, мой телефон 00000000000',
    'Работа в Москве\u001b[31m', 'Мне угрожают, мой телефон 00000000000', 'что дальше?');
  assert.deepEqual(codes(result), ['unknown', 'unknown', 'workplace', 'unknown', 'unknown', 'privacy', 'privacy', 'privacy', 'sos', 'workplace']);
  assert.doesNotMatch(JSON.stringify(result), /synthetic-person|00000000000|пингвинов/);
  const db = new DatabaseSync(join(dir, 'personal.sqlite'), { readOnly: true });
  try {
    const row = db.prepare('SELECT * FROM person').get();
    assert.deepEqual({ ...row }, { owner: 'A', lang: 'ru', topic: 'work', region: 'moscow', step: 2, question: 'workplace', fact: null });
    assert.equal(db.prepare('SELECT count(*) n FROM reminder').get().n, 0);
  } finally { db.close(); }
});

test('trusted temp scope and separate owner validation', (t) => {
  const dir = fixture(t);
  for (const [location, who] of [[process.cwd(), 'A'], [dir, 'B /cancel 1']]) {
    const proc = spawnSync(process.execPath, [cli, location, who, 'ru', '--json', '--now', at('09:00')], {
      input: 'что дальше?\n', encoding: 'utf8', timeout: 5000,
    });
    assert.equal(proc.status, 2);
    assert.equal(proc.stdout, '');
  }
});

const locales = {
  ru: ['Живу в Москве, ищу работу', 'Что делать дальше?', 'Рабочее место в области', 'неслыханные фиолетовые пингвины', 'мне угрожают', /работать/, /работодател/],
  uz: ['Moskvada yashayman, ish izlayapman', 'Keyin nima qilaman?', 'Ish joyim viloyatda', 'binafsha pingvinlar', 'menga tahdid qilishyapti', /ishlaysiz/, /beruvchidan/],
  tg: ['Дар Маскав зиндагӣ мекунам, кор меҷӯям', 'Баъд чӣ кор кунам?', 'Ҷойи кор дар вилояти Маскав', 'пингвинҳои бунафш', 'ба ман таҳдид мекунанд', /кор мекунед/, /корфармо/],
  ky: ['Москвада жашайм, жумуш издеп жүрөм', 'Андан кийин эмне кылам?', 'Иш ордум Москва облусунда', 'кызгылт көк пингвиндер', 'мени коркутуп жатышат', /иштейсиз/, /берүүчүдөн/],
};
for (const [lang, [start, next, answer, unknown, sos, questionText, actionText]] of Object.entries(locales)) {
  test(`${lang}: unseen phrasing, localized question/action, refusal, SOS and reminder`, (t) => {
    const dir = fixture(t);
    const re = run(dir, 'A', lang, '09:00', start, unknown, sos, next, answer, `/remind ${at('09:20')}`);
    assert.deepEqual(codes(re), ['workplace', 'unknown', 'sos', 'workplace', 'work_mo', 'scheduled']);
    assert.match(re.messages[0].text, questionText);
    assert.match(re.messages[4].text, actionText);
    assert.notEqual(re.messages[1].text, re.messages[2].text);
    const resumed = run(dir, 'A', 'ru', '09:20', '/due');
    assert.deepEqual(codes(resumed), ['due']);
    assert.match(resumed.messages[0].items[0].text, actionText);
  });
}

const housing = {
  ru: ['Живу в Москве, хочу работать', 'Живу в области, вопрос про заселение', 'да', 'Живу у собственника', /собственник/],
  uz: ['Moskvada yashayman, ish izlayapman', 'Viloyatda yashayman, joylashish haqida savol', 'ha', 'Uy egasi bilan turibman', /uy egasi/],
  tg: ['Дар Маскав зиндагӣ мекунам, кор меҷӯям', 'Дар вилояти Маскав зиндагӣ мекунам, савол дар бораи ҷойгиршавӣ', 'ҳа', 'Назди соҳиби хона зиндагӣ мекунам', /соҳиби хона/],
  ky: ['Москвада жашайм, жумуш издеп жүрөм', 'Москва облусунда жашайм, жайгашуу боюнча суроо', 'ооба', 'Үй ээси менен жашайм', /үйдүн ээси/],
};
for (const [lang, [start, change, yes, answer, text]] of Object.entries(housing)) {
  test(`${lang}: confirmation before case change, localized housing branch`, (t) => {
    const dir = fixture(t);
    const result = run(dir, 'A', lang, '09:00', start, change, yes, answer);
    assert.deepEqual(codes(result), ['workplace', 'confirm_housing', 'host', 'host_owner']);
    assert.match(result.messages[3].text, text);
  });
}
