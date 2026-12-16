import { useEffect, useState } from 'react';
import { Camera, MessageSquare, Save, Tag } from 'lucide-react';
import { EMOTIONS, MISTAKES, engine } from '../data/marketEngine';
import { loadSettings } from '../data/settings';
import { fetchReview, postReview } from '../data/tvClient';
import { timeAgo } from '../utils/time';
import { toJpeg } from '../utils/ai';
import { joinText } from '../utils/format';
import MicButton from './MicButton';


// The trader's review of one trade, a mentor's comments on it, and chart
// screenshots. The review travels with the trade row; comments and
// screenshots are their own rows, so two people never overwrite each other.
export default function TradeReview({ trade, captureChart, onNext = null }) {
  const [j, setJ] = useState(() => ({ tags: [], mistakes: [], emotion: null, rulesFollowed: null, notes: '', ...trade.journal }));
  const [tagText, setTagText] = useState('');
  const [saved, setSaved] = useState('');
  const [comments, setComments] = useState([]);
  const [shots, setShots] = useState([]);
  const [draft, setDraft] = useState('');
  const [err, setErr] = useState('');
  const base = loadSettings().tvBackendUrl;

  useEffect(() => {
    let live = true;
    Promise.all([fetchReview(base, trade.id, 'comments'), fetchReview(base, trade.id, 'shots')])
      .then(([c, s]) => { if (live) { setComments(c); setShots(s); } })
      .catch(() => { if (live) setErr('Comments and screenshots need the bridge.'); });
    return () => { live = false; };
  }, [base, trade.id]);

  const toggle = (key, value) => setJ((cur) => ({
    ...cur, [key]: cur[key].includes(value) ? cur[key].filter((x) => x !== value) : [...cur[key], value],
  }));
  const addTag = () => {
    const t = tagText.trim();
    if (t && !j.tags.includes(t)) setJ({ ...j, tags: [...j.tags, t] });
    setTagText('');
  };
  const save = () => {
    engine.setJournal(trade, j);
    setSaved('Saved — it syncs to the archive within 10 s');
  };
  const comment = async () => {
    if (!draft.trim()) return;
    try {
      const item = await postReview(base, trade.id, 'comments', { author: loadSettings().profileName, body: draft });
      setComments((c) => [...c, item]);
      setDraft('');
      setErr('');
    } catch (e) { setErr(`Comment not saved: ${e.message}`); }
  };
  const attach = async (canvas) => {
    const data = canvas ? toJpeg(canvas) : null;
    if (!data) { setErr('Could not make a small enough screenshot.'); return; }
    try {
      const item = await postReview(base, trade.id, 'shots', { data });
      setShots((s) => [...s, item]);
      setErr('');
    } catch (e) { setErr(`Screenshot not saved: ${e.message}`); }
  };

  return (
    <div className="td-review">
      <div className="td-review-head"><Tag size={13} /> Journal</div>
      <div className="td-review-row">
        <span className="k">Rules</span>
        {[[true, 'Followed the plan'], [false, 'Broke a rule']].map(([v, label]) => (
          <button key={label} type="button" className={`pill${j.rulesFollowed === v ? ' active' : ''}`} aria-pressed={j.rulesFollowed === v}
            onClick={() => setJ({ ...j, rulesFollowed: j.rulesFollowed === v ? null : v })}>{label}</button>
        ))}
      </div>
      <div className="td-review-row">
        <span className="k">Mistakes</span>
        {MISTAKES.map((m) => (
          <button key={m} type="button" className={`pill${j.mistakes.includes(m) ? ' active' : ''}`} aria-pressed={j.mistakes.includes(m)}
            onClick={() => toggle('mistakes', m)}>{m}</button>
        ))}
      </div>
      <div className="td-review-row">
        <span className="k">Emotion</span>
        <select className="inp sm" aria-label="Emotion" value={j.emotion ?? ''} onChange={(e) => setJ({ ...j, emotion: e.target.value || null })}>
          <option value="">—</option>
          {EMOTIONS.map((x) => <option key={x}>{x}</option>)}
        </select>
        <span className="k">Tags</span>
        {j.tags.map((t) => (
          <button key={t} type="button" className="pill active" onClick={() => toggle('tags', t)} title="Remove tag">{t} ×</button>
        ))}
        <input className="inp sm" aria-label="New tag" placeholder="add a tag (e.g. A+ setup)" value={tagText}
          onChange={(e) => setTagText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } }} />
      </div>
      <textarea className="inp td-notes" aria-label="Notes" placeholder="What did you see, plan and do?" maxLength={1500}
        value={j.notes} onChange={(e) => setJ({ ...j, notes: e.target.value })} />
      <div className="td-review-row">
        <MicButton onText={(t) => setJ((cur) => ({ ...cur, notes: joinText(cur.notes, t).slice(0, 1500) }))} />
        <button type="button" className="btn primary sm" onClick={save}><Save size={12} /> Save journal</button>
        {saved && <span className="dim" role="status">{saved}</span>}
        {saved && onNext && <button type="button" className="btn ghost sm" onClick={onNext}>Next trade to review</button>}
      </div>

      <div className="td-review-head"><Camera size={13} /> Screenshots ({shots.length}/3)</div>
      <div className="td-shots">
        {shots.map((s) => <a key={s.id} href={s.data} target="_blank" rel="noopener noreferrer"><img src={s.data} alt={`Screenshot of ${trade.id}`} /></a>)}
      </div>
      {shots.length < 3 && (
        <div className="td-review-row">
          {captureChart && <button type="button" className="btn ghost sm" onClick={() => attach(captureChart())}><Camera size={12} /> Attach this chart</button>}
          <label className="btn ghost sm">
            Upload image
            <input type="file" accept="image/*" hidden onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f || !f.type.startsWith('image/') || f.size > 25 * 1024 * 1024) { setErr('Choose an image under 25 MB.'); return; }
              const img = await createImageBitmap(f).catch(() => null);
              if (!img) { setErr('That image could not be read.'); return; }
              const c = document.createElement('canvas');
              c.width = img.width; c.height = img.height;
              c.getContext('2d').drawImage(img, 0, 0);
              attach(c);
            }} />
          </label>
        </div>
      )}

      <div className="td-review-head"><MessageSquare size={13} /> Comments</div>
      {comments.length === 0 && <p className="dim">No comments yet — a mentor's review goes here.</p>}
      {comments.map((c) => (
        <div key={c.id} className="td-comment"><b>{c.author}</b> <span className="dim">{timeAgo(c.createdAt)}</span><p>{c.body}</p></div>
      ))}
      <div className="td-review-row">
        <input className="inp" aria-label="Comment" placeholder="Comment on this trade" value={draft} maxLength={2000}
          onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') comment(); }} />
        <button type="button" className="btn ghost sm" onClick={comment} disabled={!draft.trim()}>Post</button>
      </div>
      {err && <p className="sweep-note warn" role="status">{err}</p>}
    </div>
  );
}
