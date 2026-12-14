# fx_orbit

## Running it

```bash
npm run dev     # Vite on :5173 + TradingView bridge on :5178
```

First run after a clone: the bridge imports the bundled TradingView library from
its compiled `dist/`, which is not committed — build it once:

```bash
(cd server/vendor/Tradingview-API && npm ci && npm run build)
```

## Tests

```bash
npm test                          # unit tests (Vitest)
npx playwright install chromium   # once, for the browser test
npm run test:e2e                  # every page renders and responds in Chromium
```

## Backtest history

Strategy backtests on FX pairs and metals use years of bars from
[Dukascopy](https://www.dukascopy.com/swiss/english/marketwatch/historical/) via
[`dukascopy-node`](https://github.com/Leo4815162342/dukascopy-node): 2 years of 15m,
5 years of 1H, 8 years of 4H (built from 1H on TradingView's 4H hours). 1D, crypto,
indices and stocks use TradingView's ~5000 bars. The
first download of a pair's 15m history takes a few minutes; it is cached in
`~/.cache/fxorbit/dukascopy` (override with `FXORBIT_HISTORY_CACHE`). Turn it off
in Settings → Trading Preferences. If Dukascopy refuses a request, the backtest
falls back to TradingView and the strategy card says so. The app never tries to
get past Dukascopy's firewall. Check Dukascopy's terms of use before relying on
the data.

## Headline sentiment model (optional)

The bridge can read RSS headlines with FinBERT running on your machine. It is off
by default and needs a ~111 MB model download on first use:

```bash
npm i --no-save @huggingface/transformers   # per machine; npm ci removes it
FXORBIT_SENTIMENT=1 npm run dev
```

`/api/status` reports whether the model is ready. Its read only breaks ties:
it counts where the keyword read found no direction.

## OANDA practice account (optional)

Mirror an open paper trade onto an OANDA **practice** (demo) account, to see real
fills and spreads with no money at stake. Create a practice account and an API
token at OANDA, then start the bridge with:

```bash
OANDA_PRACTICE_TOKEN=... OANDA_PRACTICE_ACCOUNT=101-004-xxxxxxx-001 npm run dev
```

An open trade's detail view then shows **Mirror on practice account**. Every
order needs that click and a confirmation. The bridge only ever calls
`api-fxpractice.oanda.com`, refuses a live (fxtrade) host, and keeps the token
server-side.

## Practice and review tools

- **Bar Replay** (sidebar): load a pair's history from a date and step through it
  bar by bar; Buy/Sell at the latest close with a stop in ATR and a target in R.
  Practice trades stay in the browser and never touch the paper account. A
  closed trade's window has *Practise this setup in Bar Replay*.
- **Journal** (a closed trade's window): rules followed or broken, mistakes,
  emotion, tags and notes; History → *What works* groups results by them.
  Comments (for a mentor) and up to three chart screenshots per trade are kept
  in the shared database, so both of you see them after a pull; screenshots are
  downscaled JPEGs (≤200 KB, 150 in total, because the file is in git).
- **What-if exits** (History): your closed trades replayed with other stops and
  targets on the bars that followed.
- **Sweep** (a strategy card): a heatmap of 30 reward:risk × stop-distance
  variants. **Luck check**: the deflated Sharpe ratio after the number of
  backtests and sweep cells tried on that strategy.
- **Prop-firm check** (Portfolio): the account against FTMO-style rules.
- **Webhook alerts** (Telegram page): signal and trade events to Discord, Slack
  or any JSON receiver, delivered by the bridge.
- **MetaTrader import** (History): an MT5 Trade History Report (HTML), MT4
  statement or CSV. Imported trades feed the journal and statistics, never the
  paper balance. Report times are the broker's server time, read as UTC.
- **Slippage** (Settings): charged on entries and stops in backtests and paper
  fills, as a share of the typical spread (default 0.5).

## Shared database (SQLite, in the repo)

Trade history and the news archive live in **`data/fxorbit.db`**, a SQLite file
committed with the repo, so everyone who clones it works from the same history.
It uses Node's built-in `node:sqlite` (Node 22.13 or newer); there is no database
server to install.

Git cannot merge a binary file on its own, and the app writes to the database
whenever it runs. So `npm install` registers a merge driver for this clone
(`scripts/merge-db.mjs`; run `npm run db:merge-setup` if you skipped install).
When both of you committed the database, `git pull` combines the two:
- every trade and headline from both sides;
- deletions from both sides;
- a trade on both sides keeps the closed copy, or else the newer one.

Still stop the app before you pull, and commit and push the database soon after
using it. That keeps merges small.

If you pull while the app is running, reload the browser page afterwards. The page
keeps its own copy of the trade book and would save that copy back over what you
pulled. Trade ids are `T-` + time + random, so two machines never mint the same id.
The news archive keeps the newest 5000 items.

Bring in data from a PostgreSQL database (re-running is safe; rows merge by id):

```bash
npm run db:import                                                   # from docker/init/01-fxorbit.sql
DATABASE_URL=postgres://user@%2Ftmp/fxorbit npm run db:import       # from a live database
```

Remove a bad trade for good (a browser tab that still holds it cannot write it back):

```bash
npm run db:delete-trade -- T-1023 "bad price"
```

To keep using PostgreSQL instead of the file, start the app with `DATABASE_URL`
set: `DATABASE_URL=postgres://user:pass@localhost:5432/fxorbit npm run dev`.

Run one dev stack at a time — both ports are fixed:

- The browser talks to the bridge on `:5178` (Settings → TradingView backend URL must match). If a second `npm run dev` starts while that port is taken, the bridge now says so, stays idle and retries every 5s instead of crashing: under `concurrently -k` a dead bridge also kills Vite, which leaves the page half-rendered.
- `TV_PORT=5179 npm run dev` moves the bridge, but the app keeps looking at `:5178` until you change the backend URL in Settings.
- The badge at the top right reports where the prices actually come from: `LIVE` = the bridge is streaming, `SIM` = simulated prices (hover it for the reason).
- Vite binds `127.0.0.1:5173` with `strictPort`, so `http://localhost:5173` and `http://127.0.0.1:5173` both work and a second `npm run dev` fails loudly instead of quietly hopping to 5174 and shadowing the first.

To see what holds a port: `lsof -nP -iTCP:5178 -sTCP:LISTEN`.

File watching: Linux caps inotify watches per user, and a large editor workspace can
hold nearly all of them (VS Code held ~54k of 65,536 here), which used to crash Vite
with `ENOSPC`. Vite now watches only what the browser bundle is built from (not
`server/`, `tests/` or `dist/`), switches to polling on its own when fewer than 2,000
watches are free, and logs instead of crashing if it still hits the limit.
`FXORBIT_POLL=1 npm run dev` forces polling and `FXORBIT_POLL=0` forbids it. The
permanent fix is a higher limit: `sudo sysctl fs.inotify.max_user_watches=524288`
(add `fs.inotify.max_user_watches=524288` to `/etc/sysctl.d/99-inotify.conf` to keep it).

## Environment variables

All optional. Set them before `npm run dev`.

| Variable | What it does |
|---|---|
| `TV_PORT` | Bridge port (default `5178`). The app keeps looking at `:5178` until Settings → backend URL is changed. |
| `TV_HOST` | Address the bridge binds (default all interfaces; only loopback clients are served unless `TV_ALLOW_LAN=1`). |
| `TV_ALLOW_LAN` | `1` serves other machines on the network. Requests from other websites are still refused, and the OANDA routes stay local-only. |
| `DATABASE_URL` | Use PostgreSQL instead of `data/fxorbit.db`. |
| `FXORBIT_DB_FILE` | Use another SQLite file (tests use this). |
| `FXORBIT_HISTORY_CACHE` | Where Dukascopy history is cached (default `~/.cache/fxorbit/dukascopy`). |
| `FXORBIT_SENTIMENT` / `FXORBIT_SENTIMENT_MODEL` | `1` turns on the FinBERT headline model; the second picks another model id. |
| `FXORBIT_POLL` | `1` forces Vite to poll for file changes, `0` forbids it. |
| `OANDA_PRACTICE_TOKEN` / `OANDA_PRACTICE_ACCOUNT` | Turn on the OANDA practice mirror (see above). |
| `OLLAMA_BIN` / `OLLAMA_HOST` | Where `npm run dev` finds and serves Ollama for local AI. |
| `FH_BASE` / `AV_BASE` / `FF_BASE` | Override the Finnhub, Alpha Vantage and ForexFactory URLs (for a proxy or a test server). Your news API key is sent to whatever `FH_BASE`/`AV_BASE` names, so only point them at a server you trust. |

## PostgreSQL in Docker (optional)

`docker compose up -d` runs the project's PostgreSQL as a container (seeded
from a snapshot of the live database, loopback-only on `:5433`), so it runs
next to the app without touching any installed PostgreSQL. Details:
[docker/README.md](docker/README.md).
