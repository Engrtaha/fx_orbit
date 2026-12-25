// The "Time Machine" of github.com/jakeschincariol/day-trader-skill (MIT), on FX
// Orbit's own bars: before a plan is sized, replay the rest of its session many
// times from the instrument's own recent bars and say how often the target comes
// first, the stop first, or neither. A simulation of the last `days` days, not a
// prediction: news and gaps do things those days never did.
//
// One replay: start at the entry; for each bar left until `until`, draw a past
// bar from the same time of day (plus or minus `window` bars) and scale it to
// the current price. The stop is checked first; a bar that reaches both counts
// as the stop. The draws are seeded: the same plan, bars and seed give the same
// numbers on any machine.
//
// `history` is not simulated: the same stop and target distances (as a share of
// the price), entered at the same clock time on each past day of the pool, with
// no setup. It is the base rate of the plan's geometry, not the record of a rule.

// mulberry32: a small seeded generator (Math.random cannot be seeded).
const rng = (seed) => () => {
  seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const DAY = 86400;
const pct = (n, of) => (of ? +((n / of) * 100).toFixed(1) : 0);
const clock = (sec) => new Date(sec * 1000).toISOString().slice(11, 16);

// The verdict weighs the target's size: a target of R times the risk has to come
// first in 1 of (1 + R) decided replays to break even (50% at 1R, 33% at 2R).
export function verdict(targetFirst, stopFirst, rr) {
  const decided = targetFirst + stopFirst;
  if (!decided) return 'Neither side was reached in any replay: the stop and the target are both too far for this session.';
  const gap = (targetFirst / decided - 1 / (1 + rr)) * 100;
  const odds = `target first ${targetFirst} % vs stop first ${stopFirst} %`;
  if (Math.abs(gap) < 5) return `${Math.abs(rr - 1) < 0.05 ? 'Close to a coin flip' : 'Close to break-even'}: ${odds}.`;
  return `${Math.abs(gap) < 15 ? 'Leans' : 'Strongly'} toward the ${gap > 0 ? 'target' : 'stop'}: ${odds}.`;
}

// bars: one timeframe, oldest first, { time (UTC seconds, the bar's start), open, high, low, close }.
// at: the entry time in UTC seconds (default: the close of the last bar). until: "HH:MM" UTC,
// the time to be flat by; at or before the entry's clock time it means the next day.
// spread: in price units, charged once (costR). → { ok: true, ... } or { ok: false, why }.
export function timeMachine(bars, { side = 'BUY', entry, stop, target, at = null, until = '21:00', days = 60, replays = 10000, seed = 19, window = 2, spread = 0 } = {}) {
  const no = (why) => ({ ok: false, why });
  if (!Array.isArray(bars) || bars.length < 50) return no('too few bars');
  const step = Math.min(...bars.slice(-50).map((b, i, a) => (i ? b.time - a[i - 1].time : Infinity)));
  const last = bars[bars.length - 1];
  const start = at ?? last.time + step;
  const price = Number(entry ?? last.close);
  const dir = side === 'SELL' ? -1 : 1;
  const risk = (price - stop) * dir;
  const reward = (target - price) * dir;
  if (!(risk > 0)) return no(`the stop must be ${dir > 0 ? 'below' : 'above'} the entry for a ${dir > 0 ? 'buy' : 'sell'}`);
  if (!(reward > 0)) return no(`the target must be ${dir > 0 ? 'above' : 'below'} the entry for a ${dir > 0 ? 'buy' : 'sell'}`);
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(until));
  if (!m || +m[1] > 23 || +m[2] > 59) return no('until must be a UTC time like 21:00');
  const rr = reward / risk;
  const perDay = DAY / step;
  const today = start - (start % DAY);
  let end = today + m[1] * 3600 + m[2] * 60;
  if (end <= start) end += DAY;
  const steps = Math.ceil((end - start) / step);

  // The pool: every bar of the `days` days before the entry's day, as ratios to the close before it.
  const slot = (sec) => Math.floor((sec % DAY) / step);
  const from = today - days * DAY;
  const pool = Array.from({ length: perDay }, () => []);
  const poolDays = new Set();
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    const p = bars[i - 1].close;
    if (b.time < from || b.time >= today || !(p > 0)) continue;
    pool[slot(b.time)].push([b.high / p, b.low / p, b.close / p]);
    poolDays.add(b.time - (b.time % DAY));
  }
  if (poolDays.size < 20) return no(`only ${poolDays.size} days of bars before the entry's day (20 needed)`);
  // Each step draws from its own time of day and `window` bars either side.
  // ponytail: a clock time with no bars at all (a market's nightly break, the weekend) is skipped as no move.
  const near = Array.from({ length: perDay }, (_, s) => {
    const out = [];
    for (let k = -window; k <= window; k++) out.push(...pool[(((s + k) % perDay) + perDay) % perDay]);
    return out;
  });

  const rand = rng(seed);
  const first = slot(start);
  const closes = new Float64Array(replays);
  let hitT = 0; let hitS = 0; let green = 0; let sumR = 0;
  for (let r = 0; r < replays; r++) {
    let px = price;
    let R = null;
    for (let k = 0; k < steps; k++) {
      const from1 = near[(first + k) % perDay];
      if (!from1.length) continue;
      const q = from1[Math.floor(rand() * from1.length)];
      if (R == null) {
        if (dir > 0 ? px * q[1] <= stop : px * q[0] >= stop) R = -1;
        else if (dir > 0 ? px * q[0] >= target : px * q[1] <= target) R = rr;
      }
      px *= q[2];
    }
    closes[r] = px;
    if (R === rr) { hitT += 1; green += 1; } else if (R === -1) hitS += 1;
    else { R = ((px - price) * dir) / risk; if (R > 0) green += 1; }
    sumR += R;
  }
  closes.sort();
  const at100 = (p) => +closes[Math.min(replays - 1, Math.floor(p * replays))].toPrecision(7);

  // What really happened: the same distances at the same clock on each past day.
  const hist = { days: 0, target: 0, stop: 0, neither: 0, sumR: 0 };
  const tod = start % DAY;
  for (let i = 0; i < bars.length - 1; i++) {
    const b = bars[i];
    if (b.time < from || b.time >= today || (b.time + step) % DAY !== tod) continue;
    const e = b.close;
    const sl = e * (stop / price);
    const tp = e * (target / price);
    const stopAt = b.time + step + (end - start);
    let R = null;
    let px = e;
    for (let j = i + 1; j < bars.length && bars[j].time < stopAt; j++) {
      const c = bars[j];
      if (dir > 0 ? c.low <= sl : c.high >= sl) { R = -1; break; }
      if (dir > 0 ? c.high >= tp : c.low <= tp) { R = rr; break; }
      px = c.close;
    }
    hist.days += 1;
    if (R === rr) hist.target += 1; else if (R === -1) hist.stop += 1; else { hist.neither += 1; R = ((px - e) * dir) / (e * (risk / price)); }
    hist.sumR += R;
  }

  const odds = { target: pct(hitT, replays), stop: pct(hitS, replays), neither: pct(replays - hitT - hitS, replays), green: pct(green, replays) };
  const avgR = +(sumR / replays).toFixed(3);
  const costR = +(spread / risk).toFixed(3);
  const notes = [];
  if (odds.neither > 40) notes.push(`${odds.neither} % of the replays hit neither by ${clock(end)} UTC; the price then decides those.`);
  const lean = odds.target / Math.max(odds.target + odds.stop, 1e-9) - 1 / (1 + rr);
  if (avgR && Math.sign(avgR) !== Math.sign(lean) && Math.abs(lean) >= 0.05) notes.push(`Average R ${avgR > 0 ? '+' : ''}${avgR} points the other way, because of the replays that hit neither.`);
  if (avgR - costR <= 0 && avgR > 0) notes.push(`After the spread (${costR}R) the average replay makes nothing.`);
  return {
    ok: true, side: dir > 0 ? 'BUY' : 'SELL', entry: price, stop, target, rr: +rr.toFixed(2),
    barSeconds: step, from: clock(start), until: clock(end), bars: steps, replays, seed,
    pool: { days: poolDays.size, window },
    odds, close: { median: at100(0.5), p5: at100(0.05), p95: at100(0.95) },
    avgR, costR, avgRAfterCosts: +(avgR - costR).toFixed(3),
    history: { days: hist.days, target: hist.target, stop: hist.stop, neither: hist.neither, avgR: hist.days ? +(hist.sumR / hist.days).toFixed(3) : null,
      what: 'the same stop and target distances entered at the same clock time on each past day, no setup: the base rate, not a rule\'s record' },
    verdict: verdict(odds.target, odds.stop, rr), notes,
  };
}
