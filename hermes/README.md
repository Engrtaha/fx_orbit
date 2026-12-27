# Hermes as the desk's operator

[Hermes Agent](https://github.com/NousResearch/hermes-agent) runs beside FX Orbit as the
outside operator of the agent team: it checks the desk, scans with the radar, asks the
team when you tell it to, and writes a nightly review with lessons for you to approve.
It reaches FX Orbit only through the MCP server (`server/mcp.js`). It can draw levels
on the chart and remove its own, and, in its scheduled entry reviews, send a plan to
the **paper** account (`propose_trade`, offered because its server entry sets
`FXORBIT_PAPER_ORDERS`; remove that line for a desk that only watches). The bridge's
gate and the engine's limits decide whether a plan trades. No tool reaches a brokerage account.

This is the operating model of
[Chris0x88/hyperliquid-agent](https://github.com/Chris0x88/hyperliquid-agent) (MIT)
moved onto Hermes and FX Orbit:

| In that repo | Here |
|---|---|
| Claude Code or OpenClaw as the brain | Hermes, on the Claude subscription plugin |
| `SOUL.md`, `AGENTS.md`, `BOOTSTRAP.md` | `hermes/SOUL.md`, `skills/fxorbit-desk` (startup checks, workflow, rules) |
| Radar (screens every perp) | `radar` tool: the technical pillar only, thresholds in ATR; no volume, open-interest or funding data here |
| APEX (scan, then enter) | FX Orbit's schedule in radar mode: scan, then ask the team about the best instrument at the radar's threshold (55) or more |
| Guard trailing stops, risk limits, kill switch | FX Orbit's engine: stop on every trade, risk per trade, daily loss limit |
| REFLECT nightly review (`55 23 * * *`) | `skills/fxorbit-review`, same schedule |
| `memory/session.md` | Context Nest vault: `nodes/sessions/`, `nodes/lessons/`, `nodes/decisions/` |
| MCP `account`, `status`, `daemon_status` | `desk_status` |
| MCP `trade`, `wallet_*` | `propose_trade`: a plan to the paper account through the bridge's gate. No wallet or broker tool, on purpose |
| Pulse (capital inflow) | Not ported: FX Orbit has no open-interest feed |

## Setup (Windows; what was run on this machine)

```powershell
# 1. Hermes, without browser or computer-control parts
iex (irm https://hermesagent.com/install.ps1)        # or install.ps1 -NonInteractive -SkipBrowser -SkipComputerUse

# 2. Model: the official plugin that drives the installed `claude` program
hermes plugins install claude-subscription-directsdk
hermes config set model.provider claude-subscription-directsdk-experimental
hermes config set model.default sonnet
hermes config set plugins.entries.claude-subscription-directsdk-experimental.settings.extra_usage stop
hermes config set auth.adopt_external_logins false

# 3. The desk and the vault
hermes mcp add fx-orbit --command node --args D:/fx_orbit/fx_orbit/server/mcp.js
hermes mcp add contextnest --command node --env CONTEXTNEST_VAULT_PATH=D:/fx_orbit/fxorbit-nest `
  --args $env:APPDATA/npm/node_modules/@promptowl/contextnest-mcp-server/dist/index.js D:/fx_orbit/fxorbit-nest
#    then limit the vault to read and create (config.snippet.yaml shows the `tools.include` lines)

# 4. Skills and persona
Copy-Item hermes\skills\fxorbit-desk, hermes\skills\fxorbit-review, hermes\skills\fxorbit-research, hermes\skills\fxorbit-chart-desk, hermes\skills\fxorbit-day-trader, hermes\skills\fxorbit-analyst, hermes\skills\fxorbit-trading-concepts "$env:LOCALAPPDATA\hermes\skills\trading\" -Recurse -Force
#    fxorbit-analyst researches an instrument or holdings the way TradingAgents does (returns_risk, correlation,
#    portfolio_risk, optimize_portfolio, indicators, cited evidence, a five-tier rating, the desk's scoreboard)
#    fxorbit-day-trader takes one day trade from scan to paper order (time_machine, propose_trade with holdMinutes)
#    fxorbit-chart-desk reads and marks up FX Orbit's chart (chart_read, chart_draw, backtest, position_size) and writes a plan
#    fxorbit-research tests rules from YouTube, Reddit and X. For video it uses the `watch` skill of
#    bradautomates/claude-video (MIT), copied from a clone into skills\media\watch; that code is not in this repo
Copy-Item hermes\SOUL.md "$env:LOCALAPPDATA\hermes\SOUL.md"      # the original is kept as SOUL.default.md

# 5. Jobs, and the gateway that runs them
hermes cron create "every 2h" "Run the scheduled desk check from the fxorbit-desk skill." --name fxorbit-desk-check --skill fxorbit-desk --deliver local
hermes cron create "55 23 * * *" "Run the nightly review from the fxorbit-review skill." --name fxorbit-reflect --skill fxorbit-review --deliver local
hermes cron create "30 11 * * 1-5" "Run the morning plan from the fxorbit-chart-desk skill." --name fxorbit-morning-plan --skill fxorbit-chart-desk --deliver local   # 06:30 UTC here
# The strategy factory, no model asked: copy hermes\scripts\fxorbit_factory.py to %LOCALAPPDATA%\hermes\scripts first
hermes cron create "0 3 * * *" --no-agent --script fxorbit_factory.py --name fxorbit-factory --deliver local
# Entry review every hour, every day (paper plans through propose_trade; crypto only while the other markets are shut).
hermes cron create "5 * * * *" "Run the entry review from the fxorbit-chart-desk skill." --name fxorbit-entry-hourly --skill fxorbit-chart-desk --deliver local
# The three weekday entry reviews it replaces (paused: hermes cron pause <name>). Local times for UTC+5.
hermes cron create "15 12 * * 1-5" "Run the entry review from the fxorbit-chart-desk skill." --name fxorbit-entry-london --skill fxorbit-chart-desk --deliver local    # 07:15 UTC
hermes cron create "30 14 * * 1-5" "Run the entry review from the fxorbit-chart-desk skill." --name fxorbit-entry-midday --skill fxorbit-chart-desk --deliver local    # 09:30 UTC
hermes cron create "45 18 * * 1-5" "Run the entry review from the fxorbit-chart-desk skill." --name fxorbit-entry-newyork --skill fxorbit-chart-desk --deliver local   # 13:45 UTC
hermes gateway install
```

On Linux or macOS the config lives in `~/.hermes/` and the installer is
`curl -fsSL https://hermesagent.com/install.sh | bash`.

## The long-lived Claude token (yours to do)

Hermes works now through the `claude` login already on this machine. For a one-year
token that does not depend on that login, in your own terminal (never in a chat):

```powershell
claude setup-token                                                           # sign in in the browser, copy the token
hermes auth add claude-subscription-directsdk-experimental --label fx-orbit-pc   # paste it at the hidden prompt
hermes auth list claude-subscription-directsdk-experimental                  # the label should be listed
```

A token login cannot be used together with `extra_usage: stop` (or `ask`): Claude Code
reports no plan limits for a token, so the plugin cannot make its paid-usage check and
refuses every request. Either keep `stop` and put Claude Code's own login first, which
is what this machine does:

```powershell
hermes auth add claude-subscription-directsdk-experimental --api-key "$env:USERPROFILE\.claude" --label claude-code-login --priority 0
```

(the "key" here is a folder path, not a secret: the row only points at the login Claude
Code keeps), or set `extra_usage` to `notify` and rely on extra usage being off for the
account.

## Using it

```powershell
hermes                                   # chat: "is the desk ok", "scan the market", "ask the team about gold"
hermes -z "Run the desk check."          # one answer, then exit
hermes cron list                         # the two jobs; `hermes cron runs` shows what each did
hermes gateway status                    # the background process that runs them
```

Job output goes to `%LOCALAPPDATA%\hermes\cron\output\`.

## WhatsApp (what was run on this machine)

Hermes is linked to the owner's own WhatsApp number in self-chat mode: open
**Message yourself** in WhatsApp and write to it there. The bridge drops every message
that is not in that chat, so nobody else who writes to the number gets an answer.
It is Hermes' built-in Baileys bridge, an unofficial WhatsApp Web link, not the
Business API; WhatsApp can restrict an account for using one.

```powershell
# 1. Bridge packages (the wizard does this too; done ahead so it goes straight to the QR)
cd $env:LOCALAPPDATA\hermes\hermes-agent\scripts\whatsapp-bridge; npm install --no-fund --no-audit
# 2. Mode, then the wizard in a real terminal: type your number, scan the QR
#    (WhatsApp > Settings > Linked Devices > Link a Device)
Add-Content $env:LOCALAPPDATA\hermes\.env "WHATSAPP_MODE=self-chat"
hermes whatsapp
# 3. Where scheduled messages go: your own chat (number with country code, no +)
Add-Content $env:LOCALAPPDATA\hermes\.env "WHATSAPP_HOME_CHANNEL=<number>@s.whatsapp.net"
hermes gateway restart
# 4. Which jobs write to the phone: the morning plan and the nightly review. The rest stay local.
hermes cron edit <id of fxorbit-morning-plan> --deliver whatsapp
hermes cron edit <id of fxorbit-reflect> --deliver whatsapp
hermes send --to whatsapp "test"          # checks the link without asking the model
```

The wizard writes `WHATSAPP_ENABLED` and `WHATSAPP_ALLOWED_USERS` to `.env` once the scan
succeeds. The login is kept in `%LOCALAPPDATA%\hermes\whatsapp\session`: treat that folder
as a password and never copy it into this repo. To cut the link, remove the device in
WhatsApp > Linked Devices. A message from the phone is a Hermes turn like any other: it
has the same tools as the terminal chat, the paper `propose_trade` included, and counts
against the same Claude plan.

Lessons the review writes wait in the vault: `ctx --vault fxorbit-nest review list`,
then `review approve`. Only approved lessons reach the team's trader.

## What it costs

Every Hermes turn and every team member is a question on the Claude plan the `claude`
program is signed in to; there is no API key anywhere in this setup. With
`extra_usage: stop` Hermes refuses requests once the plan limit is reached instead of
continuing. Whether the account itself allows extra usage is set at claude.ai →
Settings → Usage, not here.
