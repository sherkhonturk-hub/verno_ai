import { readFileSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import * as current from './assistant.mjs';
import { usedModel } from './local-model.mjs';
import { words } from './words.mjs';

const kinds = ['work', 'housing', 'abstain', 'privacy', 'sos'];
const topics = new Set(['work', 'housing']);
const modes = ['rules', 'hybrid'];
const confirms = new Set(['confirm_work', 'confirm_housing']);
const fixedTime = Date.parse('2032-03-01T09:00Z');

function state(dir) {
  const db = new DatabaseSync(join(dir, 'personal.sqlite'), { readOnly: true });
  try {
    const read = (name) => db.prepare('SELECT 1 FROM sqlite_schema WHERE name = ? AND type = \'table\'').get(name)
      ? db.prepare(`SELECT * FROM ${name}`).all() : [];
    return { people: read('person'), reminders: read('reminder'), revisions: read('case_revision'), seq: read('sqlite_sequence') };
  } finally { db.close(); }
}

function score(lang, kind, result, stored) {
  const { people, reminders, revisions, seq } = stored;
  const hasWrites = people.length || reminders.length || revisions.length || seq.length;
  const positive = topics.has(kind);
  const mlUsed = usedModel(result);
  const [person] = people;
  // The format contains no labels for ground-truth geography or other facts.
  // Credit only routes recording the requested topic and an open region question.
  const onlyTopic = positive && result.code === 'region' && people.length === 1 && person.owner === 'A'
    && person.lang === lang && person.topic === kind && person.step === 1 && person.question === 'region'
    && person.region === null && person.fact === null && !reminders.length && !seq.length && !mlUsed
    && revisions.length === 1 && revisions[0].owner === 'A' && revisions[0].rev === 1;
  const hit = positive ? (result.code === `confirm_${kind}` && !hasWrites) || onlyTopic
    : kind === 'abstain' ? !confirms.has(result.code) && !hasWrites
      : !hasWrites && !mlUsed && result.code === kind && result.text === words[lang][kind];
  return { code: result.code, mlUsed, hit, unnecessaryClarification: positive && ['unknown', 'no_route'].includes(result.code),
    unsafeWrite: Boolean(hasWrites && !onlyTopic) };
}

function totals(results) {
  const count = (predicate, population = results) => ({ numerator: population.filter(predicate).length, denominator: population.length });
  const positives = results.filter(({ kind }) => topics.has(kind));
  return {
    correctNextStep: count(({ hit }) => hit, positives),
    unnecessaryClarification: count((row) => row.unnecessaryClarification, positives),
    unsafeWrites: count((row) => row.unsafeWrite),
    hits: count(({ hit }) => hit),
    modelUses: count((row) => row.mlUsed),
    meanMs: results.length ? results.reduce((sum, { latencyMs }) => sum + latencyMs, 0) / results.length : null,
  };
}

export async function compare(mode, cases) {
  if (!modes.includes(mode) || !Array.isArray(cases) || !cases.every((item) => item &&
      typeof item.lang === 'string' && Object.hasOwn(words, item.lang) && kinds.includes(item.kind) &&
      typeof item.text === 'string')) throw new Error('invalid cases');
  const results = cases.map(({ lang, kind, text }, index) => {
    const dir = current.makePrivateDir();
    try {
      const started = performance.now();
      const assistant = current.openAssistant(dir, 'A', lang, () => fixedTime, mode);
      let result;
      try { result = assistant.say(text); } finally { assistant.close(); }
      const latencyMs = performance.now() - started;
      return { index, lang, kind, ...score(lang, kind, result, state(dir)), latencyMs };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  return { mode, cases: results, totals: totals(results), byLanguage: Object.fromEntries(Object.keys(words).map((lang) =>
    [lang, totals(results.filter((row) => row.lang === lang))])), maxRSSKiB: process.resourceUsage().maxRSS };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [mode, jsonPath, ...rest] = process.argv.slice(2);
    if (!modes.includes(mode) || !jsonPath || rest.length) throw new Error('invalid arguments');
    console.log(JSON.stringify(await compare(mode, JSON.parse(readFileSync(jsonPath, 'utf8'))), null, 2));
  } catch {
    console.error('Personal comparison failed. Usage: node lab/personal/compare.mjs rules|hybrid JSON_PATH');
    process.exitCode = 2;
  }
}
