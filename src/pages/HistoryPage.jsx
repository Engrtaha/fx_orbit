import { useEffect, useMemo, useState } from 'react';
import { timeAgo } from '../utils/time';
import { TrendingUp, Percent, Layers, Activity, Sigma, Lightbulb, BarChart3, Crosshair, CalendarDays, Clock } from 'lucide-react';
import { GROUPINGS, VERDICT_MIN, breakdown, equitySeries, journalStats, needsReview, rBuckets, statR } from '../utils/tradeStats';
import { EquityChart, ExcursionScatter, RHistogram } from '../components/TradeCharts';
import { HourGrid, PnlCalendar } from '../components/Heatmaps';
import { engine, fmt } from '../data/marketEngine';
import { ArchiveNotice, Badges } from '../components/shared';
import { EXTERNAL_SOURCES, UNIVERSE, loadSettings } from '../data/settings';
import { fetchBacktestBars } from '../data/tvClient';
import { whatIfGrid } from '../utils/whatIf';
import TradeDetail from '../components/TradeDetail';
import AskJournal from '../components/AskJournal';
import { decodeReport } from '../utils/mtImport';
import { parseTradeFile } from '../utils/fileImport';
import { usd } from '../utils/format';
import { EdgeScoreCard, LeakFinder } from '../components/Insights';
import WeeklyReview from '../components/WeeklyReview';
import MentorView from '../components/MentorView';
import { edgeScore } from '../utils/edgeScore';
import { journalJson, tradesCsv } from '../utils/exportData';
import { downloadText } from '../utils/download';
import { allDays, DEFAULT_ROUTINE } from '../data/dayJournal';
import DayJournal from '../components/DayJournal';

const FILTERS = ['All', 'Open', 'Wins', 'Losses', 'To review'];
const VERDICTS = { few: 'too few trades', unclear: 'unclear', losing: 'losing', winning: 'making money' };
// Every source the engines book under (marketEngine.js, newsEngine.js).
const SOURCES = ['All Sources', 'Manual', 'AI Signal', 'Trade Signal', 'News AI', 'Strategy', 'Agent Team', 'Claude Code', 'MT5 Import', 'File Import'];


// Cumulative P&L of the closed book, in time order, with its drawdown.
function accountCurve(trades) {
  const closed = trades.filter((t) => t.status === 'closed').sort((a, b) => a.closedAt - b.closedAt);
  return equitySeries(closed.map((t) => ({ t: t.closedAt, r: Number(t.pnl) || 0 })));
}

// Best and worst move of each closed trade that recorded them (MFE/MAE, in R).
function excursionDots(trades) {
  return trades
    .filter((t) => t.status === 'closed' && Number.isFinite(t.context?.mfeR) && Number.isFinite(t.context?.maeR) && statR(t) != null)
    .slice(0, 400)
    .map((t) => ({ id: t.id, mfe: t.context.mfeR, mae: t.context.maeR, r: +statR(t).toFixed(2) }));
}

// The win rate only means something next to the rate needed to break even at
// the R the trades actually made.
function Journal({ trades }) {
  const j = journalStats(trades);
  if (!j.count) return null;
  const pct = (x) => `${Math.round(x * 100)}%`;
  const ahead = j.breakevenWinRate != null && j.winRate > j.breakevenWinRate;
  return (
    <p className="journal-line rise">
      Expectancy <b className={j.expectancyR >= 0 ? 'up' : 'down'}>{j.expectancyR >= 0 ? '+' : ''}{j.expectancyR.toFixed(2)}R</b> per trade
      {' · '}win rate {pct(j.winRate)}
      {j.breakevenWinRate != null && <> vs <b className={ahead ? 'up' : 'down'}>{pct(j.breakevenWinRate)}</b> needed to break even</>}
      {' · '}avg win {j.avgWinR}R / avg loss {j.avgLossR}R
      {' · '}longest losing streak {j.longestLosing}
      {j.avgMfeR != null && <>{' · '}best move reached on average {j.avgMfeR}R</>}
    </p>
  );
}

// Closed trades grouped by why they were taken (each trade's entry context).
// Trades from before recording started read "Not recorded".
function WhatWorks({ rows, grouping, onGrouping }) {
  return (
    <section className="panel ww-panel rise">
      <div className="panel-head">
        <span className="panel-title"><Lightbulb size={14} /> What works</span>
        <label className="ww-pick">
          <span className="panel-sub">group closed trades by</span>
          <select className="inp sm" value={grouping} onChange={(e) => onGrouping(e.target.value)} aria-label="Group closed trades by">
            {Object.entries(GROUPINGS).map(([k, g]) => <option key={k} value={k}>{g.label}</option>)}
          </select>
        </label>
      </div>
      {rows.length === 0
        ? <p className="dim empty">No closed trades yet.</p>
        : (
          <table className="ww-table">
            <thead>
              <tr><th>{GROUPINGS[grouping].label}</th><th className="num">Trades</th><th className="num">Win rate</th><th className="num">Avg R</th><th>Verdict</th><th className="num">Avg P&amp;L</th><th className="num">Total P&amp;L</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td>{r.key}</td>
                  <td className="num">{r.count}</td>
                  <td className="num">{Math.round(r.winRate * 100)}%</td>
                  <td className={`num ${r.avgR == null ? '' : r.avgR >= 0 ? 'up' : 'down'}`}>{r.avgR == null ? '—' : `${r.avgR >= 0 ? '+' : ''}${r.avgR.toFixed(2)}R ± ${r.se.toFixed(2)}`}</td>
                  <td className={r.verdict === 'losing' ? 'down' : r.verdict === 'winning' ? 'up' : 'dim'}>{VERDICTS[r.verdict]}</td>
                  <td className={`num ${r.avgPnl >= 0 ? 'up' : 'down'}`}>{usd(r.avgPnl, false)}</td>
                  <td className={`num ${r.pnl >= 0 ? 'up' : 'down'}`}>{usd(r.pnl, false)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      <p className="dim sweep-note">
        Judged in R, each trade's own risk, so a lot-size mistake does not count against a setup. A verdict needs {VERDICT_MIN} trades and
        an average clearly away from zero. Auto-trade switches itself off on an instrument whose own record reads losing.
      </p>
    </section>
  );
}

// Real closed trades replayed with other stops and targets (utils/whatIf.js),
// on the 15m bars that followed each entry. Runs on request: it downloads
// history for every pair traded.
const WHATIF_MAX_TRADES = 300;
function WhatIfExits({ trades }) {
  const [state, setState] = useState(null); // { running } | { grid } | { error }
  const pool = trades
    .filter((t) => t.status === 'closed' && Math.abs(Number(t.entry) - Number(t.context?.initialSl ?? t.sl)) > 0)
    .slice(0, WHATIF_MAX_TRADES);
  const run = async () => {
    setState({ running: true });
    try {
      const base = loadSettings().tvBackendUrl;
      const symbols = [...new Set(pool.map((t) => t.symbol))];
      const bars = {};
      for (const sym of symbols) {
        try { bars[sym] = (await fetchBacktestBars(base, sym, '15m', { deep: true })).candles; } catch { /* that pair is skipped */ }
      }
      setState({ grid: whatIfGrid(pool, bars) });
    } catch (err) {
      setState({ error: String(err?.message ?? err) });
    }
  };
  const g = state?.grid;
  const at = (stop, target) => g.cells.find((c) => c.stop === stop && c.target === target);
  const max = g ? Math.max(0.05, ...g.cells.map((c) => Math.abs(c.avgR ?? 0))) : 1;
  return (
    <section className="panel rise">
      <div className="panel-head">
        <span className="panel-title"><Crosshair size={14} /> What-if exits</span>
        <button className="btn ghost sm" onClick={run} disabled={state?.running || !pool.length}>
          {state?.running ? 'Replaying…' : `Replay ${pool.length} closed trade${pool.length === 1 ? '' : 's'}`}
        </button>
      </div>
      {!g && !state?.error && (
        <p className="dim sweep-note">Same entries, other stops and targets: would a wider stop or a bigger target have paid more? Needs the bridge for price history.</p>
      )}
      {state?.error && <p className="sweep-note warn">{state.error}</p>}
      {g && (
        <>
          <table className="sweep-grid">
            <thead><tr><th scope="col">stop × / target</th>{g.targets.map((t) => <th key={t} scope="col">{t}R</th>)}</tr></thead>
            <tbody>
              {g.stops.map((stop) => (
                <tr key={stop}>
                  <th scope="row">{stop}×</th>
                  {g.targets.map((target) => {
                    const c = at(stop, target);
                    const v = c.avgR ?? 0;
                    const a = Math.min(1, Math.abs(v) / max);
                    return (
                      <td key={target} style={{ background: v >= 0 ? `rgba(45, 212, 167, ${0.08 + a * 0.45})` : `rgba(251, 75, 106, ${0.08 + a * 0.45})` }}
                        title={`stop ${stop}× the original, target ${target}R — ${c.n} trades`}>
                        {c.avgR == null ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}`}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="sweep-note">
            Average R per trade over {g.trades} trades with price history, risk per trade held constant. The 1× row
            is your actual stop. A choice that only one cell favours is noise; look for a whole row or column.
          </p>
        </>
      )}
    </section>
  );
}

export default function HistoryPage() {
  // Re-render when the book changes (same value = no render), not on every
  // price tick; the 30 s clock keeps the "x min ago" column current.
  const [version, setVersion] = useState(engine.tradesVersion);
  const [, setNow] = useState(0);
  const [filter, setFilter] = useState('All');
  const [source, setSource] = useState('All Sources');
  const [detail, setDetail] = useState(null);
  const [grouping, setGrouping] = useState('source'); // older trades carry no context; source is always known
  const [importNote, setImportNote] = useState('');
  const [onlyIds, setOnlyIds] = useState(null); // trades picked by the leak finder
  // A trade file (MetaTrader, TradingView, cTrader, FX Replay or any one-row-
  // per-trade CSV, utils/fileImport.js) into the journal; it never moves the
  // paper balance (settings.EXTERNAL_SOURCES).
  const importFile = async (file) => {
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) { setImportNote('That file is over 20 MB — export a shorter period.'); return; }
    const { trades, skipped, format, needsSymbol } = parseTradeFile(decodeReport(await file.arrayBuffer()), { universe: UNIVERSE, fileName: file.name });
    if (needsSymbol) { setImportNote('A TradingView list of trades has no instrument in it: rename the file to include it (e.g. EURUSD_trades.csv) and import again.'); return; }
    if (!trades.length) { setImportNote('No closed trades found. Supported: MetaTrader report, TradingView list of trades or paper-trading history, or a CSV with symbol, side, open/close time and price columns.'); return; }
    engine.importTrades(trades);
    setImportNote(`Imported ${trades.length} closed trade${trades.length === 1 ? '' : 's'} from a ${format} file${skipped ? ` (${skipped} rows skipped)` : ''}. They show in the journal and charts, never in the paper balance.`);
  };

  useEffect(() => engine.subscribe(() => setVersion(engine.tradesVersion)), []);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  const trades = engine.getTrades();
  const stats = engine.tradeStats();

  const filtered = trades.filter((t) => {
    if (filter === 'Open' && t.status !== 'open') return false;
    if (filter === 'Wins' && !(t.status === 'closed' && t.pnl > 0)) return false;
    if (filter === 'Losses' && !(t.status === 'closed' && t.pnl <= 0)) return false;
    if (filter === 'To review' && !needsReview(t)) return false;
    if (source !== 'All Sources' && t.source !== source) return false;
    if (onlyIds && !onlyIds.has(t.id)) return false;
    return true;
  });

  const toReview = trades.filter(needsReview);
  const accountSince = Number(loadSettings().accountSince) || 0;
  // Worked out again only when the book changes (`version`), not on every
  // render: the page re-renders on its 30 s clock and every filter click.
  // engine.getTrades() is one array changed in place, so `version` is the key.
  const initialBalance = Number(loadSettings().initialBalance) || 0;
  const leaks = useMemo(() => engine.leaks(), [version]); // eslint-disable-line react-hooks/exhaustive-deps -- version: the trades array is changed in place
  const edge = useMemo(
    () => edgeScore(trades.filter((t) => !EXTERNAL_SOURCES.has(t.source) && (!accountSince || Number(t.closedAt) >= accountSince)), { initialBalance }),
    [trades, version, accountSince, initialBalance], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const groupRows = useMemo(() => breakdown(trades, grouping), [trades, version, grouping]); // eslint-disable-line react-hooks/exhaustive-deps
  const exportCsv = () => downloadText(`fx-orbit-trades-${new Date().toISOString().slice(0, 10)}.csv`, tradesCsv(trades), 'text/csv');
  const exportJson = () => downloadText(`fx-orbit-journal-${new Date().toISOString().slice(0, 10)}.json`,
    journalJson({ trades, days: allDays(), routine: loadSettings().dayRoutine ?? DEFAULT_ROUTINE }), 'application/json');
  return (
    <div className="page">
      <ArchiveNotice />
      <div className="stat-row">
        <div className="stat-card rise">
          <div className={`stat-ic ${stats.netPnl >= 0 ? 'green' : 'rose'}`}><Sigma size={17} /></div>
          <div>
            <div className={`v ${stats.netPnl >= 0 ? 'up' : 'down'}`}>
              {usd(stats.netPnl)}
            </div>
            <div className="k">Net P&amp;L</div>
          </div>
        </div>
        <div className="stat-card rise" style={{ animationDelay: '40ms' }}>
          <div className="stat-ic cyan"><Percent size={17} /></div>
          <div><div className="v">{stats.winRate}%</div><div className="k">Win Rate</div></div>
        </div>
        <div className="stat-card rise" style={{ animationDelay: '80ms' }}>
          <div className="stat-ic violet"><Layers size={17} /></div>
          <div><div className="v">{stats.closedCount}<span className="dim"> / {stats.openCount} open</span></div><div className="k">Closed Trades</div></div>
        </div>
        <div className="stat-card rise" style={{ animationDelay: '120ms' }}>
          <div className="stat-ic amber"><Activity size={17} /></div>
          <div><div className="v">{fmt(stats.profitFactor, 2)}</div><div className="k">Profit Factor</div></div>
        </div>
      </div>

      {accountSince > 0 && (
        <p className="dim hist-scope">
          The four totals count trades closed since the account start ({new Date(accountSince).toLocaleDateString()});
          the journal and charts below show the whole history.
        </p>
      )}

      <Journal trades={trades} />
      <DayJournal trades={trades} />
      <AskJournal trades={trades} version={version} />
      <WeeklyReview />
      <MentorView trades={trades} onOpen={setDetail} />

      <section className="panel eq-panel rise">
        <div className="panel-head">
          <span className="panel-title"><TrendingUp size={14} /> Equity Curve</span>
          <span className="panel-sub">cumulative P&amp;L of the paper account's closed trades (imports and replay left out), drawdown below</span>
        </div>
        <EquityChart points={accountCurve(trades.filter((t) => !EXTERNAL_SOURCES.has(t.source)))} unit="USD" label="Net P&L" />
      </section>

      <div className="tc-row">
        <section className="panel eq-panel rise">
          <div className="panel-head">
            <span className="panel-title"><BarChart3 size={14} /> Results in R</span>
            <span className="panel-sub">a few big winners or many small ones?</span>
          </div>
          <RHistogram buckets={rBuckets(trades.filter((t) => t.status === 'closed').map(statR).filter((r) => r != null))} />
        </section>
        <section className="panel eq-panel rise">
          <div className="panel-head">
            <span className="panel-title"><Crosshair size={14} /> Best vs worst move</span>
            <span className="panel-sub">is the stop too tight, are winners cut early?</span>
          </div>
          <ExcursionScatter dots={excursionDots(trades)} />
        </section>
      </div>

      <div className="tc-row">
        <section className="panel eq-panel rise">
          <div className="panel-head">
            <span className="panel-title"><CalendarDays size={14} /> P&amp;L calendar</span>
            <span className="panel-sub">the paper account's closed trades by UTC day (imports and replay left out)</span>
          </div>
          <PnlCalendar trades={trades.filter((t) => !EXTERNAL_SOURCES.has(t.source))} />
        </section>
        <section className="panel eq-panel rise">
          <div className="panel-head">
            <span className="panel-title"><Clock size={14} /> When you trade best</span>
            <span className="panel-sub">average R by the weekday and hour a trade opened, UTC, closed trades (replay left out)</span>
          </div>
          <HourGrid trades={trades.filter((t) => t.source !== 'Replay')} />
        </section>
      </div>

      <WhatWorks rows={groupRows} grouping={grouping} onGrouping={setGrouping} />

      <div className="tc-row">
        <LeakFinder out={leaks} onShow={(ids) => { setOnlyIds(new Set(ids)); setFilter('All'); setSource('All Sources');
          requestAnimationFrame(() => document.querySelector('.hist-controls')?.scrollIntoView({ behavior: 'smooth', block: 'start' })); }} />
        <EdgeScoreCard e={edge} />
      </div>

      <WhatIfExits trades={trades} />

      <div className="hist-import">
        <label className="btn ghost sm">
          Import trades (MetaTrader, TradingView, cTrader, CSV)
          <input type="file" accept=".htm,.html,.csv,.txt" hidden onChange={(e) => { void importFile(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
        <button type="button" className="btn ghost sm" onClick={exportCsv}>Export trades (CSV)</button>
        <button type="button" className="btn ghost sm" onClick={exportJson}>Export journal (JSON)</button>
        {importNote && <span className="dim" role="status">{importNote}</span>}
      </div>

      {toReview.length > 0 && (
        <p className="review-strip">
          {toReview.length} trade{toReview.length === 1 ? '' : 's'} you placed {toReview.length === 1 ? 'has' : 'have'} no review yet.{' '}
          <button type="button" className="btn ghost sm" onClick={() => setDetail(toReview[0])}>Review the latest</button>
        </p>
      )}

      <div className="hist-controls">
        <div className="pills">
          {FILTERS.map((f) => (
            <button key={f} className={`pill${filter === f ? ' active' : ''}`} aria-pressed={filter === f} onClick={() => setFilter(f)}>{f}</button>
          ))}
        </div>
        <select className="inp sm" aria-label="Filter by source" value={source} onChange={(e) => setSource(e.target.value)}>
          {SOURCES.map((s) => <option key={s}>{s}</option>)}
        </select>
        {onlyIds && (
          <button type="button" className="pill active" onClick={() => setOnlyIds(null)} title="Show all trades again">
            {onlyIds.size} trades from the leak finder ×
          </button>
        )}
      </div>

      <section className="panel rise table-scroll">
        <table className="watch">
          <thead>
            <tr>
              <th>ID</th><th>Instrument</th><th>Side</th><th>Entry</th><th>Exit</th>
              <th>SL / TP</th><th>Pips</th><th>P&amp;L</th><th>Source</th><th>Status</th><th>Closed</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((t) => {
              const s = engine.getState(t.symbol);
              const dec = s ? s.decimals : 5;
              return (
                <tr
                  key={t.id}
                  className="tr-click"
                  tabIndex={0}
                  onClick={() => setDetail(t)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setDetail(t); } }}
                  title="View trade detail"
                  aria-label={`View detail of trade ${t.id}`}
                >
                  <td className="dim">{t.id}</td>
                  <td>
                    <span className="wl-pair">
                      {s && <Badges base={s.base} quote={s.quote} size={22} />}
                      <b>{t.symbol}</b>
                    </span>
                  </td>
                  <td><span className={`side-badge ${t.side === 'BUY' ? 'buy' : 'sell'}`}>{t.side}</span></td>
                  <td className="num">{fmt(t.entry, dec)}</td>
                  <td className="num">{t.status === 'open' ? <span className="pulse-dot" /> : fmt(t.exit, dec)}</td>
                  <td className="num dim">{fmt(t.sl, dec)} / {t.tp > 0 ? fmt(t.tp, dec) : 'trail'}</td>
                  <td className={`num ${t.status === 'open' ? '' : t.pips >= 0 ? 'up' : 'down'}`}>
                    {t.status === 'open' ? '—' : `${t.pips >= 0 ? '+' : ''}${t.pips}`}
                  </td>
                  <td className={`num ${t.status === 'open' ? '' : t.pnl >= 0 ? 'up' : 'down'}`}>
                    {t.status === 'open' ? '—' : usd(t.pnl, false)}
                  </td>
                  <td className="dim">{t.source}</td>
                  <td>
                    <span className={`status-badge ${t.status === 'open' ? 'open' : t.pnl > 0 ? 'win' : 'loss'}`}>
                      {t.status === 'open' ? 'OPEN' : t.exitReason.toUpperCase()}
                    </span>
                    {t.context?.suspect && <span className="status-badge loss" title={t.context.suspect}>SUSPECT</span>}
                  </td>
                  <td className="dim">{t.status === 'open' ? timeAgo(t.openedAt) : timeAgo(t.closedAt)}</td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr><td colSpan={11} className="dim" style={{ textAlign: 'center', padding: 26 }}>No trades match this filter.</td></tr>
            )}
          </tbody>
        </table>
      </section>

      {detail && (
        <TradeDetail key={detail.id} trade={detail} onClose={() => setDetail(null)}
          onNextReview={toReview.some((t) => t.id !== detail.id) ? () => setDetail(toReview.find((t) => t.id !== detail.id)) : null} />
      )}
    </div>
  );
}
