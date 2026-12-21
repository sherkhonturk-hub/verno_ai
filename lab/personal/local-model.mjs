import { normalize } from './intent.mjs';

// Synthetic utterances only. These examples train three centroids, not lookup rules.
const samples = {
  ru: {
    work: ['где посмотреть открытые вакансии', 'какие вакансии сейчас есть', 'ищу свежие объявления с вакансиями', 'хочу найти подработку', 'куда отправлять резюме', 'нужен заработок на первое время', 'как найти работодателя', 'где искать работу'],
    housing: ['где снять квартиру недорого', 'хочу снять комнату', 'ищу комнату в аренду', 'как найти жилье на первое время', 'где найти ночлег', 'ищу недорогую квартиру', 'помогите найти койку в общежитии'],
    abstain: ['не нужны вакансии', 'квартиру снимать не собираюсь', 'какая сегодня погода', 'как доехать на автобусе', 'просто смотрю новости', 'мой знакомый нашел работу', 'где можно посмотреть расписание'],
  },
  uz: {
    work: ["bo'sh ish o'rinlari ro'yxati", "bo'sh ish o'rinlarini ko'rmoqchiman", 'vakansiyalarni qayerdan izlay', 'ishga ariza yubormoqchiman', 'ishga kirish uchun maslahat', 'ish beruvchi qidiryapman', 'vaqtinchalik ish topish kerak'],
    housing: ['xonani ijaraga olish niyatim bor', 'arzon ijara xonasi qidiryapman', 'ijaraga kvartira olmoqchiman', 'turar joy qidirishga yordam kerak', 'yotoqxona qayerda bor', 'tunash uchun joy izlayapman', 'arzonroq uy ijarasi kerak'],
    abstain: ['ish qidirmayapman', 'ijara kerak emas', 'bugun havo qanday', 'avtobus jadvalini ayting', "do'stim ish topdi", "qayerdan ko'rsam bo'ladi", 'kino haqida maslahat'],
  },
  tg: {
    work: ['вакансияҳои кушодаро аз куҷо ёбам', 'рӯйхати вакансияҳоро нишон диҳед', 'ҷойи кор меҷӯям', 'корфармо пайдо кардан мехоҳам', 'барои даромад кори муваққатӣ меҷӯям', 'барои дарёфти кор роҳнамоӣ кунед', 'куҷо барои кор муроҷиат кунам'],
    housing: ['ҳуҷраи иҷора меҷӯям', 'ҳуҷраи арзон гирифтан мехоҳам', 'аз куҷо хонаи арзон иҷора кунам', 'манзили иҷора даркор аст', 'барои ёфтани ҷойи зист кумак диҳед', 'хобгоҳ меҷӯям', 'куҷо шабро гузаронам'],
    abstain: ['кор намеҷӯям', 'хона даркор нест', 'имрӯз ҳаво чӣ хел аст', 'ҷадвали автобусро аз куҷо бинам', 'дӯстам ба кор даромад', 'чӣ тавр чой дам кунам', 'дар бораи китоб маслиҳат диҳед'],
  },
  ky: {
    work: ['бош иш орундары кайда бар', 'бош иш орундарын көргүм келет', 'вакансияларды кайдан издесем болот', 'жумушка арыз бергим келет', 'иш берүүчү издеп жатам', 'убактылуу жумуш тапсам дейм', 'кошумча иш издейм'],
    housing: ['арзан бөлмөнү ижарага алуу', 'ижарага бөлмө алгым келет', 'арзан батир издеп жатам', 'ижарага турак жай керек', 'жатакана кайдан тапсам болот', 'түнөгөнгө жай издеп жатам', 'бөлмө табууга жардам керек'],
    abstain: ['жумуш издебейм', 'ижарага үй кереги жок', 'бүгүн аба ырайы кандай', 'автобустун жадыбалын кайдан карасам болот', 'досум жумуш тапты', 'кино көргүм келет', 'китеп тууралуу кеңеш бериңиз'],
  },
};

const labels = ['work', 'housing', 'abstain'];
const trained = new Map();
const diagnostics = new WeakMap();
const dot = (a, b) => [...a].reduce((sum, [key, value]) => sum + value * (b.get(key) ?? 0), 0);
function unit(vector) {
  const norm = Math.sqrt(dot(vector, vector));
  if (norm) for (const [gram, value] of vector) vector.set(gram, value / norm);
  return vector;
}
function features(text) {
  const vector = new Map();
  for (const word of normalize(text).split(' ')) {
    if (word.length < 3) continue;
    const chars = `^${word}$`;
    for (const size of [2, 3, 4]) {
      for (let i = 0; i + size <= chars.length; i++) vector.set(chars.slice(i, i + size), size - 1);
    }
  }
  return unit(vector);
}
function train(lang) {
  return labels.map((label) => {
    const sum = new Map();
    for (const sentence of samples[lang][label]) {
      for (const [gram, weight] of features(sentence)) sum.set(gram, (sum.get(gram) ?? 0) + weight);
    }
    return [label, unit(sum)];
  });
}
export function predict(text, lang) {
  if (text.length > 512 || !Object.hasOwn(samples, lang)) return null;
  if (!trained.has(lang)) trained.set(lang, train(lang));
  const input = features(text);
  const [[label, best], [, second]] = trained.get(lang).map(([name, centroid]) => [name, dot(input, centroid)])
    .sort((a, b) => b[1] - a[1]);
  return label !== 'abstain' && best >= 0.24 && best - second >= 0.08 ? label : null;
}

// Comparison-only telemetry: no chat data, confidence, or fields on published replies.
export function recordModelUse(response) { diagnostics.set(response, true); }
export function usedModel(response) { return diagnostics.has(response); }
