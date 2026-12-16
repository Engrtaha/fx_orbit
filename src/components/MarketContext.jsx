import { useEffect, useState } from 'react';
import { fetchContext } from '../data/tvClient';
import { loadSettings, subscribeSettings } from '../data/settings';
import { big, carryOf, cotText, day, pct } from '../utils/marketContext';

// One line under the chart with what the candles do not show (server/marketData.js):
// crypto — funding rate, open interest and the share of Bybit accounts long;
// forex and metals — the carry from the policy rates in Settings, where large
// speculators stand in the CFTC's weekly report, and the share of OANDA
// clients long (with an OANDA token). Context, not a signal.
const GROUPS = new Set(['Crypto', 'Major', 'Cross', 'Exotic', 'Metal']);
const REFRESH_MS = 60_000;

export default function MarketContext({ symbol, group }) {
  const [ctx, setCtx] = useState(null);
  const [rates, setRates] = useState(() => loadSettings().policyRates);
  useEffect(() => subscribeSettings((s) => setRates(s.policyRates)), []);
  const on = GROUPS.has(group);
  useEffect(() => {
    if (!on) return undefined;
    let live = true;
    const load = () => fetchContext(`/api/context?symbol=${encodeURIComponent(symbol)}`)
      .then((r) => { if (live) setCtx(r.ok ? r : null); }, () => { if (live) setCtx(null); });
    load();
    const id = setInterval(load, REFRESH_MS);
    return () => { live = false; clearInterval(id); };
  }, [on, symbol]);
  if (!on) return null;

  const bits = [];
  const d = ctx?.derivs;
  if (d && !d.error) {
    if (Number.isFinite(d.funding)) {
      bits.push(<span key="f" className={d.funding >= 0 ? 'up' : 'dn'}
        title={`What longs pay shorts every ${d.fundingHours} hours on Bybit's perpetual (negative: shorts pay). High and positive means a crowded long.`}>
        Funding {pct(d.funding, 4)} / {d.fundingHours} h ({pct(d.fundingYear)} a year)
      </span>);
    }
    if (d.oiValue) {
      bits.push(<span key="oi" title="Open interest: the value of all open Bybit perpetual positions. Rising with the price means new money behind the move.">
        Open interest ${big(d.oiValue)}{Number.isFinite(d.oiChange) ? `, ${pct(d.oiChange)} in 24 h` : ''}
      </span>);
    }
    if (Number.isFinite(d.longShare)) {
      bits.push(<span key="ls" title="Share of Bybit accounts holding a long on this perpetual (by accounts, not size). Crowds are often on the wrong side at turns.">
        {Math.round(d.longShare * 100)}% of Bybit accounts long
      </span>);
    }
  }
  const carry = group !== 'Crypto' ? carryOf(symbol, rates) : null;
  if (carry) {
    bits.push(<span key="c" className={carry.gap >= 0 ? 'up' : 'dn'}
      title={`Policy rates from Settings: ${carry.base} ${carry.rb}%, ${carry.quote} ${carry.rq}%. A buy earns the gap each night before the broker's markup; a sell pays it.`}>
      Carry for a buy {carry.gap >= 0 ? '+' : ''}{carry.gap.toFixed(2)}% a year
    </span>);
  }
  const real = ctx?.real;
  if (real) {
    const gap = +(real.base.real - real.quote.real).toFixed(2);
    const line = (r) => `${r.ccy} ${r.policy}% policy - ${r.inflation}% inflation (${r.month}) = ${r.real}%`;
    bits.push(<span key="real" className={gap >= 0 ? 'up' : 'dn'}
      title={`Real interest rates from the BIS: ${line(real.base)}; ${line(real.quote)}. Money tends to favour the currency with the higher real rate over months, not days.`}>
      Real rate gap {gap >= 0 ? '+' : ''}{gap.toFixed(2)}%
    </span>);
  }
  const cot = ctx?.cot;
  const cotLines = [cot?.base, cot?.quote].filter(Boolean);
  if (cotLines.length) {
    bits.push(<span key="cot" title={'Large speculators in the CFTC\'s weekly report (futures against the US dollar; USD is the dollar index). '
      + `Released on Fridays for the Tuesday before. Where this week sits in the last 6 months: ${cotLines.map((c) => `${c.ccy} ${c.rank == null ? '—' : `${Math.round(c.rank * 100)}%`}`).join(', ')}.`}>
      COT {day(cotLines[0].date)}: {cotLines.map(cotText).join(' · ')}
    </span>);
  }
  const crowd = ctx?.crowd;
  if (crowd && Number.isFinite(crowd.longShare)) {
    bits.push(<span key="crowd" title="Share of OANDA clients' open positions that are long (by count), updated every 20 minutes. Retail crowds are often wrong at turns.">
      {Math.round(crowd.longShare * 100)}% of OANDA clients long
    </span>);
  }
  if (!bits.length) return null;
  return (
    <div className="chart-context num" aria-label="Market context">
      {bits.flatMap((b, i) => (i ? [<span key={`s${i}`} className="dim" aria-hidden="true">·</span>, b] : [b]))}
    </div>
  );
}
