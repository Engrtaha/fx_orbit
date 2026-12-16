// ── Economic calendar as an iCalendar (.ics) file ────────────────────────────
// For Google, Apple or Outlook Calendar: one 15-minute event per release, in
// UTC, with the forecast and previous number in the description. Personal use:
// the events come from ForexFactory's public weekly feed, whose terms forbid
// passing the schedule on.

const esc = (v) => String(v ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const stamp = (sec) => new Date(sec * 1000).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
// Lines longer than 75 characters continue on the next line after a space (RFC 5545).
const fold = (line) => line.match(/.{1,74}/gu)?.join('\r\n ') ?? '';

// Calendar items as the news feed holds them ({ id, kind: 'event', time (s),
// title, currency, impact, estimate, previous }) → only those that pass the
// filters. impacts / currencies: lists; empty means all.
export function pickEvents(items, { impacts = [], currencies = [], from = 0 } = {}) {
  const imp = new Set(impacts.map((x) => String(x).toLowerCase()));
  const ccy = new Set(currencies.map((x) => String(x).toUpperCase()));
  return (items ?? []).filter((i) => i.kind === 'event' && Number(i.time) >= from
    && (!imp.size || imp.has(String(i.impact).toLowerCase()))
    && (!ccy.size || ccy.has(String(i.currency ?? '').toUpperCase())));
}

export function eventsIcs(events, { name = 'FX Orbit economic calendar', now = Date.now() } = {}) {
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//FX Orbit//Economic calendar//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${esc(name)}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H',
  ];
  for (const e of [...events].sort((a, b) => a.time - b.time)) {
    const desc = [
      e.impact && `Impact: ${e.impact}`, e.estimate != null && e.estimate !== '' && `Forecast: ${e.estimate}`,
      e.previous != null && e.previous !== '' && `Previous: ${e.previous}`, e.actual != null && e.actual !== '' && `Actual: ${e.actual}`,
    ].filter(Boolean).join('\n');
    lines.push(
      'BEGIN:VEVENT',
      `UID:${esc(String(e.id).replace(/\s+/g, '-'))}@fx-orbit`,
      `DTSTAMP:${stamp(Math.floor(now / 1000))}`,
      `DTSTART:${stamp(e.time)}`,
      `DTEND:${stamp(e.time + 900)}`,
      `SUMMARY:${esc(`${e.currency ? `${e.currency} ` : ''}${e.title}${e.impact === 'high' ? ' (high impact)' : ''}`)}`,
      ...(desc ? [`DESCRIPTION:${esc(desc)}`] : []),
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(fold).join('\r\n')}\r\n`;
}
