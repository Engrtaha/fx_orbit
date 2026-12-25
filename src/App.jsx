import { Component, Suspense, lazy, useEffect, useState, useSyncExternalStore } from 'react';
import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import Sidebar from './components/Sidebar';
import TopBar from './components/TopBar';
import { BellRing } from 'lucide-react';

// Each page is its own chunk, loaded when first opened: the charting library
// only ships with the pages that draw charts, and the first paint no longer
// waits for all nine pages (the single bundle was ~650 kB).
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const SignalsPage = lazy(() => import('./pages/SignalsPage'));
const ChartsPage = lazy(() => import('./pages/ChartsPage'));
const LiquidityPage = lazy(() => import('./pages/LiquidityPage'));
const HistoryPage = lazy(() => import('./pages/HistoryPage'));
const NewsPage = lazy(() => import('./pages/NewsPage'));
const StrategiesPage = lazy(() => import('./pages/StrategiesPage'));
const PortfolioPage = lazy(() => import('./pages/PortfolioPage'));
const SessionsPage = lazy(() => import('./pages/SessionsPage'));
const TeamPage = lazy(() => import('./pages/TeamPage'));
const TelegramPage = lazy(() => import('./pages/TelegramPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const ReplayPage = lazy(() => import('./pages/ReplayPage'));
import { engine } from './data/marketEngine';
import { loadSettings, subscribeSettings } from './data/settings';
import { setPrivacy } from './utils/format';
import { loadLibrary } from './data/strategyBook';
import { shareOrders, syncTvFeed } from './data/tvClient';
import { tickSignals, syncSignalOutcomes } from './data/signalEngine';
import { startTradeSync } from './data/persistence';
import { startNewsWatch } from './data/newsWatch';
import { startTeamDesk } from './data/team';
import { sendAlert } from './data/alerts';
import { startDrawingSync } from './data/drawingSync';
import { startWeeklyReview } from './data/weeklyReview';
import { DRAWING_ALERT_EVENT, startDrawingAlerts } from './data/drawingAlerts';

const TITLES = {
  '/': { eyebrow: 'Overview', title: 'Dashboard' },
  '/signals': { eyebrow: 'Signal Engine', title: 'Trade Signals' },
  '/charts': { eyebrow: 'Price Action', title: 'Market Charts' },
  '/liquidity': { eyebrow: 'Order Book', title: 'Liquidity Heatmap' },
  '/history': { eyebrow: 'Performance', title: 'Trade History' },
  '/replay': { eyebrow: 'Practice', title: 'Bar Replay' },
  '/news': { eyebrow: 'Desk Feed', title: 'News Analysis' },
  '/strategies': { eyebrow: 'Systems', title: 'Trading Strategy' },
  '/team': { eyebrow: 'Agents', title: 'Agent Team' },
  '/portfolio': { eyebrow: 'Account', title: 'Portfolio' },
  '/sessions': { eyebrow: 'Market Hours', title: 'Trading Sessions' },
  '/telegram': { eyebrow: 'Notifications', title: 'Telegram Bot' },
  '/settings': { eyebrow: 'Configuration', title: 'Settings' },
};

// One broken page must not blank the terminal. Without this, any throw during a
// render (a corrupt archived row, a half-written localStorage record) unmounts the
// whole tree and the user sees an empty white window with no way back.
class PageBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="page">
        <section className="panel page-crash">
          <b>This page could not be drawn</b>
          <span>{String(this.state.error?.message ?? this.state.error)}</span>
          <p>
            The rest of the terminal still works — open another page, or reload if the
            message came back. Settings → Reset preferences clears a bad saved value.
          </p>
          {/* A page whose code failed to load (dev server restarting) stays failed:
              React.lazy and the browser both keep the failed import until a reload. */}
          <button className="btn primary" onClick={() => window.location.reload()}>Reload the terminal</button>
        </section>
      </div>
    );
  }
}

// Everything that trades, books outcomes or writes the archive. Only one tab
// per browser may run it: two tabs each opened the same signal's trade, sent
// two Telegram alerts and re-saved each other's closed trades as open.
function startTrading() {
  engine.start();
  syncSignalOutcomes();
  engine.syncStrategies(loadLibrary()); // armed books trade even if the page is never opened
  syncTvFeed();
  const unsubSettings = subscribeSettings(() => syncTvFeed());
  const sigTimer = setInterval(() => { void tickSignals(); }, 1000);
  // A hidden tab runs that timer about once a minute; feed messages keep coming.
  engine.afterCandle = () => { void tickSignals(); };
  engine.onTradeEvent = (event, t) => { void sendAlert(event, t); };
  // A limit order filled or cancelled at its price: the same notice a drawing alert shows.
  engine.onOrderEvent = (text) => window.dispatchEvent(new CustomEvent(DRAWING_ALERT_EVENT, { detail: { text } }));
  const stopTradeSync = startTradeSync();
  const stopOrderShare = shareOrders();
  const stopNewsWatch = startNewsWatch();
  const stopDrawingSync = startDrawingSync();
  const stopDrawingAlerts = startDrawingAlerts();
  const stopWeekly = startWeeklyReview(); // only the tab holding the engine lock sends it
  const stopTeamDesk = startTeamDesk(); // approved plans of the agent team become paper trades here
  return () => {
    stopWeekly();
    stopTeamDesk();
    stopDrawingSync();
    stopDrawingAlerts();
    engine.afterCandle = null;
    engine.onTradeEvent = null;
    engine.onOrderEvent = null;
    unsubSettings();
    clearInterval(sigTimer);
    stopTradeSync();
    stopOrderShare();
    stopNewsWatch();
  };
}

const LOCK = 'fxorbit-engine';
// How long a queued tab waits before it says so: the lock is normally granted at
// once, and React's development double-mount holds it for a moment.
const WAIT_NOTICE_MS = 400;

const webLocks = () => (typeof navigator !== 'undefined' && navigator.locks?.request ? navigator.locks : null);

// 'running' once this tab holds the engine lock; 'waiting' while another tab does.
// A browser without Web Locks (or a test renderer) just runs.
function useEngineLock() {
  const [role, setRole] = useState(() => (webLocks() ? 'starting' : 'running'));
  useEffect(() => {
    let stop = null;
    let cancelled = false;
    const locks = webLocks();
    if (!locks) {
      stop = startTrading();
      return () => stop?.();
    }
    const abort = new AbortController();
    let release = null;
    const notice = setTimeout(() => { if (!cancelled && !stop) setRole('waiting'); }, WAIT_NOTICE_MS);
    locks.request(LOCK, { signal: abort.signal }, () => {
      if (cancelled) return undefined;
      clearTimeout(notice);
      stop = startTrading();
      setRole('running');
      return new Promise((resolve) => { release = resolve; });
    }).catch(() => { /* aborted while queued */ });
    return () => {
      cancelled = true;
      clearTimeout(notice);
      abort.abort();
      stop?.();
      release?.();
    };
  }, []);
  return role;
}

// Drawing alerts that fired, on every page, until dismissed.
function DrawingAlertNotices() {
  const [items, setItems] = useState([]);
  useEffect(() => {
    const on = (e) => setItems((list) => [...list, { id: `${Date.now()}${Math.random()}`, text: e.detail.text }].slice(-4));
    window.addEventListener(DRAWING_ALERT_EVENT, on);
    return () => window.removeEventListener(DRAWING_ALERT_EVENT, on);
  }, []);
  if (!items.length) return null;
  return (
    <div className="draw-alerts" role="alert">
      {items.map((a) => (
        <div key={a.id} className="draw-alert">
          <BellRing size={14} /> <span>{a.text}</span>
          <button type="button" className="btn ghost sm" onClick={() => setItems((l) => l.filter((x) => x.id !== a.id))}>Dismiss</button>
        </div>
      ))}
    </div>
  );
}

function Layout() {
  const location = useLocation();
  const role = useEngineLock();
  const t = TITLES[location.pathname] ?? TITLES['/'];
  // Privacy mode (utils/format.js): set before the pages render, and a change
  // re-renders Layout, so every page prints amounts the new way.
  const privacy = useSyncExternalStore(subscribeSettings, () => !!loadSettings().privacy);
  setPrivacy(privacy);

  return (
    <div className="app">
      <Sidebar />
      <DrawingAlertNotices />
      <div className="main">
        <TopBar eyebrow={t.eyebrow} title={t.title} />
        {/* keyed by route so navigating away from a failed page clears its error */}
        {role === 'waiting' ? (
          <div className="page">
            <section className="panel page-crash" role="status">
              <b>FX Orbit is already open in another tab</b>
              <p>
                Only one tab trades at a time, so trades and alerts are never doubled.
                Close the other tab and this one takes over by itself.
              </p>
            </section>
          </div>
        ) : (
        <PageBoundary key={location.pathname}>
          <Suspense fallback={<div className="page"><p className="dim empty">Loading…</p></div>}>
          <Routes>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/signals" element={<SignalsPage />} />
            <Route path="/charts" element={<ChartsPage />} />
            <Route path="/liquidity" element={<LiquidityPage />} />
            <Route path="/history" element={<HistoryPage />} />
            <Route path="/replay" element={<ReplayPage />} />
            <Route path="/news" element={<NewsPage />} />
            <Route path="/strategies" element={<StrategiesPage />} />
            <Route path="/team" element={<TeamPage />} />
            <Route path="/portfolio" element={<PortfolioPage />} />
            <Route path="/sessions" element={<SessionsPage />} />
            <Route path="/telegram" element={<TelegramPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </Suspense>
        </PageBoundary>
        )}
      </div>
    </div>
  );
}

export default function App() {
  return (
    <HashRouter>
      <Layout />
    </HashRouter>
  );
}
