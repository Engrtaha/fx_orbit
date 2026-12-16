// History → Trading day: plan and routine before the session, the day's
// numbers and P&L curve, notes after it, and trades seen but not taken.
// Saved per local day (data/dayJournal.js), shared through the archive.
import { useEffect, useRef, useState } from 'react';
import { CalendarCheck, Plus, X } from 'lucide-react';
import { DEFAULT_ROUTINE, MAX_MISSED, allDays, loadDay, localDay, saveDay, syncDays } from '../data/dayJournal';
import { INSIGHT_MIN_DAYS, dayInsights } from '../utils/dayInsights';
import { UNIVERSE, loadSettings, saveSettings } from '../data/settings';
import { equitySeries, tradeR } from '../utils/tradeStats';
import { joinText, usd } from '../utils/format';
import { EquityChart } from './TradeCharts';
import MicButton from './MicButton';

const SAVE_MS = 800;

export default function DayJournal({ trades }) {
  const [key, setKey] = useState(() => localDay());
  const [day, setDay] = useState(() => loadDay(localDay()));
  const [status, setStatus] = useState('');
  const [routine, setRoutine] = useState(() => loadSettings().dayRoutine ?? DEFAULT_ROUTINE);
  const [editList, setEditList] = useState(null); // text while editing the routine
  const [miss, setMiss] = useState({ symbol: UNIVERSE[0]?.symbol ?? 'EUR/USD', side: 'BUY', r: '', note: '' });
  const dirty = useRef(false);

  // Pull the archive's days once; a newer copy of the open day replaces it.
  useEffect(() => {
    let live = true;
    void syncDays().then((changed) => { if (live && changed && !dirty.current) setDay(loadDay(key)); });
    return () => { live = false; };
  }, [key]);

  // Autosave a moment after the last edit.
  useEffect(() => {
    if (!dirty.current) return undefined;
    const id = setTimeout(() => {
      dirty.current = false;
      setStatus(saveDay(key, day) ? `Saved ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Could not save: browser storage is full.');
    }, SAVE_MS);
    return () => clearTimeout(id);
  }, [day, key]);

  const edit = (patch) => { dirty.current = true; setDay((cur) => ({ ...cur, ...(typeof patch === 'function' ? patch(cur) : patch) })); };
  const pickDay = (k) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) return;
    if (dirty.current) { saveDay(key, day); dirty.current = false; }
    setKey(k);
    setDay(loadDay(k));
    setStatus('');
  };

  const closed = trades
    .filter((t) => t.status === 'closed' && t.source !== 'Replay' && Number(t.closedAt) > 0 && localDay(Number(t.closedAt)) === key)
    .sort((a, b) => a.closedAt - b.closedAt);
  const pnl = closed.reduce((a, t) => a + (Number(t.pnl) || 0), 0);
  const rs = closed.map(tradeR).filter((r) => r != null);
  const curve = equitySeries(closed.map((t) => ({ t: t.closedAt, r: Number(t.pnl) || 0 })));
  const done = routine.filter((item) => day.checks?.[item]).length;
  const ins = dayInsights(trades, { ...allDays(), [key]: day }, routine);
  const rText = (v) => (v == null ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}R`);

  const addMissed = () => {
    if (day.missed.length >= MAX_MISSED) return;
    const r = miss.r === '' ? null : Number(miss.r);
    edit((cur) => ({ missed: [...cur.missed, { id: Math.random().toString(36).slice(2, 10), symbol: miss.symbol, side: miss.side, r: Number.isFinite(r) ? r : null, note: miss.note.trim() }] }));
    setMiss({ ...miss, r: '', note: '' });
  };
  const saveRoutine = () => {
    const list = [...new Set(editList.split('\n').map((s) => s.trim()).filter(Boolean))].slice(0, 12);
    const next = list.length ? list : DEFAULT_ROUTINE;
    saveSettings({ dayRoutine: next });
    setRoutine(next);
    setEditList(null);
  };

  return (
    <section className="panel day-panel rise">
      <div className="panel-head">
        <span className="panel-title"><CalendarCheck size={14} /> Trading day</span>
        <label className="ww-pick">
          <input type="date" className="inp sm" aria-label="Day" value={key} max={localDay()} onChange={(e) => pickDay(e.target.value)} />
          {key !== localDay() && <button type="button" className="btn ghost sm" onClick={() => pickDay(localDay())}>Today</button>}
          {status && <span className="dim" role="status">{status}</span>}
        </label>
      </div>

      <div className="day-grid">
        <div className="day-col">
          <div className="day-h">Before the session</div>
          <textarea className="inp day-text" rows={3} maxLength={3000} aria-label="Plan for the day"
            placeholder="Plan: pairs to watch, levels, news times, what you will not do today"
            value={day.plan} onChange={(e) => edit({ plan: e.target.value })} />
          <div className="day-h">Routine <span className="dim">{done}/{routine.length}</span>
            {editList == null
              ? <button type="button" className="btn ghost sm" onClick={() => setEditList(routine.join('\n'))}>Edit list</button>
              : <button type="button" className="btn primary sm" onClick={saveRoutine}>Save list</button>}
          </div>
          {editList == null ? (
            <ul className="day-checks">
              {routine.map((item) => (
                <li key={item}>
                  <label><input type="checkbox" checked={!!day.checks?.[item]}
                    onChange={(e) => edit((cur) => ({ checks: { ...cur.checks, [item]: e.target.checked || undefined } }))} /> {item}</label>
                </li>
              ))}
            </ul>
          ) : (
            <textarea className="inp day-text" rows={5} aria-label="Routine, one item per line" value={editList} onChange={(e) => setEditList(e.target.value)} />
          )}
        </div>

        <div className="day-col">
          <div className="day-h">The day's trades</div>
          {closed.length === 0 ? <p className="dim">No trades closed on this day.</p> : (
            <>
              <p className="num day-stats">
                {closed.length} closed · {closed.filter((t) => t.pnl > 0).length} won ·{' '}
                <b className={pnl >= 0 ? 'up' : 'down'}>{usd(pnl)}</b>
                {rs.length > 0 && <> · {rs.reduce((a, r) => a + r, 0) >= 0 ? '+' : ''}{rs.reduce((a, r) => a + r, 0).toFixed(2)}R</>}
              </p>
              <EquityChart points={curve} unit="USD" label="P&L today" height={110} />
            </>
          )}
          <div className="day-h">After the session <MicButton onText={(t) => edit((cur) => ({ notes: joinText(cur.notes, t).slice(0, 6000) }))} /></div>
          <textarea className="inp day-text" rows={4} maxLength={6000} aria-label="Notes after the session"
            placeholder="What went to plan, what did not, what to change tomorrow"
            value={day.notes} onChange={(e) => edit({ notes: e.target.value })} />
        </div>
      </div>

      <div className="day-h">Missed trades <span className="dim">seen but not taken; never counted in any statistic</span></div>
      {day.missed.length > 0 && (
        <ul className="day-missed">
          {day.missed.map((m) => (
            <li key={m.id}>
              <b>{m.side === 'SELL' ? 'Sell' : 'Buy'} {m.symbol}</b>
              {m.r != null && <span className={`num ${m.r >= 0 ? 'up' : 'down'}`}> {m.r >= 0 ? '+' : ''}{m.r}R</span>}
              {m.note && <span className="dim"> · {m.note}</span>}
              <button type="button" className="btn ghost sm day-x" aria-label={`Remove missed ${m.symbol}`}
                onClick={() => edit((cur) => ({ missed: cur.missed.filter((x) => x.id !== m.id) }))}><X size={12} /></button>
            </li>
          ))}
        </ul>
      )}
      {day.missed.length < MAX_MISSED && (
        <div className="day-add">
          <select className="inp sm" aria-label="Missed trade instrument" value={miss.symbol} onChange={(e) => setMiss({ ...miss, symbol: e.target.value })}>
            {UNIVERSE.map((u) => <option key={u.symbol}>{u.symbol}</option>)}
          </select>
          <select className="inp sm" aria-label="Missed trade side" value={miss.side} onChange={(e) => setMiss({ ...miss, side: e.target.value })}>
            <option value="BUY">Buy</option><option value="SELL">Sell</option>
          </select>
          <input className="inp sm day-r" type="number" step="0.1" aria-label="R it would have made" placeholder="R" value={miss.r}
            onChange={(e) => setMiss({ ...miss, r: e.target.value })} />
          <input className="inp sm day-note" maxLength={300} aria-label="Why it was missed" placeholder="why you missed it" value={miss.note}
            onChange={(e) => setMiss({ ...miss, note: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') addMissed(); }} />
          <button type="button" className="btn ghost sm" onClick={addMissed}><Plus size={12} /> Add</button>
        </div>
      )}

      <div className="day-h">What your days show</div>
      <p className="day-insight">
        {ins.enough ? (
          <>
            Whole routine done: <b>{ins.full.days} days</b>, {rText(ins.full.avgR)} per trade, {usd(ins.full.pnlPerDay)} a day,
            {' '}{ins.full.winDays} winning days. Routine not done: <b>{ins.partial.days} days</b>, {rText(ins.partial.avgR)} per trade,
            {' '}{usd(ins.partial.pnlPerDay)} a day, {ins.partial.winDays} winning days.
          </>
        ) : (
          <span className="dim">
            Comparing days with and without the whole routine needs {INSIGHT_MIN_DAYS} journaled trading days of each;
            so far {ins.full.days} and {ins.partial.days}.
          </span>
        )}
        {ins.missed.count > 0 && (
          <>
            {' '}Missed trades so far: <b>{ins.missed.count}</b>
            {ins.missed.withR > 0 && <>, worth {rText(ins.missed.totalR)} by your own estimate (what hesitating cost)</>}.
          </>
        )}
      </p>
    </section>
  );
}
