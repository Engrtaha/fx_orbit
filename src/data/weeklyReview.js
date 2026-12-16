// ── Weekly review, built from the live book and sent on Sunday evening ──────
// utils/weeklyReview.js writes it; this file gathers the inputs and, when
// settings.weeklyReviewAuto is on, sends the current week once on Sunday from
// 18:00 local time: to Telegram when the bot is set up, and as a desktop
// notification when the browser allows them.

import { engine } from './marketEngine';
import { allDays, DEFAULT_ROUTINE, localDay } from './dayJournal';
import { loadSettings, saveSettings } from './settings';
import { sendTelegram, telegramReady } from './telegram';
import { reviewText, weekStart, weeklyReview } from '../utils/weeklyReview';

const CHECK_MS = 10 * 60_000;
const SEND_HOUR = 18;
const TELEGRAM_MAX = 4000; // Telegram's limit is 4096 characters

export function buildReview(weekOf = Date.now()) {
  return weeklyReview({
    trades: engine.getTrades(),
    days: allDays(),
    routine: loadSettings().dayRoutine ?? DEFAULT_ROUTINE,
    leaks: engine.leaks(),
    weekOf,
  });
}

export const sendReview = (rev, s = loadSettings()) => sendTelegram(s, reviewText(rev).slice(0, TELEGRAM_MAX));

// Returns the review it sent, or null when it is not time (or already sent).
export async function maybeSendWeekly(now = Date.now()) {
  const s = loadSettings();
  if (!s.weeklyReviewAuto) return null;
  const d = new Date(now);
  if (d.getDay() !== 0 || d.getHours() < SEND_HOUR) return null;
  const week = localDay(weekStart(now));
  if (s.weeklyReviewSent === week) return null;
  saveSettings({ weeklyReviewSent: week }); // first, so a slow send is not repeated
  const rev = buildReview(now);
  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      new Notification('FX Orbit weekly review', { body: rev.sections[0]?.lines[0] ?? rev.title, tag: `weekly:${week}` });
    }
  } catch { /* Android Chrome notifies only through a service worker */ }
  if (telegramReady(s)) {
    try { await sendReview(rev, s); } catch (err) { console.warn('[fxorbit] weekly review not sent to Telegram:', err?.message ?? err); }
  }
  return rev;
}

export function startWeeklyReview() {
  void maybeSendWeekly();
  const id = setInterval(() => { void maybeSendWeekly(); }, CHECK_MS);
  return () => clearInterval(id);
}
