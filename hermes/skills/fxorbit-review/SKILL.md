---
name: fxorbit-review
description: Nightly review of what FX Orbit's agent team did (REFLECT) - match each closed trade to the decision behind it, find what worked and what did not, write a session note and at most one lesson to Context Nest for the owner's approval. Use when asked for the trading review, "reflect", or on the scheduled review job.
---

# FX Orbit nightly review

The nightly REFLECT of Chris0x88/hyperliquid-agent, for FX Orbit's paper book. The team
learns only through lessons the owner approves. You write them; you never publish them.

## Steps

1. **Collect**
   - `fx-orbit` → `desk_status`, then `list_trades` `{status: "closed", limit: 200}`; keep
     rows whose `source` is `Agent Team` or `Claude Code` (the entry reviews' own trades).
   - `fx-orbit` → `factory_status`: the strategy factory's candidates and their forward records.
   - `fx-orbit` → `paper_check`: the armed books' paper trades against a replay of their rules. If it is not `ok`, name each missing or extra trade and each book with a problem first in the report: a wrong number matters more than a result.
   - `fx-orbit` → `team_decisions` `{limit: 50, reports: true}`; a decision's
     `taken.tradeId` is the trade's `id`.
   - `contextnest` → `context_query` `#decision` for older decisions, `#lesson` for what
     is already written, and `#session` for your last notes.
2. **Analyse** with numbers, not impressions: R per trade (`r`), which member's lean was
   wrong on the losers, stops hit within a bar or two, trades taken into a release, and
   WAIT decisions the price then proved right or wrong (`price_history`).
3. **Session note** (every night there was a decision): `context_create` at
   `nodes/sessions/<yyyy-mm-dd>`, tags `session`, body: decisions today (count by
   action), trades opened and closed with R, anything the desk check flagged, and any
   factory candidate whose state changed (alive, soft, decaying, dead) with its forward
   trades and R. Five lines. A candidate is never called a strategy: about as many pass
   the court by luck as it finds (`byLuck`).
4. **Lesson**, only with five or more closed trades behind it: `context_create` at
   `nodes/lessons/<yyyy-mm-dd>-<short-slug>`, tags `lesson` plus the instrument, body:
   *Observation*, *Evidence* (trade ids and decision ids), *Rule for the trader* (one
   sentence the trader can follow). At most one a night.
5. **Report** to the owner in at most five lines, losses first: trades closed and net R
   today and since the start, the best and worst trade, and what you wrote. With fewer than five closed trades, say the lesson waits
   for more evidence.

Since 2026-12-24 the vault publishes at once (the owner turned its review off), so a
lesson reaches the trader unread: write one only with the evidence step 4 asks for.

## Never

- Publish, update or delete a Context Nest document.
- Call `team_run` from this job.
- Suggest a larger risk per trade or a live account; both are the owner's alone.
