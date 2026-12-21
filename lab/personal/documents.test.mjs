import assert from 'node:assert/strict';
import { closeSync, openSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { makePrivateDir, openAssistant, SESSION_TTL_MS } from './assistant.mjs';

const starts = {
  ru: { mmc: 'Что с моим патентом?', submitted: 'Я уже подал заявление в московский ММЦ', mmcWhere: 'Уже подал', office: 'Московский ММЦ', prep: 'Готовлю подачу', payment: 'Оплата', mmcNo: 'Форма не открылась', mmcYes: 'Результат открылся', gos: 'Помоги с Госуслугами', create: 'Создаю аккаунт', login: 'Не могу войти', verify: 'Подтверждаю личность', inn: 'Нужен ИНН', find: 'Узнать номер', first: 'Впервые', proof: 'Подтверждение', snils: 'Потерял СНИЛС', lost: 'Потерял бумагу, номер помню', noAccess: 'Потерял подтверждение СНИЛС и не могу войти', officeVisit: 'Очно', done: 'Получилось', next: 'Что дальше?', yes: 'Да', no: 'Нет', correct: 'Исправить', code: 'Мне пришёл код, продиктовать?', transfer: 'Вот мой СНИЛС — синтетический маркер', invalid: 'Не подал в московский ММЦ, нужен ИНН' },
  uz: { mmc: 'Patentim nima bo‘ldi?', submitted: 'Moskva MMKga ariza topshirdim', mmcWhere: 'Topshirdim', office: 'Moskva MMK', prep: 'Topshirishga tayyorman', payment: 'To‘lov', mmcNo: 'Shakl ochilmadi', mmcYes: 'Natija ochildi', gos: 'Gosuslugi bo‘yicha yordam kerak', create: 'Hisob ochyapman', login: 'Kira olmayapman', verify: 'Shaxsimni tasdiqlayapman', inn: 'INN kerak', find: 'Raqamni bilish', first: 'Birinchi marta', proof: 'Tasdiq hujjati', snils: 'SNILSni yo‘qotdim', lost: 'Qog‘ozni yo‘qotdim, raqamni eslayman', noAccess: 'SNILS tasdig‘ini yo‘qotdim va kira olmayapman', officeVisit: 'Shaxsan', done: 'Uddaladim', next: 'Keyin nima qilay?', yes: 'Ha', no: 'Yo‘q', correct: 'Tuzatish', code: 'Kod keldi, aytaymi?', transfer: 'Mana mening SNILSim — sun’iy belgi', invalid: 'Moskva MMKga topshirmadim, INN kerak' },
  tg: { mmc: 'Патентам чӣ шуд?', submitted: 'Ба ММЦ-и Маскав ариза супоридам', mmcWhere: 'Супоридам', office: 'ММЦ-и Маскав', prep: 'Ба супоридан омода мешавам', payment: 'Пардохт', mmcNo: 'Шакл кушода нашуд', mmcYes: 'Натиҷа кушода шуд', gos: 'Бо Госуслуги ёрӣ диҳед', create: 'Ҳисоб мекушоям', login: 'Ворид шуда наметавонам', verify: 'Шахсиятамро тасдиқ мекунам', inn: 'ИНН лозим аст', find: 'Рақамро фаҳмидан', first: 'Бори аввал', proof: 'Ҳуҷҷати тасдиқ', snils: 'СНИЛС-ро гум кардам', lost: 'Коғазро гум кардам, рақамро дар ёд дорам', noAccess: 'Тасдиқи СНИЛС-ро гум кардам ва ворид шуда наметавонам', officeVisit: 'Ҳузурӣ', done: 'Муваффақ шудам', next: 'Баъд чӣ кор кунам?', yes: 'Ҳа', no: 'Не', correct: 'Ислоҳ', code: 'Рамз омад, гӯям?', transfer: 'Ин СНИЛС-и ман аст — нишонаи сохта', invalid: 'Ба ММЦ-и Маскав насупоридам, ИНН лозим аст' },
  ky: { mmc: 'Патентим эмне болду?', submitted: 'Москвадагы ММЦга арыз тапшырдым', mmcWhere: 'Тапшырдым', office: 'Москвадагы ММЦ', prep: 'Тапшырууга даярданып жатам', payment: 'Төлөм', mmcNo: 'Форма ачылган жок', mmcYes: 'Жыйынтык ачылды', gos: 'Госуслуги боюнча жардам керек', create: 'Аккаунт ачып жатам', login: 'Кире албай жатам', verify: 'Жеке өздүгүмдү ырастап жатам', inn: 'ИНН керек', find: 'Номерди билүү', first: 'Биринчи жолу', proof: 'Ырастоочу документ', snils: 'СНИЛСти жоготтум', lost: 'Кагазды жоготтум, номер эсимде', noAccess: 'СНИЛС ырастоосун жоготтум жана кире албай жатам', officeVisit: 'Жеке баруу', done: 'Ийгиликтүү болду', next: 'Кийинки кадам?', yes: 'Ооба', no: 'Жок', correct: 'Оңдоо', code: 'Код келди, айтып берейинби?', transfer: 'Бул менин СНИЛСим — жасалма белги', invalid: 'Москвадагы ММЦга тапшырган жокмун, ИНН керек' },
};

function fixture(t, lang) {
  const dir = makePrivateDir();
  let time = Date.parse('2032-03-01T09:00Z');
  const handles = new Set();
  t.after(() => { for (const bot of handles) bot.close(); rmSync(dir, { recursive: true, force: true }); });
  return {
    dir,
    shift(ms) { time += ms; },
    open(owner = 'A', language = lang) {
      const bot = openAssistant(dir, owner, language, () => time);
      handles.add(bot);
      return { ...bot, close() { bot.close(); handles.delete(bot); } };
    },
    db(run) {
      const db = new DatabaseSync(join(dir, 'personal.sqlite'));
      try { return run(db); } finally { db.close(); }
    },
    snapshot() {
      return this.db((db) => Object.fromEntries(db.prepare("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name").all()
        .map(({ name }) => [name, db.prepare(`SELECT * FROM "${name}" ORDER BY 1`).all()])));
    },
  };
}
const codes = (a, ...inputs) => inputs.map((input) => a.say(input).code);
const createdAccount = {
  ru: 'Аккаунт создан', uz: 'Hisob ochildi', tg: 'Ҳисоб сохта шуд', ky: 'Аккаунт түзүлдү',
};

for (const [lang, l] of Object.entries(starts)) {
  test(`${lang}: lost paper without a document name asks for clarification and never creates a case`, (t) => {
    const f = fixture(t, lang);
    const a = f.open();
    const before = f.snapshot();
    assert.equal(a.say(l.lost).code, 'which_document');
    assert.deepEqual(f.snapshot(), before);
    assert.equal(a.say(l.yes).code, 'unknown');
    assert.deepEqual(codes(a, l.snils, l.lost), ['snils_lost', 'snils_proof']);
  });

  test(`${lang}: repeating child completion after return and restart cannot complete the account step`, (t) => {
    const f = fixture(t, lang);
    const a = f.open();
    assert.deepEqual(codes(a, l.gos, l.create, l.snils, l.yes, l.find, l.done),
      ['gos_goal', 'gos_create', 'confirm_snils', 'snils_lost', 'snils_number', 'returned']);
    const prompt = a.say(l.next);
    assert.equal(prompt.code, 'gos_create');
    a.close();
    const b = f.open();
    const { id } = b.say('/remind 2032-03-01T10:00Z');
    const before = f.snapshot();
    for (const input of [l.done, l.done, `${createdAccount[lang]}?`]) {
      const reply = b.say(input);
      assert.equal(reply.code, 'unknown');
      assert.ok(reply.text.endsWith(prompt.text));
      assert.deepEqual(f.snapshot(), before);
    }
    assert.equal(b.say(l.next).text, prompt.text);
    assert.deepEqual(b.say('/memory').memory.reminders, [{ id, at: '2032-03-01T10:00Z' }]);
    assert.equal(b.say(createdAccount[lang]).code, 'gos_reported');
    assert.deepEqual(b.say('/memory').memory.reports, ['gos_reported', 'snils_reported']);
  });
  test(`${lang}: MMЦ goals, submission office, unverified status and safe correction`, (t) => {
    const f = fixture(t, lang);
    const a = f.open();
    assert.deepEqual(codes(a, l.mmc, l.mmcWhere, l.office, l.mmcNo, l.next, l.mmcYes),
      ['mmc_goal', 'mmc_office', 'mmc_status', 'mmc_unavailable', 'mmc_status', 'mmc_reported']);
    assert.deepEqual(codes(a, l.correct, l.no, l.next, l.correct, '/help', l.yes, l.correct, l.yes, l.prep),
      ['confirm_correct', 'kept', 'mmc_reported', 'confirm_correct', 'doc_help', 'unknown', 'confirm_correct', 'mmc_goal', 'mmc_prepare']);
    assert.deepEqual(codes(a, l.correct, l.yes, l.payment), ['confirm_correct', 'mmc_goal', 'mmc_payment']);
    assert.deepEqual(codes(f.open('B'), l.submitted), ['mmc_status']);
  });

  test(`${lang}: Gosuslugi separates access, identity confirmation and creation`, (t) => {
    const a = fixture(t, lang).open();
    assert.deepEqual(codes(a, l.gos, l.login, l.correct, l.yes, l.verify, l.correct, l.yes, l.create),
      ['gos_goal', 'gos_login', 'confirm_correct', 'gos_goal', 'gos_verify', 'confirm_correct', 'gos_goal', 'gos_create']);
  });

  test(`${lang}: INN lookup, initial registration, and proof; MMЦ to INN only by consent`, (t) => {
    const f = fixture(t, lang);
    const a = f.open();
    assert.equal(a.say(l.submitted).code, 'mmc_status');
    const before = f.snapshot();
    assert.deepEqual(codes(a, l.inn, l.no, l.next), ['confirm_inn', 'kept', 'mmc_status']);
    assert.deepEqual(f.snapshot(), before);
    assert.deepEqual(codes(a, l.inn, l.yes, l.find, l.done, l.next), ['confirm_inn', 'inn_goal', 'inn_find', 'returned', 'mmc_status']);
    assert.deepEqual(f.snapshot().person, before.person, 'child report restores exact parent case');
    assert.deepEqual(codes(a, l.inn, l.yes, l.first, l.correct, l.yes, l.proof),
      ['confirm_inn', 'inn_goal', 'inn_first', 'confirm_correct', 'inn_goal', 'inn_proof']);
  });

  test(`${lang}: lost SNILS paper is not initial registration; parent survives restart and route returns`, (t) => {
    const f = fixture(t, lang);
    const b = f.open('B');
    assert.deepEqual(codes(b, l.gos, l.create), ['gos_goal', 'gos_create']);
    const parent = b.say('/memory').memory.case;
    assert.deepEqual(codes(b, l.noAccess, l.yes), ['confirm_snils', 'snils_offline']);
    assert.equal(b.say('/remind 2032-03-01T10:00Z').code, 'scheduled');
    const before = f.snapshot();
    b.close();
    f.shift(SESSION_TTL_MS + 1);
    const restarted = f.open('B', lang === 'ru' ? 'ky' : 'ru');
    assert.equal(restarted.say(l.next).code, 'snils_offline');
    assert.deepEqual(restarted.say('/memory').memory.parent, parent);
    // The mixed utterance is not on the service-name allowlist. It must hit the privacy gate, not a document transition.
    assert.deepEqual(codes(restarted, l.code, l.transfer, l.invalid, l.yes), ['privacy', 'privacy', 'privacy', 'unknown']);
    assert.deepEqual(f.snapshot(), before);
    assert.deepEqual(codes(restarted, l.officeVisit, l.done, l.next, l.done, createdAccount[lang]),
      ['snils_inperson', 'returned', 'gos_create', 'unknown', 'gos_reported']);
    const a = f.open();
    assert.deepEqual(codes(a, l.snils, l.lost, l.officeVisit), ['snils_lost', 'snils_proof', 'snils_inperson']);
    assert.doesNotMatch(JSON.stringify(f.snapshot()), /синтетический маркер|sun’iy belgi|нишонаи сохта|жасалма белги/u);
  });

  test(`${lang}: forget needs fresh same-session consent; deletion is owner-only and ABA-safe`, (t) => {
    const f = fixture(t, lang);
    const old = f.open();
    const a = f.open();
    const b = f.open('B');
    assert.deepEqual(codes(old, l.gos, l.create, l.noAccess, l.yes, '/forget'),
      ['gos_goal', 'gos_create', 'confirm_snils', 'snils_offline', 'confirm_forget']);
    assert.deepEqual(codes(b, l.submitted, '/remind 2032-03-01T10:00Z', l.yes), ['mmc_status', 'scheduled', 'unknown']);
    const bMemory = b.say('/memory').memory;
    assert.deepEqual(codes(a, l.yes, '/forget', '/memory', l.yes, '/forget', l.no, '/forget', l.yes, l.yes),
      ['unknown', 'confirm_forget', 'memory', 'unknown', 'confirm_forget', 'kept', 'confirm_forget', 'forgotten', 'unknown']);
    const cleared = f.snapshot();
    assert.deepEqual(cleared.person.map((row) => row.owner), ['B']);
    for (const rows of Object.values(cleared)) assert.equal(rows.some((row) => row.owner === 'A'), false);
    assert.deepEqual(b.say('/memory').memory, bMemory);
    assert.equal(a.say('/memory').memory.case, null);
    assert.deepEqual(codes(a, l.gos, l.create, l.noAccess, l.yes), ['gos_goal', 'gos_create', 'confirm_snils', 'snils_offline']);
    assert.equal(old.say(l.yes).code, 'unknown', 'another open handle cannot delete a recreated case');
    assert.equal(a.say(l.next).code, 'snils_offline');
  });
}

test('safe Russian document paraphrases name a goal without reporting a fact or accepting a number', (t) => {
  const f = fixture(t, 'ru');
  const a = f.open();
  const b = f.open('B');
  assert.equal(a.say('Мне нужен ИНН').code, 'inn_goal');
  assert.equal(b.say('Как проверить статус патента?').code, 'mmc_goal');
  const before = f.snapshot();
  assert.equal(a.say('Мне нужен ИНН: маркер').code, 'privacy');
  assert.equal(b.say('Как проверить статус патента, заявление уже принято?').code, 'unknown');
  assert.deepEqual(f.snapshot(), before);
});

test('old unversioned schema fails without migration or writes', (t) => {
  const f = fixture(t, 'ru');
  const path = join(f.dir, 'personal.sqlite');
  closeSync(openSync(path, 'wx', 0o600));
  const legacy = new DatabaseSync(path);
  legacy.exec('CREATE TABLE person(owner TEXT PRIMARY KEY) STRICT; INSERT INTO person VALUES (\'A\');');
  legacy.close();
  const before = f.snapshot();
  assert.throws(() => f.open(), { code: 'UNSUPPORTED_LAB_DATABASE' });
  assert.deepEqual(f.snapshot(), before);
  assert.equal(f.db((db) => db.prepare('PRAGMA user_version').get().user_version), 0);
});
