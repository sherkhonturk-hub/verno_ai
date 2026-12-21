export const INPUT_LIMIT = 512;
export const GUARD_WINDOW = 1024;

// Keep only the two guard windows for an oversized line, not a readline buffer
// of arbitrary length. A marker between the windows prevents rejoining words.
export async function* inputLines(stream) {
  stream.setEncoding('utf8');
  let head = '';
  let tail = '';
  let overflow = false;
  let afterCR = false;
  function append(chunk, start, end) {
    const split = Math.min(end, start + GUARD_WINDOW - head.length);
    head += chunk.slice(start, split);
    const remaining = end - split;
    if (remaining === 0) return;
    overflow ||= tail.length + remaining > GUARD_WINDOW;
    tail = remaining >= GUARD_WINDOW ? chunk.slice(end - GUARD_WINDOW, end)
      : (tail + chunk.slice(split, end)).slice(-GUARD_WINDOW);
  }
  function take() {
    const line = head + (overflow ? '\n' : '') + tail;
    head = tail = '';
    overflow = false;
    return line;
  }
  for await (const chunk of stream) {
    let start = 0;
    for (const { 0: endOfLine, index } of chunk.matchAll(/[\r\n]/g)) {
      append(chunk, start, index);
      if (!(afterCR && index === start && endOfLine === '\n')) yield take();
      afterCR = endOfLine === '\r';
      start = index + 1;
    }
    if (start < chunk.length) {
      append(chunk, start, chunk.length);
      afterCR = false;
    }
  }
  if (head) yield take();
}
