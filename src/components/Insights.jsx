// History page: the leak finder (utils/leaks.js) and the Edge Score
// (utils/edgeScore.js), both from closed trades already in the journal.

import { useState } from 'react';
import { Gauge, SearchX } from 'lucide-react';
import { loadSettings, saveSettings } from '../data/settings';
import { LEAK_MIN } from '../utils/leaks';
import { R_MAX } from '../utils/tradeStats';
import { EDGE_MIN, EDGE_PARTS } from '../utils/edgeScore';

const r2 = (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}R`;

// out: findLeaks() result; e: edgeScore() result (both memoised by the page).
export function LeakFinder({ out, onShow }) {
  const { leaks, fresh, count } = out;
  const [guard, setGuard] = useState(() => loadSettings().leakGuard !== false);
  return (
    <section className="panel leak-panel rise">
      <div className="panel-head">
        <span className="panel-title"><SearchX size={14} /> Leak finder</span>
        <span className="panel-sub">groups that do worse than the rest of your trades</span>
      </div>
      {count < LEAK_MIN ? (
        <p className="dim empty">Needs {LEAK_MIN} closed trades with a stop; the journal has {count}.</p>
      ) : (
        <>
          {leaks.length === 0 && <p className="dim">No group of {LEAK_MIN} or more trades does clearly worse than the rest.</p>}
          <ol className="leak-list">
            {leaks.map((l) => (
              <li key={`${l.dim}-${l.key}`}>
                <b>{l.label}: {l.key}</b>
                <span className="num"> {l.n} trades, average <span className="down">{r2(l.avgR)}</span> against {r2(l.restAvgR)} for the rest</span>
                <span className={`leak-conf ${l.confidence}`} title={`Welch t ${l.t.toFixed(1)}`}>{l.confidence}</span>
                <span className="dim num"> · {l.costR.toFixed(1)}R behind the rest in total</span>
                {onShow && <button type="button" className="btn ghost sm" onClick={() => onShow(l.ids)}>Show trades</button>}
              </li>
            ))}
          </ol>
          {fresh.length > 0 && (
            <p className="leak-fresh">
              New in the last 30 days:{' '}
              {fresh.map((f, i) => (
                <span key={`${f.dim}-${f.key}`}>{i > 0 && '; '}<b>{f.label} {f.key}</b> {f.n} trades at <span className="down">{r2(f.avgR)}</span>
                  {f.prevAvgR == null ? ' (new)' : ` (was ${r2(f.prevAvgR)})`}</span>
              ))}
            </p>
          )}
        </>
      )}
      {out.outliers > 0 && (
        <p className="dim sweep-note">
          {out.outliers} trade{out.outliers === 1 ? '' : 's'} with a result beyond ±{R_MAX}R left out here and in the other R numbers:
          its stop was recorded almost at the entry, so its R says nothing.
        </p>
      )}
      <p className="dim sweep-note">
        Only things known when the trade opened (instrument, side, session, hour, setup…), so each leak is a filter you can apply before
        the next trade. The worst group is taken out before the next is searched. Many groups are compared, so a <i>likely</i> leak
        can still be chance; <i>solid</i> (t ≤ −2) is the one to act on.
      </p>
      <label className="weekly-auto">
        <input type="checkbox" checked={guard} onChange={(e) => { setGuard(e.target.checked); saveSettings({ leakGuard: e.target.checked }); }} />
        Leak guard: auto-trade skips signals that fall in a solid leak, and the pre-trade checklist warns before a trade you place in one.
        A skipped signal adds no new record, so turn the guard off for a while to see if a leak has gone.
      </label>
    </section>
  );
}

export function EdgeScoreCard({ e }) {
  return (
    <section className="panel edge-panel rise">
      <div className="panel-head">
        <span className="panel-title"><Gauge size={14} /> Edge Score</span>
        <span className="panel-sub">{e.score == null ? `needs ${EDGE_MIN} closed trades` : <><b className="edge-num">{e.score}</b> / 100 from {e.n} trades</>}</span>
      </div>
      {e.n === 0 ? <p className="dim empty">No closed trades on the paper account since it started.</p> : (
      <div className="edge-parts">
        {EDGE_PARTS.map((p) => {
          const s = Math.round(e.parts[p.key].score);
          return (
            <div key={p.key} className="edge-part" title={p.full}>
              <span>{p.label} <span className="dim">×{p.weight}</span></span>
              <meter min={0} max={100} low={34} high={67} optimum={100} value={s} aria-label={`${p.label} ${s} of 100`} />
              <span className="num">{s}</span>
            </div>
          );
        })}
      </div>
      )}
      <p className="dim sweep-note">
        Paper account only. After LuxAlgo's open formula: the weights are opinion, not statistics. Whether results beat chance is the
        verdict in What works.
      </p>
    </section>
  );
}
