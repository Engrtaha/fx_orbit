import { useEffect, useRef, useState } from 'react';
import { ClipboardCheck, X } from 'lucide-react';
import { engine, fmt } from '../data/marketEngine';
import { loadSettings } from '../data/settings';
import { leakLine } from '../utils/leaks';

// Pre-trade checklist: the trader's own rules (Settings → Trading Preferences),
// each ticked before a paper trade from the chart's position tool opens. Only
// hand-placed trades pass through here; signals and armed strategies do not.
// pending: the entry price of a waiting order; null trades at the market.
export default function ChecklistDialog({ symbol, side, plan, pending = null, onCancel, onConfirm }) {
  const [rules] = useState(() => loadSettings().checklist ?? []);
  const [ticked, setTicked] = useState(() => rules.map(() => false));
  const first = useRef(null);
  const refusal = pending != null ? engine.orderRefusal(symbol, side, pending) : engine.entryRefusal(symbol, side, 'Manual');
  const ready = ticked.every(Boolean) && !refusal;
  const [tilt] = useState(() => engine.tilt());
  const [leak] = useState(() => engine.leakFor(symbol, side, 'Manual'));

  useEffect(() => {
    first.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  return (
    <div className="td-overlay" onClick={onCancel} role="presentation">
      <div className="td-modal panel checklist-modal" onClick={(e) => e.stopPropagation()}
        role="dialog" aria-modal="true" aria-label="Pre-trade checklist">
        <div className="td-head">
          <div className="td-title"><ClipboardCheck size={16} /> <b>Before this trade</b></div>
          <button type="button" className="td-close" onClick={onCancel} aria-label="Close"><X size={16} /></button>
        </div>
        <p className="checklist-plan">
          Paper {side} {symbol} {pending != null ? `${engine.orderKind(symbol, side, pending) ?? 'order'} at ${fmt(pending, engine.getState(symbol)?.decimals ?? 5)}` : 'at the market price now'} · stop {fmt(plan.slPips, 1)} pips · target {fmt(plan.tpPips, 1)} pips
          (1:{fmt(plan.rr, 2)}) · {fmt(plan.lots, 3)} lots from your risk per trade.
          {pending != null
            ? ' It waits on the chart until the price gets there. If FX Orbit is closed at that moment, it is filled at that time and price when you open it again. Lots are set at the fill.'
            : ' The box\'s distances are used; the fill is the live price, not the drawn entry.'}
        </p>
        {rules.length ? (
          <ul className="checklist-rules">
            {rules.map((r, k) => (
              <li key={k}>
                <label>
                  <input ref={k === 0 ? first : null} type="checkbox" checked={ticked[k]}
                    onChange={(e) => setTicked((t) => t.map((v, i) => (i === k ? e.target.checked : v)))} />
                  {r}
                </label>
              </li>
            ))}
          </ul>
        ) : (
          <p className="dim">No checklist yet. Add your rules in Settings → Trading Preferences, one per line.</p>
        )}
        {tilt.score > 0 && (
          <div className={`tilt-box${tilt.score >= 60 ? ' hot' : ''}`}>
            <span>Tilt meter</span>
            <meter min="0" max="100" low="35" high="60" optimum="0" value={tilt.score} aria-label={`Tilt meter ${tilt.score} of 100`} />
            <b>{tilt.score}</b>
            <span className="dim">{tilt.streak ? `${tilt.streak} loss${tilt.streak === 1 ? '' : 'es'} in a row · ` : ''}{tilt.today} placed by hand today</span>
            {tilt.warnings.map((w) => <p key={w} className="tilt-warn">{w}</p>)}
          </div>
        )}
        {leak && (
          <p className="tilt-box hot leak-warn" role="status">
            This trade falls in a solid leak from your journal: {leakLine(leak)}.
          </p>
        )}
        {refusal && <p className="checklist-refusal" role="status">Cannot open now: {refusal}.</p>}
        <div className="checklist-actions">
          <button type="button" className="btn ghost sm" onClick={onCancel}>Cancel</button>
          <button type="button" className="btn primary sm" disabled={!ready} onClick={onConfirm}
            ref={rules.length ? null : first}>
            {pending != null ? `Place ${engine.orderKind(symbol, side, pending) ?? ''} order` : 'Open paper trade'}
          </button>
        </div>
      </div>
    </div>
  );
}
