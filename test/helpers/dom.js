import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const html = readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8');

/** Boots the real page markup in jsdom so view tests run against production DOM. */
export function loadPage(url = 'http://localhost/') {
  const dom = new JSDOM(html, { url });
  return { dom, doc: dom.window.document, window: dom.window };
}

export function fire(node, type, init = {}) {
  const window = node.ownerDocument.defaultView;
  let event;
  if (type === 'keydown') event = new window.KeyboardEvent(type, { bubbles: true, ...init });
  else if (type === 'focusout' || type === 'focusin') event = new window.FocusEvent(type, { bubbles: true, ...init });
  else event = new window.Event(type, { bubbles: true, ...init });
  node.dispatchEvent(event);
}

export function flush() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** Poll until `predicate()` is truthy; replaces fixed "two ticks" waits. */
export async function flushUntil(predicate, { timeoutMs = 1_500, intervalMs = 5 } = {}) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error('flushUntil timed out');
}
