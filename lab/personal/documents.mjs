import { statement, withoutQuestion } from './intent.mjs';

// State codes also generate SQLite constraints; transitions never contain user text.
export const documentStates = Object.freeze({
  mmc_goal: ['mmc', 1], mmc_office: ['mmc', 2, 'submitted'],
  mmc_status: ['mmc', 3, 'submitted_moscow'], mmc_prepare: ['mmc', 3, 'preparing'], mmc_payment: ['mmc', 3, 'payment_help'],
  mmc_reported: ['mmc', 4, 'user_saw_mmc_result', true],
  gos_goal: ['gos', 1], gos_create: ['gos', 2, 'creating_account'], gos_login: ['gos', 2, 'login_help'],
  gos_verify: ['gos', 2, 'identity_help'], gos_reported: ['gos', 3, 'user_finished_gos_step', true],
  inn_goal: ['inn', 1], inn_find: ['inn', 2, 'lookup'], inn_first: ['inn', 2, 'first_registration'],
  inn_proof: ['inn', 2, 'proof'], inn_reported: ['inn', 3, 'user_finished_inn_step', true],
  snils_goal: ['snils', 1], snils_lost: ['snils', 1, 'lost'],
  snils_offline: ['snils', 2, 'lost_no_login'], snils_proof: ['snils', 2, 'lost_proof'],
  snils_number: ['snils', 2, 'lookup'], snils_first: ['snils', 2, 'first_registration'],
  snils_inperson: ['snils', 3, 'inperson'], snils_inperson_offline: ['snils', 3, 'lost_no_login'],
  snils_online: ['snils', 3, 'online'], snils_reported: ['snils', 4, 'user_finished_snils_step', true],
});
export const documentTopics = ['mmc', 'gos', 'inn', 'snils'];
export function docRow(code) {
  const [topic, step, fact = null, terminal = false] = documentStates[code];
  return { topic, step, fact, question: terminal ? null : code };
}
export function documentCode(row) {
  if (!row || !documentTopics.includes(row.topic)) return;
  return row.question ?? `${row.topic}_reported`;
}
export const documentDisplay = (code) => code === 'snils_inperson_offline' ? 'snils_inperson' : code;

// Full utterances, with the explicit short options printed by each prompt. No
// unrestricted slots for place names, identifiers, or reported portal contents.
const variants = {
  ru: {
    mmc_goal: ['ммц', 'патент', 'что с моим патентом', 'помоги с патентом', 'как проверить статус патента'],
    mmc_status: ['я уже подал заявление в московский ммц', 'подал заявление в московский ммц', 'подала заявление в московский ммц', 'подал в ммц москвы'],
    gos_goal: ['госуслуги', 'помоги с госуслугами', 'помогите с госуслугами', 'помоги с аккаунтом'],
    inn_goal: ['инн', 'нужен инн', 'помоги с инн', 'мне нужен инн'], snils_goal: ['снилс', 'нужен снилс', 'помоги со снилс'],
    lost_paper: ['потерял бумагу, номер помню'], account_created: ['аккаунт создан'],
    snils_lost: ['потерял снилс', 'потеряла снилс'], snils_proof: ['потерял подтверждение снилс', 'потеряла подтверждение снилс'],
    snils_offline: ['потерял подтверждение снилс и не могу войти', 'потеряла подтверждение снилс и не могу войти', 'потерял бумагу снилс, в госуслуги не могу войти'],
    submitted: ['уже подал', 'уже подала', 'подал заявление'], office: ['московский ммц', 'ммц москвы'], prep: ['готовлю подачу', 'еще не подал', 'еще не подала'], payment: ['оплата', 'вопрос об оплате'],
    saw: ['результат открылся', 'открылся'], unavailable: ['форма не открылась', 'не открылось', 'результат не открылся'],
    create: ['создаю аккаунт', 'регистрация', 'создаю учетную запись'], login: ['не могу войти', 'вход'], verify: ['подтверждаю личность', 'подтверждение личности'],
    find: ['узнать номер', 'нужен номер'], first: ['впервые', 'первая регистрация'], proof: ['подтверждение', 'нужен документ'],
    inperson: ['очно', 'могу прийти'], online: ['онлайн'], done: ['получилось', 'удалось'], fail: ['не получилось', 'не удалось', 'форма не нашла номер'],
    correct: ['исправить', 'поправить'], return: ['вернуться назад', 'назад'], continue: ['продолжить'], help: ['помощь'], advisor: ['помоги выбрать'],
  },
  uz: {
    mmc_goal: ['mmk', 'patent', 'patentim nima bo‘ldi'], mmc_status: ['moskva mmkga ariza topshirdim', 'moskva mmkga topshirdim'],
    gos_goal: ['gosuslugi', 'gosuslugi bo‘yicha yordam kerak'], inn_goal: ['inn', 'inn kerak'], snils_goal: ['snils', 'snils kerak'],
    lost_paper: ['qog‘ozni yo‘qotdim, raqamni eslayman'], account_created: ['hisob ochildi'],
    snils_lost: ['snilsni yo‘qotdim'], snils_proof: ['snils tasdig‘ini yo‘qotdim'],
    snils_offline: ['snils tasdig‘ini yo‘qotdim va kira olmayapman'],
    submitted: ['topshirdim'], office: ['moskva mmk'], prep: ['topshirishga tayyorman', 'hali topshirmadim'], payment: ['to‘lov'],
    saw: ['natija ochildi'], unavailable: ['shakl ochilmadi', 'natija ochilmadi'], create: ['hisob ochyapman'], login: ['kira olmayapman'], verify: ['shaxsimni tasdiqlayapman'],
    find: ['raqamni bilish'], first: ['birinchi marta'], proof: ['tasdiq hujjati'], inperson: ['shaxsan'], online: ['onlayn'], done: ['uddaladim'], fail: ['uddalay olmadim'],
    correct: ['tuzatish'], return: ['ortga qaytish'], continue: ['davom etish'], help: ['yordam'], advisor: ['tanlashga yordam bering'],
  },
  tg: {
    mmc_goal: ['ммц', 'патент', 'патентам чӣ шуд'], mmc_status: ['ба ммц-и маскав ариза супоридам', 'ба ммц-и маскав супоридам'],
    gos_goal: ['госуслуги', 'бо госуслуги ёрӣ диҳед'], inn_goal: ['инн', 'инн лозим аст'], snils_goal: ['снилс', 'снилс лозим аст'],
    lost_paper: ['коғазро гум кардам, рақамро дар ёд дорам'], account_created: ['ҳисоб сохта шуд'],
    snils_lost: ['снилс-ро гум кардам'], snils_proof: ['тасдиқи снилс-ро гум кардам'],
    snils_offline: ['тасдиқи снилс-ро гум кардам ва ворид шуда наметавонам'],
    submitted: ['супоридам'], office: ['ммц-и маскав'], prep: ['ба супоридан омода мешавам', 'ҳанӯз насупоридам'], payment: ['пардохт'],
    saw: ['натиҷа кушода шуд'], unavailable: ['шакл кушода нашуд', 'натиҷа кушода нашуд'], create: ['ҳисоб мекушоям'], login: ['ворид шуда наметавонам'], verify: ['шахсиятамро тасдиқ мекунам'],
    find: ['рақамро фаҳмидан'], first: ['бори аввал'], proof: ['ҳуҷҷати тасдиқ'], inperson: ['ҳузурӣ'], online: ['онлайн'], done: ['муваффақ шудам'], fail: ['муваффақ нашудам'],
    correct: ['ислоҳ'], return: ['бозгашт'], continue: ['идома'], help: ['ёрӣ', 'кумак'], advisor: ['дар интихоб кумак кунед'],
  },
  ky: {
    mmc_goal: ['ммц', 'патент', 'патентим эмне болду'], mmc_status: ['москвадагы ммцга арыз тапшырдым', 'москвадагы ммцга тапшырдым'],
    gos_goal: ['госуслуги', 'госуслуги боюнча жардам керек'], inn_goal: ['инн', 'инн керек'], snils_goal: ['снилс', 'снилс керек'],
    lost_paper: ['кагазды жоготтум, номер эсимде'], account_created: ['аккаунт түзүлдү'],
    snils_lost: ['снилсти жоготтум'], snils_proof: ['снилс ырастоосун жоготтум'],
    snils_offline: ['снилс ырастоосун жоготтум жана кире албай жатам'],
    submitted: ['тапшырдым'], office: ['москвадагы ммц'], prep: ['тапшырууга даярданып жатам', 'али тапшырган жокмун'], payment: ['төлөм'],
    saw: ['жыйынтык ачылды'], unavailable: ['форма ачылган жок', 'жыйынтык ачылган жок'], create: ['аккаунт ачып жатам'], login: ['кире албай жатам'], verify: ['жеке өздүгүмдү ырастап жатам'],
    find: ['номерди билүү'], first: ['биринчи жолу'], proof: ['ырастоочу документ'], inperson: ['жеке баруу'], online: ['онлайн'], done: ['ийгиликтүү болду'], fail: ['ишке ашкан жок'],
    correct: ['оңдоо'], return: ['артка кайтуу'], continue: ['улантуу'], help: ['жардам'], advisor: ['тандоого жардам бериңиз'],
  },
};
const choices = Object.fromEntries(Object.entries(variants).map(([lang, codes]) => [lang, new Map(
  Object.entries(codes).flatMap(([code, phrases]) => phrases.map((phrase) => [statement(phrase), code])),
)]));
export function documentIntent(input, lang) {
  const bare = withoutQuestion(input);
  const intent = choices[lang].get(bare.replace(/!$/u, ''));
  // Questions can name a topic but cannot report facts, access or completion.
  return bare === input || intent?.endsWith('_goal') || ['help', 'continue'].includes(intent) ? intent : undefined;
}

const advances = {
  mmc_goal: { submitted: 'mmc_office', mmc_status: 'mmc_status', prep: 'mmc_prepare', payment: 'mmc_payment' },
  mmc_office: { office: 'mmc_status', mmc_status: 'mmc_status' },
  gos_goal: { create: 'gos_create', login: 'gos_login', verify: 'gos_verify' },
  inn_goal: { find: 'inn_find', first: 'inn_first', proof: 'inn_proof' },
  snils_goal: { find: 'snils_number', first: 'snils_first', proof: 'snils_proof', lost_paper: 'snils_proof', snils_lost: 'snils_lost', snils_proof: 'snils_proof', snils_offline: 'snils_offline' },
  snils_lost: { find: 'snils_number', proof: 'snils_proof', lost_paper: 'snils_proof', snils_proof: 'snils_proof', snils_offline: 'snils_offline' },
  snils_proof: { inperson: 'snils_inperson', online: 'snils_online', login: 'snils_offline', snils_offline: 'snils_offline' },
  snils_offline: { inperson: 'snils_inperson_offline' },
  snils_online: { login: 'snils_offline' },
};
export function documentAdvance(code, intent) {
  const target = advances[code];
  return target && Object.hasOwn(target, intent) ? target[intent] : null;
}
const reportable = new Set(['mmc_status', 'gos_create', 'gos_login', 'gos_verify', 'inn_find', 'inn_first', 'inn_proof', 'snils_number', 'snils_first', 'snils_inperson', 'snils_inperson_offline', 'snils_online']);
export const allowsReport = (code) => reportable.has(code);
// Suspended parent steps that can be completed use their own report phrase,
// never the same generic completion as a child (including after a restart).
export const isDocumentReport = (code, intent) => allowsReport(code) &&
  intent === (code === 'mmc_status' ? 'saw' : code === 'gos_create' ? 'account_created' : 'done');
export const canSuspend = (parent, child) => (parent === 'gos_create' && child === 'snils') || (parent?.startsWith('mmc_') && child === 'inn');
