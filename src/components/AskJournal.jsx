import { useMemo, useState } from 'react';
import { MessageCircleQuestion } from 'lucide-react';
import { loadSettings } from '../data/settings';
import { aiChat, aiErrorText, aiReady } from '../utils/ai';
import { journalFacts, journalMessages } from '../utils/journalFacts';

const EXAMPLES = [
  'Which session do I do best in?',
  'What mistake costs me the most?',
  'Am I better at buys or sells?',
  'Is anything clearly working yet?',
];

// Ask your journal (utils/journalFacts.js): the app works out the numbers, the
// AI model from Settings only puts them into words. The numbers it was given
// are one click away, so an answer can be checked.
// version: engine.tradesVersion; the trades array is changed in place.
export default function AskJournal({ trades, version }) {
  const facts = useMemo(() => journalFacts(trades), [trades, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState(null);
  const [busy, setBusy] = useState(false);
  const settings = loadSettings();
  const ready = aiReady(settings);

  const ask = async (q = question) => {
    const text = q.trim();
    if (!text || busy || !facts) return;
    setQuestion(text);
    setBusy(true);
    setAnswer(null);
    try {
      const reply = await aiChat(settings, journalMessages(text, facts), { temperature: 0.1, maxTokens: 400 });
      setAnswer({ text: reply.trim() || 'The model sent an empty answer.' });
    } catch (err) {
      setAnswer({ error: aiErrorText(settings, err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel rise ask-journal">
      <div className="panel-head">
        <span className="panel-title"><MessageCircleQuestion size={14} /> Ask your journal</span>
        <span className="panel-sub">The app works out the numbers from your closed trades; the AI model in Settings only puts them into words</span>
      </div>
      {!facts ? <p className="dim empty">No closed trades yet.</p> : (
        <>
          <form className="replay-bar" onSubmit={(e) => { e.preventDefault(); ask(); }}>
            <input className="inp" aria-label="Question about your trades" placeholder="e.g. Why do I lose on Fridays?" maxLength={500}
              value={question} onChange={(e) => setQuestion(e.target.value)} />
            <button className="btn primary sm" type="submit" disabled={busy || !question.trim() || !ready}>{busy ? 'Reading…' : 'Ask'}</button>
          </form>
          <div className="td-review-row">
            {EXAMPLES.map((q) => (
              <button key={q} type="button" className="pill" disabled={busy || !ready} onClick={() => ask(q)}>{q}</button>
            ))}
          </div>
          {!ready && <p className="dim">Set up an AI model in Settings → AI Model Integration (a local Ollama model works, and keeps your trades on this machine).</p>}
          {answer?.text && <p className="ask-answer" role="status">{answer.text}</p>}
          {answer?.error && <p className="checklist-refusal" role="status">{answer.error}</p>}
          <details>
            <summary className="dim">The numbers the model reads</summary>
            <pre className="ask-facts">{facts}</pre>
          </details>
        </>
      )}
    </section>
  );
}
