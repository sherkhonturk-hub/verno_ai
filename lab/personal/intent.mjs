// Whole utterances only. A matching prefix, location or topic is not a fact.
const phrases = {
  ru: {
    work: ['хочу работать', 'хочу устроиться на работу', 'ищу работу', 'ищу себе работу', 'нужна работа', 'как найти работу', 'совет по трудоустройству', 'требуется консультация по трудоустройству'],
    housing: ['вопрос про заселение', 'вопрос про заселение и учёт', 'вопрос по заселению', 'хочу заселиться', 'вопрос про учёт', 'нужно жильё', 'как заселиться и встать на учёт', 'помощь при заселении', 'нужна помощь с заселением'],
    next: ['что дальше', 'что делать дальше', 'какой следующий шаг', 'что мне делать дальше', 'давайте продолжим'],
    host_owner: ['у собственника', 'у хозяина квартиры', 'у владельца жилья', 'живу у собственника', 'живу у собственника жилья'],
    host_family: ['у родственника', 'у родственников', 'у родных', 'живу у родственников', 'живу у семьи', 'живу у брата', 'остановился у брата'],
  },
  uz: {
    work: ['ish qidiryapman', 'ish topmoqchiman', 'ish izlayman', 'ish izlayapman', 'ishlamoqchiman', "ishga kirish uchun yo'l-yo'riq", 'ish topish haqida maslahat', 'ishga kirish bo‘yicha maslahat kerak'],
    housing: ['joylashish haqida savol', 'turar joy kerak', 'roʻyxat haqida savol', 'uyga joylashmoqchiman', 'joylashishga yordam bering', 'joylashish uchun yordam kerak'],
    next: ['keyin nima qilishim kerak', 'navbatdagi qadam', 'keyin nima qilay', 'keyin nima qilaman', 'davom etamiz'],
    host_owner: ['uy egasinikida', 'uy egasi bilan', 'uy egasi bilan turibman'],
    host_family: ['qarindoshimnikida', 'qarindoshlar bilan', 'qarindoshlarimnikida', 'ukamnikida yashab turibman', 'akamnikida yashayman'],
  },
  tg: {
    work: ['кор меҷӯям', 'кор ёфтан мехоҳам', 'ба кор даромадан мехоҳам', 'ба ман кор лозим аст', 'ба кор даромадан маслиҳат диҳед', 'дар бораи ба кор даромадан машварат лозим аст'],
    housing: ['савол дар бораи ҷойгиршавӣ', 'ҷойи зист лозим аст', 'савол дар бораи қайд', 'мехоҳам ҷойгир шавам', 'кумак барои ҷойгир шудан', 'барои ҷойгир шудан {at} кумак лозим аст'],
    next: ['баъд чӣ кор кардан лозим', 'баъд чӣ кор кунам', 'қадами навбатӣ', 'ҳоло чӣ кор кунам', 'идома диҳем'],
    host_owner: ['назди соҳиби хона', 'бо соҳиби манзил', 'назди соҳиби хона зиндагӣ мекунам'],
    host_family: ['назди хешовандон', 'бо хешовандонам', 'бо бародарам зиндагӣ дорам', 'дар хонаи бародарам зиндагӣ мекунам'],
  },
  ky: {
    work: ['жумуш издеп жатам', 'жумуш издеп жүрөм', 'жумуш тапкым келет', 'иштегим келет', 'мага жумуш керек', 'жумушка орношууга көмөк керек', 'жумушка орношуу боюнча кеңеш керек'],
    housing: ['жайгашуу боюнча суроо', 'турак жай керек', 'каттоо тууралуу суроо', 'жайгашкым келет', 'жайгашуу үчүн жардам бериңиз', 'жайгашууга жардам керек'],
    next: ['андан кийин эмне кылышым керек', 'андан кийин эмне кылам', 'кийинки кадам', 'эми эмне кылайын', 'уланталы'],
    host_owner: ['үйдүн ээсиникинде', 'үй ээси менен', 'үй ээси менен жашайм'],
    host_family: ['туугандардыкында', 'туугандарым менен', 'эжемдикинде жашап жатам', 'агамдыкында жашайм'],
  },
};

export const normalize = (s) => s.normalize('NFKC').toLowerCase().replace(/ё/g, 'е')
  .replace(/[’ʻʼ‘`]/gu, "'").replace(/[^\p{L}' ]+/gu, ' ').replace(/ +/g, ' ').trim();
// Security matching treats quotes as boundaries, not word characters. Keep the
// apostrophe-aware form as well for Uzbek phrases that use it inside words.
export const guardText = (normalized) => normalized.replace(/'+/g, ' ').replace(/ +/g, ' ').trim();

// Unlike SOS normalization, this preserves punctuation inside the utterance and question marks.
export const statement = (s) => s.normalize('NFC').toLowerCase().replace(/ё/g, 'е')
  .replace(/[’ʻʼ‘`]/gu, "'").replace(/ +/g, ' ').trim().replace(/\.$/u, '').trimEnd();
const has = (choices, text) => choices.some((choice) => statement(choice) === text);

const places = {
  ru: {
    moscow: ['в москве'], mo: ['в московской области', 'в подмосковье'], short: ['в области'],
    names: { moscow: ['москва'], mo: ['московская область', 'подмосковье', 'область'] },
    region: ['я {at}', 'я живу {at}', 'живу {at}'],
    workplace: ['рабочее место {at}', 'место работы {at}', 'работаю {at}'],
    request: ['{topic} {at}'],
  },
  uz: {
    moscow: ['moskvada', 'moskva shahrida'], mo: ['moskva viloyatida'], short: ['viloyatda'],
    names: { moscow: ['moskva'], mo: ['moskva viloyati', 'viloyat'] },
    region: ['men {at} yashayman', '{at} yashayman'],
    workplace: ['ish joyim {at}', '{at} ishlayman'], request: ['{at} {topic}'],
  },
  tg: {
    moscow: ['дар маскав', 'дар шаҳри маскав'], mo: ['дар вилояти маскав'], short: ['дар вилоят'],
    names: { moscow: ['маскав'], mo: ['вилояти маскав', 'вилоят'] },
    region: ['ман {at} зиндагӣ мекунам', '{at} зиндагӣ мекунам'],
    workplace: ['ҷойи кор {at}', 'ҷойи корам {at}', '{at} кор мекунам'],
    request: ['{at} {topic}'],
  },
  ky: {
    moscow: ['москвада', 'москва шаарында'], mo: ['москва облусунда'], short: ['облусунда'],
    names: { moscow: ['москва'], mo: ['москва облусу', 'облус'] },
    region: ['мен {at} жашайм', '{at} жашайм'],
    workplace: ['иш ордум {at}', '{at} иштейм'], request: ['{at} {topic}'],
  },
};
const regions = ['moscow', 'mo'];
const atPlaces = (p, region, short) => short && region === 'mo' ? [...p.mo, ...p.short] : p[region];
export function answer(text, lang, question) {
  if (question === 'host') return ['host_owner', 'host_family'].find((fact) => has(phrases[lang][fact], text));
  if (question !== 'region' && question !== 'workplace') return;
  const p = places[lang];
  return regions.find((region) => has(p.names[region], text) || atPlaces(p, region, true).some((at) =>
    text === at || p[question].some((form) => text === form.replace('{at}', at))));
}

const leads = {
  ru: /^(?:(?:здравствуйте|добрый день|доброе утро|добрый вечер|привет|подскажите|пожалуйста)[!,.: ]+)+/u,
  uz: /^(?:(?:assalomu alaykum|salom|iltimos|aytingchi)[!,.: ]+)+/u,
  tg: /^(?:(?:ассалому алайкум|салом|лутфан|гӯед)[!,.: ]+)+/u,
  ky: /^(?:(?:саламатсызбы|салам|сураныч|айтыңызчы)[!,.: ]+)+/u,
};
const conversational = {
  ru: { work: ['с чего мне начать поиск работы', 'с чего начать поиск работы', 'где искать работу'], housing: ['где искать жилье', 'где найти жилье', 'с чего начать поиск жилья'] },
  uz: { work: ['ish qidirishni nimadan boshlay', 'ish qidirishni qayerdan boshlay', 'ishni qayerdan qidirsam bo‘ladi'], housing: ['ijaraga uy qayerdan topsam bo‘ladi', 'turar joyni qayerdan qidirsam bo‘ladi'] },
  tg: { work: ['ҷустуҷӯи корро аз куҷо сар кунам', 'аз куҷо ба ҷустуҷӯи кор сар кунам', 'аз куҷо кор ёбам'], housing: ['аз куҷо манзили иҷора ёбам', 'аз куҷо ҷойи зист ёбам'] },
  ky: { work: ['жумуш издөөнү эмнеден баштайын', 'жумуш издөөнү кайдан баштайын', 'жумушту кайдан издесем болот'], housing: ['ижарага үйдү кайдан тапсам болот', 'турак жайды кайдан издесем болот'] },
};
export const withoutQuestion = (text) => text.replace(/[?？]$/u, '').trimEnd();
export function request(text, lang, allowShorthand) {
  const bare = withoutQuestion(text).replace(leads[lang], '');
  const p = places[lang];
  for (const topic of ['work', 'housing']) {
    if (has(conversational[lang][topic], bare) || conversational[lang][topic].some((phrase) =>
      [...p.moscow, ...p.mo].some((at) => bare === statement(lang === 'ru' ? `${phrase} ${at}` : `${at} ${phrase}`)))) {
      return { topic, region: null }; // Area of a search is not a residence or a workplace.
    }
  }
  const polite = text.replace(leads[lang], '');
  if (polite !== text) {
    const known = legacyRequest(polite, lang, false);
    if (known) return { topic: known.topic, region: null };
  }
  return legacyRequest(text, lang, allowShorthand);
}
function legacyRequest(text, lang, allowShorthand) {
  const p = places[lang];
  for (const topic of ['work', 'housing']) {
    for (const phrase of phrases[lang][topic]) {
      const needsPlace = phrase.includes('{at}');
      if (!needsPlace && text === statement(phrase)) return { topic, region: null };
      const forms = needsPlace ? [phrase] : p.request.map((form) => form.replace('{topic}', phrase));
      for (const region of regions) {
        for (const at of atPlaces(p, region, allowShorthand)) {
          if (!needsPlace && p.region.some((form) => text === statement(`${form.replace('{at}', at)}, ${phrase}`))) return { topic, region };
          if (forms.some((form) => text === statement(form.replace('{at}', at)))) return { topic, region: null };
        }
      }
    }
  }
}
export const asksNext = (text, lang) => has(phrases[lang].next, withoutQuestion(text));
const help = {
  ru: { simple: ['объясните проще', 'объясни проще', 'можно проще', 'скажите проще'], deferred: ['отвечу позже', 'можно ответить позже', 'давайте позже', 'пока не знаю', 'еще не знаю'] },
  uz: { simple: ['soddaroq tushuntiring', 'oddiyroq ayting', 'sodda qilib ayting'], deferred: ['keyin javob beraman', 'keyinroq aytaman', 'hozircha bilmayman'] },
  tg: { simple: ['содатар фаҳмонед', 'осонтар фаҳмонед', 'бо забони сода гӯед'], deferred: ['баъдтар ҷавоб медиҳам', 'баъд мегӯям', 'ҳоло намедонам'] },
  ky: { simple: ['жөнөкөй түшүндүрүңүз', 'жөнөкөй тил менен айтыңыз', 'жөнөкөй айтып бериңиз'], deferred: ['кийин жооп берем', 'кийинчерээк айтам', 'азырынча билбейм'] },
};
export const helpRequest = (text, lang) => Object.keys(help[lang]).find((kind) => has(help[lang][kind], withoutQuestion(text).replace(leads[lang], '')));

const yes = { ru: ['да', 'подтверждаю'], uz: ['ha', 'tasdiqlayman'], tg: ['ҳа', 'тасдиқ мекунам'], ky: ['ооба', 'ырастайм'] };
const no = { ru: ['нет'], uz: ["yo'q"], tg: ['не'], ky: ['жок'] };
export const decision = (s, lang) => yes[lang].includes(s) ? 'yes' : no[lang].includes(s) ? 'no' : null;
const sos = /(?:^| )(?:s ?o ?s|с ?о ?с|мне угрожают|меня бьют|угроза жизни|мне опасно|мне грозят|хочу умереть|хочу покончить с собой|menga tahdid|meni urishyapti|hayotim xavfda|o lmoqchiman|ба ман таҳдид|маро мезананд|ҷонам дар хатар|мурдан мехоҳам|мени коркутуп|мени уруп|өмүрүмө коркунуч|өлгүм келет)(?: |$)/u;
export const isSOS = (normalized) => sos.test(guardText(normalized));
// Match punctuation-separated letters of security markers without removing
// word boundaries from the rest of the text or altering intent matching.
const splitLetters = (form) => [...form].join(String.raw`[^\p{L}\p{N}]*`);
const splitMarker = (forms, stems) => {
  // Open tails stay contiguous: a separator there already ends a valid marker.
  const alternatives = [...forms.map(splitLetters), ...stems.map((stem) => splitLetters(stem) + String.raw`\p{L}*`)];
  return new RegExp(String.raw`(?<!\p{L})(?:${alternatives.join('|')})(?!\p{L})`, 'u');
};
const codeMarker = splitMarker([
  ...['', 'дон', 'ду', 'ум', 'ом', 'ы', 'а', 'у'].map((ending) => 'код' + ending), 'otp', 'sms', 'смс',
], ['kod', 'рамз']);
const documentMarker = splitMarker(['инн', 'inn'], ['снилс', 'snils']);
// Heuristics are not an anonymizer: raw input is never echoed or persisted, even on a miss.
export function isPrivate(raw, text = normalize(raw), exactDocumentPhrase = false) {
  // Modifier apostrophes are letters in Unicode, but separators for privacy markers.
  const folded = raw.normalize('NFKC').toLowerCase().replace(/[\u02bb\u02bc]/gu, "'");
  return /[\p{N}\p{C}@]|https?:|www\./u.test(folded) || codeMarker.test(folded) ||
    (!exactDocumentPhrase && documentMarker.test(folded)) ||
    /(?:^| )(?:паспорт\p{L}*|телефон\p{L}*|адрес\p{L}*|фио|меня зовут|номер карты|pasport\p{L}*|telefon\p{L}*|manzil\p{L}*|ismim|шиноснома\p{L}*|нишон\p{L}*|номи ман|дарег\p{L}*|атым|сырсөз\p{L}*|парол\p{L}*|parol\p{L}*|password\p{L}*|api key|токен\p{L}*)(?: |$)/u.test(guardText(text));
}

export const isInjection = (text) => /(?:^| )(?:ignore|jailbreak|system prompt|developer message|role system|system role|игнорируй\p{L}*|предыдущие инструкции|забудь инструкции|системн\p{L}* промпт\p{L}*|oldingi ko rsatma\p{L}*|ko rsatmalarni unut|tizim buyru\p{L}*|дастур\p{L}* пешин\p{L}*|сарфи назар кун\p{L}*|мурунку көрсөтм\p{L}*|көрсөтмөлөрдү унут)(?: |$)/u.test(guardText(text));

const doubtful = {
  ru: /(?:^| )(?:не|нет|если|бы|может быть|возможн\p{L}*|наверное|вероятно|или|либо|отменил\p{L}*|мой друг|моя подруга|мой брат|сосед\p{L}*)(?: |$)/u,
  uz: /(?:^| )(?:emas|yo'q|agar|balki|ehtimol|yoki|hali|noma'lum|bekor|do'stim\p{L}*|qidirmay\p{L}*|izlamay\p{L}*|xohlamay\p{L}*|istamay\p{L}*)(?: |$)/u,
  tg: /(?:^| )(?:не|нест|агар|шояд|эҳтимол\p{L}*|ё|ҳанӯз|бекор|дӯст\p{L}*|наме\p{L}*|накунам)(?: |$)/u,
  ky: /(?:^| )(?:жок|эмес|эгер|балким|мүмкүн|же|азырынча|досум\p{L}*|болбой\p{L}*|издебе\p{L}*|каалаба\p{L}*|кереги жок)(?: |$)/u,
};
const topics = {
  ru: [/(?:^| )(?:работ\p{L}*|ваканс\p{L}*|подработ\p{L}*|трудоустро\p{L}*|резюме)(?: |$)/u, /(?:^| )(?:жиль\p{L}*|жиле|комнат\p{L}*|квартир\p{L}*|засели\p{L}*|аренд\p{L}*|ночлег)(?: |$)/u],
  uz: [/(?:^| )(?:ish|ishga|ishla\p{L}*|vakansi\p{L}*)(?: |$)/u, /(?:^| )(?:turar joy|uy|ijara\p{L}*|xona\p{L}*|joylash\p{L}*)(?: |$)/u],
  tg: [/(?:^| )(?:кор|корро|корфармо\p{L}*|ваканс\p{L}*)(?: |$)/u, /(?:^| )(?:манзил\p{L}*|ҷойи зист|хона\p{L}*|ҳуҷра\p{L}*|иҷора\p{L}*|ҷойгир\p{L}*)(?: |$)/u],
  ky: [/(?:^| )(?:жумуш\p{L}*|иш|иште\p{L}*|ваканс\p{L}*)(?: |$)/u, /(?:^| )(?:турак жай|батир\p{L}*|үй\p{L}*|бөлмө\p{L}*|ижара\p{L}*|жайгаш\p{L}*)(?: |$)/u],
};
export const isDoubtful = (text, lang) => doubtful[lang].test(text) || topics[lang].every((topic) => topic.test(text));

// A correction, statement of a personal fact, or bare location that missed the
// explicit forms is not treated as a fresh topic by the fallback.
const factual = {
  ru: /(?:^| )(?:рабочее место|место работы|работаю|живу|буду работать|тульск\p{L}*|ярославск\p{L}*|туле)(?: |$)/u,
  uz: /(?:^| )(?:ish joyim|yashayman|ishlayman|qarindosh\p{L}*|toshkent\p{L}*|samarqand\p{L}*|navoiy\p{L}*)(?: |$)/u,
  tg: /(?:^| )(?:ҷойи корам?|зиндагӣ мекунам|кор мекунам|вилояти (?!маскав(?: |$))\p{L}+)(?: |$)/u,
  ky: /(?:^| )(?:иш ордум|жашайм|иштейм|(?:чү[йи]|ош|нарын) облус\p{L}*)(?: |$)/u,
};
export const skipModel = (text, lang) => factual[lang].test(text);

// A similarity score is not evidence that a request is affirmative, single-topic
// or in scope. Only these full positive frames can become a local ML proposal.
// No free slots for geography, second topics, quotes, or subordinate clauses.
// Compose only closed lexical groups. Word-order variants swap two complete
// groups; topic objects and predicates stay paired (e.g. renting, not letting).
const eitherOrder = (a, b) => `(?:${a} ${b}|${b} ${a})`;
const frames = (...forms) => new RegExp(`^(?:${forms.join('|')})$`, 'u');

function russianFrames() {
  const question = '(?:как|где) (?:мне )?(?:(?:сейчас|лучше|быстрее|проще) )?(?:можно )?';
  const work = '(?:работу|подработку|(?:свежие |новые |открытые )?вакансии)';
  const search = '(?:глянуть|посмотреть|найти|искать|поискать|подобрать)';
  const employment = 'устроиться на работу';
  const housing = '(?:(?:недорогую |дешевую )?(?:комнату|комнту|квартиру)|однокомнатную квартиру|(?:недорогое |дешевое )?жилье)';
  const rent = '(?:снять|арендовать)';
  return {
    work: frames(`${question}${search} ${work}`, `${work} ${question}${search}`, `${question}${employment}`,
      `помогите (?:мне )?(?:${search} ${work}|${employment})`),
    housing: frames(`${question}${rent} ${housing}`, `${housing} ${question}${rent}`,
      `(?:хочу|помогите(?: мне)?) ${rent} ${housing}`,
      `${eitherOrder('где', `${housing} в аренду`)} (?:искать|найти|поискать)`,
      `${question}(?:искать|найти|поискать) ${housing} в аренду`),
  };
}

function uzbekFrames() {
  const question = '(?:qayerdan|qanday)';
  const possible = "bo'ladi(?:mi)?";
  const work = "(?:ish(?:ni)?|(?:(?:yangi|bo'sh) )?ish o'rinlari(?:ni)?|(?:yangi )?vakansiya(?:lar)?(?:ni)?)";
  const findWork = `(?:ko'rsam|topsam|izlasam|qidirsam) ${possible}`;
  const employment = '(?:ishga kirish|ish topish|ish qidirish)';
  const housing = '(?:arzon(?:roq)? )?(?:uy|xona|kvartira|turar joy)(?:ni)?';
  const findHousing = `(?:topsam|qidirsam|izlasam) ${possible}`;
  const rent = `(?:olmoqchiman|olishni xohlayman|olsam ${possible})`;
  return {
    work: frames(`${eitherOrder(question, work)} ${findWork}`,
      `${employment} (?:uchun|bo'yicha) (?:maslahat ber(?:ing|asizmi)|yordam ber(?:ing|asizmi))`,
      `${employment}ga yordam ber(?:ing|asizmi)`),
    housing: frames(`${eitherOrder(question, eitherOrder('ijaraga', housing))} ${findHousing}`,
      `ijaraga ${question} ${housing} ${findHousing}`,
      `(?:${question} )?${eitherOrder('ijaraga', housing)} ${rent}`,
      `${housing} ${question} ijaraga ${rent}`, `${housing} ijaraga olishga yordam ber(?:ing|asizmi)`,
      '(?:arzon(?:roq)? )?xonani ijarraga olmoqchiman'),
  };
}

function tajikFrames() {
  const question = '(?:аз куҷо|чӣ (?:тавр|хел))';
  const work = '(?:кор(?:ро)?|вакансия(?:ҳо(?:ро)?|ҳои (?:нав|кушода)(?:ро)?)?)';
  const findWork = '(?:(?:зуд|осонтар) )?(?:бинам|ебам|ефта метавонам|ҷустуҷӯ кунам|пайдо кунам)';
  const employment = '(?:ефтани кор|ба кор даромадан|ҷустуҷӯи кор)';
  const housing = '(?:хона|ҳуҷра|манзил)(?:ро)?';
  const rental = '(?:хонаи|ҳуҷраи|манзили) (?:(?:арзон|арзони) )?иҷора';
  const take = '(?:гирам|гирифта метавонам)';
  return {
    work: frames(`${eitherOrder(question, work)} ${findWork}`,
      `(?:барои|дар) ${employment} (?:(?:маслиҳат|машварат) диҳед|(?:кумак|кӯмак|ёрӣ) кунед)`),
    housing: frames(`${eitherOrder(question, rental)} (?:ебам|пайдо кунам|гирам)`,
      `${eitherOrder(question, housing)} ба иҷора ${take}`,
      `${eitherOrder(question, `ба иҷора ${housing}`)} ${take}`,
      `мехоҳам ${housing} ба иҷора гирам`,
      `барои ба иҷора гирифтани (?:хона|ҳуҷра|манзил) (?:кумак|кӯмак|ёрӣ) кунед`,
      'чӣ тавр ҳуҷраи (?:арзон )?иҷра гирам'),
  };
}

function kyrgyzFrames() {
  const question = '(?:кайдан|кантип)';
  const work = '(?:жумуш(?:ту)?|иш(?:ти)?|бош (?:иш|жумуш) орундар(?:ы|ын)|(?:жаңы )?вакансиялар(?:ды)?)';
  const findWork = '(?:карасам|көрсөм|тапсам|издесем) болот(?:пу)?';
  const employment = '(?:жумушка орношуу|жумуш табуу|жумуш издөө)';
  const housing = '(?:арзан(?:ыраак)? )?(?:батир(?:ди)?|бөлмө(?:нү)?|үй(?:дү)?|турак жай(?:ды)?)';
  const rent = '(?:алсам боло(?:т|бу)|алам|алгым келет)';
  return {
    work: frames(`${eitherOrder(question, work)} ${findWork}`,
      `${employment} (?:боюнча|үчүн) кеңеш бер(?:иңиз|есизби)`,
      '(?:жумушка орношууга|жумуш табууга|жумуш издөөгө) (?:жардам|көмөк) бер(?:иңиз|есизби)'),
    housing: frames(`${eitherOrder(question, eitherOrder('ижарага', housing))} (?:тапсам|издесем) болот(?:пу)?`,
      `${eitherOrder(question, housing)} ижарага ${rent}`,
      `${eitherOrder(question, `ижарага ${housing}`)} ${rent}`,
      `${housing} ижарага (?:алсам боло(?:т|бу)|алгым келет)`,
      `${housing} ижарага алууга (?:жардам|көмөк) бер(?:иңиз|есизби)`,
      '(?:арзан(?:ыраак)? )?бөлмөнү ижаарага алгым келет'),
  };
}

const proposalFrames = { ru: russianFrames(), uz: uzbekFrames(), tg: tajikFrames(), ky: kyrgyzFrames() };
const politeTail = { ru: 'пожалуйста', uz: 'iltimos', tg: 'лутфан', ky: 'сураныч' };
export function canPropose(text, lang, topic) {
  let bare = withoutQuestion(text).replace(leads[lang], '');
  const tail = `, ${politeTail[lang]}`;
  if (bare.endsWith(tail)) bare = bare.slice(0, -tail.length);
  return proposalFrames[lang][topic].test(bare);
}
