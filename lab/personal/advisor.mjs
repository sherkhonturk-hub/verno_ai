// Optional in-process integration point. No provider, network or credentials.
// Transport sees a frozen DTO of enum values and a separate abort signal.
const languages = new Set(['ru', 'uz', 'tg', 'ky']);
const topics = new Set(['mmc', 'gos', 'inn', 'snils']);

function isClarification(result) {
  if (!result || Object.getPrototypeOf(result) !== Object.prototype || Reflect.ownKeys(result).length !== 2) return false;
  return Object.getOwnPropertyDescriptor(result, 'kind')?.value === 'clarify' &&
    Object.getOwnPropertyDescriptor(result, 'question')?.value === 'goal';
}

export function createAdvisor(options) {
  if (options === undefined) return null;
  const { transport, timeoutMs = 200 } = options;
  if (typeof transport !== 'function' || !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2000) {
    throw new TypeError('invalid lab advisor configuration');
  }
  return async (lang, topic) => {
    if (!languages.has(lang) || !topics.has(topic)) return false;
    const request = Object.freeze({ lang, topic, signal: 'choose_goal' });
    const controller = new AbortController();
    let timer;
    try {
      const timedOut = new Promise((resolve) => {
        timer = setTimeout(() => { resolve(null); controller.abort(); }, timeoutMs);
      });
      const result = await Promise.race([Promise.resolve().then(() => transport(request, controller.signal)), timedOut]);
      return isClarification(result);
    } catch { return false; }
    finally { clearTimeout(timer); }
  };
}
