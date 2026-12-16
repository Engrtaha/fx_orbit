// One day-journal record (data/dayJournal.js), checked the same way in the
// browser and on the bridge (/api/days).

export const MAX_MISSED = 20;
export const DEFAULT_ROUTINE = [
  'Checked the economic calendar',
  'Marked the key levels',
  'Set my maximum loss for today',
  'Rested and calm enough to trade',
];

export const localDay = (ms = Date.now()) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const emptyDay = () => ({ plan: '', checks: {}, notes: '', missed: [], updatedAt: 0 });

// Only the known fields, each capped: the same check runs on the bridge.
export function cleanDay(d) {
  const str = (v, n) => String(v ?? '').slice(0, n);
  const missed = (Array.isArray(d?.missed) ? d.missed : []).slice(0, MAX_MISSED).map((m) => ({
    id: str(m?.id, 40) || Math.random().toString(36).slice(2, 10),
    symbol: str(m?.symbol, 20),
    side: m?.side === 'SELL' ? 'SELL' : 'BUY',
    note: str(m?.note, 300),
    r: Number.isFinite(Number(m?.r)) && m?.r !== '' && m?.r != null ? Math.max(-50, Math.min(50, Number(m.r))) : null,
  }));
  const checks = {};
  for (const [k, v] of Object.entries(d?.checks ?? {}).slice(0, 30)) if (v === true) checks[str(k, 120)] = true;
  return { plan: str(d?.plan, 3000), checks, notes: str(d?.notes, 6000), missed, updatedAt: Math.min(Number(d?.updatedAt) || 0, Date.now() + 60_000) };
}

