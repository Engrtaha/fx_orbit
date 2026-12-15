// ── Outgoing alerts: a webhook for signal and trade events ─────────────────
// Discord, Slack, ntfy, Zapier or your own server: one JSON POST per event,
// sent through the bridge (a browser cannot POST JSON to most webhook hosts:
// CORS). Fire-and-forget; an outage never holds up trading. Telegram alerts
// for new signals are separate (telegram.js).

import { loadSettings } from './settings';
import { fetchJson } from '../utils/http';

export const ALERT_EVENTS = {
  signal_opened: 'New signal',
  signal_closed: 'Signal closed',
  trade_opened: 'Trade opened',
  trade_closed: 'Trade closed',
};

// One line a person reads in Discord or Slack, plus the fields a script reads.
export function alertPayload(event, x) {
  // A price crossing a chart line: no side, entry or levels to report.
  if (event === 'drawing_alert') {
    const text = `FX Orbit · Drawing alert: ${x.text}`;
    return {
      text, content: text, event, symbol: x.symbol, price: x.price ?? null, level: x.level ?? null,
      direction: x.direction ?? null, at: Date.now(),
    };
  }
  const side = x.side === 'LONG' || x.side === 'BUY' ? 'BUY' : 'SELL';
  const bits = [`${ALERT_EVENTS[event] ?? event}: ${side} ${x.symbol}`];
  if (Number.isFinite(x.entry)) bits.push(`entry ${x.entry}`);
  if (x.sl > 0) bits.push(`SL ${x.sl}`);
  if (x.tp > 0) bits.push(`TP ${x.tp}`);
  if (Number.isFinite(x.pnl) && event.endsWith('closed')) bits.push(`P&L ${x.pnl >= 0 ? '+' : ''}${x.pnl.toFixed(2)}`);
  const text = `FX Orbit · ${bits.join(' · ')}`;
  return {
    text, content: text, // Slack reads "text", Discord "content"
    event, symbol: x.symbol, side, entry: x.entry ?? null, sl: x.sl ?? null, tp: x.tp ?? null,
    pnl: event.endsWith('closed') ? x.pnl ?? null : null, reason: x.exitReason ?? x.status ?? null, at: Date.now(),
  };
}

export async function sendAlert(event, x, settings = loadSettings()) {
  const url = String(settings.webhookUrl ?? '').trim();
  // A drawing alert is armed by hand on each line, so it needs no event switch.
  if (!url || (event !== 'drawing_alert' && !settings.webhookEvents?.includes(event))) return null;
  const base = (settings.tvBackendUrl || 'http://localhost:5178').replace(/\/+$/, '');
  try {
    return await fetchJson(`${base}/api/alert`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, payload: alertPayload(event, x) }),
    });
  } catch {
    return null; // webhook or bridge down: never blocks trading
  }
}
