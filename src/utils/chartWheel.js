// A chart under the pointer used to swallow every wheel event to zoom, so a
// page made mostly of charts could not be scrolled. Now a plain wheel scrolls
// the page; Ctrl/⌘ + wheel zooms the chart (a trackpad pinch arrives as
// Ctrl + wheel, so pinch-zoom keeps working) and a sideways swipe pans it.
// Capture phase on the chart's container runs before the chart's own listener.
export function wheelScrollsPage(el) {
  const onWheel = (e) => {
    if (e.ctrlKey || e.metaKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    e.stopPropagation(); // the chart never sees it; the browser scrolls the page
  };
  el.addEventListener('wheel', onWheel, { capture: true });
  return () => el.removeEventListener('wheel', onWheel, { capture: true });
}
