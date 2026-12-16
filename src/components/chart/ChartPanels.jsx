import { useState } from 'react';
import {
  Bell, BellOff, ClipboardCheck, Copy, Hourglass, Eye, EyeOff, Layers, Lock, LockOpen, Spline, Trash2, X,
} from 'lucide-react';
import { fmt } from '../../data/marketEngine';
import { FIB_DEFAULTS, LINE_STYLES, MAX_TEXT, TOOLS, cleanVp, parseLevels } from '../../utils/drawings';
import {
  applyTemplate, cloneDrawing, deleteTemplate, getTemplates, removeDrawing, removeDrawings, saveTemplate, setFibDefaults,
  updateDrawing, updateDrawings,
} from '../../data/drawingsStore';
import { alertClock } from '../../data/drawingAlerts';
import { toolColor } from '../chartDrawings';
import { EMA_MAX, validEma } from '../../utils/emaCross';
import { EMA_COLORS } from './useEmaCross';

const ALERT_NOTE = 'Alert when the live price crosses this line: once, then it disarms. A note here, Telegram if set up, '
  + 'and your webhook. Runs while the terminal is open. A trendline counts as extended both ways and is measured in '
  + 'trading time with weekends skipped, close to how the chart draws it.';
const NO_SLOPED_ALERT = 'Stock bars skip each night, so an alert on a sloped line would drift from the line drawn. '
  + 'Use a horizontal line for an alert here.';

// The Overlays menu, saved in Settings (chartLayers).
const LAYERS = [
  { key: 'trades', label: 'My trades', title: 'Your paper trades on this instrument: entry arrow, stop, target and exit' },
  { key: 'news', label: 'High-impact news', title: 'A dashed line at each high-impact calendar release for this pair\'s currencies' },
  { key: 'sessions', label: 'Session boxes', title: 'Tokyo, London and New York: each session\'s hours and range (1H and below)' },
  { key: 'killzones', label: 'Kill zones', title: 'The kill zones from the Sessions page, on New York time (1H and below)' },
  { key: 'levels', label: 'Day & week levels', title: 'Previous day high, low and close; previous week high and low' },
  { key: 'hvn', label: 'High volume nodes (HVN)', title: 'The prices where most volume traded over the bars loaded on this chart (up to five; the busiest is the point of control). FX and CFD volume is tick volume.' },
  { key: 'walls', label: 'Market buy & sell orders', title: 'Red above the price: sellers. Green below it: buyers. Crypto: the biggest orders waiting in Coinbase\'s order book within 3% of the price (they can be pulled). Forex and metals have no public order book: the biggest sizes quoted there in the last 6 hours (Dukascopy), not orders still waiting. Indices and stocks: no free data.' },
  { key: 'fvg', label: 'Fair value gaps', title: 'Three-bar gaps; shaded until price trades back through them' },
  { key: 'stacked', label: 'Stacked imbalances', title: 'Footprint: three or more imbalance rows in a row, extended until price returns' },
  { key: 'divergence', label: 'Delta divergence', title: 'Footprint: a new high won by sellers, or a new low won by buyers' },
  { key: 'fpfine', label: 'Fine footprint (1-minute)', title: 'On 30m and above, build the footprint from 1-minute history (Dukascopy, FX and metals) for about the last 40 days instead of 5-minute to daily bars. The first download can take a few minutes.' },
];
const OVERLAY_NOTE = 'News shows on any bars; the rest needs real bars from the bridge. The footprint pair shows with the footprint on.';

// The Overlays button and its menu of chart layers.
export function OverlayMenu({ compact, menuOpen, setMenuOpen, layers, toggleLayer }) {
  return (
    <span className="overlay-pick">
      <button type="button" className={`draw-btn${menuOpen ? ' on' : ''}`} aria-expanded={menuOpen} aria-label="Overlays"
        onClick={() => setMenuOpen((v) => !v)} title="Sessions, kill zones, levels, news, fair value gaps, your trades">
        <Layers size={13} />{!compact && <span className="draw-lbl">Overlays</span>}
      </button>
      {menuOpen && (
        <div className="overlay-menu" role="group" aria-label="Chart overlays">
          {LAYERS.map((l) => (
            <label key={l.key} title={l.title}>
              <input type="checkbox" checked={layers.has(l.key)} onChange={() => toggleLayer(l.key)} /> {l.label}
            </label>
          ))}
          <p className="dim">{OVERLAY_NOTE}</p>
        </div>
      )}
    </span>
  );
}

// The EMA cross: on/off, its two lengths and the trend now. A length applies as
// soon as the pair makes sense; leaving the box with one that does not puts the
// saved one back.
export function EmaControl({ compact, cross, up, onChange }) {
  const { on, short, long } = cross;
  const saved = `${short}:${long}`;
  const [draft, setDraft] = useState({ short, long, saved });
  if (draft.saved !== saved) setDraft({ short, long, saved });
  const type = (key, value) => {
    const next = { ...draft, [key]: value };
    setDraft(next);
    const [s, l] = [Number(next.short), Number(next.long)];
    if (validEma(s, l)) onChange({ emaShort: s, emaLong: l });
  };
  const box = (key, label) => (
    <input type="number" min="1" max={EMA_MAX} step="1" aria-label={`${label} EMA length`} value={draft[key]}
      title={`${label} EMA length in bars (1 to ${EMA_MAX}; the short one below the long one)`}
      style={{ borderColor: EMA_COLORS[key] }}
      onChange={(e) => type(key, e.target.value)} onBlur={() => setDraft({ short, long, saved })} />
  );
  return (
    <span className="draw-rr ema-pick">
      <button type="button" className={`draw-btn${on ? ' on' : ''}`} aria-pressed={on} aria-label="EMA cross"
        onClick={() => onChange({ emaCross: !on })}
        title={`EMA cross: the ${short}-bar average (blue) above the ${long}-bar one (orange) reads as an uptrend, below as a downtrend; a dot with ▲ or ▼ marks each cross on a closed bar. It describes past prices and changes no strategy. (E)`}>
        <Spline size={13} />{!compact && <span className="draw-lbl">EMA cross</span>}
      </button>
      {on && <>{box('short', 'Short')}{box('long', 'Long')}</>}
      {on && <b className={up ? 'up' : 'dn'}>{up == null ? '' : up ? '▲ Uptrend' : '▼ Downtrend'}</b>}
    </span>
  );
}

// The edit bar's template controls: pick a saved template (applies it), save
// the drawing's look and settings under a name, delete the one picked.
function TemplateMenu({ drawing, pick, naming, onPick, onName, onSave, onDelete }) {
  const names = Object.keys(getTemplates(drawing.type));
  if (naming != null) {
    return (
      <span className="draw-tpl">
        <input className="draw-tpl-name" aria-label="Template name" placeholder="Template name" maxLength={40} autoFocus
          value={naming} onChange={(e) => onName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') onSave(); if (e.key === 'Escape') onName(null); }} />
        <button type="button" className="draw-btn on" onClick={onSave}>Save</button>
        <button type="button" className="draw-btn" onClick={() => onName(null)}>Cancel</button>
      </span>
    );
  }
  return (
    <span className="draw-tpl">
      <select className="draw-select" aria-label="Templates" title="Apply a saved template"
        value={names.includes(pick) ? pick : ''} onChange={(e) => e.target.value && onPick(e.target.value)}>
        <option value="">{names.length ? 'Templates…' : 'No templates'}</option>
        {names.map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
      <button type="button" className="draw-btn" onClick={() => onName(pick && names.includes(pick) ? pick : '')}
        title="Save this drawing's colour, width, style and settings under a name">Save as template…</button>
      {names.includes(pick) && (
        <button type="button" className="draw-btn" onClick={onDelete} title={`Delete the template "${pick}"`}>Delete template</button>
      )}
    </span>
  );
}

// Several drawings selected (Shift+click): hide, lock or delete them together.
export function SelectionBar({ selection, symbol, setSelectedId, setMulti }) {
  return (
    <div className="draw-edit" role="group" aria-label={`${selection.length} drawings selected`}>
      <b>{selection.length} drawings selected</b>
      <button type="button" className="draw-btn" title="Hide them from the chart (armed alerts still fire)"
        onClick={() => updateDrawings(symbol, selection.map((d) => ({ id: d.id, patch: { hidden: true } })))}>
        <EyeOff size={13} /> Hide
      </button>
      <button type="button" className="draw-btn" title="Lock them all, or unlock them all if every one is locked"
        onClick={() => { const lock = !selection.every((d) => d.locked); updateDrawings(symbol, selection.map((d) => ({ id: d.id, patch: { locked: lock } }))); }}>
        {selection.every((d) => d.locked) ? <><LockOpen size={13} /> Unlock</> : <><Lock size={13} /> Lock</>}
      </button>
      <button type="button" className="draw-btn" title="Delete them (Del)"
        onClick={() => { removeDrawings(symbol, selection.map((d) => d.id)); setSelectedId(null); setMulti([]); }}>
        <Trash2 size={13} /> Delete
      </button>
      <span className="dim">Shift+click adds or removes one · drag one to move them all · Esc clears</span>
    </div>
  );
}

// The floating edit bar for the one selected drawing.
export function DrawingEditBar({
  selected, symbol, pair, chartTheme, tplPick, setTplPick, tplName, setTplName, tplVersion, setTplVersion,
  setMessage, setSelectedId, setTrading, toggleAlert,
}) {
  return (
    <div className="draw-edit" role="group" aria-label={`Selected ${TOOLS[selected.type].label}`}>
      <b>{TOOLS[selected.type].label}</b>
      <input type="color" className="draw-color" aria-label="Colour" title="Colour"
        value={selected.color ?? toolColor(selected.type, chartTheme)}
        onChange={(e) => updateDrawing(symbol, selected.id, { color: e.target.value })} />
      <select className="draw-select" aria-label="Line width" title="Line width" value={selected.width ?? ''}
        onChange={(e) => updateDrawing(symbol, selected.id, { width: e.target.value ? Number(e.target.value) : undefined })}>
        <option value="">Width</option>
        {[1, 2, 3, 4].map((w) => <option key={w} value={w}>{w} px</option>)}
      </select>
      <select className="draw-select" aria-label="Line style" title="Line style" value={selected.dash ?? 'solid'}
        onChange={(e) => updateDrawing(symbol, selected.id, { dash: e.target.value })}>
        {LINE_STYLES.map((d) => <option key={d} value={d}>{d[0].toUpperCase() + d.slice(1)}</option>)}
      </select>
      <TemplateMenu key={`${selected.type}:${tplVersion}`} drawing={selected} pick={tplPick} naming={tplName}
        onPick={(name) => {
          setTplPick(name);
          const t = getTemplates(selected.type)[name];
          if (t) { applyTemplate(symbol, selected.id, t); setMessage(`Template "${name}" applied.`); }
        }}
        onName={setTplName}
        onSave={() => {
          const n = saveTemplate(selected, tplName);
          if (!n) { setMessage('Give the template a name (at most 30 templates per tool).'); return; }
          setTplName(null); setTplPick(n); setTplVersion((v) => v + 1);
          setMessage(`Saved "${n}" for ${TOOLS[selected.type].label.toLowerCase()}s.`);
        }}
        onDelete={() => {
          deleteTemplate(selected.type, tplPick);
          setMessage(`Template "${tplPick}" deleted.`);
          setTplPick(''); setTplVersion((v) => v + 1);
        }} />
      {FIB_DEFAULTS[selected.type] && (
        <>
          <label className="draw-levels">
            Levels
            <input key={`${selected.id}:${selected.levels.join()}`} defaultValue={selected.levels.join(', ')}
              aria-label="Fibonacci levels" title="Levels separated by commas, e.g. 0, 0.382, 0.5, 0.618, 1, 1.618 (61.8% also works). Enter applies."
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
              onBlur={(e) => {
                const levels = parseLevels(e.target.value);
                if (levels) updateDrawing(symbol, selected.id, { levels });
                else { setMessage('Levels need at least one number between -10 and 10.'); e.target.value = selected.levels.join(', '); }
              }} />
          </label>
          <button type="button" className="draw-btn" title="Back to the standard levels"
            onClick={() => updateDrawing(symbol, selected.id, { levels: FIB_DEFAULTS[selected.type] })}>Reset</button>
          <button type="button" className="draw-btn" title={`New ${TOOLS[selected.type].label.toLowerCase()}s start with these levels`}
            onClick={() => { setFibDefaults(selected.type, selected.levels); setMessage(`New ${TOOLS[selected.type].label.toLowerCase()}s use these levels.`); }}>
            Set as default
          </button>
        </>
      )}
      {selected.type === 'volumeProfile' && (() => {
        const vp = cleanVp(selected.vp);
        const set = (patch) => updateDrawing(symbol, selected.id, { vp: { ...vp, ...patch } });
        return (
          <span className="draw-vp">
            {[['vah', 'VAH', 'Mark the value area high'], ['val', 'VAL', 'Mark the value area low'], ['hvn', 'HVN', 'Mark the high volume nodes in this range']].map(([k, label, title]) => (
              <label key={k} title={title}>
                <input type="checkbox" checked={vp[k]} onChange={(e) => set({ [k]: e.target.checked })} /> {label}
              </label>
            ))}
            <label className="draw-rr" title="The share of the range's volume the value area holds (70% is the usual setting)">
              Value area
              <input type="number" min="10" max="99" step="1" aria-label="Value area percent" key={`${selected.id}:${vp.va}`} defaultValue={vp.va}
                onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                onBlur={(e) => { const va = Number(e.target.value); if (va >= 10 && va <= 99) set({ va }); else e.target.value = vp.va; }} />
              %
            </label>
          </span>
        );
      })()}
      {selected.type === 'text' && (
        <textarea className="draw-text" aria-label="Note text" maxLength={MAX_TEXT} rows={2} autoFocus
          defaultValue={selected.text} key={selected.id}
          onChange={(e) => updateDrawing(symbol, selected.id, { text: e.target.value })} />
      )}
      {(selected.type === 'long' || selected.type === 'short') && (
        <>
          <label className="draw-rr">
            Target R:R 1:
            <input type="number" min="0.1" max="50" step="0.1" key={`${selected.id}:${selected.rr}`} defaultValue={selected.rr}
              onChange={(e) => { const v = Number(e.target.value); if (v >= 0.1 && v <= 50) updateDrawing(symbol, selected.id, { rr: v }); }} />
          </label>
          <button type="button" className="draw-btn on" onClick={() => setTrading(selected)}
            title="Opens a paper trade at the market price now, with this box's stop and target distances, after your checklist">
            <ClipboardCheck size={13} /> Paper trade…
          </button>
          <button type="button" className="draw-btn" onClick={() => setTrading({ ...selected, pending: true })}
            title="Places a paper order at this box's entry price, with its stop and target: a limit order on the better side of the market, a stop order on the other. It waits on the chart and fills when the price gets there.">
            <Hourglass size={13} /> Pending order…
          </button>
        </>
      )}
      {TOOLS[selected.type].alert && (selected.type === 'hline' || alertClock(pair.group) != null) && (
        <button type="button" className={`draw-btn${selected.alert?.armed ? ' on' : ''}`} aria-pressed={!!selected.alert?.armed}
          onClick={() => toggleAlert(selected)} title={ALERT_NOTE}>
          {selected.alert?.armed ? <Bell size={13} /> : <BellOff size={13} />} {selected.alert?.armed ? 'Alert armed' : 'Alert off'}
        </button>
      )}
      {TOOLS[selected.type].alert && selected.type !== 'hline' && alertClock(pair.group) == null && (
        <span className="dim" title={NO_SLOPED_ALERT}>No alert on sloped lines for stocks</span>
      )}
      {selected.alert?.firedAt && !selected.alert.armed && (
        <span className="dim">Fired {new Date(selected.alert.firedAt).toLocaleString()} at {fmt(selected.alert.firedPrice, pair.decimals)}</span>
      )}
      <button type="button" className="draw-btn" onClick={() => { removeDrawing(symbol, selected.id); setSelectedId(null); }}
        title="Delete this drawing (Del)">
        <Trash2 size={13} /> Delete
      </button>
      <span className="dim">{selected.locked ? 'Locked: unlock it in the drawings list to move it' : 'Drag it, or its handles, to move it'}</span>
    </div>
  );
}

// Every drawing on the instrument: select, show/hide, lock, copy, delete.
export function DrawingsList({ drawings, symbol, pair, chartTheme, selectedId, setTool, setSelectedId, onClose }) {
  return (
    <div className="draw-list" role="region" aria-label={`Drawings on ${symbol}`}>
      <div className="draw-list-head">
        <b>Drawings · {drawings.length}</b>
        <button type="button" className="draw-btn" aria-label="Close drawings list" onClick={onClose}><X size={12} /></button>
      </div>
      {!drawings.length && <p className="dim">No drawings on {symbol} yet. Pick a tool above and click the chart.</p>}
      <ul>
        {[...drawings].reverse().map((d) => (
          <li key={d.id} className={`${d.id === selectedId ? 'on' : ''}${d.hidden ? ' off' : ''}`}>
            <button type="button" className="dl-name" onClick={() => { setTool(null); setSelectedId(d.id); }} title="Select it">
              <i className="dl-swatch" style={{ background: d.color ?? toolColor(d.type, chartTheme) }} />
              {TOOLS[d.type].label}
              <span className="dim">{d.type === 'text' ? (d.text || 'Note').slice(0, 18) : fmt(d.points[0].price, pair.decimals)}</span>
              {d.alert?.armed && <Bell size={11} aria-label="alert armed" />}
            </button>
            <button type="button" className="draw-btn" aria-label={d.hidden ? `Show ${TOOLS[d.type].label}` : `Hide ${TOOLS[d.type].label}`}
              title={d.hidden ? 'Show it on the chart' : 'Hide it from the chart (an armed alert still fires)'}
              onClick={() => updateDrawing(symbol, d.id, { hidden: !d.hidden })}>
              {d.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
            </button>
            <button type="button" className={`draw-btn${d.locked ? ' on' : ''}`} aria-label={d.locked ? `Unlock ${TOOLS[d.type].label}` : `Lock ${TOOLS[d.type].label}`}
              title={d.locked ? 'Unlock: it can be dragged again' : 'Lock: it cannot be dragged by accident'}
              onClick={() => updateDrawing(symbol, d.id, { locked: !d.locked })}>
              {d.locked ? <Lock size={12} /> : <LockOpen size={12} />}
            </button>
            <button type="button" className="draw-btn" aria-label={`Copy ${TOOLS[d.type].label}`} title="Copy it (on top of the original, without its alert)"
              onClick={() => { const c = cloneDrawing(symbol, d.id); if (c) { setTool(null); setSelectedId(c.id); } }}>
              <Copy size={12} />
            </button>
            <button type="button" className="draw-btn" aria-label={`Delete ${TOOLS[d.type].label}`} title="Delete it"
              onClick={() => { removeDrawing(symbol, d.id); if (selectedId === d.id) setSelectedId(null); }}>
              <Trash2 size={12} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
