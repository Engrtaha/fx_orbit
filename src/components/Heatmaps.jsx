import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { MASK, isPrivate } from '../utils/format';
import { dailyPnl, hourWeekdayGrid, monthWeeks } from '../utils/analytics';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const THIN = 3; // fewer trades than this in a slot: shown faded

// Green for gains, red for losses, stronger with size; the sign is always
// written too, so the colour is never the only cue.
const tint = (v, max) => {
  if (!v || !max) return undefined;
  const a = 0.12 + 0.55 * Math.min(1, Math.abs(v) / max);
  return v > 0 ? `rgba(45, 212, 167, ${a})` : `rgba(251, 75, 106, ${a})`;
};
const usd = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${isPrivate() ? MASK : `$${Math.abs(v).toFixed(Math.abs(v) >= 100 ? 0 : 2)}`}`;
const rText = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}R`;

// Daily P&L as a month calendar (UTC days, like the Weekly P&L panel).
export function PnlCalendar({ trades }) {
  const now = new Date();
  const [ym, setYm] = useState({ y: now.getUTCFullYear(), m: now.getUTCMonth() });
  const days = dailyPnl(trades);
  const weeks = monthWeeks(ym.y, ym.m);
  const inMonth = weeks.flat().filter(Boolean).map((k) => days.get(k)).filter(Boolean);
  const max = Math.max(0, ...inMonth.map((d) => Math.abs(d.pnl)));
  const total = inMonth.reduce((s, d) => s + d.pnl, 0);
  const n = inMonth.reduce((s, d) => s + d.n, 0);
  const step = (k) => setYm(({ y, m }) => ({ y: y + Math.floor((m + k) / 12), m: (m + k + 12) % 12 }));
  const today = now.toISOString().slice(0, 10);
  return (
    <div className="hm-cal">
      <div className="hm-cal-head">
        <button type="button" className="btn ghost sm" aria-label="Previous month" onClick={() => step(-1)}><ChevronLeft size={14} /></button>
        <b>{MONTHS[ym.m]} {ym.y}</b>
        <button type="button" className="btn ghost sm" aria-label="Next month" onClick={() => step(1)}><ChevronRight size={14} /></button>
        <span className={`num ${total > 0 ? 'up' : total < 0 ? 'down' : 'dim'}`}>{n ? `${usd(total)} from ${n} trade${n === 1 ? '' : 's'}` : 'no closed trades'}</span>
      </div>
      <table className="hm-cal-grid" aria-label={`Daily P&L, ${MONTHS[ym.m]} ${ym.y}`}>
        <thead><tr>{WEEK.map((d) => <th key={d} scope="col">{d}</th>)}</tr></thead>
        <tbody>
          {weeks.map((w) => (
            <tr key={w.find(Boolean)}>
              {w.map((k, i) => {
                if (!k) return <td key={`x${i}`} className="hm-empty" />;
                const d = days.get(k);
                const label = d ? `${k}: ${usd(d.pnl)} from ${d.n} trade${d.n === 1 ? '' : 's'}` : `${k}: no closed trades`;
                return (
                  <td key={k} className={k === today ? 'hm-today' : undefined} style={{ background: d ? tint(d.pnl, max) : undefined }} title={label} aria-label={label}>
                    <span className="hm-day">{Number(k.slice(8))}</span>
                    {d && <span className="hm-val num">{usd(d.pnl)}</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Average R by the UTC weekday and hour a trade opened.
export function HourGrid({ trades }) {
  const grid = hourWeekdayGrid(trades);
  const rows = [1, 2, 3, 4, 5, 6, 0]; // Monday first
  const cells = rows.flatMap((d) => grid[d].map((c, h) => ({ d, h, ...c, avg: c.n ? c.sum / c.n : null })));
  const total = cells.reduce((s, c) => s + c.n, 0);
  if (!total) return <div className="eq-empty">No closed trades with a stop yet — the grid fills as trades close.</div>;
  const solid = cells.filter((c) => c.n >= THIN).sort((a, b) => b.avg - a.avg);
  const slot = (c) => `${DAY_NAMES[c.d]} ${String(c.h).padStart(2, '0')}:00`;
  return (
    <div className="hm-hours">
      <table className="hm-hour-grid" aria-label="Average R by weekday and hour opened (UTC)">
        <thead>
          <tr><th />{Array.from({ length: 24 }, (_, h) => <th key={h} scope="col">{h % 3 === 0 ? String(h).padStart(2, '0') : ''}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((d) => (
            <tr key={d}>
              <th scope="row">{DAY_NAMES[d]}</th>
              {grid[d].map((c, h) => {
                const avg = c.n ? c.sum / c.n : null;
                const label = `${DAY_NAMES[d]} ${String(h).padStart(2, '0')}:00 UTC: ${c.n ? `${rText(avg)} average over ${c.n} trade${c.n === 1 ? '' : 's'}` : 'no trades'}`;
                return (
                  <td key={h} className={c.n && c.n < THIN ? 'hm-thin' : undefined} title={label} aria-label={label}
                    style={{ background: c.n ? tint(avg, 2) : undefined }} />
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hm-legend">
        <i className="hm-key dn" /> −2R <i className="hm-key zero" /> 0 <i className="hm-key up" /> +2R
        <span className="dim"> · faded: under {THIN} trades · hover a cell for its numbers</span>
      </p>
      {solid.length > 0 && (
        <p className="hm-note">
          Best slot <b className={solid[0].avg >= 0 ? 'up' : 'down'}>{slot(solid[0])} {rText(solid[0].avg)}</b> ({solid[0].n} trades)
          {solid.length > 1 && <>{' · '}worst <b className={solid.at(-1).avg >= 0 ? 'up' : 'down'}>{slot(solid.at(-1))} {rText(solid.at(-1).avg)}</b> ({solid.at(-1).n} trades)</>}
          . Small samples; a slot is a hint, not a rule.
        </p>
      )}
    </div>
  );
}
