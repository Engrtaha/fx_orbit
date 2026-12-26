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
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { envValues } from './env.js';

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

const BRIEF = 'Use only the facts you are given: if they do not cover something, say so instead of filling it in. Plain text, no headings, no disclaimers, at most 120 words.';
const LEAN = 'End with one line on the instrument itself (LONG means buy it): "LEAN: LONG", "LEAN: SHORT" or "LEAN: NEUTRAL".';

export const ANALYSTS = [
  { id: 'technical', name: 'Technical analyst', needs: ['price'],
    system: `You are the technical analyst on a trading desk. Read trend, momentum, volatility and the nearest levels from the bars. ${BRIEF} ${LEAN}` },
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
const sideSystem = (s) => `You are the ${s.name.toLowerCase()} on a trading desk. From the four analyst reports, build the strongest honest case for ${s.side} now, then name the one fact that would prove you wrong. ${BRIEF}`;

const TRADER = `You are the trader on a trading desk. Weigh the analyst reports and the bull and bear cases, then decide: BUY, SELL or WAIT. The entry is the market price you are given. Place the stop where the idea is wrong, between ${STOP_ATR[0]} and ${STOP_ATR[1]} ATR from the price, and the target at least as far away as the stop. WAIT when the cases cancel out or the edge is unclear: most hours have no trade. Follow the desk's approved lessons. Do not size the position; that is not yours to set.
Answer with JSON only: {"action":"BUY"|"SELL"|"WAIT","sl":number,"tp":number,"confidence":0-100,"rationale":"at most 60 words"}`;

const RISK = `You are the risk manager on a trading desk. Approve or veto the trader's plan. Veto when a high-impact release for either side of the instrument is due within the next hour, when the plan repeats a loss pattern in the desk's record, when an open position already makes the same bet, or when the stop sits inside ordinary noise. You cannot change the plan.
Answer with JSON only: {"approve":true|false,"reason":"at most 40 words"}`;

export const ROLES = [...ANALYSTS, ...SIDES, { id: 'trader', name: 'Trader' }, { id: 'risk', name: 'Risk manager' }]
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

const newsLines = (rows, none) => (rows.length
  ? rows.map((r) => `${stamp(r.time)} [${r.impact ?? 'low'}] ${r.currency ? `${r.currency} ` : ''}${r.title}${r.estimate ? ` (forecast ${r.estimate}, previous ${r.previous ?? '?'})` : ''}`).join('\n')
  : none);

// sources: { bars(symbol, tf, count), news(opts), trades(opts), context(), leaks(trades) },
// each the bridge's own (server/index.js); tests pass stand-ins.
export function createFacts({ bars, news, trades, context, leaks }, now = () => Date.now()) {
  return async function facts(symbol, tf) {
    const [main, daily] = await Promise.all([bars(symbol, tf, 220), tf === '1D' ? null : bars(symbol, '1D', 220).catch(() => null)]);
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
export function createTeam({ ask, facts, memory = null, models = MODELS, now = () => Date.now() }) {
  // An analyst that fails is reported as missing; the desk still decides.
  const report = async (role, model, system, content) => {
    try { return { id: role.id, name: role.name, text: (await ask({ model, system, content })).trim() }; }
    catch (err) { return { id: role.id, name: role.name, text: `Unavailable: ${String(err?.message ?? err).slice(0, 200)}`, failed: true }; }
  };
  const said = (list) => list.map((r) => `## ${r.name}\n${r.text}`).join('\n\n');

  return async function decide({ symbol, tf }, onStep = () => {}) {
    const started = now();
    onStep('Gathering facts');
    const f = await facts(symbol, tf);
    const lessons = memory ? await memory.recall().catch(() => '') : '';

    onStep('Analysts');
    const head = `Instrument: ${symbol} on the ${tf} chart. Price now ${num(f.price.last)}, ATR(14) ${num(f.price.atr)}.`;
    const reports = await inTurn(ANALYSTS.map((a) => () => report(a, models.analyst, a.system, [head, ...a.needs.map((k) => (k === 'price' ? f.price.text : f[k]))].join('\n\n'))), AT_ONCE);
    if (reports.every((r) => r.failed)) throw new Error(reports[0].text.replace(/^Unavailable: /, ''));

    onStep('Bull and bear');
    const cases = await inTurn(SIDES.map((s) => () => report(s, models.decider, sideSystem(s), `${head}\n\n${said(reports)}`)), AT_ONCE);

    onStep('Trader');
    const brief = `${head}\n\n${said(reports)}\n\n${said(cases)}\n\n## The desk's record\n${f.record}\n\n## Approved lessons\n${lessons || 'None yet.'}`;
    const plan = jsonIn(await ask({ model: models.decider, system: TRADER, content: brief }));

    let review = null;
    if (plan?.action === 'BUY' || plan?.action === 'SELL') {
      onStep('Risk manager');
      review = jsonIn(await ask({
        model: models.decider, system: RISK,
        content: `${head}\n\n## The plan\n${JSON.stringify(plan)}\n\n## Calendar\n${f.calendar}\n\n## The desk's record\n${f.record}\n\n${said(cases)}`,
      }).catch((err) => JSON.stringify({ approve: false, reason: `the risk manager could not be reached (${String(err?.message ?? err).slice(0, 120)})` })));
    }

    const decision = {
      id: `TD-${started.toString(36).toUpperCase()}`,
      at: started, ms: now() - started, symbol, tf,
      price: f.price.last, atr: f.price.atr,
      ...gate(plan, review, { price: f.price.last, atr: f.price.atr }),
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
    `# ${d.symbol} ${d.tf}: ${d.action}`,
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
    ], decisionNote(d))).then(() => { saved += 1; }),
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
  everyMin: Math.min(1440, Math.max(15, Math.round(Number(a.everyMin)) || 60)),
});

// file: this machine's own record (outside the repo): the schedule and the
// latest decisions. ponytail: one JSON file rewritten per change, capped at
// KEEP decisions; the vault holds the full history. A table if it outgrows that.
// quote: async (symbol, tf) => { last, atr } from the bridge's own bars, for plans from outside.
export function createDesk({ team, file, radar = null, memory = null, quote = null, trades = null, now = () => Date.now(), log = () => {} }) {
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

  async function start(symbol, tf) {
    const sym = String(symbol ?? '').toUpperCase();
    if (running) throw new Error(`The team is still working on ${running.symbol}.`);
    running = { symbol: sym, tf, step: 'Starting', since: now() };
    try {
      if (!SYMBOL_RE.test(sym) || !TEAM_TFS.includes(tf)) throw new Error('Unknown instrument or timeframe.');
      const d = await team({ symbol: sym, tf }, (step) => { if (running) running.step = step; });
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
    state: () => ({
      roles: ROLES, tfs: TEAM_TFS, auto, running, lastError, scan, radarMin: RADAR_MIN, armed,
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
