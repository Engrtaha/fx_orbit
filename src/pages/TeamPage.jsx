import { useEffect, useState } from 'react';
import { Bot, Check, Clock, Play, Users } from 'lucide-react';
import { loadSettings } from '../data/settings';
import { engine } from '../data/marketEngine';
import { FRESH_MS, askTeam, setTeamAuto, teamState } from '../data/team';
import { timeAgo } from '../utils/time';
import { useToast } from '../utils/useToast';

const pct = (v) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(2)}%`;
const price = (d, v) => Number(v).toFixed(engine.getState(d.symbol)?.decimals ?? 2);

// What became of a plan: the paper trade, why there is none, or that it is waiting.
function outcome(d, auto) {
  if (d.action === 'WAIT') return null;
  if (d.taken?.tradeId) return { cls: 'ok', text: `Paper trade ${d.taken.tradeId} opened` };
  if (d.taken?.refused) return { cls: 'bad', text: `No trade: ${d.taken.refused}` };
  if (d.taken) return { cls: '', text: 'Being opened…' };
  if (Date.now() - d.at > FRESH_MS) return { cls: '', text: 'No trade: the plan was not taken within 10 minutes' };
  return { cls: '', text: auto.trade ? 'Waiting for the trading window to take it' : 'Not traded: paper trading from plans is off' };
}

function Decision({ d, auto }) {
  const out = outcome(d, auto);
  return (
    <details className="panel team-decision">
      <summary>
        <span className={`side-badge ${d.action === 'BUY' ? 'buy' : d.action === 'SELL' ? 'sell' : ''}`}>{d.action}</span>
        <b>{d.symbol}</b>
        <span className="panel-sub">{d.tf} · {timeAgo(d.at)} · at {price(d, d.price)}{d.rating ? ` · rated ${d.rating}` : ''}{d.depth === 'full' ? ' · full desk' : ''}</span>
        {d.action !== 'WAIT' && (
          <span className="team-levels">stop {price(d, d.sl)} · target {price(d, d.tp)} · {d.rr}x · confidence {d.confidence}</span>
        )}
      </summary>
      <p className="section-desc">{d.action === 'WAIT' ? d.why : d.rationale}</p>
      {d.action === 'WAIT' && d.rationale && <p className="section-desc">Trader: {d.rationale}</p>}
      {d.action !== 'WAIT' && d.review?.reason && <p className="section-desc">Risk manager: {d.review.reason}</p>}
      {d.thesis && <p className="section-desc">Thesis{d.horizon ? ` (${d.horizon})` : ''}: {d.thesis}</p>}
      {out && <span className={`field-hint ${out.cls}`}>{out.text}</span>}
      {d.outcome?.state === 'settled' && (
        <p className="section-desc">
          {d.outcome.sessions} sessions on ({d.outcome.entry.date} to {d.outcome.exit.date}): {pct(d.outcome.raw)}
          {d.outcome.benchmarkSymbol ? `, ${d.outcome.benchmarkSymbol} ${pct(d.outcome.benchmark)}, alpha ${pct(d.outcome.alpha)}` : ''}.
          {d.outcome.lesson ? ` Lesson: ${d.outcome.lesson}` : ''}
        </p>
      )}
      <div className="team-reports">
        {[...d.reports, ...d.cases].map((r) => (
          <div key={r.id}>
            <b>{r.name}</b>
            <p>{r.text}</p>
          </div>
        ))}
      </div>
    </details>
  );
}

// TradingAgents' own measure of a desk: each decision settled a fixed number of sessions on, scored by rating.
function Scoreboard({ board }) {
  if (!board) return null;
  const part = (name, s) => (s.settled + s.pending > 0) && (
    <div key={name}>
      <b>{name}</b>
      <p>
        {s.settled} settled, {s.pending} waiting.
        {s.directional.n > 0 && ` Buy and sell calls: ${s.directional.n}, direction right ${Math.round(s.directional.hitRate * 100)}%, mean ${pct(s.directional.meanSigned)} their way${s.directional.t != null ? ` (t ${s.directional.t.toFixed(1)})` : ''}.`}
        {s.byRating.map((r) => ` ${r.rating}: ${r.n}${r.hitRate != null ? `, right ${Math.round(r.hitRate * 100)}%` : ''}, mean alpha ${pct(r.meanAlpha)}.`).join('')}
      </p>
    </div>
  );
  return (
    <section className="panel settings-section rise" style={{ animationDelay: '150ms' }}>
      <div className="panel-head"><span className="panel-title"><Check size={14} /> Scoreboard</span></div>
      <p className="section-desc">
        Every decision is checked {board.sessions} sessions after it: the instrument's move from the first close after the decision, against
        its benchmark where it has one (US500 for an index, Bitcoin for a coin). A Hold claims no direction. Fewer than about sixty calls prove nothing either way.
      </p>
      <div className="team-reports">{part('Agent team', board.team)}{part('Outside plans (Claude Code, Hermes)', board.outside)}</div>
    </section>
  );
}

export default function TeamPage() {
  const settings = loadSettings();
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const [symbol, setSymbol] = useState(settings.pairs.includes('XAU/USD') ? 'XAU/USD' : settings.defaultPair);
  const [tf, setTf] = useState('1H');
  const [toast, notify] = useToast(2600);

  useEffect(() => {
    let live = true;
    const load = () => teamState()
      .then((s) => { if (live) { setState(s); setError(null); } })
      .catch(() => { if (live) setError('The bridge is not answering. Start FX Orbit with npm run dev.'); });
    load();
    const id = setInterval(load, 4000);
    return () => { live = false; clearInterval(id); };
  }, []);

  const run = async () => {
    try { setState(await askTeam(symbol, tf, auto.depth)); } catch (err) { notify(err.message); }
  };
  const auto = state?.auto ?? { on: false, trade: false, symbols: [], tf: '1H', depth: 'lean', everyMin: 60 };
  const patch = async (p) => {
    try { const r = await setTeamAuto(p); setState((s) => ({ ...s, auto: r.auto })); } catch (err) { notify(err.message); }
  };
  const watched = auto.symbols.includes(symbol);

  if (error) return <div className="page"><section className="panel settings-section"><span className="field-hint bad">{error}</span></section></div>;
  if (!state) return <div className="page" />;

  return (
    <div className="page settings-page team-page">
      <p className="strat-lead rise">
        Five analysts, a bull and a bear, a trader and a risk manager decide together; the full desk adds a research manager, three risk analysts and a portfolio manager, as TradingAgents runs it. Each is one question to Claude on this
        machine&apos;s own login. Stops, reward and position size are checked in code, never left to a prompt.
      </p>

      <section className="panel settings-section rise">
        <div className="panel-head">
          <span className="panel-title"><Users size={14} /> The desk</span>
          <span className={`tv-pill ${state.running ? 'on' : ''}`}>
            <span className="tv-dot" />
            {state.running ? `${state.running.symbol}: ${state.running.step}` : 'Idle'}
          </span>
        </div>
        <div className="session-chips">
          {state.roles.map((r) => <span key={r.id} className="sess-chip">{r.name}</span>)}
        </div>
        <div className="btn-row">
          <select aria-label="Instrument" className="inp sm" value={symbol} onChange={(e) => setSymbol(e.target.value)}>
            {settings.pairs.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <select aria-label="Timeframe" className="inp sm" value={tf} onChange={(e) => setTf(e.target.value)}>
            {state.tfs.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <button className="btn primary" onClick={run} disabled={!!state.running}>
            <Play size={14} /> {state.running ? 'Working…' : 'Ask the team'}
          </button>
        </div>
        <label className={`pair-check tv-toggle${auto.depth === 'full' ? ' on' : ''}`}>
          <input type="checkbox" checked={auto.depth === 'full'} onChange={(e) => patch({ depth: e.target.checked ? 'full' : 'lean' })} />
          Full desk (TradingAgents): the bear answers the bull, a research manager judges, three risk analysts debate the plan, a portfolio manager rates it
        </label>
        <span className="field-hint">
          A decision takes one to three minutes and nine questions on your Claude plan; the full desk takes three to six minutes and about
          fourteen when the trader finds a trade. The setting also holds for the schedule below.
        </span>
        {state.lastError && <span className="field-hint bad">{state.lastError.symbol} {timeAgo(state.lastError.at)}: {state.lastError.error}</span>}
      </section>

      <section className="panel settings-section rise" style={{ animationDelay: '60ms' }}>
        <div className="panel-head">
          <span className="panel-title"><Clock size={14} /> On its own</span>
          <span className={`tv-pill ${auto.on ? 'on' : ''}`}><span className="tv-dot" />{auto.on ? `Every ${auto.everyMin} min` : 'Off'}</span>
        </div>
        <label className={`pair-check tv-toggle${auto.on ? ' on' : ''}`}>
          <input type="checkbox" checked={auto.on} onChange={(e) => patch({ on: e.target.checked })} />
          Ask the team on a schedule ({auto.symbols.join(', ') || 'no instrument chosen yet'}, {auto.tf})
        </label>
        <div className="btn-row">
          <button className="btn ghost sm" onClick={() => patch({ symbols: watched ? auto.symbols.filter((s) => s !== symbol) : [...auto.symbols, symbol] })}>
            {watched ? `Remove ${symbol}` : `Add ${symbol}`}
          </button>
          <button className="btn ghost sm" onClick={() => patch({ tf })} disabled={auto.tf === tf}>Use the {tf} chart</button>
          <select aria-label="How often" className="inp sm" value={auto.everyMin} onChange={(e) => patch({ everyMin: Number(e.target.value) })}>
            {[15, 30, 60, 120, 240, 1440].map((m) => <option key={m} value={m}>every {m >= 60 ? `${m / 60} h` : `${m} min`}</option>)}
          </select>
        </div>
        <label className={`pair-check tv-toggle${auto.radar ? ' on' : ''}`}>
          <input type="checkbox" checked={!!auto.radar} onChange={(e) => patch({ radar: e.target.checked })} />
          Let the radar choose: ask only about the best-scoring instrument ({state.radarMin} or more)
        </label>
        {state.scan && (
          <span className="field-hint">
            Radar {timeAgo(state.scan.at)}: {state.scan.rows.map((r) => `${r.symbol} ${r.out ? `out (${r.out})` : `${r.side} ${r.score}`}`).join(' · ')}.
            A price screen (4H trend, hourly structure, RSI). On saved history the score did not sort what followed (55 to 59: -0.07 ATR
            over 24 hours; 60 or more: +0.25): the threshold sets how often the team is asked, about half of all hours at {state.radarMin}.
          </span>
        )}
        <label className={`pair-check tv-toggle${auto.trade ? ' on' : ''}`}>
          <input type="checkbox" checked={auto.trade} onChange={(e) => patch({ trade: e.target.checked })} />
          Open a paper trade from each approved plan
        </label>
        <span className="field-hint">
          The trade is opened by the window that holds the live feed, at your risk per trade ({settings.riskPerTrade}%) and inside the
          daily loss limit ({settings.dailyLossLimitPct}%). An instrument an armed strategy book trades is left to that book. These are
          paper trades: no broker is connected to the team.
        </span>
      </section>

      <section className="panel settings-section rise" style={{ animationDelay: '120ms' }}>
        <div className="panel-head">
          <span className="panel-title"><Bot size={14} /> Memory and outside agents</span>
          <span className={`tv-pill ${state.memory.enabled && !state.memory.error ? 'on' : ''}`}>
            <span className="tv-dot" />{state.memory.enabled ? (state.memory.error ? 'Vault error' : 'Context Nest on') : 'No memory'}
          </span>
        </div>
        <p className="section-desc">
          {state.memory.enabled
            ? <>Every decision is written to the Context Nest vault at <code>{state.memory.vault}</code>. Notes tagged <code>#lesson</code> reach the trader once you approve them (<code>ctx review list</code>).</>
            : <>Set <code>FXORBIT_NEST</code> in <code>.env</code> to a Context Nest vault and the team keeps its decisions and lessons there.</>}
        </p>
        {state.memory.error && <span className="field-hint bad">{state.memory.error}</span>}
        <p className="section-desc">
          Hermes, or any agent that speaks MCP, reaches this desk through <code>node server/mcp.js</code>: <code>team_run</code> asks for a
          decision and <code>team_decisions</code> reads them. It cannot open a trade. Setup is in <code>hermes/README.md</code>.
        </p>
      </section>

      <Scoreboard board={state.scoreboard} />

      {state.decisions.length === 0 && <p className="strat-lead">No decisions yet. Ask the team above.</p>}
      {state.decisions.map((d) => <Decision key={d.id} d={d} auto={auto} />)}

      {toast && <div className="toast" role="status"><Check size={14} /> {toast}</div>}
    </div>
  );
}
