import { POLICY_RATES_AS_OF } from '../data/costs';
import { useEffect, useMemo, useState } from 'react';
import { useToast } from '../utils/useToast';
import {
  User, SlidersHorizontal, CandlestickChart, Sparkles, Search, Eye, EyeOff,
  Save, RotateCcw, Check, Activity, Download,
} from 'lucide-react';
import { engine } from '../data/marketEngine';
import { UNIVERSE, GROUPS, AI_PROVIDERS, DEFAULT_ENABLED, loadSettings, saveSettings, resetSettings, checklistRules } from '../data/settings';
import { readNumber, MAX_RISK_PCT } from '../utils/fields';
import { TILT_DEFAULTS } from '../utils/tilt';
import { testTvConnection, subscribeTvStatus, getTvStatus, fetchContext } from '../data/tvClient';
import {
  aiProviderOf, aiSupportsVision, unloadOtherOllamaModels, aiChat, modelsEndpoint,
} from '../utils/ai';
import { fetchJson, BRIDGE_TIMEOUT_MS } from '../utils/http';

const OLLAMA_INSTALL = 'install it from ollama.com/download (Linux: curl -fsSL https://ollama.com/install.sh | sh), '
  + `then: ollama pull ${AI_PROVIDERS.ollama.model}`;

// Ollama lists one tag twice when the model sits behind two manifests on disk,
// and these ids are React keys + the installed count — dedupe at the source.
const modelIds = (payload) => [...new Set((payload?.data ?? []).map((m) => m.id).filter(Boolean))];

export default function SettingsPage() {
  const [settings, setSettings] = useState(() => loadSettings());
  const [showAiKey, setShowAiKey] = useState(false);
  const [ollamaModels, setOllamaModels] = useState([]);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [modelsHint, setModelsHint] = useState(null);
  const [aiTest, setAiTest] = useState(null);
  const [aiTesting, setAiTesting] = useState(false);
  const [tvStatus, setTvStatus] = useState(() => getTvStatus());
  const [tvTest, setTvTest] = useState(null);
  const [testing, setTesting] = useState(false);
  const [query, setQuery] = useState('');

  useEffect(() => subscribeTvStatus(setTvStatus), []);

  // The picker has to know what is actually on this machine the moment the page
  // opens — otherwise it offers a model that 404s until someone runs the pull.
  // Re-checking keeps a finished download visible without a reload.
  useEffect(() => {
    if (settings.aiProvider !== 'ollama') return undefined;
    let cancelled = false;
    const target = { aiProvider: settings.aiProvider, aiBaseUrl: settings.aiBaseUrl };
    const check = async () => {
      try {
        const ids = modelIds(await fetchJson(modelsEndpoint(target)));
        if (!cancelled && ids.length) setOllamaModels(ids);
      } catch { /* Ollama is down — the pills simply show no install status */ }
    };
    // Debounced, and re-armed rather than fired: aiBaseUrl is a text field, so an
    // immediate check sent one /models request per character typed into it.
    const first = setTimeout(() => void check(), 600);
    const timer = setInterval(() => void check(), 15000);
    return () => { cancelled = true; clearTimeout(first); clearInterval(timer); };
  }, [settings.aiProvider, settings.aiBaseUrl]);
  const [selected, setSelected] = useState(() => new Set(settings.pairs));
  const [toast, notify] = useToast(2200);

  const grouped = useMemo(() => {
    const q = query.trim().toUpperCase();
    const filtered = q ? UNIVERSE.filter((d) => d.symbol.includes(q) || d.base.includes(q)) : UNIVERSE;
    return GROUPS.map((g) => ({ group: g, items: filtered.filter((d) => d.group === g) }))
      .filter((g) => g.items.length > 0);
  }, [query]);

  const setField = (k) => (e) => setSettings({ ...settings, [k]: e.target.value });
  // Edited as text, one rule per line; saved as a list.
  const [checklistText, setChecklistText] = useState(() => (loadSettings().checklist ?? []).join('\n'));

  const togglePair = (sym) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(sym)) {
        if (next.size === 1) return prev;
        next.delete(sym);
      } else next.add(sym);
      return next;
    });
  };

  const groupAll = (items, on) => {
    setSelected((prev) => {
      const next = new Set(prev);
      items.forEach((d) => (on ? next.add(d.symbol) : next.delete(d.symbol)));
      if (next.size === 0) return prev;
      return next;
    });
  };

  const tilt = { ...TILT_DEFAULTS, ...settings.tiltGuard };
  const setTilt = (k) => (e) => setSettings((s) => ({ ...s, tiltGuard: { ...TILT_DEFAULTS, ...s.tiltGuard, [k]: k === 'on' ? e.target.checked : e.target.value } }));
  const savePreferences = () => {
    const fields = {
      risk: ['Risk per trade', readNumber(settings.riskPerTrade, 0.1, MAX_RISK_PCT)],
      blackout: ['News pause', readNumber(settings.newsBlackoutMin, 0, 240, { int: true })],
      minTrades: ['Minimum backtest trades', readNumber(settings.backtestMinTrades, 10, 1000, { int: true })],
      minPf: ['Minimum profit factor', readNumber(settings.backtestMinProfitFactor, 1, 5)],
      minWin: ['Profitable periods', readNumber(settings.backtestMinWindows, 0, 5, { int: true })],
      dailyLoss: ['Daily loss limit', readNumber(settings.dailyLossLimitPct, 0, 50)],
      perCcy: ['Same-currency limit', readNumber(settings.maxSameCurrency, 1, 10, { int: true })],
      markup: ['Swap markup', readNumber(settings.swapMarkupPct, 0, 10)],
      slip: ['Slippage', readNumber(settings.slippageSpreads, 0, 5)],
      streak: ['Tilt guard: losses in a row', readNumber(tilt.lossStreak, 0, 10, { int: true })],
      cool: ['Tilt guard: pause', readNumber(tilt.cooldownMin, 0, 1440, { int: true })],
      perDay: ['Tilt guard: trades a day', readNumber(tilt.maxPerDay, 0, 100, { int: true })],
    };
    const bad = Object.values(fields).find(([, v]) => v == null);
    if (bad) {
      notify(`${bad[0]} needs a number — nothing was saved`);
      return;
    }
    const [risk, blackout, minTrades, minPf, minWin, dailyLoss, perCcy, markup, slip, streak, cool, perDay] = Object.values(fields).map(([, v]) => v);
    const patch = {
      riskPerTrade: risk, defaultPair: settings.defaultPair, newsBlackoutMin: blackout,
      backtestMinTrades: minTrades, backtestMinProfitFactor: minPf,
      backtestMinWindows: minWin, backtestDeepHistory: !!settings.backtestDeepHistory,
      // Blank = not modelled (null); otherwise a rate in % a year.
      policyRates: Object.fromEntries(Object.entries(settings.policyRates ?? {}).map(([c, v]) => [c, v === '' || v == null || !Number.isFinite(+v) ? null : +v])),
      swapMarkupPct: markup, slippageSpreads: slip,
      dailyLossLimitPct: dailyLoss, maxSameCurrency: perCcy,
      tiltGuard: { ...tilt, on: !!tilt.on, lossStreak: streak, cooldownMin: cool, maxPerDay: perDay },
      checklist: checklistRules(checklistText),
    };
    saveSettings(patch);
    setSettings((s) => ({ ...s, ...patch }));
    notify('Trading preferences saved');
  };

  // Central bank policy rates from the BIS through the bridge: fills the
  // fields; "Save" keeps them, as with a rate typed by hand.
  const [ratesFrom, setRatesFrom] = useState(null);
  const pullRates = async () => {
    try {
      const r = await fetchContext('/api/rates');
      if (!r.ok) throw new Error(r.error);
      const got = Object.entries(r.rates).filter(([c]) => c in (settings.policyRates ?? {}));
      setSettings((s) => ({ ...s, policyRates: { ...s.policyRates, ...Object.fromEntries(got.map(([c, v]) => [c, v.rate])) } }));
      const dates = got.map(([, v]) => v.date).sort();
      setRatesFrom(got.length ? `${got.length} rates from the BIS, set between ${dates[0]} and ${dates.at(-1)}` : null);
      notify(got.length ? 'Rates filled in: press Save Settings to keep them' : 'The BIS had none of these rates');
    } catch (err) {
      notify(`Rates not updated: ${err.message}`);
    }
  };

  const saveTv = () => {
    saveSettings({
      tvEnabled: !!settings.tvEnabled,
      tvBackendUrl: settings.tvBackendUrl.trim() || 'http://localhost:5178',
    });
    setSettings((s) => ({ ...s, tvBackendUrl: s.tvBackendUrl.trim() || 'http://localhost:5178' }));
    notify('TradingView feed settings saved');
  };

  const testTv = async () => {
    setTesting(true);
    setTvTest(null);
    const result = await testTvConnection(settings.tvBackendUrl);
    setTvTest(result);
    setTesting(false);
  };

  const provider = aiProviderOf(settings);
  const prov = AI_PROVIDERS[provider];
  const baseLabel = provider === 'claudecode' ? 'Bridge URL' : provider === 'anthropic' ? 'Base URL' : 'Base URL (OpenAI-compatible)';

  // The provider pills, model pills and fields only edit this page's draft;
  // every other page reads what is SAVED. A passing "Test connection" on an
  // unsaved Ollama draft left the app on OpenAI with no key — every analysis
  // silently simulated — so the page says so until the draft is saved.
  const stored = loadSettings();
  const aiDirty = ['aiProvider', 'aiModel', 'aiBaseUrl', 'aiApiKey']
    .some((k) => String(settings[k] ?? '').trim() !== String(stored[k] ?? '').trim());

  const switchProvider = (p) => {
    if (p === provider) return;
    const cur = settings.aiModel.trim();
    // Only swap the model when it's still the other provider's default — a
    // user-typed model is kept.
    const keepModel = cur && cur !== prov.model && cur !== 'gpt-4o-mini' && !prov.models?.some((m) => m.model === cur);
    // One key field serves every provider: never carry a key to the wrong company.
    const wrongKey = AI_PROVIDERS[p].keyRequired && settings.aiApiKey.trim().startsWith('sk-ant-') !== (p === 'anthropic');
    setSettings({
      ...settings,
      aiProvider: p,
      aiBaseUrl: AI_PROVIDERS[p].base,
      aiModel: keepModel ? cur : AI_PROVIDERS[p].model,
      aiApiKey: wrongKey ? '' : settings.aiApiKey,
    });
    setOllamaModels([]);
    setModelsHint(null);
    setAiTest(null);
  };

  const fetchOllamaModels = async () => {
    setFetchingModels(true);
    setModelsHint(null);
    const t0 = performance.now();
    try {
      const ids = modelIds(await fetchJson(modelsEndpoint(settings), { timeoutMs: BRIDGE_TIMEOUT_MS }));
      setOllamaModels(ids);
      setModelsHint(ids.length
        ? { ok: true, msg: `${ids.length} model${ids.length === 1 ? '' : 's'} installed (${Math.round(performance.now() - t0)} ms)` }
        : { ok: false, msg: `Ollama is reachable but no models are installed — run: ollama pull ${AI_PROVIDERS.ollama.model}` });
    } catch (err) {
      setModelsHint({
        ok: false,
        msg: `Ollama not reachable at ${settings.aiBaseUrl} — is it running? Start it with: ollama serve. `
          + `Not installed yet? ${OLLAMA_INSTALL} (${err.message})`,
      });
    } finally {
      setFetchingModels(false);
    }
  };

  const testAi = async () => {
    setAiTesting(true);
    setAiTest(null);
    const t0 = performance.now();
    try {
      const text = (await aiChat(settings, [{ role: 'user', content: 'Reply with exactly: OK' }], {
        temperature: 0, maxTokens: 16,
      })).trim().slice(0, 60);
      const elapsed = ((performance.now() - t0) / 1000).toFixed(1);
      const hasThinking = /<\/?think>/.test(text);
      setAiTest({
        ok: Boolean(text) && !hasThinking,
        msg: text && !hasThinking
          ? `${settings.aiModel.trim() || prov.model} replied "${text}" in ${elapsed} s`
            + (aiDirty ? ' — not saved yet: click Save AI Settings so News, Signals and Strategies use it.' : '')
          : `${settings.aiModel.trim() || prov.model} returned no final answer after ${elapsed} s. `
            + 'A thinking model may have used its whole output window; try a larger context or a non-thinking model.',
      });
    } catch (err) {
      const model = settings.aiModel.trim() || prov.model;
      let why = provider === 'ollama'
        ? 'Is Ollama running with this model pulled?'
        : provider === 'claudecode' ? err.message : `Check the base URL and API key. (${err.message})`;
      if (provider === 'ollama') {
        // A daemon that is down and a model that is still downloading both show
        // up as a failure here — ask Ollama which one it is before reporting.
        const listed = await fetchJson(modelsEndpoint(settings)).catch(() => null);
        if (!listed) {
          why = `Ollama is not reachable at ${settings.aiBaseUrl} — start it with: ollama serve. Not installed yet? ${OLLAMA_INSTALL}`;
        } else if (!(listed.data ?? []).some((m) => m.id === model)) {
          why = `${model} is not on this machine yet — run: ollama pull ${model} `
            + '(a download that is still in progress answers 404 until it finishes)';
        } else {
          why = `installed but it did not answer — ${err.message}. Try: ollama run ${model}`;
        }
      }
      setAiTest({ ok: false, msg: `Test failed — ${why}` });
    } finally {
      setAiTesting(false);
    }
  };

  const saveAiModel = async () => {
    const model = settings.aiModel.trim() || prov.model;
    const base = settings.aiBaseUrl.trim() || prov.base;
    saveSettings({ aiProvider: provider, aiApiKey: settings.aiApiKey.trim(), aiModel: model, aiBaseUrl: base });
    // Only one model should sit in RAM at a time: saving a choice evicts
    // whatever else Ollama still has loaded from earlier runs.
    const stopped = provider === 'ollama'
      ? await unloadOtherOllamaModels({ aiProvider: provider, aiModel: model, aiBaseUrl: base })
      : [];
    setSettings((cur) => ({ ...cur, aiModel: model, aiBaseUrl: base, aiApiKey: cur.aiApiKey.trim() }));
    notify(stopped.length
      ? `Saved — stopped ${stopped.join(', ')}; only ${model} stays in memory`
      : 'AI model settings saved');
  };

  const savePairs = () => {
    const closing = engine.getTrades().filter((t) => t.status === 'open' && !selected.has(t.symbol));
    if (closing.length && !window.confirm(
      `Applying this closes ${closing.length} open trade${closing.length === 1 ? '' : 's'} on pairs you unticked `
      + `(${[...new Set(closing.map((t) => t.symbol))].join(', ')}) at the current price. Continue?`,
    )) return;
    engine.applyUniverse([...selected]);
    saveSettings({ pairs: [...selected] });
    notify(`Instrument universe updated — ${selected.size} enabled`);
  };

  const doReset = () => {
    const defaults = new Set(DEFAULT_ENABLED);
    const closing = engine.getTrades().filter((t) => t.status === 'open' && !defaults.has(t.symbol));
    if (!window.confirm(
      'Reset trading preferences, instruments and model settings to their defaults? '
      + 'API keys, the Telegram bot, your balance and account start are kept.'
      + (closing.length ? ` ${closing.length} open trade${closing.length === 1 ? '' : 's'} on non-default pairs will be closed.` : ''),
    )) return;
    const fresh = resetSettings();
    setSettings(fresh);
    setSelected(new Set(fresh.pairs));
    engine.applyUniverse(fresh.pairs);
    notify('Settings reset to defaults');
  };

  return (
    <div className="page settings-page">
      <section className="panel profile-card rise">
        <div className="profile-avatar"><User size={24} /></div>
        <div>
          <div className="profile-name">{settings.profileName}</div>
          {settings.profileEmail && <div className="profile-email">{settings.profileEmail}</div>}
        </div>
      </section>

      <section className="panel settings-section rise" style={{ animationDelay: '60ms' }}>
        <div className="panel-head">
          <span className="panel-title"><SlidersHorizontal size={14} /> Trading Preferences</span>
        </div>
        <div className="field">
          <label>Default Risk Per Trade (%)</label>
          <input aria-label="Default Risk Per Trade (%)" className="inp" type="number" min="0.1" max="10" step="0.1"
            value={settings.riskPerTrade} onChange={setField('riskPerTrade')} />
        </div>
        <div className="field">
          <label>Default Trading Pair</label>
          <select aria-label="Default Trading Pair" className="inp" value={settings.defaultPair} onChange={setField('defaultPair')}>
            {UNIVERSE.map((d) => <option key={d.symbol} value={d.symbol}>{d.symbol}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="daily-loss">Daily loss limit (% of balance, 0 = off) — stops new entries for the day</label>
          <input id="daily-loss" className="inp" type="number" min="0" max="50" step="0.5"
            value={settings.dailyLossLimitPct} onChange={setField('dailyLossLimitPct')} />
        </div>
        <div className="field">
          <label>
            <input type="checkbox" checked={!!tilt.on} onChange={setTilt('on')} /> Tilt guard on trades you place yourself
          </label>
          <div className="rate-grid">
            <label className="rate-cell"><span>Losses in a row</span>
              <input className="inp sm" type="number" min="0" max="10" step="1" value={tilt.lossStreak} aria-label="Tilt guard: losses in a row before a pause" onChange={setTilt('lossStreak')} /></label>
            <label className="rate-cell"><span>Pause, min</span>
              <input className="inp sm" type="number" min="0" max="1440" step="5" value={tilt.cooldownMin} aria-label="Tilt guard: pause in minutes" onChange={setTilt('cooldownMin')} /></label>
            <label className="rate-cell"><span>Trades a day</span>
              <input className="inp sm" type="number" min="0" max="100" step="1" value={tilt.maxPerDay} aria-label="Tilt guard: trades placed by hand a day" onChange={setTilt('maxPerDay')} /></label>
          </div>
          <span className="tf-hint">
            After that many losses in a row, new trades and orders you place wait for the pause (longer with each further loss).
            0 turns a rule off. Signals and armed strategies are not affected.
          </span>
        </div>
        <div className="field">
          <label htmlFor="checklist">Pre-trade checklist — one rule per line, each ticked before a paper trade from the chart's position tool</label>
          <textarea id="checklist" className="inp" rows={4} maxLength={2000} value={checklistText}
            placeholder={'e.g. Trading with the higher-timeframe trend\nNo high-impact news in the next 30 minutes\nStop beyond structure, not a round number'}
            onChange={(e) => setChecklistText(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="same-ccy">Max open positions leaning the same way on one currency</label>
          <input id="same-ccy" className="inp" type="number" min="1" max="10" step="1"
            value={settings.maxSameCurrency} onChange={setField('maxSameCurrency')} />
        </div>
        <div className="field">
          <label htmlFor="bt-trades">Backtest: minimum trades to arm a strategy</label>
          <input id="bt-trades" className="inp" type="number" min="10" max="1000" step="5"
            value={settings.backtestMinTrades} onChange={setField('backtestMinTrades')} />
        </div>
        <div className="field">
          <label htmlFor="bt-pf">Backtest: minimum profit factor to arm a strategy</label>
          <input id="bt-pf" className="inp" type="number" min="1" max="5" step="0.05"
            value={settings.backtestMinProfitFactor} onChange={setField('backtestMinProfitFactor')} />
        </div>
        <div className="field">
          <label htmlFor="bt-windows">Backtest: profitable periods needed, out of 5 (0 = off)</label>
          <input id="bt-windows" className="inp" type="number" min="0" max="5" step="1"
            value={settings.backtestMinWindows} onChange={setField('backtestMinWindows')} />
        </div>
        <div className="field">
          <label>Overnight financing: policy rates, % a year (blank = not modelled)</label>
          <div className="rate-grid">
            {Object.entries(settings.policyRates ?? {}).map(([c, v]) => (
              <label key={c} className="rate-cell">
                <span>{c}</span>
                <input className="inp sm" type="number" step="0.05" value={v ?? ''} aria-label={`${c} policy rate`}
                  onChange={(e) => setSettings({ ...settings, policyRates: { ...settings.policyRates, [c]: e.target.value } })} />
              </label>
            ))}
            <label className="rate-cell">
              <span>Markup</span>
              <input className="inp sm" type="number" step="0.1" min="0" max="10" value={settings.swapMarkupPct} aria-label="Broker swap markup"
                onChange={setField('swapMarkupPct')} />
            </label>
          </div>
          <span className="tf-hint">
            Trades held past 17:00 New York pay or earn the rate difference minus the markup (Wednesday counts three nights).
            {ratesFrom ?? `Defaults read on ${POLICY_RATES_AS_OF}`}; check your broker&apos;s swap table.
          </span>
          <div className="btn-row">
            <button type="button" className="btn ghost sm" onClick={pullRates}>Update from central banks (BIS)</button>
          </div>
        </div>
        <div className="field">
          <label htmlFor="slippage">Slippage on market fills (× the typical spread, 0 = off)</label>
          <input id="slippage" className="inp" type="number" min="0" max="5" step="0.1"
            value={settings.slippageSpreads} onChange={setField('slippageSpreads')} />
          <span className="tf-hint">Charged on entries and stops, in backtests and paper trades alike; a target is a limit order and fills at its level.</span>
        </div>
        <label className={`pair-check tv-toggle${settings.backtestDeepHistory ? ' on' : ''}`}>
          <input type="checkbox" checked={!!settings.backtestDeepHistory}
            onChange={(e) => setSettings({ ...settings, backtestDeepHistory: e.target.checked })} />
          Backtest FX and metals on years of Dukascopy history (first download of a pair can take minutes)
        </label>
        <div className="field">
          <label htmlFor="news-blackout">Pause entries around high-impact news (minutes, 0 = off)</label>
          <input id="news-blackout" className="inp" type="number" min="0" max="240" step="5"
            value={settings.newsBlackoutMin} onChange={setField('newsBlackoutMin')} />
        </div>
        <div className="btn-row">
          <button className="btn primary" onClick={savePreferences}><Save size={14} /> Save Settings</button>
          <button className="btn ghost" onClick={doReset}>
            <RotateCcw size={14} /> Reset to defaults
          </button>
        </div>
      </section>

      <section className="panel settings-section rise" style={{ animationDelay: '120ms' }}>
        <div className="panel-head">
          <span className="panel-title"><CandlestickChart size={14} /> TradingView Realtime Data</span>
          <span className={`tv-pill ${tvStatus.state === 'open' ? 'on' : ''}`}>
            <span className="tv-dot" />
            {tvStatus.state === 'open' ? 'Live' : tvStatus.state === 'connecting' ? 'Connecting…'
              : tvStatus.state === 'closed' ? 'Reconnecting…' : tvStatus.state === 'error' ? 'Error' : 'Off'}
          </span>
        </div>
        <p className="section-desc">
          Streams live quotes and 1-minute candles from TradingView through the bundled bridge server —
          no API key required. Start it alongside the app with <code>npm run dev</code> (or separately with{' '}
          <code>npm run dev:tv</code>).
        </p>
        <label className={`pair-check tv-toggle${settings.tvEnabled ? ' on' : ''}`}>
          <input
            type="checkbox"
            checked={!!settings.tvEnabled}
            onChange={(e) => setSettings({ ...settings, tvEnabled: e.target.checked })}
          />
          Enable realtime TradingView feed
        </label>
        <div className="field">
          <label>Bridge server URL</label>
          <input aria-label="Bridge server URL"
            className="inp"
            placeholder="http://localhost:5178"
            value={settings.tvBackendUrl}
            onChange={setField('tvBackendUrl')}
          />
        </div>
        <div className="btn-row">
          <button className="btn primary" onClick={saveTv}><Save size={14} /> Save Feed Settings</button>
          <button className="btn ghost" onClick={testTv} disabled={testing}>
            <Activity size={14} /> {testing ? 'Testing…' : 'Test Connection'}
          </button>
        </div>
        {tvTest && (
          <span className={`field-hint ${tvTest.ok ? 'ok' : 'bad'}`}>
            {tvTest.ok
              ? `Bridge reachable in ${tvTest.ms} ms — realtime data flowing.`
              : `Connection failed (${tvTest.ms} ms) — is the bridge running? (${tvTest.error ?? 'no response'})`}
          </span>
        )}
        {tvStatus.state === 'open' && (
          <span className="field-hint ok">Feed connected — charts, signals and prices use live TradingView data.</span>
        )}
      </section>

      <section className="panel settings-section rise" style={{ animationDelay: '180ms' }}>
        <div className="panel-head">
          <span className="panel-title"><Sparkles size={14} /> AI Model Integration</span>
          <span className="panel-sub">{prov.label}</span>
        </div>
        <p className="section-desc">
          Use Claude through the Claude Code login on this machine, call Claude or a cloud OpenAI-compatible
          endpoint with your own API key, or run a local model through Ollama — free and private, no key needed.
        </p>
        <div className="pills ai-provider-pills">
          {Object.entries(AI_PROVIDERS).map(([id, p]) => (
            <button key={id} className={`pill${provider === id ? ' active' : ''}`} aria-pressed={provider === id} onClick={() => switchProvider(id)}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="field">
          <label>Model</label>
          <input aria-label="Model"
            className="inp"
            list="ai-model-options"
            placeholder={prov.model}
            value={settings.aiModel}
            onChange={setField('aiModel')}
          />
          <datalist id="ai-model-options">
            {provider === 'ollama' && ollamaModels.map((m) => <option key={m} value={m} />)}
          </datalist>
          <span className="field-hint">
            {provider === 'ollama'
              ? 'Use any model you\'ve pulled with ollama. Default: '
                + `${AI_PROVIDERS.ollama.model} — hit "Fetch installed models" to list what is on this machine.`
              : provider === 'claudecode'
                ? 'Any Claude model id your plan includes.'
              : provider === 'anthropic'
                ? 'Any current Claude model id. Get a key at platform.claude.com — it is billed per use, '
                  + 'separately from a Claude subscription.'
                : 'Any OpenAI-compatible chat model id, e.g. gpt-4o-mini, deepseek-chat.'}
          </span>
        </div>

        {prov.models?.length > 0 && (
          <div className="field">
            <label>Which model to use</label>
            <div className="pills model-pills">
              {prov.models.map((m) => {
                const pulled = ollamaModels.includes(m.model);
                const chosen = settings.aiModel.trim() === m.model;
                return (
                  <button
                    key={m.model}
                    type="button"
                    className={`pill${chosen ? ' active' : ''}`}
                    aria-pressed={chosen}
                    onClick={() => { setSettings({ ...settings, aiModel: m.model }); setAiTest(null); }}
                  >
                    <b>{m.label}</b>
                    <span className="pill-note">
                      {m.note}
                      {ollamaModels.length > 0 && (pulled ? ' · installed' : ` · not pulled — ollama pull ${m.model}`)}
                    </span>
                  </button>
                );
              })}
            </div>
            <span className={`field-hint${aiSupportsVision(settings) ? ' ok' : ''}`}>
              {aiSupportsVision(settings)
                ? 'This model reads chart screenshots and uploaded images directly — the News screenshot flow '
                  + 'and Strategy uploads send it real pixels.'
                : 'This model is text-only — screenshot and image uploads fall back to the simulated desk read. '
                  + 'Pick Moondream or Qwen3-VL to enable them.'}
            </span>
          </div>
        )}
        {prov.keyRequired ? (
          <div className="field">
            <label>API Key</label>
            <div className="inp-wrap">
              <input aria-label="AI API key"
                className="inp"
                type={showAiKey ? 'text' : 'password'}
                placeholder={provider === 'anthropic' ? 'sk-ant-xxxxxxxxxxxxxxxx' : 'sk-xxxxxxxxxxxxxxxx'}
                value={settings.aiApiKey}
                onChange={setField('aiApiKey')}
              />
              <button className="inp-eye" aria-label={showAiKey ? 'Hide key' : 'Show key'} onClick={() => setShowAiKey(!showAiKey)} type="button">
                {showAiKey ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
          </div>
        ) : provider === 'claudecode' ? (
          <span className="field-hint ok">
            No API key: the bridge asks the <code>claude</code> command signed in on this machine. Questions go to Anthropic and
            count against your Claude plan&apos;s usage limits, shared with Claude Code itself. For your own use only.
          </span>
        ) : (
          <span className="field-hint ok">
            Runs locally via Ollama — no API key, requests never leave this machine. Start the server with <code>ollama serve</code>.
          </span>
        )}
        <div className="field">
          <label>{baseLabel}</label>
          <input aria-label={baseLabel} className="inp" placeholder={prov.base} value={settings.aiBaseUrl} onChange={setField('aiBaseUrl')} />
        </div>
        <div className="btn-row">
          <button className="btn primary" onClick={saveAiModel}><Save size={14} /> Save AI Settings</button>
          {provider === 'ollama' && (
            <button className="btn ghost" onClick={fetchOllamaModels} disabled={fetchingModels}>
              <Download size={14} /> {fetchingModels ? 'Fetching…' : 'Fetch installed models'}
            </button>
          )}
          <button className="btn ghost" onClick={testAi} disabled={aiTesting}>
            <Activity size={14} /> {aiTesting ? 'Testing…' : 'Test connection'}
          </button>
        </div>
        {aiDirty && (
          <span className="field-hint bad">
            Unsaved — the rest of the app still uses {AI_PROVIDERS[aiProviderOf(stored)].label}
            {stored.aiModel ? ` (${stored.aiModel})` : ''} until you click Save AI Settings.
          </span>
        )}
        {modelsHint && <span className={`field-hint ${modelsHint.ok ? 'ok' : 'bad'}`}>{modelsHint.msg}</span>}
        {aiTest && <span className={`field-hint ${aiTest.ok ? 'ok' : 'bad'}`}>{aiTest.msg}</span>}
        <span className="field-hint">
          {prov.keyRequired
            ? (settings.aiApiKey
              ? 'News desk, strategies and screenshot analysis will call your model for real analysis. Keys stay in this browser only.'
              : 'Leave empty to keep the built-in simulated analysis engines.')
            : `News desk and strategy analysis will call ${provider === 'ollama' ? 'your local model' : 'Claude on your plan'} — no key needed.`}
        </span>
      </section>

      <section className="panel settings-section rise" style={{ animationDelay: '240ms' }}>
        <div className="panel-head">
          <span className="panel-title">Instruments Universe</span>
          <span className="panel-sub">{selected.size} of {UNIVERSE.length} enabled</span>
        </div>
        <div className="inp-wrap search-settings">
          <Search size={14} />
          <input className="inp" aria-label="Search instruments to enable" placeholder="Search pairs, indices, stocks…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div className="groups">
          {grouped.map(({ group, items }) => {
            const enabledCount = items.filter((d) => selected.has(d.symbol)).length;
            return (
              <div key={group} className="group-block">
                <div className="group-head">
                  <b>{group}</b>
                  <span className="dim">{enabledCount}/{items.length}</span>
                  <button className="btn ghost sm" onClick={() => groupAll(items, true)}>All</button>
                  <button className="btn ghost sm" onClick={() => groupAll(items, false)}>None</button>
                </div>
                <div className="group-grid">
                  {items.map((d) => (
                    <label key={d.symbol} className={`pair-check${selected.has(d.symbol) ? ' on' : ''}`}>
                      <input type="checkbox" checked={selected.has(d.symbol)} onChange={() => togglePair(d.symbol)} />
                      {d.symbol}
                    </label>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
        <div className="btn-row">
          <button className="btn primary" onClick={savePairs}><Check size={14} /> Save &amp; apply universe</button>
        </div>
      </section>

      {toast && <div className="toast" role="status"><Check size={14} /> {toast}</div>}
    </div>
  );
}
