import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { makePrivateDir, SESSION_TTL_MS } from './assistant.mjs';

const cli = fileURLToPath(new URL('./cli.mjs', import.meta.url));
const dir = makePrivateDir();
const at = (hhmm) => `2032-03-01T${hhmm}Z`;
function session(owner, hhmm, ...lines) {
  const time = at(hhmm);
  const child = spawnSync(process.execPath, [cli, dir, owner, 'ru', '--json', '--now', time], {
    input: `${lines.join('\n')}\n`, encoding: 'utf8', timeout: 5000,
  });
  assert.equal(child.status, 0, child.stderr || String(child.error));
  const [meta, ...messages] = child.stdout.trim().split('\n').map(JSON.parse);
  assert.equal(meta.owner, owner);
  assert.equal(messages.length, lines.length);
  console.log(`\n${time} · ${owner} · pid=${meta.pid}`);
  for (const [i, line] of lines.entries()) {
    const { text, id, at: when, items } = messages[i];
    console.log(`  ${owner}: ${line}\n  VERNO: ${text}${id ? ` #${id} · ${when}` : ''}`);
    for (const item of items ?? []) console.log(`    #${item.id} · ${item.at} · ${item.text}`);
  }
  return { pid: meta.pid, messages };
}
const codes = ({ messages }) => messages.map(({ code }) => code);

try {
  console.log(`VERNO Personal · синтетический диалог, черновые ответы\nОбщая пустая БД в ${dir}`);
  const a = session('A', '09:00', 'Я в Москве, хочу устроиться на работу',
    `/remind ${at('09:20')}`, `/remind ${at('09:20')}`, `/remind ${at('10:00')}`, '/due');
  const b = session('B', '09:00', 'Я в Московской области, вопрос про заселение и учёт', `/remind ${at('09:35')}`);
  assert.deepEqual(codes(a), ['workplace', 'scheduled', 'duplicate', 'scheduled', 'none_due']);
  assert.deepEqual(codes(b), ['host', 'scheduled']);

  const elapsed = Date.parse(at('09:20')) - Date.parse(at('09:00'));
  assert(elapsed > SESSION_TTL_MS);
  console.log(`\nПерезапуск после ${elapsed / 60_000} минут по тестовым часам.`);
  const aId = a.messages[1].id;
  const bId = b.messages[1].id;
  const resumeB = session('B', '09:20', 'Что делать дальше?', `/cancel ${aId}`, '/due');
  const resumeA = session('A', '09:20', 'Что делать дальше?', '/due', 'Рабочее место в Москве', 'Что дальше?');
  assert.deepEqual(codes(resumeB), ['host', 'not_cancelled', 'none_due']);
  assert.deepEqual(codes(resumeA), ['workplace', 'due', 'work_moscow', 'work_moscow']);
  assert.deepEqual(resumeA.messages[1].items.map(({ id }) => id), [aId]);

  const doneB = session('B', '09:35', '/due', 'У родственников', 'Что дальше?');
  const doneA = session('A', '10:00', '/due', 'Что дальше?');
  assert.deepEqual(codes(doneB), ['due', 'host_family', 'host_family']);
  assert.deepEqual(doneB.messages[0].items.map(({ id }) => id), [bId]);
  assert.deepEqual(codes(doneA), ['none_due', 'work_moscow']);
  assert.equal(new Set([a.pid, b.pid, resumeA.pid, resumeB.pid, doneA.pid, doneB.pid]).size, 6);
  console.log('\nПроверено демо: разные PID и действия, отдельная выдача, без дублей и устаревших задач.');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
