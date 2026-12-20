// ── Prop-firm challenge check ────────────────────────────────────────────────
// Runs a list of closed trades through a funded-account challenge's rules:
// a profit target, a maximum loss in one day, a maximum total loss (static from
// the start, or trailing the highest balance) and a minimum number of trading
// days. Days start at midnight Prague time, as FTMO's do
// (https://ftmo.com/en/trading-objectives/). Measured on closed trades: the
// app has no tick-by-tick equity history, so an open trade's worst moment
// inside a day is not seen and real challenges can fail earlier.

export const PROP_PRESETS = {
  'FTMO 2-Step · phase 1': { target: 10, dailyLoss: 5, maxLoss: 10, trailing: false, minDays: 4 },
  'FTMO 2-Step · phase 2': { target: 5, dailyLoss: 5, maxLoss: 10, trailing: false, minDays: 4 },
  'Tight (3% day, 6% trailing)': { target: 8, dailyLoss: 3, maxLoss: 6, trailing: true, minDays: 3 },
};

const PRAGUE_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit', day: '2-digit' });
const pragueDay = (ms) => PRAGUE_DAY.format(new Date(ms));

// `open`: an open trade's result at its worst moment so far, { pnl, at } (Bar
// Replay knows it from the bars), counted against the loss limits but not the target.
export function propCheck(trades, { balance, target, dailyLoss, maxLoss, trailing = false, minDays = 0, open = null }) {
  const start = Number(balance) || 0;
  if (!(start > 0)) return { status: 'invalid', reason: 'Set a starting balance.' };
  const closed = (trades ?? [])
    .filter((t) => t.status === 'closed' && Number(t.closedAt) > 0)
    .sort((a, b) => a.closedAt - b.closedAt);
  let equity = start;
  const pct = (e) => +(((e - start) / start) * 100).toFixed(2); // a failed check reports it too: the page printed "undefined%"
  let peak = start;
  let day = null;
  let dayStart = start;
  const days = new Set();
  for (const t of closed) {
    const d = pragueDay(t.closedAt);
    if (d !== day) { day = d; dayStart = equity; }
    equity += Number(t.pnl) || 0;
    days.add(d);
    peak = Math.max(peak, equity);
    if (dayStart - equity >= (start * dailyLoss) / 100) {
      return { status: 'failed', reason: `Daily loss limit (${dailyLoss}%) broken on ${d}`, day: d, equity, peak, days: days.size, gainPct: pct(equity) };
    }
    const floor = trailing ? peak - (start * maxLoss) / 100 : start * (1 - maxLoss / 100);
    if (equity <= floor) {
      return { status: 'failed', reason: `${trailing ? 'Trailing' : 'Maximum'} loss limit (${maxLoss}%) broken on ${d}`, day: d, equity, peak, days: days.size, gainPct: pct(equity) };
    }
  }
  if (open && Number.isFinite(open.pnl) && open.pnl < 0) {
    const d = pragueDay(open.at);
    if (d !== day) dayStart = equity;
    const worst = equity + open.pnl;
    if (dayStart - worst >= (start * dailyLoss) / 100) {
      return { status: 'failed', reason: `Daily loss limit (${dailyLoss}%) broken on ${d} by the open trade`, day: d, equity: worst, peak, days: days.size, gainPct: pct(worst) };
    }
    if (worst <= (trailing ? peak - (start * maxLoss) / 100 : start * (1 - maxLoss / 100))) {
      return { status: 'failed', reason: `${trailing ? 'Trailing' : 'Maximum'} loss limit (${maxLoss}%) broken on ${d} by the open trade`, day: d, equity: worst, peak, days: days.size, gainPct: pct(worst) };
    }
  }
  const gainPct = ((equity - start) / start) * 100;
  const out = { equity: +equity.toFixed(2), peak: +peak.toFixed(2), days: days.size, gainPct: +gainPct.toFixed(2) };
  if (gainPct >= target && days.size >= minDays) return { ...out, status: 'passed', reason: `Target ${target}% reached in ${days.size} trading days` };
  const need = [
    gainPct < target ? `${(target - gainPct).toFixed(2)}% more profit` : null,
    days.size < minDays ? `${minDays - days.size} more trading day${minDays - days.size === 1 ? '' : 's'}` : null,
  ].filter(Boolean).join(' and ');
  return { ...out, status: 'in progress', reason: `Needs ${need}` };
}
