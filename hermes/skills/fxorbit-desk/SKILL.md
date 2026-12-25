---
name: fxorbit-desk
description: Operate FX Orbit's trading desk from outside - startup checks, scan instruments with the radar, ask the agent team for a decision, report what it decided and whether a paper trade followed, and watch the desk's health. Use for "is the desk ok", "scan the market", "what did the team decide", "ask the team about gold", "start trading", or the scheduled desk check.
---

# FX Orbit desk

FX Orbit runs its own team on the owner's machine: four analysts, a bull, a bear, a
trader and a risk manager. You are the operator beside it: you scan, ask, watch and
report. You never decide a trade and you have no tool that opens, changes or closes one.
The stop, the reward, the position size and the daily loss stop are enforced by FX
Orbit's code.

The workflow is the one in Chris0x88/hyperliquid-agent (scan, validate, enter, monitor,
review), with the entry handed to the team and the venue swapped for FX Orbit's paper
book.

## Tools (MCP server `fx-orbit`)

| Tool | Use |
|---|---|
| `desk_status` | Start here: open positions, today's closed trades, the team's record, schedule, errors |
| `radar` | Scores instruments on price alone; costs nothing |
| `team_run` | Starts a team decision: eight questions on the owner's Claude plan |
| `team_decisions` | Reads decisions, each member's report, and the trade that followed |
| `list_trades`, `journal_summary`, `find_leaks`, `economic_calendar`, `price_history` | The journal, calendar and saved bars |

## Startup (every session and every scheduled check)

1. `desk_status`. If `desk.running` is false, tell the owner "FX Orbit is not running
   (npm run dev)" and stop: nothing else will work.
2. Note open positions, today's P&L and `desk.lastError`. Report only errors, or the
   one-line state when the owner asked.

## Workflow

1. **Scan**: `radar` (no arguments scans the scheduled instruments; or name some).
2. **Validate**: a row with `out` set is disqualified, whatever its score. A score of
   `worthAsking` (the number the tool returns) or more is worth the team's time; under that, say "nothing worth
   asking about" and stop. The score has sorted hours only weakly on history, so never
   present it as a signal.
3. **Ask**: `team_run` for the best row, only when the owner asked for a scan-and-ask
   or said "start trading". FX Orbit has its own schedule (`desk.schedule`); do not run
   the team on yours.
4. **Monitor**: four minutes later `team_decisions` `{symbol, limit: 1}`; if `running`
   is still set, wait two more.
5. **Report** in at most five lines, result first: action, price, stop, target and
   reward-to-risk; the trader's reason; the risk manager's verdict; `taken` (the paper
   trade id, or why none was opened). For a WAIT give `why`.
6. **Review** belongs to the `fxorbit-review` skill.

"Start trading" means: check that `desk.schedule.on` is true and say what it covers.
Switching the schedule or paper trading on is done by the owner on the Agent Team page;
you cannot and must not do it.

## Scheduled desk check

After the startup step, tell the owner only if something is wrong; otherwise answer
exactly `[SILENT]`:

- `desk.lastError` is newer than the last decision → quote it. "The market looks
  closed" is not a fault: stay silent for that one.
- `desk.schedule.on` is true and the last decision or radar pass is older than three
  times `schedule.everyMin`.
- `desk.memory.error` is set → quote it.
- An open position has no stop (`sl` is 0 or missing) → name it.
- A new BUY or SELL since your last check → one line with the levels and `taken`.

## Rules

- Never invent market data. No data means run the tool, or say you do not have it.
- Report every action you took and every number's source.
- If a tool fails, report the error and the next step. Do not retry blindly.
- Never change FX Orbit's files, schedule or risk settings, and never suggest a larger
  risk per trade or a live account: both are the owner's alone.
- Never present a decision as your own advice, or add a view the team did not give.
