// History → Mentor view: what changed in a student's journal since this
// browser last looked (utils/mentor.js). Opening a trade shows its review,
// comments and screenshots as usual.
import { useState } from 'react';
import { GraduationCap } from 'lucide-react';
import { allDays } from '../data/dayJournal';
import { loadSettings, saveSettings } from '../data/settings';
import { mentorDigest } from '../utils/mentor';
import { usd } from '../utils/format';

const SHOW = 8;
const when = (ms) => new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export default function MentorView({ trades, onOpen }) {
  const [since, setSince] = useState(() => Number(loadSettings().mentorSeenAt) || 0);
  const d = mentorDigest({ trades, days: allDays(), since, tilt: loadSettings().tiltGuard });
  const nothing = !d.unreviewed.length && !d.ruleBreaks.length && !d.streaks.length && !d.journal.length;
  const seen = () => { const now = Date.now(); saveSettings({ mentorSeenAt: now }); setSince(now); };
  const row = (t) => (
    <li key={t.id}>
      <button type="button" className="link-btn" onClick={() => onOpen(t)}>{t.side} {t.symbol}</button>
      <span className="dim"> · {t.source} · closed {when(t.closedAt)} · </span>
      <span className={Number(t.pnl) >= 0 ? 'up' : 'down'}>{usd(Number(t.pnl) || 0)}</span>
    </li>
  );

  return (
    <details className="panel mentor-panel rise">
      <summary className="panel-head">
        <span className="panel-title"><GraduationCap size={14} /> Mentor view</span>
        <span className="panel-sub">
          {since ? `since ${when(since)}` : 'everything so far'} · {d.newTrades} new hand-placed trades · {d.unreviewed.length} without a review
        </span>
      </summary>
      {nothing ? <p className="dim empty">Nothing new to look at.</p> : (
        <div className="mentor-grid">
          {d.unreviewed.length > 0 && (
            <div>
              <div className="day-h">Waiting for a review <span className="dim">{d.newUnreviewed} new</span></div>
              <ul className="mentor-list">{d.unreviewed.slice(0, SHOW).map(row)}</ul>
            </div>
          )}
          {d.ruleBreaks.length > 0 && (
            <div>
              <div className="day-h">Broke a rule</div>
              <ul className="mentor-list">{d.ruleBreaks.slice(0, SHOW).map(row)}</ul>
            </div>
          )}
          {(d.streaks.length > 0 || d.mistakes.length > 0) && (
            <div>
              <div className="day-h">Tilt and mistakes</div>
              <ul className="mentor-list">
                {d.streaks.slice(-SHOW).reverse().map((x) => (
                  <li key={x.id}>{x.run} losses in a row, the last on {x.symbol} at {when(x.at)}</li>
                ))}
                {d.mistakes.length > 0 && <li>Mistakes: {d.mistakes.slice(0, 5).map(([k, n]) => `${k} (${n})`).join(', ')}</li>}
              </ul>
            </div>
          )}
          {d.journal.length > 0 && (
            <div>
              <div className="day-h">Day journal</div>
              <ul className="mentor-list">
                {d.journal.slice(0, SHOW).map((j) => (
                  <li key={j.day}>
                    <b>{j.day}</b>
                    {j.plan && <span> · plan: {j.plan.slice(0, 140)}</span>}
                    {j.notes && <span> · notes: {j.notes.slice(0, 140)}</span>}
                    {j.missed > 0 && <span className="dim"> · {j.missed} missed</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      <div className="day-add">
        <button type="button" className="btn ghost sm" onClick={seen}>Mark all as seen</button>
        <span className="dim">Kept in this browser, so the mentor's own browser remembers its last look.</span>
      </div>
    </details>
  );
}
