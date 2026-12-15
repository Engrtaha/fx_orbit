// A chart under the pointer used to swallow every wheel event to zoom, so a
// page made mostly of charts could not be scrolled. Now a plain wheel scrolls
// the page; Ctrl/⌘ + wheel zooms the chart (a trackpad pinch arrives as
// Ctrl + wheel, so pinch-zoom keeps working) and a sideways swipe pans it.
// Capture phase on the chart's container runs before the chart's own listener.
//
// The page is scrolled here, not left to the browser: Safari's engine on macOS
// did not scroll the page for a wheel event the chart had been kept from
// (CI, WebKit on macOS), while Chrome and Firefox did.

const LINE_PX = 16;

const scrollable = (n) => {
  const oy = getComputedStyle(n).overflowY;
  return oy === 'auto' || oy === 'scroll' || n === document.scrollingElement;
};
const canMove = (n, dy) => (dy > 0 ? n.scrollTop + n.clientHeight < n.scrollHeight - 1 : n.scrollTop > 0);

// The nearest scrolling ancestor that can still move this way, as the
// browser's own scroll chaining would pick; null at the end of every one.
export function scrollTargetFor(el, dy) {
  for (let n = el.parentElement; n; n = n.parentElement) {
    if (scrollable(n) && canMove(n, dy)) return n;
  }
  const root = document.scrollingElement;
  return root && canMove(root, dy) ? root : null;
}

export function wheelScrollsPage(el) {
  const onWheel = (e) => {
    if (e.ctrlKey || e.metaKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    e.stopPropagation(); // the chart never sees it
    e.preventDefault();
    const target = scrollTargetFor(el, e.deltaY);
    if (!target) return;
    const unit = e.deltaMode === 1 ? LINE_PX : e.deltaMode === 2 ? target.clientHeight : 1;
    target.scrollTop += e.deltaY * unit;
  };
  el.addEventListener('wheel', onWheel, { capture: true, passive: false });
  return () => el.removeEventListener('wheel', onWheel, { capture: true });
}
