// Dictate into a notes box with the browser's own speech recognition (Chrome,
// Edge, Safari). No key and no server of ours; Chrome sends the audio to
// Google's recogniser. Renders nothing where the browser has none (Firefox).
import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff } from 'lucide-react';

const Recognition = typeof window === 'undefined' ? null : window.SpeechRecognition ?? window.webkitSpeechRecognition ?? null;

export default function MicButton({ onText, label = 'Dictate notes' }) {
  const [on, setOn] = useState(false);
  const [error, setError] = useState('');
  const rec = useRef(null);
  useEffect(() => () => rec.current?.abort(), []);
  if (!Recognition) return null;

  const toggle = () => {
    if (on) { rec.current?.stop(); return; }
    const r = new Recognition();
    r.lang = navigator.language || 'en-US';
    r.continuous = true;
    r.interimResults = false;
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) onText(e.results[i][0].transcript.trim());
      }
    };
    r.onerror = (e) => setError(e.error === 'not-allowed' ? 'Microphone blocked: allow it in the browser.' : `Dictation stopped (${e.error}).`);
    r.onend = () => setOn(false);
    rec.current = r;
    setError('');
    try { r.start(); setOn(true); } catch (err) { setError(err.message); }
  };

  return (
    <>
      <button type="button" className={`btn ghost sm mic-btn${on ? ' on' : ''}`} onClick={toggle} aria-pressed={on}
        aria-label={on ? 'Stop dictation' : label} title={on ? 'Stop dictation' : label}>
        {on ? <MicOff size={12} /> : <Mic size={12} />} {on ? 'Listening…' : 'Dictate'}
      </button>
      {error && <span className="dim" role="status">{error}</span>}
    </>
  );
}

