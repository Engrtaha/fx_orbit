import { useEffect, useState } from 'react';
import { timeAgo } from '../utils/time';
import { useToast } from '../utils/useToast';
import {
  Zap, ChevronDown, ArrowDownRight, ArrowUpRight, Loader2, Minus, Radio, History, Moon, Clock, Bitcoin, RotateCcw,
  X, RefreshCw, Pause, Play, Check,
} from 'lucide-react';
import {
  engine, fmt, marketClosed, symbolMarketClosed, reopenLabel, TIMEFRAMES, FEED_NOTE,
} from '../data/marketEngine';
import { AccountNotice } from '../components/shared';
import PendingOrders from '../components/PendingOrders';
import { loadSettings, isTradingPaused, stopTradingForToday, resumeTrading, subscribeSettings } from '../data/settings';
import { allowedTimeframes, applyActive, bookDirections, loadLibrary, timeframeLabel } from '../data/strategyBook';
import { rrLabel, strategyRewardRisk } from '../utils/riskReward';
import { blackoutFor, blackoutText, newsContextText } from '../data/newsWatch';
import {
  generateAiSignal, saveSignal, activeSignals, recentOutcomes, subscribeSignals, signalProgress, closeSignalManually, pendingSignals, recordText, researchScan, scanNote, deskBoard,
} from '../data/signalEngine';
import { studyNote } from '../data/rules';


const untilLabel = (d) => {
  const mins = Math.max(0, Math.round((d - Date.now()) / 60000));
  const days = Math.floor(mins / 1440);
  const hours = Math.round((mins % 1440) / 60);
  return days ? `in ${days}d ${hours}h` : `in ${hours}h`;
};

const strategyRulesFor = (d) => {
  if (!d) return null;
  const tfs = allowedTimeframes(d);
  const tfNote = tfs.length < TIMEFRAMES.length
    ? ` This strategy trades only the ${timeframeLabel(tfs)} timeframe${tfs.length > 1 ? 's' : ''}.`
    : '';
  const dirs = bookDirections(d);
  const orNote = dirs.includes('bull') && dirs.includes('bear')
    ? ' This book holds both a long setup and a short setup: take the side whose conditions the live data actually fulfil.'
    : '';
  const lead = String(d.analysis?.[0] ?? '').slice(0, 400);
  const rules = [lead, ...(d.entryRules ?? []), ...(d.riskRules ?? [])]
    .filter(Boolean)
    .join(' ')
    .slice(0, 2400);
  return {
    id: d.id ?? null,
    name: d.title,
    rules: rules + tfNote + orNote,
    rr: d.rr ?? null,
    holdHours: d.holdHours ?? null,
    setup: d.setup,
    // What the book trades, so the desk's rule and its record are the book's own.
    directions: d.directions, adxFilter: d.adxFilter, sessions: d.sessions,
  };
};

export default function SignalsPage() {
  const [pairs, setPairs] = useState(() => engine.getSnapshot());
  const [settings, setSettings] = useState(() => loadSettings());
  const [library] = useState(() => loadLibrary());
  const [pairSel, setPair] = useState(() => {
    const snap = engine.getSnapshot();
    return snap.some((s) => s.symbol === settings.defaultPair) ? settings.defaultPair : snap[0]?.symbol ?? 'EUR/USD';
  });
  const [tf, setTf] = useState('15m');
  const [mode, setMode] = useState('my');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [, setSigV] = useState(0);
  const [switchOpen, setSwitchOpen] = useState(null);
  const [switchChoice, setSwitchChoice] = useState('ai');
  const [closingId, setClosingId] = useState(null);
  const [toast, showToast] = useToast(3200);

  useEffect(() => engine.subscribe(setPairs), []);
  useEffect(() => subscribeSettings(setSettings), []);
  useEffect(() => subscribeSignals(() => setSigV((v) => v + 1)), []);

  const liveSigs = activeSignals();
  // A live signal's own trade is shown once, in the signals panel below.
  const openTrades = engine.getTrades().filter((t) => t.status === 'open' && !liveSigs.some((s) => s.id === t.id));
  const outcomes = recentOutcomes(6);
  const paused = isTradingPaused();

  const strategyName = settings.activeStrategy || 'AI Best';
  const bookRr = mode === 'my' ? strategyRewardRisk(settings.activeStrategyData) : null;
  const subtitleStrategy = mode === 'my' ? strategyName : 'AI Best Strategy';

  // A strategy that names its own timeframes limits where its signals may be
  // generated; every other case (AI Best, no strategy, no TFs named) is free.
  const allowedTfs = mode === 'my' ? allowedTimeframes(settings.activeStrategyData) : TIMEFRAMES;
  const tfLocked = allowedTfs.length < TIMEFRAMES.length;
  const effTf = allowedTfs.includes(tf) ? tf : allowedTfs[0];

  // The engine loads the universe asynchronously — until it arrives the raw
  // selection can point outside the snapshot, so resolve it against live pairs.
  // Over the weekend the generator only serves always-open (crypto) pairs: FX
  // options stay visible but disabled below, and a selection that lands on a
  // shut desk falls through to the first crypto pair.
  const mkt = marketClosed();
  const weekend = mkt.closed;
  const openPairs = weekend ? pairs.filter((p) => p.alwaysOpen) : pairs;

  const pair = openPairs.some((p) => p.symbol === pairSel)
    ? pairSel
    : (openPairs.some((p) => p.symbol === settings.defaultPair) ? settings.defaultPair : openPairs[0]?.symbol ?? pairSel);

  // The engine ticks every second, so this re-evaluates across the close/open
  // boundary without any extra timer. The close binds the selected pair only —
  // crypto pairs generate right through the weekend.
  const closed = symbolMarketClosed(pair);
  const selectedOpenTrade = openTrades.find((t) => t.symbol === pair);
  const selectedActiveSignal = liveSigs.find((s) => s.symbol === pair);
  const pairLocked = !!selectedOpenTrade || !!selectedActiveSignal;
  // Re-read on every engine tick like the market-hours check above.
  const newsPause = blackoutFor(pair);


  const generate = async (override = null) => {
    const target = override ?? {
      symbol: pair,
      timeframe: effTf,
      strategy: mode === 'my' ? settings.activeStrategyData : null,
      signalMode: mode,
    };
    const targetState = engine.getState(target.symbol);
    const tfs = target.strategy ? allowedTimeframes(target.strategy) : TIMEFRAMES;
    const targetTf = tfs.includes(target.timeframe) ? target.timeframe : tfs[0];
    const locked = engine.hasOpenTrade(target.symbol) || activeSignals().some((s) => s.symbol === target.symbol);
    if (!targetState || busy || paused || symbolMarketClosed(target.symbol).closed || locked || !tfs.includes(targetTf)) return null;
    const pause = blackoutFor(target.symbol);
    if (pause) {
      showToast(`${target.symbol}: entries paused around high-impact news — ${blackoutText(pause)}`);
      return null;
    }
    if (override) {
      setPair(target.symbol);
      setTf(targetTf);
      setMode(target.signalMode);
    }
    setBusy(true);
    try {
      const rules = target.signalMode === 'my' ? strategyRulesFor(target.strategy) : null;
      const r = await generateAiSignal(target.symbol, targetTf, rules, { fast: true });
      if (!r) return null;
      const enriched = { ...r, strategyRules: rules };
      if (enriched.side !== 'WAIT' && enriched.sl != null && enriched.tp != null && !saveSignal(enriched, target.signalMode)) {
        const why = engine.entryRefusal(target.symbol, enriched.side);
        showToast(`${target.symbol} ${enriched.side} not saved — ${why ?? 'the engine refused it'}`);
        return null;
      }
      setResult({ ...enriched, mode: target.signalMode });
      return enriched;
    } finally {
      setBusy(false);
    }
  };

  // Every desk rule on the picked instrument, over its deepest history.
  // The board: every researched strategy's state on its own market, read on
  // opening the page and on Refresh. null: loading; false: no bridge.
  const [board, setBoard] = useState(null);
  const readBoard = () => deskBoard().then((rows) => setBoard(rows ?? false), () => setBoard(false));
  useEffect(() => { void readBoard(); }, []);
  const loadBoard = () => { setBoard(null); void readBoard(); };
  const boardPrice = (row, v) => fmt(v, engine.getState(row.pair)?.decimals ?? 2);
  const boardDay = (sec) => new Date(sec * 1000).toISOString().slice(0, 10);
  const boardNow = (row) => {
    if (row.state === 'error') return `History unavailable: ${row.error}`;
    if (row.state === 'nodata') return 'Not enough history yet';
    if (row.state === 'trigger') return `${row.side === 'BUY' ? 'LONG' : 'SHORT'} triggered on the last closed bar (${boardPrice(row, row.price)})`;
    if (row.level != null) return `Waiting for a ${row.tf} close ${row.away > 0 ? 'above' : 'below'} ${boardPrice(row, row.level)} (${Math.abs(row.away * 100).toFixed(1)}% from ${boardPrice(row, row.price)})`;
    return `Waiting: no trigger on the last closed bar (${boardPrice(row, row.price)})`;
  };

  const [scan, setScan] = useState(null); // { symbol, running, done, total } | { symbol, rows, all } | { symbol, error }
  const runScan = async () => {
    const symbol = pair;
    setScan({ symbol, running: true });
    try {
      const rows = await researchScan(symbol, { onProgress: (done, total) => setScan({ symbol, running: true, done, total }) });
      setScan(rows.length ? { symbol, rows } : { symbol, error: 'The bridge sent no history for this instrument.' });
    } catch (err) {
      setScan({ symbol, error: String(err?.message ?? err) });
    }
  };

  const togglePause = () => {
    if (paused) {
      resumeTrading();
      showToast('Trading resumed — new signals and entries are enabled');
      return;
    }
    const until = stopTradingForToday();
    showToast(`New entries paused until ${new Date(until).toISOString().slice(0, 16).replace('T', ' ')} UTC`);
  };

  const closePosition = async (kind, item) => {
    if (closingId) return false;
    setClosingId(item.id);
    try {
      const closed = kind === 'trade' ? engine.closeTradeManually(item) : await closeSignalManually(item.id);
      if (!closed) {
        showToast(kind === 'trade' && !engine.manages(item)
          ? `${item.symbol} was opened on the other machine: close it there`
          : `Cannot close ${item.symbol} honestly without a live price`);
        return false;
      }
      setResult(null);
      setSwitchOpen(null);
      showToast(`${item.symbol} closed at the last live price`);
      return true;
    } finally {
      setClosingId(null);
    }
  };

  const switchStrategy = async (kind, item) => {
    if (busy || closingId) return;
    const strategy = switchChoice === 'ai' ? null : library.find((s) => s.id === switchChoice);
    if (switchChoice !== 'ai' && !strategy) return;
    if (!await closePosition(kind, item)) return;
    if (strategy) applyActive(library, strategy.id);
    const signalMode = strategy ? 'my' : 'ai';
    const name = strategy?.title ?? 'AI Best Strategy';
    if (paused || symbolMarketClosed(item.symbol).closed) {
      showToast(`${item.symbol} closed. ${name} selected; new signals wait for ${paused ? 'trading to resume' : 'the market to reopen'}.`);
      return;
    }
    const tfs = strategy ? allowedTimeframes(strategy) : TIMEFRAMES;
    const timeframe = tfs.includes(item.tf) ? item.tf : tfs[0];
    const generated = await generate({ symbol: item.symbol, timeframe, strategy, signalMode });
    showToast(generated
      ? `${item.symbol} closed. ${generated.side === 'WAIT' ? 'No clean setup' : 'New signal generated'} with ${name}.`
      : `${item.symbol} closed. ${name} selected, but no signal was generated.`);
  };

  const switchPanel = (kind, item) => switchOpen !== item.id ? null : (
    <div className="sig-switch">
      <label htmlFor={`switch-${item.id}`}>Next strategy</label>
      <select
        id={`switch-${item.id}`}
        className="inp"
        value={switchChoice}
        onChange={(e) => setSwitchChoice(e.target.value)}
      >
        <option value="ai">AI Best Strategy</option>
        {library.filter((s) => s.id !== settings.activeStrategyId).map((s) => (
          <option key={s.id} value={s.id}>{s.title}</option>
        ))}
      </select>
      <button
        className="btn primary sm"
        disabled={busy || closingId === item.id}
        onClick={() => switchStrategy(kind, item)}
      >
        <RefreshCw size={12} />
        {paused || symbolMarketClosed(item.symbol).closed ? 'Close & select strategy' : 'Close & generate signal'}
      </button>
      <button className="btn ghost sm" onClick={() => setSwitchOpen(null)}>Cancel</button>
      <span>The current {kind === 'trade' ? 'trade' : 'signal'} closes at its last live price first.</span>
    </div>
  );

  const WaitIcon = result?.side === 'LONG' ? ArrowUpRight : result?.side === 'SHORT' ? ArrowDownRight : Minus;

  return (
    <div className="page signals-page">
      <AccountNotice />
      <p className="strat-lead">Tested rules on closed bars, each shown with its own track record</p>

      <section className="panel sig-controls rise">
        <div className="sig-controls-copy">
          <span className={`sig-controls-status${paused ? ' paused' : ''}`}>
            {paused ? <Pause size={14} /> : <Check size={14} />}
            {paused ? 'Trading paused for today' : 'New entries enabled'}
          </span>
          <span>
            {paused
              ? `Signals and new trades resume ${untilLabel(settings.tradingPausedUntil)} (00:00 UTC). Open positions still close at TP, SL, the weekend boundary or when you close them manually.`
              : 'Stop new signals and trades for the rest of today. Existing positions stay managed until TP, SL, the weekend close or a manual close.'}
          </span>
        </div>
        <button className={`btn sm ${paused ? 'primary' : 'warn'}`} onClick={togglePause}>
          {paused ? <Play size={13} /> : <Pause size={13} />}
          {paused ? 'Resume trading' : 'Stop trading for today'}
        </button>
      </section>

      <section className="panel rise" style={{ animationDelay: '15ms' }}>
        <div className="panel-head">
          <span className="panel-title"><Radio size={14} /> Today's board</span>
          <span className="panel-sub">what each researched strategy is doing on its market, from closed bars</span>
          <button className="btn ghost sm" onClick={loadBoard} disabled={board === null}><RefreshCw size={13} /> Refresh</button>
        </div>
        {board === null && <p className="draft-note">Reading the markets…</p>}
        {board === false && <p className="draft-note">The data bridge is not running, so the board cannot be read. Start it with npm run dev.</p>}
        {Array.isArray(board) && (
          <>
            <table className="ww-table">
              <thead><tr><th>Strategy</th><th>Market</th><th>TF</th><th>Now</th><th>Last trigger</th></tr></thead>
              <tbody>
                {board.map((row) => (
                  <tr key={row.id}>
                    <td>{row.title} <span className={`origin-chip ${row.grade === 'supported' ? 'ai' : 'merged'}`}>{row.grade}</span></td>
                    <td>{row.pair}</td>
                    <td>{row.tf}</td>
                    <td style={row.state === 'trigger' ? { color: 'var(--green)' } : undefined}>{boardNow(row)}</td>
                    <td>{row.lastAt == null ? '—' : row.barsAgo === 0 ? 'this bar' : `${row.barsAgo} bar${row.barsAgo === 1 ? '' : 's'} ago (${boardDay(row.lastAt)})`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="draft-note">
              Most rows wait most days: the daily rules trade a handful of times a year. A trigger here is the rule firing, not an order:
              pick the market and timeframe below to read it with its costs and record. The strategies are in your library on the Strategies page.
            </p>
          </>
        )}
      </section>

      <section className="panel sig-gen rise" style={{ animationDelay: '30ms' }}>
        <div className="sig-gen-icon"><Zap size={28} strokeWidth={1.8} /></div>
        <h2>Generate Trading Signal</h2>
        <p className="sig-gen-sub">
          My Strategy trades your strategy's own setup. AI Best Strategy trades the rule our testing supports for this
          market, if there is one, and says so when there is none. Costs are checked against the stop; the AI model,
          if one is set, can only turn a trade down.
        </p>

        <div className="sig-select-wrap">
          <select className="sig-select" aria-label="Instrument" value={pair} onChange={(e) => { setPair(e.target.value); setResult(null); }}>
            {pairs.map((p) => {
              const shut = weekend && !p.alwaysOpen;
              const feed = engine.feedStatus(engine.getState(p.symbol));
              return (
                <option key={p.symbol} value={p.symbol} disabled={shut}>
                  {p.symbol}{shut ? ' — market closed' : FEED_NOTE[feed]}
                </option>
              );
            })}
          </select>
          <ChevronDown size={16} className="sig-caret" />
        </div>

        <div className="sig-select-wrap">
          <select className="sig-select" aria-label="Timeframe" value={effTf} onChange={(e) => setTf(e.target.value)}>
            {TIMEFRAMES.map((t) => {
              const ok = allowedTfs.includes(t);
              return (
                <option key={t} value={t} disabled={!ok}>
                  {t} timeframe{ok ? '' : ` — outside ${subtitleStrategy}`}
                </option>
              );
            })}
          </select>
          <ChevronDown size={16} className="sig-caret" />
        </div>

        {bookRr && (
          <p className="sig-tf-note">
            <Zap size={13} />
            <span>
              Targets follow <b>{strategyName}</b>&apos;s own risk:reward of <b>{rrLabel(bookRr)}</b>.
            </span>
          </p>
        )}

        {tfLocked && (
          <p className="sig-tf-note">
            <Clock size={13} />
            <span>
              <b>{strategyName}</b> generates trades on the{' '}
              <b>{timeframeLabel(allowedTfs)}</b> timeframe{allowedTfs.length > 1 ? 's' : ''} only —
              not on other timeframes.
            </span>
          </p>
        )}

        <div className="sig-mode">
          <button className={`mode-btn${mode === 'my' ? ' on' : ''}`} aria-pressed={mode === 'my'} onClick={() => setMode('my')}>My Strategy</button>
          <button className={`mode-btn${mode === 'ai' ? ' on' : ''}`} aria-pressed={mode === 'ai'} onClick={() => setMode('ai')}>AI Best Strategy</button>
        </div>

        {weekend && (
          <div className="sig-weekend">
            <Bitcoin size={17} />
            <div>
              <b>Forex market closed — crypto only</b>
              <span>
                FX and index trades and signals close at Friday 22:00 UTC using the last live price,
                whether they are in profit or loss. They resume when the tape reopens{' '}
                {reopenLabel(mkt.reopensAt)}. Crypto trades 24/7
                {openPairs.length > 0
                  ? ' — pick a crypto pair above.'
                  : ' — enable a crypto pair in Settings to trade the weekend.'}
              </span>
            </div>
          </div>
        )}

        {closed.closed && (
          <div className="sig-closed">
            <Moon size={17} />
            <div>
              <b>Market is closed</b>
              <span>
                FX and indices are shut for the weekend, so no signal is generated.
                The tape reopens {reopenLabel(closed.reopensAt)} ({untilLabel(closed.reopensAt)}).
              </span>
            </div>
          </div>
        )}

        {paused && (
          <div className="sig-closed sig-paused">
            <Pause size={17} />
            <div>
              <b>New trading is stopped for today</b>
              <span>
                {settings.tradingPausedReason
                  ? <>{settings.tradingPausedReason} Resuming pauses again while today stays past the limit; change it in Settings → Trading Preferences. </>
                  : null}
                You can still close a position or choose its next strategy below. New signals resume{' '}
                {untilLabel(settings.tradingPausedUntil)} (00:00 UTC){settings.tradingPausedReason ? '.' : ', or use Resume trading above.'}
              </span>
            </div>
          </div>
        )}

        {newsPause && !pairLocked && (
          <div className="sig-closed">
            <Clock size={17} />
            <div>
              <b>High-impact news — entries paused</b>
              <span>
                {blackoutText(newsPause)}. New trades and signals on {pair} resume{' '}
                {settings.newsBlackoutMin} min after the release (Settings → Trading Preferences).
              </span>
            </div>
          </div>
        )}

        {pairLocked && (
          <div className="sig-closed">
            <Clock size={17} />
            <div>
              <b>One open trade per pair</b>
              <span>
                {selectedOpenTrade
                  ? `${pair} already has an open trade. Close it or switch its strategy below, or wait for take profit, stop loss or the weekend close.`
                  : `${pair} already has an active signal. Close it or switch its strategy below, or wait for take profit, stop loss or weekend close.`}
              </span>
            </div>
          </div>
        )}

        <button
          className={`sig-generate${(paused || closed.closed || pairLocked || newsPause) && !busy ? ' closed' : ''}`}
          onClick={() => generate()}
          disabled={busy || paused || closed.closed || pairLocked || !!newsPause}
        >
          {busy ? <Loader2 size={16} className="spin" /> : paused ? <Pause size={16} /> : closed.closed ? <Moon size={16} /> : pairLocked ? <Clock size={16} /> : <Zap size={16} />}
          {busy
            ? 'Reading the market…'
            : paused
              ? 'Trading paused — resume to generate signals'
              : closed.closed
                ? 'Market closed — signals resume when it reopens'
                : pairLocked
                  ? `Waiting for TP, SL, manual or weekend close — ${pair}`
                  : newsPause
                    ? `News pause — ${blackoutText(newsPause)}`
                    : `Generate Signal for ${pair}`}
        </button>
        <p className="sig-tf-note">
          <Zap size={13} />
          <span>Most reads end in WAIT: a trade needs every check to hold. After a stop or target the desk reads again when the next bar closes, and two stops in a row end the day for that pair.</span>
        </p>
      </section>

      <section className="panel sig-active rise" style={{ animationDelay: '60ms' }}>
        <div className="panel-head">
          <span className="panel-title"><Radio size={14} /> Open trades</span>
          <span className="panel-sub">{openTrades.length} live · FX and index positions close before the weekend</span>
        </div>
        {openTrades.length === 0 && <p className="sig-note">No open trades right now.</p>}
        <PendingOrders />
        {openTrades.map((trade) => {
          const s = engine.getState(trade.symbol);
          const dec = s?.decimals ?? 5;
          // Only a live price marks a trade; with the feed down s.mid is the
          // simulated walk and its P&L would be invented.
          const livePrice = engine.lastLivePrice(s);
          const mark = livePrice ?? trade.entry;
          const live = engine.pnlAt(trade, mark);
          const pips = +live.pips.toFixed(1);
          const pnl = +live.pnl.toFixed(2);
          const dir = trade.side === 'BUY' ? 1 : -1;
          // A trailing trade has no target: progress reads against the first stop's distance × 2.
          const span = (trade.tp > 0 ? Math.abs(trade.tp - trade.entry) : 2 * Math.abs(trade.entry - (trade.context?.initialSl ?? trade.sl))) || 1;
          const frac = Math.min(1, Math.max(0, ((mark - trade.entry) * dir) / span));
          const pip = engine.pipFor(trade.symbol);
          const SideIcon = trade.side === 'BUY' ? ArrowUpRight : ArrowDownRight;
          return (
            <div className="sig-row" key={trade.id}>
              <div className="sig-row-head">
                <span className={`ot-side sm ${trade.side === 'BUY' ? 'up' : 'dn'}`}>
                  <SideIcon size={13} /><b>{trade.side}</b>
                </span>
                <b className="sig-row-sym">{trade.symbol}</b>
                <span className="panel-sub">{trade.source || 'Manual'} · {trade.id}</span>
                {livePrice != null ? (
                  <span className={`num ${pips >= 0 ? 'up' : 'down'}`} style={{ marginLeft: 'auto' }}>
                    {pips >= 0 ? '+' : ''}{pips}p · {pnl >= 0 ? '+' : '-'}${Math.abs(pnl).toFixed(2)}
                  </span>
                ) : <span className="num dim" style={{ marginLeft: 'auto' }}>no live price</span>}
              </div>
              <div className="ot-levels">
                <div className="ot-box"><span>Entry</span><b>{fmt(trade.entry, dec)}</b></div>
                <div className="ot-box"><span>Stop Loss</span><b className="dn">{fmt(trade.sl, dec)}</b></div>
                <div className="ot-box"><span>Take Profit</span><b className="up">{trade.tp > 0 ? fmt(trade.tp, dec) : 'Trailing'}</b></div>
              </div>
              <div className="sig-prog"><i style={{ width: `${Math.round(frac * 100)}%` }} /></div>
              <div className="sig-row-foot">
                {livePrice != null && trade.tp > 0 && <span>to TP {(Math.abs(trade.tp - mark) / pip).toFixed(1)}p</span>}
                {livePrice != null && <span>to SL {(Math.abs(trade.sl - mark) / pip).toFixed(1)}p</span>}
                <span>opened {timeAgo(trade.openedAt)}</span>
                <span>{Number(trade.lots || 0).toFixed(4)} lots</span>
                <span>{livePrice != null ? `live ${fmt(livePrice, dec)}` : 'price unavailable'}</span>
              </div>
              <div className="sig-row-actions">
                <button className="btn ghost sm" disabled={closingId === trade.id} onClick={() => closePosition('trade', trade)}>
                  {closingId === trade.id ? <Loader2 size={12} className="spin" /> : <X size={12} />} Close trade
                </button>
                <button
                  className="btn ghost sm"
                  disabled={busy || closingId === trade.id}
                  onClick={() => { setSwitchChoice('ai'); setSwitchOpen(switchOpen === trade.id ? null : trade.id); }}
                >
                  <RefreshCw size={12} /> Switch strategy
                </button>
              </div>
              {switchPanel('trade', trade)}
            </div>
          );
        })}
      </section>

      <section className="panel sig-active rise" style={{ animationDelay: '100ms' }}>
        <div className="panel-head">
          <span className="panel-title"><Radio size={14} /> Active signals</span>
          <span className="panel-sub">
            {liveSigs.length} live · held until TP, SL, manual or weekend close
            {weekend ? ' — crypto signals keep running through the weekend' : ''}
          </span>
        </div>
        {liveSigs.length === 0 && (
          <p className="sig-note">
            No active signals right now. Generate one above — it stays live here and on the chart
            until its TP, SL, manual or weekend close. After a TP or SL, the desk reads that pair again when the next bar closes.
          </p>
        )}
        {pendingSignals().map((p) => (
          <p className="sig-note" key={`pending-${p.symbol}`}>
            <Clock size={12} /> {p.symbol}: next read when the current {p.tf} bar closes.
          </p>
        ))}
        {liveSigs.map((sig) => {
          const prog = signalProgress(sig);
          const SideIcon = sig.side === 'LONG' ? ArrowUpRight : ArrowDownRight;
          const toTp = prog.mid == null ? null : (Math.abs(sig.tp - prog.mid) / prog.pip).toFixed(1);
          const toSl = prog.mid == null ? null : (Math.abs(sig.sl - prog.mid) / prog.pip).toFixed(1);
          return (
            <div className="sig-row" key={sig.id}>
              <div className="sig-row-head">
                <span className={`ot-side sm ${sig.side === 'LONG' ? 'up' : 'dn'}`}>
                  <SideIcon size={13} /><b>{sig.side}</b>
                </span>
                <b className="sig-row-sym">{sig.symbol}</b>
                <span className="panel-sub">
                  {sig.tf} · {sig.mode === 'my' ? 'my strategy' : 'AI best'} · R:R {rrLabel(sig.rr)}
                </span>
                {sig.reversal && (
                  <span className={`rev-chip ${sig.reversal.side === 'LONG' ? 'up' : 'dn'}`} title={sig.reversal.label}>
                    <RotateCcw size={10} /> Reversal
                  </span>
                )}
                <span className={`num ${prog.pips >= 0 ? 'up' : 'down'}`} style={{ marginLeft: 'auto' }}>
                  {prog.pips >= 0 ? '+' : ''}{prog.pips} pips
                </span>
              </div>
              <div className="ot-levels">
                <div className="ot-box">
                  <span>Entry</span>
                  <b>{fmt(sig.entry, sig.decimals)}</b>
                </div>
                <div className="ot-box">
                  <span>Stop Loss</span>
                  <b className="dn">{fmt(sig.sl, sig.decimals)}</b>
                </div>
                <div className="ot-box">
                  <span>Take Profit</span>
                  <b className="up">{fmt(sig.tp, sig.decimals)}</b>
                </div>
              </div>
              <div className="sig-prog"><i style={{ width: `${Math.round(prog.frac * 100)}%` }} /></div>
              <div className="sig-row-foot">
                {toTp != null && <span>to TP {toTp}p</span>}
                {toSl != null && <span>to SL {toSl}p</span>}
                <span>opened {timeAgo(sig.createdAt)}</span>
                <span>TP, SL, manual or weekend close</span>
                <span>{prog.mid != null ? `live ${fmt(prog.mid, prog.decimals)}` : 'price unavailable'}</span>
              </div>
              <div className="sig-row-actions">
                <button className="btn ghost sm" disabled={closingId === sig.id} onClick={() => closePosition('signal', sig)}>
                  {closingId === sig.id ? <Loader2 size={12} className="spin" /> : <X size={12} />} Close signal
                </button>
                <button
                  className="btn ghost sm"
                  disabled={busy || closingId === sig.id}
                  onClick={() => { setSwitchChoice('ai'); setSwitchOpen(switchOpen === sig.id ? null : sig.id); }}
                >
                  <RefreshCw size={12} /> Switch strategy
                </button>
              </div>
              {switchPanel('signal', sig)}
            </div>
          );
        })}
        {outcomes.length > 0 && (
          <div className="sig-outcomes">
            <span className="sig-outcomes-k"><History size={11} /> recent results</span>
            {outcomes.map((o) => (
              <span key={`${o.id}-${o.closedAt}`} className={`sig-outcome ${o.status}`}>
                {o.symbol} {o.status === 'weekend' ? 'WEEKEND CLOSE' : o.status === 'manual' ? 'MANUAL CLOSE' : o.status.toUpperCase()} {o.pips >= 0 ? '+' : ''}{o.pips}p · {timeAgo(o.closedAt)}
              </span>
            ))}
          </div>
        )}
      </section>

      {result && !closed.closed && (
        <section className="panel open-trade rise" style={{ animationDelay: '140ms' }}>
          <div className="panel-head">
            <span className="panel-title">{result.side === 'WAIT' ? 'No trade' : 'Open Trade'} — {result.symbol}</span>
            <span className="panel-sub">
              {result.tf} · {result.mode === 'my' ? strategyName : 'AI Best Strategy'}
              {result.rule ? ` · ${result.rule.name}` : ''}{result.simulated ? ' · rules only' : ` · reviewed by ${settings.aiModel || 'the AI model'}`}
            </span>
          </div>
          <div className="ot-body">
            <div className={`ot-side ${result.side === 'LONG' ? 'up' : result.side === 'SHORT' ? 'dn' : 'wait'}`}>
              <WaitIcon size={22} />
              <b>{result.side}</b>
            </div>
            <div className="ot-levels">
              <div className="ot-box">
                <span>Entry</span>
                <b>{fmt(result.entry, result.decimals)}</b>
              </div>
              <div className="ot-box">
                <span>Stop Loss</span>
                <b className="dn">{result.sl == null ? '—' : fmt(result.sl, result.decimals)}</b>
              </div>
              <div className="ot-box">
                <span>Take Profit</span>
                <b className="up">{result.tp == null ? '—' : fmt(result.tp, result.decimals)}</b>
              </div>
            </div>
          </div>
          <div className="ot-foot">
            {result.rr != null && <div className="ot-rr">R : R <b>{rrLabel(result.rr)}</b></div>}
            {result.reversal && (
              <div className={`rev-chip ${result.reversal.side === 'LONG' ? 'up' : 'dn'}`}>
                <RotateCcw size={11} /> {result.reversal.label}
              </div>
            )}
            <div className="reason-chips">
              {result.reasons.slice(0, 6).map((r, i) => <span key={`${i}-${r}`} className="chip">{r}</span>)}
            </div>
          </div>
          {result.summary && <p className="sig-note">{result.summary}</p>}
          {result.note && <p className="sig-note">{result.note}</p>}
          {newsContextText(result.news) && <p className="sig-note">{newsContextText(result.news)}</p>}
          {(result.record || result.side !== 'WAIT') && (
            <p className={`sig-note${result.record?.verdict === 'losing' ? ' warn' : ''}`}>{recordText(result.record)}</p>
          )}
          {result.aiError && <p className="sig-note warn">The AI model did not answer. {result.aiError}</p>}
        </section>
      )}

      <section className="panel">
        <div className="panel-head">
          <span className="panel-title">Market research — {pair}</span>
          <button className="btn ghost sm" disabled={!!scan?.running} onClick={runScan}>
            {scan?.running ? `Testing… ${scan.done ?? 0}/${scan.total ?? ''}` : `Test every rule on ${pair}`}
          </button>
        </div>
        <p className="sig-note">{studyNote(pair, effTf)}</p>
        {!scan && (
          <p className="sig-note">
            Runs each rule the desk knows on {pair}, long and short apart, over the longest history there is
            (1H, 4H and daily; years for FX and metals), with spread, slippage and the stop floor as live.
          </p>
        )}
        {scan?.error && <p className="sig-note warn">{scan.error}</p>}
        {scan?.rows && scan.symbol === pair && (
          <>
            <table className="ww-table">
              <thead>
                <tr><th>Rule</th><th>TF</th><th>Side</th><th>Trades</th><th>Won</th><th>R a trade</th><th>t</th><th>Recent 30%</th><th>History</th></tr>
              </thead>
              <tbody>
                {(scan.all ? scan.rows : scan.rows.slice(0, 12)).map((r) => (
                  <tr key={`${r.tf}-${r.setup}-${r.side}`}>
                    <td>{r.name}</td><td>{r.tf}</td><td>{r.side}</td><td>{r.count}</td>
                    <td>{r.count ? `${Math.round(r.winRate * 100)}%` : '—'}</td>
                    <td className={r.avgR > 0 ? 'up' : 'dn'}>{r.count ? `${r.avgR >= 0 ? '+' : ''}${r.avgR.toFixed(2)}` : '—'}</td>
                    <td>{r.t.toFixed(1)}</td>
                    <td className={r.held.avgR > 0 ? 'up' : 'dn'}>{r.held.count ? `${r.held.avgR >= 0 ? '+' : ''}${r.held.avgR.toFixed(2)} (${r.held.count})` : '—'}</td>
                    <td>{r.days >= 730 ? `${(r.days / 365.25).toFixed(1)} y` : `${r.days} d`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!scan.all && scan.rows.length > 12 && (
              <button className="btn ghost sm" onClick={() => setScan({ ...scan, all: true })}>Show all {scan.rows.length}</button>
            )}
            <p className="sig-note">{scanNote(scan.rows)}</p>
          </>
        )}
      </section>

      {toast && <div className="toast" role="status"><Check size={14} /> {toast}</div>}
    </div>
  );
}
