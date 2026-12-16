// Paste a TradingView Pine Script and run it on this chart's bars (utils/pine.js).
import { useEffect, useRef, useState } from 'react';
import { FileCode, X } from 'lucide-react';
import { PINE_MAX, PINE_SAMPLE } from '../../utils/pine';

export default function PineDialog({ code, on, result, onRun, onOff, onClose }) {
  const [draft, setDraft] = useState(code || PINE_SAMPLE);
  const box = useRef(null);
  useEffect(() => {
    box.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const s = result?.strategy;
  return (
    <div className="td-overlay" onClick={onClose} role="presentation">
      <div className="td-modal panel pine-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Pine Script">
        <div className="td-head">
          <div className="td-title"><FileCode size={16} /> <b>Pine Script</b></div>
          <button type="button" className="td-close" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <p className="pine-note">
          Paste a TradingView indicator or strategy (Pine v5 or v6). It runs here, on the bars this chart holds, and redraws when a bar closes.
          Lines, histograms, shapes and strategy trades are drawn; labels, boxes, tables and fills are not.
          Some Pine functions are not supported yet. Only paste scripts you trust. Runs with PineTS (AGPL-3.0).
        </p>
        <textarea ref={box} className="pine-code" spellCheck={false} maxLength={PINE_MAX} aria-label="Pine Script code"
          value={draft} onChange={(e) => setDraft(e.target.value)} />
        {on && result?.error && <p className="pine-error" role="alert">{result.error}</p>}
        {on && result && !result.error && (
          <p className="pine-result">
            {result.title ? <b>{result.title}: </b> : null}
            {result.series.length} line{result.series.length === 1 ? '' : 's'}, {result.marks.length} mark{result.marks.length === 1 ? '' : 's'}.
            {s && ` Strategy on these bars: ${s.count} closed trade${s.count === 1 ? '' : 's'}, ${s.count ? Math.round((s.wins / s.count) * 100) : 0}% won, ${s.pips >= 0 ? '+' : ''}${s.pips} pips`
              + `${s.profitFactor != null ? `, profit factor ${s.profitFactor}` : ''}${s.open ? `, ${s.open} still open` : ''}. No costs or spread; a few hundred bars prove little.`}
            {result.skipped.length > 0 && ` Not drawn: ${result.skipped.join(', ')}.`}
          </p>
        )}
        <div className="checklist-actions">
          <button type="button" className="link-btn" onClick={() => setDraft(PINE_SAMPLE)}>Sample</button>
          {on && <button type="button" className="draw-btn" onClick={onOff}>Turn off</button>}
          <button type="button" className="draw-btn on" onClick={() => onRun(draft)}>Run on chart</button>
        </div>
      </div>
    </div>
  );
}
