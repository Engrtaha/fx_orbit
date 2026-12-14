import { useEffect, useState } from 'react';
import { PROP_PRESETS, propCheck } from '../utils/propFirm';
import { money, signed } from '../utils/format';
import { ArchiveNotice } from '../components/shared';
import { readNumber, MAX_RISK_PCT } from '../utils/fields';
import { useToast } from '../utils/useToast';
import { Pencil, Save, X, Check, RotateCcw } from 'lucide-react';
import { engine, fmt } from '../data/marketEngine';
import { loadSettings, saveSettings, subscribeSettings, accountBalance, inAccount } from '../data/settings';


const day = (ms) => new Date(ms).toISOString().slice(0, 10);

function computeStats(settings = loadSettings()) {
  const trades = engine.getTrades();
  const allClosed = trades.filter((t) => t.status === 'closed');
  // Only the current account's trades: older archive rows (sized before risk
  // sizing, when one trade could out-size the deposit) stay in History.
  const closed = allClosed.filter((t) => inAccount(t, settings));
  const open = trades.filter((t) => t.status === 'open');
  const wins = closed.filter((t) => t.pnl > 0);
  const losses = closed.filter((t) => t.pnl <= 0);
  const netPnl = closed.reduce((a, t) => a + t.pnl, 0);
  const grossProfit = wins.reduce((a, t) => a + t.pnl, 0);
  const grossLoss = losses.reduce((a, t) => a + t.pnl, 0);

  let unrealized = 0;
  for (const t of open) {
    // A simulated mark is not a price the trade could close at.
    const price = engine.lastLivePrice(engine.getState(t.symbol));
    if (price == null) continue;
    unrealized += engine.pnlAt(t, price).pnl;
  }

  const weekStart = new Date();
  weekStart.setUTCHours(0, 0, 0, 0);
  weekStart.setUTCDate(weekStart.getUTCDate() - weekStart.getUTCDay());
  const weekAgo = weekStart.getTime();

  const best = closed.reduce((a, t) => (!a || t.pnl > a.pnl ? t : a), null);
  const worst = closed.reduce((a, t) => (!a || t.pnl < a.pnl ? t : a), null);

  return {
    winCount: wins.length,
    lossCount: losses.length,
    closedCount: closed.length,
    openCount: open.length,
    winRate: closed.length ? wins.length / closed.length : 0,
    netPnl: +netPnl.toFixed(2),
    grossProfit: +grossProfit.toFixed(2),
    grossLoss: +grossLoss.toFixed(2),
    unrealized: +unrealized.toFixed(2),
    avgWin: wins.length ? +(grossProfit / wins.length).toFixed(2) : 0,
    avgLoss: losses.length ? +(grossLoss / losses.length).toFixed(2) : 0,
    weekPnl: +closed.filter((t) => (t.closedAt ?? 0) >= weekAgo).reduce((a, t) => a + t.pnl, 0).toFixed(2),
    thisWeek: trades.filter((t) => (t.openedAt ?? 0) >= weekAgo).length,
    recentClosed: [...closed].sort((a, b) => (b.closedAt ?? 0) - (a.closedAt ?? 0)).slice(0, 6),
    best,
    worst,
    excluded: allClosed.length - closed.length,
  };
}

function Donut({ wins, losses, winRate }) {
  const total = wins + losses;
  const frac = total ? wins / total : 0.5;
  const R = 70;
  const C = 2 * Math.PI * R;
  return (
    <svg viewBox="0 0 200 200" className="donut" role="img" aria-label={`Win ${wins} / Loss ${losses}`}>
      <g transform="rotate(-90 100 100)">
        <circle cx="100" cy="100" r={R} fill="none" stroke="#2dd4a7" strokeWidth="26"
          strokeDasharray={`${frac * C} ${C}`} />
        <circle cx="100" cy="100" r={R} fill="none" stroke="#fb4b6a" strokeWidth="26"
          strokeDasharray={`${(1 - frac) * C} ${C}`} strokeDashoffset={-frac * C} />
      </g>
      <text x="100" y="96" textAnchor="middle" className="donut-pct">{Math.round(winRate * 100)}%</text>
      <text x="100" y="118" textAnchor="middle" className="donut-cap">win rate</text>
    </svg>
  );
}

export default function PortfolioPage() {
  const [settings, setSettings] = useState(() => loadSettings());
  const [stats, setStats] = useState(computeStats);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ initialBalance: 100, riskPerTrade: 2, defaultPair: 'XAU/USD' });
  const [toast, notify] = useToast(2600);

  // Closed-trade numbers move only with the book; unrealized P&L moves with
  // price, so ticks recompute only while a trade is open.
  useEffect(() => {
    let seen = engine.tradesVersion;
    return engine.subscribe(() => {
      const changed = engine.tradesVersion !== seen;
      seen = engine.tradesVersion;
      if (changed || engine.getTrades().some((t) => t.status === 'open')) setStats(computeStats());
    });
  }, []);
  useEffect(() => subscribeSettings((next) => { setSettings(next); setStats(computeStats(next)); }), []);
  // The 7-day window moves with the clock, not only with trades.
  useEffect(() => {
    const id = setInterval(() => setStats(computeStats()), 60_000);
    return () => clearInterval(id);
  }, []);

  const baseInitial = +settings.initialBalance;
  const previewInitial = editing ? Math.max(0, +draft.initialBalance || 0) : baseInitial;
  // Balance is the user's anchor plus realized P&L, which changes when a trade
  // hits TP/SL, closes manually or closes for the weekend. Editing previews the anchor only.
  const balance = accountBalance({ initialBalance: previewInitial }, stats.netPnl);
  const totalPnl = stats.netPnl;
  const enabled = engine.getSnapshot();

  const startEdit = () => {
    setDraft({
      initialBalance: settings.initialBalance,
      riskPerTrade: settings.riskPerTrade,
      defaultPair: settings.defaultPair,
    });
    setEditing(true);
  };

  // History is never deleted: starting fresh only moves the anchor, so trades
  // closed before now stop counting toward the balance and stats.
  const startFresh = () => {
    if (!window.confirm('Start the account from now? Trades closed before now stop counting toward the balance and stats. '
      + 'History is kept, but the app has no button to undo this.')) return;
    saveSettings({ accountSince: Date.now() });
    notify('Account restarted — only trades closed from now count toward the balance');
  };

  const saveAccount = () => {
    const initial = readNumber(draft.initialBalance, 1, 1e9);
    const risk = readNumber(draft.riskPerTrade, 0.1, MAX_RISK_PCT);
    if (initial == null || risk == null) {
      notify(`${initial == null ? 'Initial balance' : 'Risk per trade'} needs a number — nothing was saved`);
      return;
    }
    saveSettings({ initialBalance: initial, riskPerTrade: risk, defaultPair: draft.defaultPair });
    setEditing(false);
    notify('Portfolio updated');
  };

  return (
    <div className="page portfolio-page">
      <ArchiveNotice />
      <div className="pf-head">
        <button className="btn ghost sm" onClick={editing ? () => setEditing(false) : startEdit}>
          {editing ? <><X size={13} /> Cancel</> : <><Pencil size={13} /> Edit</>}
        </button>
      </div>

      <section className="panel portfolio-summary rise">
        <div className="pf-stat">
          <div className="k">Balance</div>
          <div className="v">{money(balance)}</div>
          <div className={`d ${stats.unrealized >= 0 ? 'up' : 'dn'}`}>{signed(stats.unrealized)} floating</div>
        </div>
        <div className="pf-stat">
          <div className="k">Total P&amp;L</div>
          <div className={`v ${totalPnl >= 0 ? 'up' : 'dn'}`}>{signed(totalPnl)}</div>
          <div className="d">
            {signed(stats.weekPnl)} this week · initial {money(previewInitial)}
            {+settings.accountSince ? ` · since ${day(+settings.accountSince)}` : ''}
          </div>
        </div>
        <div className="pf-stat">
          <div className="k">Win Rate</div>
          <div className="v">{Math.round(stats.winRate * 100)}%</div>
          <div className="d">{stats.winCount}W / {stats.lossCount}L of {stats.closedCount} closed</div>
        </div>
        <div className="pf-stat">
          <div className="k">Open Trades</div>
          <div className="v">{stats.openCount}</div>
          <div className="d">{stats.thisWeek} opened this week</div>
        </div>
      </section>

      {editing && (
        <section className="panel settings-section pf-edit rise">
          <div className="field-row">
            <div className="field">
              <label>Initial Balance ($)</label>
              <input aria-label="Initial Balance ($)" className="inp" type="number" min="0" step="1"
                value={draft.initialBalance}
                onChange={(e) => setDraft({ ...draft, initialBalance: e.target.value })} />
            </div>
            <div className="field">
              <label>Risk Per Trade (%)</label>
              <input aria-label="Risk Per Trade (%)" className="inp" type="number" min="0.1" max="10" step="0.1"
                value={draft.riskPerTrade}
                onChange={(e) => setDraft({ ...draft, riskPerTrade: e.target.value })} />
            </div>
            <div className="field">
              <label>Active Pair</label>
              <select aria-label="Active Pair" className="inp" value={draft.defaultPair}
                onChange={(e) => setDraft({ ...draft, defaultPair: e.target.value })}>
                {enabled.map((p) => <option key={p.symbol} value={p.symbol}>{p.symbol}</option>)}
              </select>
            </div>
          </div>
          <p className="field-hint">
            Balance is not editable — it is your initial balance plus realized trade P&amp;L:
            {' '}{money(previewInitial)} + {signed(stats.netPnl)} = <b>{money(balance)}</b>.
            After saving it moves only as trades hit TP/SL, close manually or close for the weekend.
          </p>
          <p className="field-hint">
            {+settings.accountSince
              ? `Counting trades closed since ${day(+settings.accountSince)}`
              : 'Counting every trade in the archive'}
            {stats.excluded > 0 ? ` — ${stats.excluded} older trade${stats.excluded === 1 ? '' : 's'} kept in History but not counted.` : '.'}
            {' '}Start fresh to measure this deposit only against trades you take from now on.
          </p>
          <div className="btn-row">
            <button className="btn primary" onClick={saveAccount}><Save size={14} /> Save Changes</button>
            <button className="btn ghost" onClick={startFresh}><RotateCcw size={14} /> Start account from now</button>
          </div>
        </section>
      )}

      <div className="portfolio-grid">
        <section className="panel settings-section rise" style={{ animationDelay: '60ms' }}>
          <div className="panel-head">
            <span className="panel-title">Win / Loss Breakdown</span>
            <span className="panel-sub">all closed trades</span>
          </div>
          <div className="donut-wrap">
            <Donut wins={stats.winCount} losses={stats.lossCount} winRate={stats.winRate} />
            <div className="donut-legend">
              <span className="legend-item win"><i /> Wins ({stats.winCount})</span>
              <span className="legend-item loss"><i /> Losses ({stats.lossCount})</span>
            </div>
          </div>
          <div className="account-rows pf-breakdown">
            <div className="account-row">
              <span className="k">Gross profit</span>
              <b className="v up">{signed(stats.grossProfit)}</b>
            </div>
            <div className="account-row">
              <span className="k">Gross loss</span>
              <b className="v dn">{signed(stats.grossLoss)}</b>
            </div>
            <div className="account-row">
              <span className="k">Avg winning trade</span>
              <b className="v up">{signed(stats.avgWin)}</b>
            </div>
            <div className="account-row">
              <span className="k">Avg losing trade</span>
              <b className="v dn">{signed(stats.avgLoss)}</b>
            </div>
            <div className="account-row">
              <span className="k">Net P&amp;L</span>
              <b className={`v ${stats.netPnl >= 0 ? 'up' : 'dn'}`}>{signed(stats.netPnl)}</b>
            </div>
          </div>
        </section>

        <section className="panel settings-section rise" style={{ animationDelay: '120ms' }}>
          <div className="panel-head">
            <span className="panel-title">Account Info</span>
          </div>
          <div className="account-rows">
            <div className="account-row">
              <span className="k">Active Pair</span>
              <b className="v">{settings.defaultPair}</b>
            </div>
            <div className="account-row">
              <span className="k">Strategy</span>
              <b className="v">{settings.activeStrategy || 'None — analyze one on the Strategies page'}</b>
            </div>
            <div className="account-row">
              <span className="k">Risk per Trade</span>
              <b className="v">{settings.riskPerTrade}%</b>
            </div>
            <div className="account-row">
              <span className="k">Best Trade</span>
              <b className="v up">{stats.best ? `${stats.best.symbol} · ${signed(stats.best.pnl)}` : '—'}</b>
            </div>
            <div className="account-row">
              <span className="k">Worst Trade</span>
              <b className="v dn">{stats.worst ? `${stats.worst.symbol} · ${signed(stats.worst.pnl)}` : '—'}</b>
            </div>
            <div className="account-row">
              <span className="k">Trades This Week</span>
              <b className="v">{stats.thisWeek}</b>
            </div>
            <div className="account-row">
              <span className="k">Open Trades</span>
              <b className="v">{stats.openCount}</b>
            </div>
          </div>
        </section>
      </div>

      <section className="panel settings-section pf-recent rise" style={{ animationDelay: '180ms' }}>
        <div className="panel-head">
          <div className="head-col">
            <span className="panel-title">Recent Closed Trades</span>
            <span className="panel-sub">latest outcomes driving these numbers</span>
          </div>
        </div>
        {stats.recentClosed.length === 0 ? (
          <p className="dim empty">No closed trades yet.</p>
        ) : (
          <table className="watch">
            <thead>
              <tr>
                <th>Pair</th>
                <th>Side</th>
                <th>Entry</th>
                <th>Exit</th>
                <th>Pips</th>
                <th>P&amp;L</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {stats.recentClosed.map((t) => {
                const dec = engine.getState(t.symbol)?.decimals ?? 5;
                return (
                  <tr key={t.id}>
                    <td className="pair-cell"><b>{t.symbol}</b></td>
                    <td className={t.side === 'BUY' ? 'up' : 'dn'}>{t.side}</td>
                    <td className="num">{fmt(t.entry, dec)}</td>
                    <td className="num">{fmt(t.exit, dec)}</td>
                    <td className={`num ${t.pips >= 0 ? 'up' : 'dn'}`}>{t.pips > 0 ? '+' : ''}{t.pips}</td>
                    <td className={`num ${t.pnl >= 0 ? 'up' : 'dn'}`}>{signed(t.pnl)}</td>
                    <td><span className={`result-badge ${t.pnl > 0 ? 'win' : 'loss'}`}>{t.pnl > 0 ? 'WIN' : 'LOSS'}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <PropFirmPanel settings={settings} />

      {toast && <div className="toast" role="status"><Check size={14} /> {toast}</div>}
    </div>
  );
}

// The current account's closed trades against a funded-account challenge.
function PropFirmPanel({ settings }) {
  const [preset, setPreset] = useState(Object.keys(PROP_PRESETS)[0]);
  const rules = { balance: Number(settings.initialBalance) || 0, ...PROP_PRESETS[preset] };
  // Cheap over a few thousand trades; the parent re-renders when one closes.
  const result = propCheck(engine.accountTrades(settings), rules);
  return (
    <section className="panel rise prop-panel">
      <div className="panel-head">
        <span className="panel-title">Prop-firm challenge check</span>
        <select className="inp sm" aria-label="Challenge rules" value={preset} onChange={(e) => setPreset(e.target.value)}>
          {Object.keys(PROP_PRESETS).map((k) => <option key={k}>{k}</option>)}
        </select>
      </div>
      <p className={`prop-status ${result.status.replace(' ', '-')}`} role="status">
        <b>{result.status.toUpperCase()}</b> — {result.reason}
      </p>
      <p className="dim prop-rules">
        Target {rules.target}% · daily loss {rules.dailyLoss}% · {rules.trailing ? 'trailing' : 'maximum'} loss {rules.maxLoss}% ·
        at least {rules.minDays} trading days · on ${rules.balance.toLocaleString()} from the account start.
        {result.days != null && ` So far: ${result.gainPct >= 0 ? '+' : ''}${result.gainPct}% over ${result.days} day${result.days === 1 ? '' : 's'}.`}
        {' '}Checked on closed trades (days start at midnight Prague time), so an open trade's worst moment inside a day is not seen.
      </p>
    </section>
  );
}
