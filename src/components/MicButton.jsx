// Dictate into a notes box. Two ways:
// - Local Whisper on the bridge (server/transcribe.js), when it runs with
//   FXORBIT_WHISPER=1: the recording goes to this machine's bridge only.
//   Works in any browser with a microphone, Firefox too.
// - Otherwise the browser's own speech recognition (Chrome, Edge, Safari): no
//   key, but Chrome sends the audio to Google's recogniser.
// Renders nothing where neither is there.
import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Loader2 } from 'lucide-react';
import { loadSettings } from '../data/settings';
import { fetchJson } from '../utils/http';

const Recognition = typeof window === 'undefined' ? null : window.SpeechRecognition ?? window.webkitSpeechRecognition ?? null;
const RATE = 16000;
const MAX_SECONDS = 60;
const bridgeUrl = () => (loadSettings().tvBackendUrl || 'http://localhost:5178').replace(/\/+$/, '');

// Asked once per page load: is local dictation switched on at the bridge?
let localAsk = null;
const localWhisper = () => {
  localAsk ??= fetchJson(`${bridgeUrl()}/api/status`, { timeoutMs: 5000 }).then((s) => !!s.whisper?.enabled, () => false);
  return localAsk;
};

// A recording (any format the browser made) → mono 16 kHz float samples.
async function toSamples(blob) {
  const ctx = new AudioContext({ sampleRate: RATE });
  try {
    const audio = await ctx.decodeAudioData(await blob.arrayBuffer());
    return audio.getChannelData(0).slice(0, MAX_SECONDS * RATE);
  } finally { void ctx.close(); }
}

export default function MicButton({ onText, label = 'Dictate notes' }) {
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [local, setLocal] = useState(false);
  const rec = useRef(null);
  const stopRef = useRef(null);
  useEffect(() => {
    let live = true;
    if (navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined') {
      void localWhisper().then((v) => { if (live) setLocal(v); });
    }
    return () => { live = false; rec.current?.abort?.(); stopRef.current?.(); };
  }, []);
  if (!Recognition && !local) return null;

  const startLocal = async () => {
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch {
      setError('Microphone blocked: allow it in the browser.');
      return;
    }
    const chunks = [];
    const r = new MediaRecorder(stream);
    const timer = setTimeout(() => r.state !== 'inactive' && r.stop(), MAX_SECONDS * 1000);
    r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    r.onstop = async () => {
      clearTimeout(timer);
      for (const t of stream.getTracks()) t.stop();
      setOn(false);
      setBusy(true);
      try {
        const body = await toSamples(new Blob(chunks, { type: r.mimeType }));
        const out = await fetchJson(`${bridgeUrl()}/api/transcribe`, {
          method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body, timeoutMs: 180_000,
        });
        if (out.text) onText(out.text);
        else setError('Nothing was heard.');
      } catch (err) {
        setError(`Dictation failed: ${err.message}`);
      } finally { setBusy(false); }
    };
    stopRef.current = () => { if (r.state !== 'inactive') r.stop(); };
    r.start();
    setOn(true);
  };

  const startBrowser = () => {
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
    stopRef.current = () => r.stop();
    try { r.start(); setOn(true); } catch (err) { setError(err.message); }
  };

  const toggle = () => {
    if (on) { stopRef.current?.(); return; }
    setError('');
    if (local) void startLocal(); else startBrowser();
  };
  const where = local ? ' (on this computer)' : '';

  return (
    <>
      <button type="button" className={`btn ghost sm mic-btn${on ? ' on' : ''}`} onClick={toggle} aria-pressed={on} disabled={busy}
        aria-label={on ? 'Stop dictation' : label} title={on ? 'Stop dictation' : `${label}${where}${local ? `, up to ${MAX_SECONDS} seconds` : ''}`}>
        {busy ? <Loader2 size={12} className="spin" /> : on ? <MicOff size={12} /> : <Mic size={12} />} {busy ? 'Writing…' : on ? 'Listening…' : 'Dictate'}
      </button>
      {error && <span className="dim" role="status">{error}</span>}
    </>
  );
}
