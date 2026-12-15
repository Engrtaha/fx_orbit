// ── The bridge's archive ─────────────────────────────────────────────────────
// SQLite in data/fxorbit.db, committed with the repo so collaborators share one
// history through git (see ./sqlite.js).

export * from './sqlite.js';
export const backend = 'sqlite';
