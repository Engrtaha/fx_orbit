// History → Weekly review: one page for a Monday-to-Sunday week, to copy,
// download, print (to PDF) or send to Telegram, and optionally sent by itself
// on Sunday evening (data/weeklyReview.js).
import { useState } from 'react';
import { ChevronLeft, ChevronRight, ClipboardList } from 'lucide-react';
import { buildReview, sendReview } from '../data/weeklyReview';
import { loadSettings, saveSettings } from '../data/settings';
import { telegramReady } from '../data/telegram';
import { reviewMarkdown, reviewText, weekStart } from '../utils/weeklyReview';
import { downloadText } from '../utils/download';

const WEEK = 7 * 86_400_000;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export default function WeeklyReview() {
  const [weekOf, setWeekOf] = useState(() => weekStart());
  const [auto, setAuto] = useState(() => !!loadSettings().weeklyReviewAuto);
  const [note, setNote] = useState('');
  const rev = buildReview(weekOf);
  const thisWeek = weekStart();
  const s = loadSettings();

  const move = (dir) => { setWeekOf((w) => weekStart(w + dir * WEEK + 12 * 3_600_000)); setNote(''); };
  const copy = async () => {
    try { await navigator.clipboard.writeText(reviewText(rev)); setNote('Copied.'); } catch { setNote('The browser blocked the clipboard.'); }
  };
  const print = () => {
    const w = window.open('', '_blank', 'width=800,height=900');
    if (!w) { setNote('The browser blocked the print window.'); return; }
    w.document.write(`<!doctype html><title>${esc(rev.title)}</title><style>body{font:14px/1.5 system-ui,sans-serif;max-width:720px;margin:32px auto;color:#111}h1{font-size:20px}h2{font-size:15px;margin-top:22px}</style>`
      + `<h1>${esc(rev.title)}</h1>${rev.sections.map((x) => `<h2>${esc(x.title)}</h2><ul>${x.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`).join('')}`
      + '<p><i>Paper trading. Numbers only, not financial advice.</i></p>');
    w.document.close();
    w.focus();
    w.print();
  };
  const send = async () => {
    setNote('Sending…');
    try { await sendReview(rev); setNote('Sent to Telegram.'); } catch (err) { setNote(`Not sent: ${err.message}`); }
  };
  const toggleAuto = (on) => { setAuto(on); saveSettings({ weeklyReviewAuto: on }); };

  return (
    <section className="panel weekly-panel rise">
      <div className="panel-head">
        <span className="panel-title"><ClipboardList size={14} /> Weekly review</span>
        <span className="ww-pick">
          <button type="button" className="btn ghost sm" aria-label="Previous week" onClick={() => move(-1)}><ChevronLeft size={13} /></button>
          <span className="num weekly-range">{rev.keys[0]} – {rev.keys[6]}</span>
          <button type="button" className="btn ghost sm" aria-label="Next week" onClick={() => move(1)} disabled={weekOf >= thisWeek}><ChevronRight size={13} /></button>
        </span>
      </div>
      <div className="weekly-body">
        {rev.sections.map((sec) => (
          <div key={sec.title}>
            <div className="day-h">{sec.title}</div>
            <ul className="weekly-lines">{sec.lines.map((l) => <li key={l}>{l}</li>)}</ul>
          </div>
        ))}
      </div>
      <div className="day-add">
        <button type="button" className="btn ghost sm" onClick={copy}>Copy</button>
        <button type="button" className="btn ghost sm" onClick={() => downloadText(`fx-orbit-review-${rev.keys[0]}.md`, reviewMarkdown(rev), 'text/markdown')}>Download</button>
        <button type="button" className="btn ghost sm" onClick={print}>Print / PDF</button>
        {telegramReady(s) && <button type="button" className="btn ghost sm" onClick={send}>Send to Telegram</button>}
        <label className="weekly-auto">
          <input type="checkbox" checked={auto} onChange={(e) => toggleAuto(e.target.checked)} />
          Send it by itself on Sunday evening{telegramReady(s) ? ' (Telegram and desktop)' : ' (desktop; set up Telegram to get it there too)'}
        </label>
        {note && <span className="dim" role="status">{note}</span>}
      </div>
    </section>
  );
}
