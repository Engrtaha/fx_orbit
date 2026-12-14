// "5m ago", "3h ago", "2d ago" for a past epoch-ms time.
export function timeAgo(ms, now = Date.now()) {
  const mins = Math.round((now - Number(ms)) / 60000);
  if (!(mins >= 1)) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Chart crosshair label: the date as well as the time, so every bar of a daily
// chart no longer reads "00:00". UTC, like the rest of the terminal.
export function crosshairTime(sec) {
  const d = new Date(sec * 1000);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${hh}:${mm} UTC`;
}
