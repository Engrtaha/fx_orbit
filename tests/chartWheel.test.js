import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { scrollTargetFor, wheelScrollsPage } from '../src/utils/chartWheel.js';

// The tests run in node: plain objects stand in for the elements, with just
// what the helper reads (parent, overflow, scroll box) and one wheel listener.
const node = ({ parent = null, overflow = 'visible', height = 0, content = 0, top = 0 } = {}) => {
  const n = { parentElement: parent, overflow, clientHeight: height, scrollHeight: content, listeners: [] };
  let scrollTop = top;
  Object.defineProperty(n, 'scrollTop', {
    get: () => scrollTop, set: (v) => { scrollTop = Math.max(0, Math.min(content - height, v)); },
  });
  n.addEventListener = (type, fn) => n.listeners.push(fn);
  n.removeEventListener = (type, fn) => { n.listeners = n.listeners.filter((f) => f !== fn); };
  return n;
};

const wheel = (el, init) => {
  const e = {
    deltaX: 0, deltaY: 0, deltaMode: 0, ctrlKey: false, metaKey: false, stopped: false, prevented: false,
    stopPropagation() { this.stopped = true; }, preventDefault() { this.prevented = true; }, ...init,
  };
  for (const fn of el.listeners) fn(e);
  return e;
};

let root;
beforeEach(() => {
  root = node({ height: 400, content: 400 }); // the document: nothing to scroll
  globalThis.document = { scrollingElement: root };
  globalThis.getComputedStyle = (n) => ({ overflowY: n.overflow });
});
afterEach(() => {
  delete globalThis.document;
  delete globalThis.getComputedStyle;
});

describe('wheel over a chart', () => {
  it('scrolls the page itself and keeps the event from the chart', () => {
    const page = node({ parent: root, overflow: 'auto', height: 400, content: 1200 });
    const card = node({ parent: page });
    const chart = node({ parent: card });
    const release = wheelScrollsPage(chart);
    const e = wheel(chart, { deltaY: 120 });
    expect(page.scrollTop).toBe(120);
    expect(e).toMatchObject({ stopped: true, prevented: true });
    wheel(chart, { deltaY: 3, deltaMode: 1 }); // three lines
    expect(page.scrollTop).toBe(168);
    wheel(chart, { deltaY: -1, deltaMode: 2 }); // a page up
    expect(page.scrollTop).toBe(0);
    release();
    expect(chart.listeners).toHaveLength(0);
  });

  it('leaves Ctrl/⌘ + wheel (zoom) and sideways swipes (pan) to the chart', () => {
    const page = node({ parent: root, overflow: 'auto', height: 400, content: 1200 });
    const chart = node({ parent: page });
    wheelScrollsPage(chart);
    expect(wheel(chart, { deltaY: 120, ctrlKey: true })).toMatchObject({ stopped: false, prevented: false });
    expect(wheel(chart, { deltaY: 120, metaKey: true }).stopped).toBe(false);
    expect(wheel(chart, { deltaY: 10, deltaX: 80 }).stopped).toBe(false);
    expect(page.scrollTop).toBe(0);
  });

  it('chains past a scroller at its end, as the browser would', () => {
    const page = node({ parent: root, overflow: 'auto', height: 400, content: 1200, top: 100 });
    const inner = node({ parent: page, overflow: 'scroll', height: 200, content: 500, top: 300 });
    const chart = node({ parent: inner });
    expect(scrollTargetFor(chart, 50)).toBe(page); // inner is at its bottom
    expect(scrollTargetFor(chart, -50)).toBe(inner);
    const lone = node({ parent: node({ parent: root }) });
    expect(scrollTargetFor(lone, 50)).toBeNull(); // nothing can move: the wheel does nothing
  });
});
