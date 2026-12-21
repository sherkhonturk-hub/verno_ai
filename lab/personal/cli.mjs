import { makePrivateDir, openAssistant, parseMinute, validIdentity } from './assistant.mjs';
import { documentWords } from './document-words.mjs';
import { inputLines } from './input-lines.mjs';

async function main([path, owner, lang = 'ru', ...flags]) {
  let json = false;
  let watch = false;
  let time = null;
  while (flags.length) {
    const flag = flags.shift();
    if (flag === '--json' && !json) json = true;
    else if (flag === '--watch' && !watch) watch = true;
    else if (flag === '--now' && time === null) {
      time = parseMinute(flags.shift());
      if (time === null) throw new Error('invalid clock');
    } else throw new Error('unknown option');
  }
  if (!path || !validIdentity(owner, lang)) throw new Error('invalid arguments');
  const dir = path === '--new' ? makePrivateDir() : path;
  const assistant = openAssistant(dir, owner, lang, time === null ? Date.now : () => time);
  let timer;
  let watchError;
  function print(result) {
    if (json) console.log(JSON.stringify(result));
    else {
      console.log(result.id ? `${result.text} #${result.id} · ${result.at}` : result.text);
      for (const { id, at, text } of result.items ?? []) console.log(`  #${id} · ${at} · ${text}`);
    }
  }
  function deliverDue() {
    const result = assistant.pollDue();
    if (result.code === 'due') print(result);
  }
  try {
    const meta = { owner, pid: process.pid, dir };
    console.log(json ? JSON.stringify(meta) : `${owner} · pid=${process.pid} · ${dir}`);
    if (watch) deliverDue();
    if (watch) {
      timer = setInterval(() => {
        try { deliverDue(); }
        catch (error) {
          watchError = error;
          process.stdin.destroy();
        }
      }, 1000);
    }
    for await (const line of inputLines(process.stdin)) print(await assistant.say(line));
    if (watchError) throw watchError;
  } finally {
    clearInterval(timer);
    assistant.close();
  }
}

const args = process.argv.slice(2);
try { await main(args); }
catch (error) {
  // Do not echo untrusted args, input or exception payloads.
  if (error.code === 'UNSUPPORTED_LAB_DATABASE') console.error(documentWords[args[2] ?? 'ru'].incompatible_db);
  else console.error('Personal lab: invalid arguments, inaccessible private workspace, or local database error. Usage: node lab/personal/cli.mjs --new|DIR A ru|uz|tg|ky [--json] [--now YYYY-MM-DDTHH:mmZ] [--watch]');
  process.exitCode = 2;
}
