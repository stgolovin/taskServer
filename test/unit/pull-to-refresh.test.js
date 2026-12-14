import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { JSDOM } from 'jsdom';
import { createPullToRefresh } from '../../public/lib/pull-to-refresh.js';

const flush = () => new Promise((resolve) => setTimeout(resolve, 5));

function setup({ scrollY = 0 } = {}) {
  const dom = new JSDOM('<!doctype html><html><body><div>контент</div></body></html>', { pretendToBeVisual: true });
  const { window } = dom;
  window.ontouchstart = null;
  Object.defineProperty(window, 'scrollY', { configurable: true, get: () => scrollY });

  const doc = window.document;
  let calls = 0;
  const controller = createPullToRefresh({
    window,
    document: doc,
    onRefresh: async () => {
      calls += 1;
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
  });

  function dispatch(type, clientY = 0, target = doc.body) {
    const event = new window.Event(type, { bubbles: true, cancelable: true });
    event.touches = [{ clientY }];
    target.dispatchEvent(event);
  }

  return { doc, dispatch, getCalls: () => calls, controller };
}

describe('pull to refresh', () => {
  it('refreshes after a long enough pull', async () => {
    const { doc, dispatch, getCalls } = setup();
    const indicator = doc.querySelector('.pull-refresh');

    dispatch('touchstart', 0);
    dispatch('touchmove', 100);
    assert.equal(indicator.dataset.state, 'ready');

    dispatch('touchend', 100);
    await flush();

    assert.equal(getCalls(), 1);
    assert.equal(indicator.dataset.state, 'idle');
  });

  it('ignores a short pull', async () => {
    const { dispatch, getCalls } = setup();

    dispatch('touchstart', 0);
    dispatch('touchmove', 20);
    dispatch('touchend', 20);
    await flush();

    assert.equal(getCalls(), 0);
  });

  it('does not start when the page is scrolled', async () => {
    const { dispatch, getCalls } = setup({ scrollY: 200 });

    dispatch('touchstart', 0);
    dispatch('touchmove', 100);
    dispatch('touchend', 100);
    await flush();

    assert.equal(getCalls(), 0);
  });

  it('ignores pulls that start on an interactive element', async () => {
    const { doc, dispatch, getCalls } = setup();
    const button = doc.createElement('button');
    doc.body.append(button);

    dispatch('touchstart', 0, button);
    dispatch('touchmove', 100, button);
    dispatch('touchend', 100, button);
    await flush();

    assert.equal(getCalls(), 0);
  });

  it('removes the indicator on destroy', () => {
    const { doc, controller } = setup();

    assert.ok(doc.querySelector('.pull-refresh'));
    controller.destroy();
    assert.equal(doc.querySelector('.pull-refresh'), null);
  });
});
