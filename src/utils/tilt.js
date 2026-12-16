// ── Tilt guard: behaviour after losses, on trades you place yourself ─────────
// Signals and strategies follow their rules; a person after two losses often
// does not. This reads the hand-placed trades (source Manual or News AI) and
// says whether to slow down:
// - a losing streak of `lossStreak` or more starts a pause of `cooldownMin`
//   minutes from the last loss, longer with each further loss;
// - `maxPerDay` hand-placed trades in a UTC day stop new ones until midnight;
// - a new trade within `revengeMin` minutes of a loss gets a warning.
// The meter (0–100) is a reading for the trader, not a statistic.

export const TILT_DEFAULTS = { on: true, lossStreak: 2, cooldownMin: 30, revengeMin: 10, maxPerDay: 8 };
const HAND = new Set(['Manual', 'News AI']);
const MIN = 60e3;

const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10);

export function tiltState(trades, now, cfg = {}) {
  const c = { ...TILT_DEFAULTS, ...cfg };
  const out = { block: null, until: null, warnings: [], streak: 0, today: 0, score: 0 };
  if (!c.on) return out;
  const hand = (trades ?? []).filter((t) => HAND.has(t.source));
  const closed = hand.filter((t) => t.status === 'closed' && Number(t.closedAt) > 0 && Number(t.closedAt) <= now)
    .sort((a, b) => b.closedAt - a.closedAt);
  for (const t of closed) {
    if (Number(t.pnl) < 0) out.streak += 1;
    else break;
  }
  const day = utcDay(now);
  out.today = hand.filter((t) => Number(t.openedAt) > 0 && utcDay(Number(t.openedAt)) === day).length;
  const last = closed[0];
  const lastLoss = last && Number(last.pnl) < 0 ? last : null;

  const blocks = [];
  if (c.lossStreak > 0 && out.streak >= c.lossStreak && c.cooldownMin > 0) {
    // Twice as long after the third loss, three times after the fourth...
    const until = lastLoss.closedAt + c.cooldownMin * MIN * (out.streak - c.lossStreak + 1);
    if (until > now) blocks.push([until, `${out.streak} losses in a row: a pause until ${clock(until)} UTC`]);
  }
  if (c.maxPerDay > 0 && out.today >= c.maxPerDay) {
    blocks.push([Date.parse(`${day}T00:00:00Z`) + 86400e3, `${out.today} trades placed by hand today (limit ${c.maxPerDay}): new ones resume at 00:00 UTC`]);
  }
  if (blocks.length) {
    const [until, why] = blocks.sort((a, b) => b[0] - a[0])[0];
    out.block = why;
    out.until = until;
  }
  if (lastLoss && c.revengeMin > 0 && now - lastLoss.closedAt < c.revengeMin * MIN) {
    out.warnings.push(`${Math.max(1, Math.round((now - lastLoss.closedAt) / MIN))} min after a loss on ${lastLoss.symbol}: is this trade in your plan, or a way to win it back?`);
  }
  const fromStreak = c.lossStreak > 0 ? Math.min(1, out.streak / (c.lossStreak + 1)) : 0;
  const fromCount = c.maxPerDay > 0 ? Math.min(1, out.today / c.maxPerDay) : 0;
  out.score = Math.round(Math.min(100, fromStreak * 50 + fromCount * 30 + (out.warnings.length ? 20 : 0) + (out.block ? 20 : 0)));
  return out;
}

const clock = (ms) => new Date(ms).toISOString().slice(11, 16);
