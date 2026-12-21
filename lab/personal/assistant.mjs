import { randomBytes } from 'node:crypto';
import { closeSync, lstatSync, mkdtempSync, openSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { completeStep, createRouteState, startRoute, updateRoute } from './route-state.mjs';
import { answer, asksNext, canPropose, decision, helpRequest, isDoubtful, isInjection, isPrivate, isSOS, normalize, request, skipModel, statement } from './intent.mjs';
import { predict, recordModelUse } from './local-model.mjs';
import { words } from './words.mjs';
import { documentWords } from './document-words.mjs';
import { createAdvisor } from './advisor.mjs';
import { GUARD_WINDOW, INPUT_LIMIT } from './input-lines.mjs';
import { allowsReport, canSuspend, docRow, documentAdvance, documentCode, documentDisplay, documentIntent, documentStates, documentTopics, isDocumentReport } from './documents.mjs';

const messages = Object.fromEntries(Object.keys(words).map((lang) => [lang, { ...words[lang], ...documentWords[lang] }]));

export const SESSION_TTL_MS = 10 * 60 * 1000;
const prefix = 'verno-personal-';
export const makePrivateDir = () => mkdtempSync(join(realpathSync(tmpdir()), prefix));
export const validIdentity = (owner, lang) => owner?.length === 1 && /^[A-Z]$/.test(owner) && Object.hasOwn(words, lang);

function dbPath(dir) {
  const tmp = realpathSync(tmpdir());
  if (dirname(dir) !== tmp || !/^verno-personal-[A-Za-z0-9]{6}$/.test(basename(dir))) throw new Error('temp scope');
  const root = lstatSync(dir);
  if (!root.isDirectory() || root.mode % 512 !== 0o700 || root.uid !== process.getuid() || realpathSync(dir) !== dir) throw new Error('private directory required');
  const file = join(dir, 'personal.sqlite');
  try { closeSync(openSync(file, 'wx', 0o600)); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  const db = lstatSync(file);
  if (!db.isFile() || db.uid !== root.uid || db.nlink !== 1 || (db.mode & 0o777) !== 0o600) throw new Error('private file required');
  return file;
}

export function parseMinute(text) {
  if (text?.length !== 17 || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z$/.test(text)) return null;
  const time = Date.parse(text);
  return Number.isFinite(time) && minute(time) === text ? time : null;
}
const minute = (time) => `${new Date(time).toISOString().slice(0, 16)}Z`;
const stateCode = (row) => documentDisplay(documentCode(row)) ?? (row ? row.question ?? row.fact : 'no_route');
const targeted = (topic) => topic === 'work' ? 'workplace' : 'host';

const sql = (code) => code === null ? 'NULL' : `'${code}'`; // Internal allowlisted constants only.
const docCases = Object.keys(documentStates).map((code) => {
  const { topic, step, question, fact } = docRow(code);
  return `(topic = ${sql(topic)} AND step = ${step} AND question IS ${sql(question)} AND fact IS ${sql(fact)})`;
}).join(' OR ');
const parentCodes = Object.keys(documentStates).filter((code) => documentTopics.some((topic) => canSuspend(code, topic)));
const reportCodes = Object.keys(documentStates).filter((code) => code.endsWith('_reported'));
const DB_VERSION = 3;

const schema = `
CREATE TABLE person (
  owner TEXT PRIMARY KEY CHECK (length(owner) = 1 AND owner GLOB '[A-Z]'),
  lang TEXT NOT NULL CHECK (lang IN ('ru','uz','tg','ky')),
  topic TEXT NOT NULL CHECK (topic IN ('work','housing',${documentTopics.map(sql)})),
  region TEXT CHECK (region IN ('moscow','mo')),
  step INTEGER NOT NULL,
  question TEXT,
  fact TEXT,
  CHECK (CASE WHEN topic IN ('work','housing') THEN CASE step
    WHEN 1 THEN region IS NULL AND question IS 'region' AND fact IS NULL
    WHEN 2 THEN region IS NOT NULL AND question IS (CASE topic WHEN 'work' THEN 'workplace' ELSE 'host' END) AND fact IS NULL
    WHEN 3 THEN region IS NOT NULL AND question IS NULL AND fact IS NOT NULL AND
      (CASE topic WHEN 'work' THEN fact IN ('work_moscow','work_mo') ELSE fact IN ('host_owner','host_family') END)
    ELSE 0 END ELSE region IS NULL AND (${docCases}) END)
) STRICT;
CREATE TABLE reminder (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner TEXT NOT NULL REFERENCES person(owner),
  due_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('scheduled','delivered','cancelled','stale'))
) STRICT;
CREATE UNIQUE INDEX one_scheduled_per_time ON reminder(owner, due_at) WHERE status = 'scheduled';
CREATE TABLE case_revision (
  owner TEXT PRIMARY KEY REFERENCES person(owner),
  rev INTEGER NOT NULL CHECK (rev > 0)
) STRICT;
CREATE TABLE revision_clock (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  serial INTEGER NOT NULL CHECK (serial >= 0)
) STRICT;
INSERT INTO revision_clock VALUES (1, 0);
-- Independent of person: even an empty case can have an outstanding offer.
CREATE TABLE consent (
  owner TEXT PRIMARY KEY CHECK (length(owner) = 1 AND owner GLOB '[A-Z]'),
  nonce BLOB NOT NULL CHECK (length(nonce) = 16)
) STRICT;
CREATE TABLE suspended (
  owner TEXT PRIMARY KEY REFERENCES person(owner),
  code TEXT NOT NULL CHECK (code IN (${parentCodes.map(sql)}))
) STRICT;
CREATE TABLE document_report (
  owner TEXT NOT NULL REFERENCES person(owner),
  code TEXT NOT NULL CHECK (code IN (${reportCodes.map(sql)})),
  PRIMARY KEY (owner, code)
) STRICT;
`;

function initialize(db) {
  db.exec('PRAGMA busy_timeout = 2000; PRAGMA foreign_keys = ON;');
  const version = () => db.prepare('PRAGMA user_version').get().user_version;
  if (version() === DB_VERSION) return;
  db.exec('BEGIN IMMEDIATE');
  try {
    const current = version();
    if (current === 0 && !db.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get()) {
      db.exec(`${schema} PRAGMA user_version = ${DB_VERSION};`);
    } else if (current !== DB_VERSION) {
      throw Object.assign(new Error('unsupported personal lab database version'), { code: 'UNSUPPORTED_LAB_DATABASE' });
    }
    db.exec('COMMIT');
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}

export function openAssistant(dir, owner, initialLang, now = Date.now, mode = 'hybrid', advisorOptions) {
  if (!validIdentity(owner, initialLang)) throw new Error('invalid identity');
  if (mode !== 'rules' && mode !== 'hybrid') throw new Error('invalid mode');
  const advise = createAdvisor(advisorOptions);
  const db = new DatabaseSync(dbPath(dir));
  try {
    initialize(db);
    const get = db.prepare('SELECT * FROM person WHERE owner = ?');
    const put = db.prepare(`INSERT INTO person VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(owner) DO UPDATE SET topic=excluded.topic, region=excluded.region,
      step=excluded.step, question=excluded.question, fact=excluded.fact`);
    const readRevision = db.prepare('SELECT rev FROM case_revision WHERE owner = ?');
    readRevision.setReadBigInts(true);
    const revision = () => readRevision.get(owner)?.rev ?? 0n;
    const tick = db.prepare('UPDATE revision_clock SET serial = serial + 1 WHERE singleton = 1 RETURNING serial');
    tick.setReadBigInts(true);
    const setRevision = db.prepare(`INSERT INTO case_revision VALUES (?, ?)
      ON CONFLICT(owner) DO UPDATE SET rev = excluded.rev`);
    const bump = () => setRevision.run(owner, tick.get().serial);
    const readParent = db.prepare('SELECT code FROM suspended WHERE owner = ?');
    const setParent = db.prepare('INSERT INTO suspended VALUES (?, ?)');
    const dropParent = db.prepare('DELETE FROM suspended WHERE owner = ?');
    const report = db.prepare('INSERT INTO document_report VALUES (?, ?) ON CONFLICT DO NOTHING');
    const readReports = db.prepare('SELECT code FROM document_report WHERE owner = ? ORDER BY code');
    const readReminders = db.prepare("SELECT id, due_at FROM reminder WHERE owner = ? AND status = 'scheduled' ORDER BY due_at, id");
    const eraseCase = ['document_report', 'suspended', 'reminder', 'case_revision', 'person']
      .map((table) => db.prepare(`DELETE FROM ${table} WHERE owner = ?`));
    const invalidate = db.prepare("UPDATE reminder SET status = 'stale' WHERE owner = ? AND status = 'scheduled'");
    const schedule = db.prepare("INSERT INTO reminder(owner, due_at, status) VALUES (?, ?, 'scheduled') ON CONFLICT DO NOTHING RETURNING id");
    const cancel = db.prepare("UPDATE reminder SET status = 'cancelled' WHERE owner = ? AND id = ? AND status = 'scheduled'");
    const takeDue = db.prepare("UPDATE reminder SET status = 'delivered' WHERE owner = ? AND status = 'scheduled' AND due_at <= ? RETURNING id, due_at");
    const grantConsent = db.prepare('INSERT INTO consent VALUES (?, ?)');
    const consumeConsent = db.prepare('DELETE FROM consent WHERE owner = ? RETURNING nonce');
    const releaseConsent = db.prepare('DELETE FROM consent WHERE owner = ? AND nonce = ?');
    let proposal = null;
    let activeTurn = null;

    function saveCodes(lang, topic, region, step, question, fact) {
      put.run(owner, lang, topic, region, step, question, fact);
      bump();
      invalidate.run(owner); // A reminder belongs to exactly the step where it was scheduled.
      return stateCode(get.get(owner));
    }
    function save(lang, route, fact = null) {
      return saveCodes(lang, route.current_route, route.region, route.current_step, route.pending_questions[0] ?? null, fact);
    }
    function saveDocument(lang, code) {
      const { topic, step, question, fact } = docRow(code);
      return saveCodes(lang, topic, null, step, question, fact);
    }
    function begin(lang, topic, region) {
      const route = startRoute(topic);
      return save(lang, region
        ? updateRoute(completeStep(route), { region, pending_questions: [targeted(topic)] })
        : updateRoute(route, { pending_questions: ['region'] }));
    }
    function advance(row, lang, region, fact) {
      const route = updateRoute(createRouteState(), {
        current_route: row.topic, current_step: row.step, region: row.region,
        pending_questions: [row.question],
      });
      return save(lang, updateRoute(completeStep(route), {
        region: region ?? row.region, pending_questions: fact ? [] : [targeted(row.topic)],
      }), fact);
    }

    function due(time, row = get.get(owner)) {
      const m = messages[row?.lang ?? initialLang];
      const items = takeDue.all(owner, time).sort((a, b) => a.due_at - b.due_at || a.id - b.id)
        .map(({ id, due_at }) => ({ id, at: minute(due_at), text: m[stateCode(row)] }));
      return items.length ? { code: 'due', text: m.due, items } : { code: 'none_due', text: m.none_due };
    }

    function viewMemory(row, parent, m) {
      const memory = {
        case: row ? { topic: row.topic, step: row.step, question: row.question, fact: row.fact, region: row.region } : null,
        parent: parent ? { ...docRow(parent), region: null } : null,
        reports: readReports.all(owner).map(({ code }) => code),
        reminders: readReminders.all(owner).map(({ id, due_at }) => ({ id, at: minute(due_at) })),
      };
      const text = [m.memory, row ? m[stateCode(row)] : m.memory_empty,
        ...(parent ? [`${m.memory_parent} ${m[parent]}`] : []),
        ...memory.reports.filter((code) => code !== stateCode(row)).map((code) => m[code]),
        ...(memory.reminders.length ? [m.memory_reminders, ...memory.reminders.map(({ id, at }) => `#${id} · ${at}`)] : [])].join('\n');
      return { code: 'memory', text, memory };
    }

    function turn(raw, time, pending, selectAdvice) {
      const row = get.get(owner);
      const lang = row?.lang ?? initialLang;
      const m = messages[lang];
      const reply = (code, extra) => ({ code, text: m[code], ...extra });
      const withStep = (code, current = stateCode(row)) => reply(code, { text: `${m[code]} ${m[current]}` });
      const refuse = (code = 'unknown') => {
        if (code !== 'unknown') return reply(code);
        if (row?.question) return withStep(code);
        return row ? reply(code) : reply(code, { text: m.recovery_choice });
      };
      if (raw.length > INPUT_LIMIT) {
        const windows = raw.length <= 2 * GUARD_WINDOW ? [raw]
          : [raw.slice(0, GUARD_WINDOW), raw.slice(-GUARD_WINDOW)];
        const probes = windows.map((part) => [part, normalize(part)]);
        if (probes.some(([, normalized]) => isSOS(normalized))) return refuse('sos');
        const code = probes.some(([part, normalized]) => isPrivate(part, normalized)) ? 'privacy' : 'input_too_long';
        return reply(code, { text: `${m[code]} ${m.sos}` });
      }
      const normalized = normalize(raw);
      if (isSOS(normalized)) return refuse('sos');
      const line = raw.trim();
      if (line === '/due') return due(time, row);
      if (/^\/remind(?: |$)/.test(line)) {
        if (!row) return reply('no_route');
        const due = parseMinute(line.slice(8));
        if (due === null || due <= time) return reply('bad_date');
        const reminder = schedule.get(owner, due);
        if (reminder) bump();
        return reminder ? reply('scheduled', { id: reminder.id, at: minute(due) }) : reply('duplicate');
      }
      if (/^\/cancel(?: |$)/.test(line)) {
        const token = line.slice(8);
        const id = /^[1-9]\d{0,15}$/.test(token) ? Number(token) : NaN;
        const cancelled = Number.isSafeInteger(id) && cancel.run(owner, id).changes === 1;
        if (cancelled) bump();
        return reply(cancelled ? 'cancelled' : 'not_cancelled');
      }
      const doc = documentCode(row);
      const parent = readParent.get(owner)?.code;
      const propose = (code, action, extra) => {
        const nonce = randomBytes(16);
        grantConsent.run(owner, nonce);
        proposal = { action, nonce, rev: revision(), since: time, expires: time + SESSION_TTL_MS };
        return reply(code, extra);
      };
      if (line === '/memory') return viewMemory(row, parent, m);
      if (line === '/forget') return row ? propose('confirm_forget', { kind: 'forget' }) : reply('memory_empty');
      if (line === '/help') return reply('doc_help');
      const input = statement(line);
      const intent = documentIntent(input, lang);
      // Only a closed, exact document phrase exempts a bare service name.
      if (isPrivate(raw, normalized, Boolean(intent))) return refuse('privacy');
      if (isInjection(normalized)) return refuse();
      if (!input || line.startsWith('/')) return refuse();
      const choice = decision(input, lang);
      if (choice) {
        if (!pending || pending.rev !== revision() || !(time >= pending.since && time < pending.expires)) return refuse();
        if (choice === 'no') return reply('kept');
        const action = pending.action;
        if (action.kind === 'forget') {
          for (const erase of eraseCase) erase.run(owner);
          return reply('forgotten');
        }
        if (action.kind === 'return') {
          dropParent.run(owner);
          return withStep('resumed', saveDocument(lang, parent));
        }
        if (action.kind === 'correct') return reply(saveDocument(lang, action.code));
        dropParent.run(owner);
        if (action.kind === 'document') {
          if (canSuspend(doc, docRow(action.code).topic)) setParent.run(owner, doc);
          return reply(saveDocument(lang, action.code));
        }
        return reply(begin(lang, action.topic, action.region));
      }
      if (asksNext(input, lang) || intent === 'continue') return reply(stateCode(row));
      if (intent === 'help') return reply('doc_help');
      if (intent === 'advisor') {
        if (advise && doc === `${row?.topic}_goal`) selectAdvice({ lang, topic: row.topic, rev: revision() });
        return reply(stateCode(row));
      }
      const question = row?.question;
      const help = helpRequest(input, lang);
      if (help === 'simple') return reply(question && !doc ? `simple_${question}` : stateCode(row));
      if (help === 'deferred') return reply(question ? 'deferred' : stateCode(row));
      if (intent) {
        if (parent && intent === 'return') return propose('confirm_return', { kind: 'return' });
        if (doc && intent === 'correct') return propose('confirm_correct', { kind: 'correct', code: `${row.topic}_goal` });
        const next = documentAdvance(doc, intent);
        if (next) return reply(next === doc ? stateCode(row) : saveDocument(lang, next));
        if (intent === 'lost_paper') return reply('which_document');
        if (doc === 'mmc_status' && intent === 'unavailable') return reply('mmc_unavailable');
        if (isDocumentReport(doc, intent)) {
          const reported = `${row.topic}_reported`;
          report.run(owner, reported);
          if (!parent) return reply(saveDocument(lang, reported));
          dropParent.run(owner);
          return withStep('returned', saveDocument(lang, parent));
        }
        if (allowsReport(doc) && intent === 'fail') return withStep('report_unavailable');
        if (Object.hasOwn(documentStates, intent)) {
          const { topic } = docRow(intent);
          if (!row) return reply(saveDocument(lang, intent));
          if (topic === row.topic) return reply(stateCode(row));
          return propose(`confirm_${topic}`, { kind: 'document', code: intent });
        }
        return refuse();
      }
      if (isDoubtful(normalized, lang)) return refuse();
      const confirmed = answer(input, lang, question);
      if (confirmed) {
        if (question === 'region') return reply(advance(row, lang, confirmed, null));
        const fact = question === 'workplace' ? (confirmed === 'mo' ? 'work_mo' : 'work_moscow') : confirmed;
        return reply(advance(row, lang, null, fact));
      }
      const requested = request(input, lang, question === 'region' || question === 'workplace');
      const proposeLegacy = (topic, region) => propose(`confirm_${topic}`, { kind: 'legacy', topic, region },
        row ? undefined : { text: m[`offer_${topic}`] });
      if (requested) {
        if (!row) return reply(begin(lang, requested.topic, requested.region));
        if (requested.topic !== row.topic) return proposeLegacy(requested.topic, requested.region);
        if (question === 'region' && requested.region) return reply(advance(row, lang, requested.region, null));
        if (!question) return reply(stateCode(row));
        return refuse();
      }
      if (mode === 'hybrid' && !skipModel(normalized, lang)) {
        let topic;
        try { topic = predict(input, lang); }
        catch { /* The rules path still works, and no new facts are accepted. */ }
        const result = (topic === 'work' || topic === 'housing') && topic !== row?.topic && canPropose(input, lang, topic)
          ? proposeLegacy(topic, null) : refuse();
        recordModelUse(result);
        return result;
      }
      return refuse();
    }
    function transaction(run) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const response = run();
        db.exec('COMMIT');
        return response;
      } catch (error) {
        if (db.isTransaction) db.exec('ROLLBACK');
        throw error;
      }
    }
    return {
      close() {
        activeTurn = null;
        try { if (proposal) releaseConsent.run(owner, proposal.nonce); }
        finally { proposal = null; db.close(); }
      },
      pollDue: () => transaction(() => due(now())),
      say(raw) {
        const pending = proposal;
        proposal = null; // This handle drops the local action even when SQLite is unavailable.
        const thisTurn = activeTurn = {};
        let advice;
        let outcome;
        try {
          outcome = transaction(() => {
            // Atomically consume the owner's shared grant before processing this input.
            // The local action is usable only by the session that issued the grant.
            const shared = consumeConsent.get(owner);
            const accepted = pending && shared && pending.nonce.equals(shared.nonce) ? pending : null;
            db.exec('SAVEPOINT user_turn');
            try {
              const fallback = turn(raw, now(), accepted, (context) => { advice = context; });
              db.exec('RELEASE user_turn');
              return { fallback };
            } catch (error) {
              // Keep consumption even if the case update or the clock fails.
              db.exec('ROLLBACK TO user_turn; RELEASE user_turn');
              return { error };
            }
          });
          if ('error' in outcome) throw outcome.error;
        } catch (error) {
          proposal = null;
          throw error;
        }
        const { fallback } = outcome;
        if (!advice) return fallback;
        // BEGIN/COMMIT and all consent logic completed above. Transport only
        // chooses an approved prompt; its result cannot reach a write path.
        const { lang, topic, rev } = advice;
        return advise(lang, topic).then((clarify) => {
          const m = messages[lang];
          if (activeTurn !== thisTurn || revision() !== rev) return { code: 'unknown', text: m.unknown };
          return clarify ? { code: 'advisor_clarify', text: `${m.advisor_clarify} ${fallback.text}` } : fallback;
        });
      },
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
