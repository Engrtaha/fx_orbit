// ── The agent team ───────────────────────────────────────────────────────────
// Four analysts each read their own slice of the facts, a bull and a bear argue
// the two sides, a trader writes one plan and a risk manager approves or vetoes
// it: the order of the TradingAgents paper (arXiv 2412.20138). Every member is
// one question to Claude through this machine's own login (claudeCode.js), so a
// decision costs eight questions on the plan and no API key.
//
// What a prompt cannot be trusted with is code: gate() refuses a plan without a
// stop on the right side, with a stop outside 0.3 to 5 ATR, or with less reward
// than risk. Position size, the daily loss stop, one trade per instrument and
// the news pause stay with the app's engine (src/data/marketEngine.js), which
// is the only thing that opens a trade (src/data/team.js).
//
// Memory is a Context Nest vault (FXORBIT_NEST): every decision is written to
// it, and notes tagged #lesson come back into the trader's question once a
// person has approved them. Outside agents (Hermes) reach the same vault and
// this desk over MCP (server/mcp.js); they never open a trade.

import path from 'node:path';
import { writeNestMap } from './nestMap.js';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { envValues } from './env.js';
import { benchmarkOf, createQuant, DIRECTION, OBSERVATION_SESSIONS, RATINGS, scoreboard, settle } from './quant.js';

export const SOURCE = 'Agent Team';
export const TEAM_TFS = ['15m', '1H', '4H', '1D'];
const TF_SEC = { '15m': 900, '1H': 3600, '4H': 14400, '1D': 86400 };
const SYMBOL_RE = /^[A-Z0-9]{2,10}(\/[A-Z0-9]{2,6})?$/;
// Analysts summarise; the three that argue and decide get the stronger model.
export const MODELS = { analyst: 'claude-haiku-5-5', decider: 'claude-sonnet-5-6' };
// claudeCode.js answers three questions at once: two here leaves one for the app.
const AT_ONCE = 2;
export const STOP_ATR = [0.3, 5];
const KEEP = 200;
// Plans from outside the team (Claude Code through the MCP server) accepted in one UTC day.
export const OUTSIDE_PER_DAY = 6;
export const OUTSIDE_SOURCE = 'Claude Code';
// An outside desk holds this many positions at once, one an instrument, and stops for
// the day (UTC) after this many losses. One at a time and two losses until 2026-12-26:
// the owner asked for several trades open across the markets that are trading.
export const OUTSIDE_OPEN = 3;
export const OUTSIDE_LOSSES_PER_DAY = 3;

// Each block of facts carries an id, and a claim names the blocks it rests on (TradingAgents' evidence ids).
const FACT_IDS = { price: 'e1', quant: 'e2', macro: 'e3', calendar: 'e4', headlines: 'e5', social: 'e6' };
const BRIEF = 'Use only the facts you are given: if they do not cover something, say so instead of filling it in. Each block of facts starts with its id, such as [e2]: put the ids a claim rests on in brackets after it. Plain text, no headings, no disclaimers, at most 120 words.';
const LEAN = 'End with one line on the instrument itself (LONG means buy it): "LEAN: LONG", "LEAN: SHORT" or "LEAN: NEUTRAL".';

export const ANALYSTS = [
  { id: 'technical', name: 'Technical analyst', needs: ['price'],
    system: `You are the technical analyst on a trading desk. Read trend, momentum, volatility and the nearest levels from the bars. ${BRIEF} ${LEAN}` },
  { id: 'quant', name: 'Quant analyst', needs: ['quant'],
    system: `You are the quant analyst on a trading desk. Read what the measured returns over several windows, the volatility (the year against the last 20 sessions), the deepest drawdown, the one-day tail loss and, where given, beta and excess return against the benchmark say about trend and risk. A statistic describes the window it comes from: name the window. ${BRIEF} ${LEAN}` },
  { id: 'macro', name: 'Macro analyst', needs: ['macro'],
    system: `You are the macro analyst on a trading desk. Read what large speculators' positioning (CFTC) and real interest rates (BIS) say about each side of the instrument. ${BRIEF} ${LEAN}` },
  { id: 'news', name: 'News analyst', needs: ['calendar', 'headlines'],
    system: `You are the news analyst on a trading desk. Say which scheduled releases in the next 48 hours can move the instrument and what the recent headlines changed. Name the time (UTC) of the next high-impact release. ${BRIEF} ${LEAN}` },
  { id: 'sentiment', name: 'Sentiment analyst', needs: ['social'],
    system: `You are the sentiment analyst on a trading desk. Read the mood of the X and Reddit posts. Crowd mood has shown no measured edge here, so say plainly when it is thin or mixed. ${BRIEF} ${LEAN}` },
];

const SIDES = [
  { id: 'bull', name: 'Bull researcher', side: 'buying' },
  { id: 'bear', name: 'Bear researcher', side: 'selling' },
];
const sideSystem = (s) => `You are the ${s.name.toLowerCase()} on a trading desk. From the analyst reports, build the strongest honest case for ${s.side} now, then name the one fact that would prove you wrong. ${BRIEF}`;

const TRADER = `You are the trader on a trading desk. Weigh the analyst reports and the bull and bear cases, then decide: BUY, SELL or WAIT. The entry is the market price you are given. Place the stop where the idea is wrong, between ${STOP_ATR[0]} and ${STOP_ATR[1]} ATR from the price, and the target at least as far away as the stop. WAIT when the cases cancel out or the edge is unclear: most hours have no trade. Follow the desk's approved lessons. Do not size the position; that is not yours to set.
Answer with JSON only: {"action":"BUY"|"SELL"|"WAIT","sl":number,"tp":number,"confidence":0-100,"rationale":"at most 60 words"}`;

const RISK = `You are the risk manager on a trading desk. Approve or veto the trader's plan. Veto when a high-impact release for either side of the instrument is due within the next hour, when the plan repeats a loss pattern in the desk's record, when an open position already makes the same bet, or when the stop sits inside ordinary noise. You cannot change the plan.
Answer with JSON only: {"approve":true|false,"reason":"at most 40 words"}`;

// ── The full desk: TradingAgents' own pipeline (arXiv 2412.20138; prompts after
// its v0.7.1 agents) ─────────────────────────────────────────────────────────
// Analysts, then a debate in which the bear answers the bull (one round, its
// default), a research manager who judges it on a five-tier scale, the trader,
// three risk analysts who debate the trader's plan in turn, and a portfolio
// manager whose rating is the decision. Two things differ from the original:
// the trader's stop and target still pass the same hard gate as the lean desk,
// and when the trader finds no trade the risk debate is not held (the rating is
// Hold), which saves four questions on most hours.
const SCALE = 'Rating scale (use exactly one): Buy (strong conviction in the bull case: enter or add), Overweight (constructive: lean long), Hold (balanced, or too thin to call), Underweight (cautious: lean short or trim), Sell (strong conviction in the bear case: exit or short).';
const COMMIT = 'The debate always holds conflicting arguments; deciding which side is stronger is the job, so conflict alone is not a reason to Hold. Commit to the stronger case, sized by how decisively it wins. Choose Hold only when the evidence is still balanced after that weighing, or too thin to support a call; do not manufacture a direction to appear decisive. Weigh the sides on their merits, whichever spoke first or last.';
const debateSystem = (s) => `You are the ${s.name.toLowerCase()} on a trading desk, debating the ${s.id === 'bull' ? 'bear' : 'bull'} researcher. Build the strongest evidence-based case for ${s.side} the instrument from the analyst reports. Where the other side has spoken, answer its argument point by point and say where its reading of the facts is weak: argue, do not list. Then name the one fact that would prove you wrong. ${BRIEF}`;
const MANAGER = `You are the research manager on a trading desk and the judge of the bull and bear debate. Evaluate it and hand the trader a plan. ${SCALE} ${COMMIT}
Answer with JSON only: {"rating":"Buy"|"Overweight"|"Hold"|"Underweight"|"Sell","rationale":"which arguments decided it, at most 60 words","actions":"concrete steps for the trader, at most 40 words"}`;
const TRADER_FULL = `${TRADER.split('\n')[0]} The research manager's plan gives the direction: a Buy or Overweight plan is a BUY and an Underweight or Sell plan a SELL when the price structure gives a stop and a target; a Hold plan is a WAIT.
${TRADER.split('\n')[1]}`;
const RISK_TEAM = [
  { id: 'aggressive', name: 'Aggressive risk analyst', part: 'champion the high-reward reading: argue for the trader\'s plan where the upside justifies the risk, and say where caution would miss the move' },
  { id: 'conservative', name: 'Conservative risk analyst', part: 'protect the account: name what could make this plan lose (a release ahead, a stop inside ordinary noise, a loss pattern in the desk\'s record, an open position that already makes the same bet) and argue for standing aside where they apply' },
  { id: 'neutral', name: 'Neutral risk analyst', part: 'weigh both: say where the aggressive view is too hopeful and the conservative view too cautious, and what a balanced course is' },
];
const riskSystem = (r) => `You are the ${r.name.toLowerCase()} on a trading desk, debating the trader's plan with two other risk analysts. Your part is to ${r.part}. Answer the analysts who spoke before you point by point where they have spoken. ${BRIEF}`;
const MANAGER_PM = `You are the portfolio manager on a trading desk: you read the research manager's plan, the trader's plan and the risk analysts' debate, and give the final decision. ${SCALE} ${COMMIT} Ground every conclusion in evidence the analysts gave. Rate Hold when a high-impact release for either side of the instrument is due within the next hour, when an open position already makes the same bet, or when the stop sits inside ordinary noise. Follow the lessons from past decisions. You cannot change the trader's stop or target: a rating on the plan's side lets it through, any other rating stops it.
Answer with JSON only: {"rating":"Buy"|"Overweight"|"Hold"|"Underweight"|"Sell","horizon":"how long the view is for, such as 2 days","summary":"the call and how to act on it, at most 40 words","thesis":"the evidence that decided it and what would change it, at most 80 words"}`;
// TradingAgents' reflection on a settled decision (memory/reflection.py).
const reflectSystem = (n) => `You are a trading analyst reviewing your own past decision now that the outcome is known. The outcome covers ${n} trading days from the first close after the decision, which may be shorter than the horizon the decision was written for. Write exactly 2-4 sentences of plain prose (no bullets, no headers, no markdown). Cover in order: 1. What the ${n}-day alpha shows about the directional call (cite the figure), and say so plainly if the window is too short to judge the thesis. 2. Which part of the thesis this window supports or undercuts. 3. One concrete lesson to apply to the next similar analysis. Be specific and terse: your output is stored and re-read by later analysts.`;

export const DEPTHS = ['lean', 'full'];
const ratingOf = (v) => RATINGS.find((r) => r.toLowerCase() === String(v ?? '').trim().toLowerCase()) ?? null;
// A decision's rating: the portfolio manager's on the full desk, else what the gated action says.
export const decisionRating = (d) => d.rating ?? (d.action === 'BUY' ? 'Buy' : d.action === 'SELL' ? 'Sell' : 'Hold');

export const ROLES = [...ANALYSTS, ...SIDES, { id: 'research', name: 'Research manager' }, { id: 'trader', name: 'Trader' }, { id: 'risk', name: 'Risk manager' }, ...RISK_TEAM, { id: 'pm', name: 'Portfolio manager' }]
  .map(({ id, name }) => ({ id, name }));

// The first {...} in a model's answer, or null.
export function jsonIn(text) {
  const m = String(text ?? '').match(/\{[\s\S]*\}/);
  try { return m ? JSON.parse(m[0]) : null; } catch { return null; }
}

// The plan the code lets through: { action, sl, tp, rr }, or { action: 'WAIT', why }.
// A missing or unreadable approval is a veto.
export function gate(plan, review, { price, atr }) {
  const wait = (why) => ({ action: 'WAIT', why });
  if (!plan) return wait('The trader gave no readable plan.');
  if (plan.action !== 'BUY' && plan.action !== 'SELL') return wait('The trader chose to wait.');
  if (review?.approve !== true) return wait(`Risk manager: ${String(review?.reason || 'gave no readable approval').slice(0, 300)}`);
  const dir = plan.action === 'BUY' ? 1 : -1;
  const sl = Number(plan.sl);
  const tp = Number(plan.tp);
  const risk = (price - sl) * dir;
  const reward = (tp - price) * dir;
  if (!(risk > 0) || !(reward > 0)) return wait('The stop or the target is on the wrong side of the price.');
  if (!(atr > 0)) return wait('No ATR to judge the stop against.');
  if (risk < STOP_ATR[0] * atr || risk > STOP_ATR[1] * atr) return wait(`The stop is ${(risk / atr).toFixed(1)} ATR from the price (allowed ${STOP_ATR[0]} to ${STOP_ATR[1]}).`);
  if (reward < risk) return wait(`The reward is ${(reward / risk).toFixed(2)}x the risk (at least 1).`);
  return { action: plan.action, sl, tp, rr: +(reward / risk).toFixed(2) };
}

// ── Facts ────────────────────────────────────────────────────────────────────
const num = (n) => +Number(n).toPrecision(7);
const ema = (closes, n) => closes.reduce((prev, c, i) => (i ? c * (2 / (n + 1)) + prev * (1 - 2 / (n + 1)) : c), 0);
function atr(bars, n = 14) {
  if (bars.length <= n) return null;
  let sum = 0;
  for (let i = bars.length - n; i < bars.length; i++) {
    const c = bars[i];
    const p = bars[i - 1];
    sum += Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close));
  }
  return sum / n;
}
function rsi(closes, n = 14) {
  let up = 0;
  let down = 0;
  for (let i = closes.length - n; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    if (d > 0) up += d; else down -= d;
  }
  return up + down ? Math.round((100 * up) / (up + down)) : 50;
}
const stamp = (sec) => new Date(sec * 1000).toISOString().slice(5, 16).replace('T', ' ');
const barRows = (bars) => bars.map((b) => `${stamp(b.time)} ${num(b.open)} ${num(b.high)} ${num(b.low)} ${num(b.close)}`).join('\n');

// The numbers are worked out here, not by a model. Throws when the last bar is
// old (a closed market), so a weekend costs no questions.
export function priceFacts(symbol, tf, bars, daily = null, nowSec = Date.now() / 1000) {
  const last = bars?.at(-1);
  if (!last || bars.length < 60) throw new Error(`Not enough ${tf} bars for ${symbol}.`);
  const age = nowSec - last.time;
  if (age > TF_SEC[tf] * 3) throw new Error(`The last ${symbol} ${tf} bar is ${Math.round(age / 3600)} hours old: the market looks closed.`);
  const closes = bars.map((b) => b.close);
  const recent = bars.slice(-20);
  const a = atr(bars);
  const lines = [
    `${symbol} on the ${tf} chart. Price now ${num(last.close)}. ATR(14) ${num(a)}.`,
    `EMA20 ${num(ema(closes.slice(-80), 20))}, EMA50 ${num(ema(closes.slice(-200), 50))}, RSI(14) ${rsi(closes)}.`,
    `Last 20 bars: high ${num(Math.max(...recent.map((b) => b.high)))}, low ${num(Math.min(...recent.map((b) => b.low)))}, change ${(((last.close / recent[0].open) - 1) * 100).toFixed(2)}%.`,
    `Last 30 ${tf} bars (UTC month-day time, open, high, low, close):`,
    barRows(bars.slice(-30)),
  ];
  if (daily?.length >= 50) {
    const dc = daily.map((b) => b.close);
    lines.push(`Daily chart: EMA20 ${num(ema(dc.slice(-80), 20))}, EMA50 ${num(ema(dc.slice(-200), 50))}. Last 10 daily bars:`, barRows(daily.slice(-10)));
  }
  return { last: last.close, atr: a, text: lines.join('\n') };
}

// The quant analyst's block: TradingAgents' risk figures over the last year of daily bars.
export function quantFacts(symbol, daily, bench = null, benchDaily = null) {
  try {
    const q = createQuant((s) => (s === symbol ? daily : s === bench ? benchDaily : null));
    const { risk, relative } = q.returnsRisk({ symbol, benchmark: benchDaily ? bench : null });
    const rel = relative && !relative.error ? { benchmark: relative.benchmark, beta: relative.beta, beta_se: relative.beta_se, correlation: relative.correlation, alpha_pct: relative.alpha_pct, excess: relative.excess } : undefined;
    return `Measured on daily closes from ${risk.from} to ${risk.to} (percent; volatility annualized; VaR and shortfall are one-day 95% losses):\n${JSON.stringify({ ...risk, label: undefined, notes: risk.notes.length ? risk.notes : undefined, relative: rel })}`;
  } catch (err) {
    return `Not available: ${String(err?.message ?? err).slice(0, 160)}`;
  }
}

const newsLines = (rows, none) => (rows.length
  ? rows.map((r) => `${stamp(r.time)} [${r.impact ?? 'low'}] ${r.currency ? `${r.currency} ` : ''}${r.title}${r.estimate ? ` (forecast ${r.estimate}, previous ${r.previous ?? '?'})` : ''}`).join('\n')
  : none);

// sources: { bars(symbol, tf, count), news(opts), trades(opts), context(), leaks(trades) },
// each the bridge's own (server/index.js); tests pass stand-ins.
export function createFacts({ bars, news, trades, context, leaks }, now = () => Date.now()) {
  return async function facts(symbol, tf) {
    const bench = benchmarkOf(symbol);
    const [main, daily, year, benchYear] = await Promise.all([
      bars(symbol, tf, 220), tf === '1D' ? null : bars(symbol, '1D', 220).catch(() => null),
      bars(symbol, '1D', 400).catch(() => null), bench ? bars(bench, '1D', 400).catch(() => null) : null,
    ]);
    const nowSec = now() / 1000;
    const price = priceFacts(symbol, tf, main, daily, nowSec);
    const ccys = symbol.split('/').filter((c) => /^[A-Z]{3}$/.test(c));
    const touches = (r) => !ccys.length || ccys.includes(r.currency) || (r.currencies ?? []).some((c) => ccys.includes(c));
    const [saved, book, ctx] = await Promise.all([
      news({ limit: 1000 }).catch(() => []),
      trades({ limit: 5000 }).catch(() => []),
      context().catch(() => ({})),
    ]);
    const mine = saved.filter(touches);
    const events = mine.filter((r) => r.kind === 'event' && r.impact !== 'low' && r.time >= nowSec - 6 * 3600 && r.time <= nowSec + 48 * 3600).sort((a, b) => a.time - b.time);
    const fresh = mine.filter((r) => r.kind !== 'event' && r.time >= nowSec - 24 * 3600 && r.time <= nowSec);
    const own = book.filter((t) => t.source === SOURCE && t.status === 'closed');
    const open = book.filter((t) => t.status === 'open');
    // One source being down (BIS answers 503 at times) must not hide the other.
    const pick = (o) => (o ? Object.fromEntries(Object.entries(o).filter(([c]) => ccys.includes(c)).map(([c, v]) => [c, { ...v, weeks: undefined }])) : 'unavailable right now');
    return {
      price,
      quant: quantFacts(symbol, year, bench, benchYear),
      macro: `Large speculators' net positioning (CFTC COT) and real rates (policy rate minus inflation, BIS) for ${ccys.join(' and ') || symbol}; an empty object means the source does not cover it:\n${JSON.stringify({ positioning: pick(ctx.positioning), rates: pick(ctx.rates) })}`,
      calendar: `Scheduled releases, 6 hours back to 48 hours ahead (UTC now ${stamp(nowSec)}):\n${newsLines(events, 'None saved for this instrument.')}`,
      headlines: `Headlines of the last 24 hours:\n${newsLines(fresh.filter((r) => r.feed !== 'social').slice(0, 15), 'None saved for this instrument.')}`,
      social: `X and Reddit posts of the last 24 hours:\n${newsLines(fresh.filter((r) => r.feed === 'social').slice(0, 20), 'None collected for this instrument.')}`,
      record: [
        own.length ? `The team's own closed trades: ${own.length}, won ${own.filter((t) => t.pnl > 0).length}, net P&L ${own.reduce((s, t) => s + (Number(t.pnl) || 0), 0).toFixed(2)}.` : 'The team has no closed trades yet.',
        `Loss patterns in the whole journal: ${leaks(book.filter((t) => t.status === 'closed'))}`,
        open.length ? `Open positions: ${open.map((t) => `${t.side} ${t.symbol} from ${num(t.entry)} (stop ${num(t.sl)})`).join('; ')}.` : 'No open positions.',
      ].join('\n'),
    };
  };
}

// ── Radar: where the team's questions are best spent ─────────────────────────
// The technical pillar of the opportunity radar in Chris0x88/hyperliquid-agent
// (MIT; modules/radar_engine.py and radar_technicals.py): a 4H trend from the
// EMA 5/13 gap, the hourly swing structure, RSI and 4-hour momentum, scored for
// both sides, with its hard disqualifiers. Its percent thresholds are for
// crypto, so the gaps here are in ATR. Its volume, open-interest and funding
// pillars have no data on this desk and are left out. A screen, not a signal:
// it only picks which instrument the team is asked about (scripts/radar-check.mjs
// measures what the score has been worth on the saved history).
// The threshold sets how often the team is asked, not how good the ask is: on
// the saved 1H history the bands do not rise with the score (60+: +0.25 ATR over
// 24 hours, t 2.4; 55-59: -0.07; 50-54: +0.12; 40-49: +0.15), and on the four
// FX and silver instruments the team trades even 60+ is +0.06 ATR (t 0.3).
// 60 asked on 26% of hours (about 31 asks a week over four instruments), 55 on
// 49% (about 59), 50 on 77% (about 92). Lowered from 60 on 2026-12-24 at the
// user's request, to reach a first sample of team trades sooner.
export const RADAR_MIN = 55;
const emaSeries = (closes, n) => closes.reduce((out, c, i) => { out.push(i ? c * (2 / (n + 1)) + out[i - 1] * (1 - 2 / (n + 1)) : c); return out; }, []);
function fold(bars, sec) {
  const out = [];
  for (const b of bars) {
    const t = Math.floor(b.time / sec) * sec;
    const last = out.at(-1);
    if (last?.time === t) { last.high = Math.max(last.high, b.high); last.low = Math.min(last.low, b.low); last.close = b.close; }
    else out.push({ time: t, open: b.open, high: b.high, low: b.low, close: b.close });
  }
  return out;
}
// 'UP' on a higher swing high and higher swing low, 'DOWN' on lower ones.
function swingTrend(bars) {
  const highs = [];
  const lows = [];
  for (let i = 1; i < bars.length - 1; i++) {
    if (bars[i].high >= bars[i - 1].high && bars[i].high >= bars[i + 1].high) highs.push(bars[i].high);
    if (bars[i].low <= bars[i - 1].low && bars[i].low <= bars[i + 1].low) lows.push(bars[i].low);
  }
  if (highs.length < 2 || lows.length < 2) return 'NEUTRAL';
  if (highs.at(-1) > highs.at(-2) && lows.at(-1) > lows.at(-2)) return 'UP';
  if (highs.at(-1) < highs.at(-2) && lows.at(-1) < lows.at(-2)) return 'DOWN';
  return 'NEUTRAL';
}

// h1: hourly bars, newest last (240 or more). → { side, score 0-100, out, trend4h, hourly, rsi }
// `out` is why the better side is disqualified, or null.
export function radarScore(h1) {
  const h4 = fold(h1, 14400);
  const a4 = atr(h4);
  const a1 = atr(h1);
  if (h4.length < 30 || !(a4 > 0) || !(a1 > 0)) return { side: null, score: 0, out: 'not enough bars' };
  const c4 = h4.map((b) => b.close);
  const fast = emaSeries(c4, 5);
  const slow = emaSeries(c4, 13);
  const gap = (fast.at(-1) - slow.at(-1)) / a4;
  let aligned = 0;
  for (let i = fast.length - 1; i >= fast.length - 10 && Math.sign(fast[i] - slow[i]) === Math.sign(gap); i--) aligned += 1;
  const strength = Math.min(100, Math.round(Math.abs(gap) * 20 + aligned * 5));
  const up4 = gap > 0.2 ? 1 : gap < -0.2 ? -1 : 0;
  const hourly = swingTrend(h1.slice(-30));
  const r = rsi(h1.map((b) => b.close));
  const chg = (h1.at(-1).close - h1.at(-5).close) / a1;
  const one = (dir) => {
    const long = dir > 0;
    if (hourly === (long ? 'DOWN' : 'UP')) return { score: 0, out: 'the hourly structure is against it' };
    if (long ? r > 80 : r < 20) return { score: 0, out: `RSI ${r} is extreme` };
    if (up4 === -dir && strength > 50) return { score: 0, out: 'a strong 4H trend is against it' };
    let s = up4 === dir ? Math.min(20, 10 + Math.floor(strength / 10)) : up4 === -dir ? -5 : 0;
    s += hourly === 'NEUTRAL' ? 5 : 20;
    const depth = long ? r : 100 - r; // a pullback inside the trend scores, a stretched move does not
    s += depth < 35 ? 20 : depth < 50 ? 15 : depth < 65 ? 5 : 0;
    if (chg * dir > 0) s += Math.min(10, Math.round(Math.abs(chg) * 3));
    return { score: Math.max(0, Math.round((s * 100) / 70)), out: null };
  };
  const [long, short] = [one(1), one(-1)];
  // The side that is not disqualified; between two that are not, the higher score.
  const pickLong = long.out ? !!short.out : (!!short.out || long.score >= short.score);
  const best = pickLong ? { side: 'LONG', ...long } : { side: 'SHORT', ...short };
  return { ...best, trend4h: up4 > 0 ? 'up' : up4 < 0 ? 'down' : 'flat', strength, hourly, rsi: r };
}

// Every instrument scored, best first. bars(symbol, tf, count) as in createFacts.
export function createRadar({ bars }) {
  return async (symbols) => (await Promise.all(symbols.map(async (symbol) => {
    try {
      const h1 = await bars(symbol, '1H', 400);
      return { symbol, price: h1.at(-1)?.close, ...radarScore(h1) };
    } catch (err) { return { symbol, side: null, score: 0, out: String(err?.message ?? err).slice(0, 120) }; }
  }))).sort((a, b) => b.score - a.score);
}

// ── One decision ─────────────────────────────────────────────────────────────
// Runs `jobs` (functions) `width` at a time, results in order.
async function inTurn(jobs, width) {
  const out = new Array(jobs.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(width, jobs.length) }, async () => {
    while (next < jobs.length) { const i = next++; out[i] = await jobs[i](); }
  }));
  return out;
}

// ask({ model, system, content }) → text (claudeCode.askClaudeCode).
// memory: { recall(), record(decision) } or null.
// analysts: which of ANALYSTS are asked (a replay of past dates has no news archive to give the others).
export function createTeam({ ask, facts, memory = null, models = MODELS, now = () => Date.now(), analysts = ANALYSTS }) {
  // An analyst that fails is reported as missing; the desk still decides.
  const report = async (role, model, system, content) => {
    try { return { id: role.id, name: role.name, text: (await ask({ model, system, content })).trim() }; }
    catch (err) { return { id: role.id, name: role.name, text: `Unavailable: ${String(err?.message ?? err).slice(0, 200)}`, failed: true }; }
  };
  const said = (list) => list.map((r) => `## ${r.name}\n${r.text}`).join('\n\n');

  // depth: 'lean' (analysts, bull and bear apart, trader, risk manager) or 'full' (TradingAgents' pipeline).
  // past: settled past decisions with their outcomes and lessons, as text.
  return async function decide({ symbol, tf, depth = 'lean', past = '' }, onStep = () => {}) {
    const started = now();
    onStep('Gathering facts');
    const f = await facts(symbol, tf);
    const lessons = memory ? await memory.recall().catch(() => '') : '';

    onStep('Analysts');
    const head = `Instrument: ${symbol} on the ${tf} chart. Price now ${num(f.price.last)}, ATR(14) ${num(f.price.atr)}.`;
    const block = (k) => `[${FACT_IDS[k]}] ${k === 'price' ? f.price.text : f[k]}`;
    const reports = await inTurn(analysts.map((a) => () => report(a, models.analyst, a.system, [head, ...a.needs.map(block)].join('\n\n'))), AT_ONCE);
    if (reports.every((r) => r.failed)) throw new Error(reports[0].text.replace(/^Unavailable: /, ''));

    const full = depth === 'full';
    const learned = `## The desk's record\n${f.record}\n\n## Approved lessons\n${lessons || 'None yet.'}\n\n## Past decisions, what followed and the lesson drawn\n${past || 'None settled yet.'}`;
    let cases; let research = null; let rating = null; let final = null;
    if (full) {
      onStep('Bull and bear debate');
      const bull = await report(SIDES[0], models.decider, debateSystem(SIDES[0]), `${head}\n\n${said(reports)}`);
      const bear = await report(SIDES[1], models.decider, debateSystem(SIDES[1]), `${head}\n\n${said(reports)}\n\n## The bull researcher's argument\n${bull.text}`);
      onStep('Research manager');
      research = jsonIn(await ask({ model: models.decider, system: MANAGER, content: `${head}\n\n${said([bull, bear])}` }).catch(() => ''));
      cases = [bull, bear, { id: 'research', name: 'Research manager', text: research ? `${ratingOf(research.rating) ?? 'No readable rating'}. ${research.rationale ?? ''} Actions: ${research.actions ?? ''}` : 'No readable plan.', failed: !research }];
    } else {
      onStep('Bull and bear');
      cases = await inTurn(SIDES.map((s) => () => report(s, models.decider, sideSystem(s), `${head}\n\n${said(reports)}`)), AT_ONCE);
    }

    onStep('Trader');
    const brief = `${head}\n\n${said(reports)}\n\n${said(cases)}\n\n${learned}`;
    const plan = jsonIn(await ask({ model: models.decider, system: full ? TRADER_FULL : TRADER, content: brief }));

    let review = null;
    const trades = plan?.action === 'BUY' || plan?.action === 'SELL';
    if (full && trades) {
      onStep('Risk analysts');
      const planText = `## The trader's plan\n${JSON.stringify(plan)}\n\n## Calendar\n[${FACT_IDS.calendar}] ${f.calendar}`;
      const voices = [];
      for (const r of RISK_TEAM) voices.push(await report(r, models.analyst, riskSystem(r), `${head}\n\n${planText}\n\n${said(reports)}${voices.length ? `\n\n${said(voices)}` : ''}`));
      cases.push(...voices);
      onStep('Portfolio manager');
      final = jsonIn(await ask({ model: models.decider, system: MANAGER_PM, content: `${head}\n\n## The research manager's plan\n${JSON.stringify(research)}\n\n${planText}\n\n${said(voices)}\n\n${learned}` }).catch(() => ''));
      rating = ratingOf(final?.rating);
      review = { approve: !!rating && DIRECTION[rating] === (plan.action === 'BUY' ? 1 : -1), reason: rating ? `the portfolio manager rated it ${rating}. ${String(final.summary ?? '').slice(0, 240)}` : 'the portfolio manager gave no readable rating' };
      cases.push({ id: 'pm', name: 'Portfolio manager', text: rating ? `${rating}${final.horizon ? ` (${String(final.horizon).slice(0, 60)})` : ''}. ${final.summary ?? ''} Thesis: ${final.thesis ?? ''}` : 'No readable rating.', failed: !rating });
    } else if (full) {
      rating = plan ? 'Hold' : null; // the trader found no trade: no risk debate is held
    } else if (trades) {
      onStep('Risk manager');
      review = jsonIn(await ask({
        model: models.decider, system: RISK,
        content: `${head}\n\n## The plan\n${JSON.stringify(plan)}\n\n## Calendar\n${f.calendar}\n\n## The desk's record\n${f.record}\n\n${said(cases)}`,
      }).catch((err) => JSON.stringify({ approve: false, reason: `the risk manager could not be reached (${String(err?.message ?? err).slice(0, 120)})` })));
    }

    const gated = gate(plan, review, { price: f.price.last, atr: f.price.atr });
    const decision = {
      id: `TD-${started.toString(36).toUpperCase()}`,
      at: started, ms: now() - started, symbol, tf, depth: full ? 'full' : 'lean',
      price: f.price.last, atr: f.price.atr,
      ...gated,
      // The full desk's rating is the portfolio manager's view, whatever the gate then did with the plan.
      rating: full ? rating : decisionRating(gated),
      ...(full ? { horizon: final?.horizon ? String(final.horizon).slice(0, 60) : null, thesis: final?.thesis ? String(final.thesis).slice(0, 800) : null, research } : {}),
      confidence: Math.min(100, Math.max(0, Math.round(Number(plan?.confidence)) || 0)),
      rationale: String(plan?.rationale ?? '').slice(0, 600),
      plan, review, reports, cases,
    };
    if (memory) await memory.record(decision).catch(() => { /* status() carries the reason */ });
    return decision;
  };
}

// ── Memory: a Context Nest vault ─────────────────────────────────────────────
// FXORBIT_NEST is the vault folder; off when it is not set. The CLI is run with
// this Node, not through a shell, so no word of a model's answer is ever parsed
// as a command: FXORBIT_NEST_CLI is its dist/index.js (default: npm's global
// folder on Windows).
export function nestConfig(env = process.env, envFile = null) {
  const v = envValues(['FXORBIT_NEST', 'FXORBIT_NEST_CLI'], env, envFile);
  if (!v.FXORBIT_NEST) return null;
  return { vault: v.FXORBIT_NEST, cli: v.FXORBIT_NEST_CLI || path.join(env.APPDATA ?? '', 'npm/node_modules/@promptowl/contextnest-cli/dist/index.js') };
}

export function decisionNote(d) {
  const levels = d.action === 'WAIT' ? `Why: ${d.why}` : `Stop ${num(d.sl)}, target ${num(d.tp)}, reward ${d.rr}x the risk.`;
  return [
    `# ${d.symbol} ${d.tf}: ${d.action}${d.rating ? ` (rating ${d.rating})` : ''}`,
    `Decided ${new Date(d.at).toISOString()} at price ${num(d.price)} (ATR ${num(d.atr)}). ${levels} Confidence ${d.confidence}.`,
    d.rationale && `Trader: ${d.rationale}`,
    d.review && `Risk manager: ${d.review.approve === true ? 'approved' : 'vetoed'}. ${d.review.reason ?? ''}`,
    ...[...d.reports, ...d.cases].map((r) => `## ${r.name}\n${r.text}`),
  ].filter(Boolean).join('\n\n');
}

export function createNest(cfg, { run = spawn } = {}) {
  let error = null;
  let saved = 0;
  const ctx = (args, input = '') => new Promise((resolve, reject) => {
    const child = run(process.execPath, [cfg.cli, ...args], { cwd: cfg.vault, windowsHide: true, timeout: 30_000 });
    let out = '';
    let err = '';
    child.stdout.setEncoding('utf8').on('data', (d) => { out += d; });
    child.stderr.setEncoding('utf8').on('data', (d) => { err += d; });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error((err || out).trim().slice(0, 300) || `ctx exited with ${code}`))));
    child.stdin.on('error', () => { /* it exited first: 'close' reports why */ });
    child.stdin.end(input);
  });
  const tracked = (p) => p.then((v) => { error = null; return v; }, (e) => { error = String(e?.message ?? e).slice(0, 300); throw e; });
  // Home.md, the titled map Obsidian opens on. A convenience: a failed rewrite must not fail the record.
  const remap = () => ctx(['list', '--json']).then((out) => writeNestMap(cfg.vault, JSON.parse(out.slice(out.indexOf('['))))).catch(() => {});
  return {
    status: () => ({ enabled: true, vault: cfg.vault, saved, error }),
    // Published notes only (the query's default): a lesson an agent wrote waits
    // in review until a person approves it.
    recall: () => tracked(ctx(['query', '#lesson', '--json'])).then((out) => (jsonIn(out)?.documents ?? [])
      .map((doc) => `- ${doc.title}: ${String(doc.body ?? '').replace(/\s+/g, ' ').trim()}`).join('\n').slice(0, 3000)),
    record: (d) => tracked(ctx([
      'add', `nodes/decisions/${new Date(d.at).toISOString().slice(0, 10)}/${d.id.toLowerCase()}`,
      '--title', `${d.symbol} ${d.tf} ${d.action} ${new Date(d.at).toISOString().slice(0, 16).replace('T', ' ')}`,
      '--tags', `decision,${d.symbol.replace(/\W/g, '').toLowerCase()},${d.action.toLowerCase()}`,
      '--body-file', '-', '--publish', '-y', '--agent', 'fxorbit-team',
    ], decisionNote(d))).then(() => { saved += 1; remap(); }),
  };
}

// ── The desk: what was decided, what is running, and the schedule ────────────
const cleanAuto = (a = {}) => ({
  on: a.on === true,
  // The page that holds the engine opens a paper trade from an approved plan.
  trade: a.trade === true,
  // Each interval, ask about the radar's best instrument only (RADAR_MIN or more), not about each one.
  radar: a.radar === true,
  symbols: (Array.isArray(a.symbols) ? a.symbols : []).map((s) => String(s).toUpperCase()).filter((s) => SYMBOL_RE.test(s)).slice(0, 5),
  tf: TEAM_TFS.includes(a.tf) ? a.tf : '1H',
  // 'full' asks TradingAgents' whole pipeline (about 14 questions a decision that trades, 9 otherwise); 'lean' asks 9 or 8.
  depth: DEPTHS.includes(a.depth) ? a.depth : 'lean',
  everyMin: Math.min(1440, Math.max(15, Math.round(Number(a.everyMin)) || 60)),
});

// file: this machine's own record (outside the repo): the schedule and the
// latest decisions. ponytail: one JSON file rewritten per change, capped at
// KEEP decisions; the vault holds the full history. A table if it outgrows that.
// quote: async (symbol, tf) => { last, atr } from the bridge's own bars, for plans from outside.
// daily: async (symbol) => saved daily bars, oldest first (to settle decisions); ask: a model, for the lesson of a settled one.
export function createDesk({ team, file, radar = null, memory = null, quote = null, trades = null, daily = null, ask = null, now = () => Date.now(), log = () => {} }) {
  let saved = {};
  try { saved = JSON.parse(readFileSync(file, 'utf8')); } catch { /* first run */ }
  let auto = cleanAuto(saved.auto);
  let decisions = Array.isArray(saved.decisions) ? saved.decisions : [];
  let scan = saved.scan ?? null; // the radar's last pass: { at, rows }
  // When the schedule itself last scanned: a scan someone asked for must not put its turn off.
  let scannedAt = Number(saved.scannedAt) || 0;
  let running = null;
  let lastError = null;
  let timer = null;
  const tried = {}; // symbol → when the schedule last started it, so a failure is not retried every minute
  const write = () => {
    try { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify({ auto, decisions, scan, scannedAt })); }
    catch (err) { log(`[team] could not save ${file}: ${err.message}`); }
  };

  // TradingAgents' memory: each decision is settled once five sessions have traded after it (its return, its
  // benchmark's and the difference), a directional one gets a short lesson, and later runs read both.
  // The original reflects on Hold decisions too; here they are settled and scored but cost no question.
  let settledAt = 0;
  async function settleDue() {
    if (!daily) return 0;
    const due = decisions.filter((d) => d.outcome?.state !== 'settled' && now() - d.at > OBSERVATION_SESSIONS * 86_400_000 && now() - d.at < 45 * 86_400_000);
    const got = new Map();
    const barsFor = async (s) => { if (!got.has(s)) got.set(s, await daily(s).catch(() => null)); return got.get(s); };
    let n = 0;
    for (const d of due) {
      const bench = benchmarkOf(d.symbol);
      const o = settle(d.at / 1000, await barsFor(d.symbol), bench ? await barsFor(bench) : null, OBSERVATION_SESSIONS, now() / 1000);
      if (o.state !== 'settled') continue;
      d.outcome = { ...o, benchmarkSymbol: bench };
      n += 1;
      const rating = decisionRating(d);
      if (ask && DIRECTION[rating]) {
        const pct = (v) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(2)}%`;
        d.outcome.lesson = await ask({
          model: MODELS.analyst, system: reflectSystem(o.sessions),
          content: `Raw return over ${o.sessions} trading days: ${pct(o.raw)}\nAlpha vs ${bench ?? 'cash (no benchmark for this instrument)'}: ${pct(o.alpha)}\n\nFinal decision: ${rating} on ${d.symbol} (${d.tf} chart)${d.horizon ? `, horizon ${d.horizon}` : ''}.\n${d.thesis ?? d.rationale ?? ''}`,
        }).then((t) => String(t).trim().slice(0, 700)).catch(() => null);
      }
    }
    if (n) { write(); log(`[team] settled ${n} decision${n === 1 ? '' : 's'}`); }
    return n;
  }
  // What later runs are told (the original's past context): the last five settled decisions on this instrument and three on others.
  function pastContext(symbol) {
    const line = (d) => `[${new Date(d.at).toISOString().slice(0, 10)} ${d.symbol} ${d.tf} ${decisionRating(d)}; ${d.outcome.sessions} sessions on: ${(d.outcome.raw * 100).toFixed(2)}%, alpha ${(d.outcome.alpha * 100).toFixed(2)}%] ${d.outcome.lesson ?? ''}`;
    const done = decisions.filter((d) => d.outcome?.state === 'settled' && !d.replay);
    return [...done.filter((d) => d.symbol === symbol).slice(0, 5), ...done.filter((d) => d.symbol !== symbol).slice(0, 3)].map(line).join('\n');
  }
  const board = () => {
    const rows = decisions.map((d) => ({ rating: decisionRating(d), outcome: d.outcome, by: d.by }));
    return { sessions: OBSERVATION_SESSIONS, team: scoreboard(rows.filter((r) => !r.by)), outside: scoreboard(rows.filter((r) => r.by)) };
  };

  async function start(symbol, tf, depth = auto.depth) {
    const sym = String(symbol ?? '').toUpperCase();
    if (running) throw new Error(`The team is still working on ${running.symbol}.`);
    running = { symbol: sym, tf, step: 'Starting', since: now() };
    try {
      if (!SYMBOL_RE.test(sym) || !TEAM_TFS.includes(tf)) throw new Error('Unknown instrument or timeframe.');
      const d = await team({ symbol: sym, tf, depth: DEPTHS.includes(depth) ? depth : auto.depth, past: pastContext(sym) }, (step) => { if (running) running.step = step; });
      decisions = [d, ...decisions].slice(0, KEEP);
      lastError = null;
      write();
      log(`[team] ${sym} ${tf}: ${d.action}${d.why ? ` (${d.why})` : ''}`);
      return d;
    } catch (err) {
      lastError = { at: now(), symbol: sym, tf, error: String(err?.message ?? err).slice(0, 300) };
      log(`[team] ${sym} ${tf} failed: ${lastError.error}`);
      throw err;
    } finally {
      running = null;
    }
  }

  // The radar over the named instruments (the schedule's own when none are named).
  async function look(symbols) {
    if (!radar) throw new Error('The radar is not set up.');
    const list = (symbols?.length ? symbols : auto.symbols).map((s) => String(s).toUpperCase()).filter((s) => SYMBOL_RE.test(s)).slice(0, 20);
    if (!list.length) throw new Error('No instrument to scan: add one to the schedule or name it.');
    scan = { at: now(), rows: await radar(list) };
    write();
    return scan;
  }

  // One due instrument per pass; the next waits for this one to finish.
  function tick() {
    if (now() - settledAt > 3_600_000) { settledAt = now(); settleDue().catch(() => { /* the next hour tries again */ }); }
    if (!auto.on || running) return;
    if (auto.radar && radar) {
      if (!auto.symbols.length || now() - scannedAt < auto.everyMin * 60_000) return;
      scannedAt = now();
      look().then(({ rows }) => {
        const best = rows.find((r) => !r.out && r.score >= RADAR_MIN);
        log(`[team] radar: ${best ? `${best.symbol} ${best.side} ${best.score}` : `nothing at ${RADAR_MIN} or more`}`);
        if (best && !running) return start(best.symbol, auto.tf);
        return null;
      }).catch(() => { /* a failed scan waits for the next interval */ });
      return;
    }
    const last = (s) => Math.max(tried[s] ?? 0, decisions.find((d) => d.symbol === s)?.at ?? 0);
    const due = auto.symbols.find((s) => now() - last(s) >= auto.everyMin * 60_000);
    if (!due) return;
    tried[due] = now();
    start(due, auto.tf).catch(() => { /* kept in lastError */ });
  }

  // A plan from outside the team (Claude Code, through the MCP server). No model
  // is asked: gate() judges it against the bridge's own price and ATR, and the
  // page that holds the engine takes it like any other plan, so the engine's
  // position size, daily loss stop and news pause apply. The limits live here
  // and in the engine, not in the prompt of whoever sends the plan.
  async function submit(p, by = OUTSIDE_SOURCE) {
    const sym = String(p?.symbol ?? '').toUpperCase();
    const tf = TEAM_TFS.includes(p?.tf) ? p.tf : '1H';
    const why = String(p?.rationale ?? '').trim();
    if (!quote) throw new Error('Outside plans are not set up on this bridge.');
    if (!SYMBOL_RE.test(sym)) throw new Error('Unknown instrument.');
    if (why.length < 20) throw new Error('A plan needs its reasons in words (rationale, 20 characters or more).');
    // The trading window leaves an instrument to its armed book (src/data/team.js heldBy):
    // say so here, before the plan is accepted and counted, not twenty seconds later.
    const book = (armed ?? []).find((b) => b.pair === sym);
    if (book) throw new Error(`${sym} is left to the armed strategy book "${book.title}": the trading window refuses plans there. desk_status lists the reserved instruments.`);
    const day = (t) => new Date(t).toISOString().slice(0, 10);
    const today = decisions.filter((d) => d.by && d.action !== 'WAIT' && day(d.at) === day(now()));
    if (today.length >= OUTSIDE_PER_DAY) throw new Error(`${OUTSIDE_PER_DAY} outside plans were accepted today (UTC): the limit.`);
    // The desk's own record in the journal: a few positions at once, one an instrument,
    // and no new plan after a day's losses. Four straight losses on 2026-12-25 came from
    // plans stacked on one move and a fourth sent past a limit only a skill file stated.
    if (trades) {
      const mine = ((await trades({ limit: 200 })) ?? []).filter((t) => t.source === by);
      const open = mine.filter((t) => t.status === 'open');
      if (open.some((t) => t.symbol === sym)) throw new Error(`A ${by} position is open on ${sym}: one an instrument.`);
      if (open.length >= OUTSIDE_OPEN) throw new Error(`${open.length} ${by} positions are open (${open.map((t) => t.symbol).join(', ')}): the limit.`);
      const lost = mine.filter((t) => t.status === 'closed' && Number(t.pnl) < 0 && day(t.closedAt) === day(now())).length;
      if (lost >= OUTSIDE_LOSSES_PER_DAY) throw new Error(`${lost} ${by} trades lost today (UTC): no new plan until 00:00 UTC.`);
    }
    const q = await quote(sym, tf);
    const at = now();
    const plan = { action: p.action, sl: Number(p.sl), tp: Number(p.tp) };
    const d = {
      id: `CC-${at.toString(36).toUpperCase()}`, at, ms: 0, symbol: sym, tf, by,
      price: q.last, atr: q.atr,
      ...gate(plan, { approve: true }, { price: q.last, atr: q.atr }),
      confidence: Math.min(100, Math.max(0, Math.round(Number(p.confidence)) || 0)),
      rationale: why.slice(0, 600),
      // A day trade's flat-by: minutes the engine holds it at most (a week at the outside).
      holdMin: Number(p.holdMinutes) >= 1 ? Math.min(10080, Math.round(Number(p.holdMinutes))) : null,
      plan, review: null, reports: [], cases: [],
    };
    decisions = [d, ...decisions].slice(0, KEEP);
    write();
    log(`[team] ${by}: ${sym} ${tf} ${d.action}${d.why ? ` (${d.why})` : ''}`);
    if (memory) memory.record(d).catch(() => { /* status() carries the reason */ });
    return d;
  }

  let armed = null;
  return {
    start,
    tick,
    look,
    submit,
    settleDue,
    state: () => ({
      roles: ROLES, tfs: TEAM_TFS, depths: DEPTHS, auto, running, lastError, scan, radarMin: RADAR_MIN, armed,
      scoreboard: board(),
      memory: memory?.status() ?? { enabled: false },
      decisions: decisions.slice(0, 50),
    }),
    setAuto(patch) { auto = cleanAuto({ ...auto, ...patch }); write(); return auto; },
    // The books the trading window has armed, as it reports them (src/data/team.js).
    // Kept in memory only: the window sends them again when the bridge restarts.
    setArmed(books) { armed = Array.isArray(books) ? books.slice(0, 200) : null; return armed; },
    // The page that will open the trade claims the decision first (so two
    // windows never both trade it), then reports the trade or why it was refused.
    // Returns why not, or null.
    take(id, { tradeId = null, refused = null } = {}) {
      const d = decisions.find((x) => x.id === id);
      if (!d || d.action === 'WAIT') return 'no such plan';
      if (tradeId || refused) {
        if (!d.taken || d.taken.tradeId || d.taken.refused) return 'not claimed, or already reported';
        d.taken = { ...d.taken, ...(tradeId ? { tradeId: String(tradeId).slice(0, 40) } : { refused: String(refused).slice(0, 300) }) };
      } else {
        if (d.taken) return 'already taken';
        d.taken = { at: now() };
      }
      write();
      return null;
    },
    run() { timer ??= setInterval(tick, 60_000); timer.unref?.(); },
    stop() { clearInterval(timer); timer = null; },
  };
}
