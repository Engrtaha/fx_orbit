# Changelog

All notable changes to FxOrbit are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); this project is versioned by
date and commit while it stays pre-1.0.

## 2026-12-17 — A smaller shared file, a backup per sync

### Changed

- Headlines moved out of the shared `data/fxorbit.db` into each machine's own
  `data/news.db` (not committed). They were most of the 1 MB file, which every
  sync committed again; the shared file is now about 160 KB. A file from before
  has its news moved on the bridge's first open, and the table is only dropped
  once every row is confirmed in the cache. The merge driver no longer carries
  news.
- Open trades from before trades carried an owner get one: a signal's goes to
  the machine holding the signal, any other to the first machine that loads it
  after updating. A page refresh takes a closed copy over its open one whatever
  the versions, as the merge does.

### Added

- `npm run db:sync` saves `backups/fxorbit-before-sync-<time>.db` first and
  keeps the newest 10.

## 2026-12-17 — Two machines, one book

### Added

- Each trade records the machine that opened it (a random id the bridge keeps
  in its local folder). Only that machine closes it: TP, SL, weekend, manual.
  The other shows it as OTHER MACHINE until the closed row arrives. Trades
  from before carry no id and are managed wherever they are open.
- After a pull or `npm run db:sync` replaces the database file, an open page
  takes the newer rows and the deletions from the other machine without a
  reload (the bridge reports the file's identity with every sync).
- `FXORBIT_AUTO_SYNC=1` in `.env`: `npm run dev` runs `npm run db:sync` first.

### Removed

- The separate signal exit code: a signal saved before signals opened their
  own trade is turned into that trade once the archived book has loaded.

## 2026-12-17 — Signals are trades; one-command database sync

### Changed

- A saved signal opens its paper trade at once. The engine manages its exits
  like any trade's (TP, SL, weekend, minutes missed while the app was closed)
  and the signal takes the result; the separate signal exit code now serves
  only signals saved before this change.
- Open positions close for the weekend at the last real price even with the
  feed down (they used to stay open; signals already did this).
- The top bar's LIVE badge needs a real price, and its tooltip and the chart
  caption name pairs still waiting for the feed.
- The macOS (WebKit) browser tests also run on pushes that change the page.

### Added

- `npm run db:sync`: commits this machine's database, pulls and merges the
  other's row by row, checks it and pushes.
- Delete in a closed trade's window, recorded so it cannot come back.
- `npm run dev` warns about phantom-shaped trades on start (`db:check --warn`).
- `npm run whisper:setup`: installs local dictation and checks it works.

### Fixed

- `package-lock.json` showed as changed on Windows from line endings alone
  (`.gitattributes`: `* text=auto eol=lf`); `.serena/` is ignored.

## 2026-12-17 — Guards on the shared trade book

### Added

- `npm run db:check`, run by CI on every push: fails on phantom-shaped rows
  (exit over 20% from entry, beyond ±20R, flagged suspect, deleted id back).
- A close more than 3 stop distances and over 1% from the last real price is
  booked as SUSPECT: shown in History and the trade window, kept out of the
  balance and the statistics.
- The Signals instrument picker says when a pair is waiting for the feed or
  has no fresh price (`engine.feedStatus`).
- Portfolio, exposure and correlation count live signals as open positions,
  like the Dashboard (`engine.openPositions`).
- LICENSE: AGPL-3.0-or-later (the Pine runner, `pinets`, is AGPL).

### Fixed

- A tab left open across a `git pull` or a database fix re-sent its old copy
  of a trade every 10 s and overwrote the newer one. Trades now carry their
  version; the archive refuses an older one.

## 2026-12-17 — Dashboard counts live signals; npm run dev always stops first

### Changed

- `npm run dev` stops a running FX Orbit before it starts, every time, without
  asking. A port held by another program still stops it with a message.

### Fixed

- The Dashboard's Open Trades showed 0 while signals were live: a signal joins
  the trade book only when it closes. It now counts live signals too and says
  how many.

## 2026-12-17 — No trade opens or closes at the starting price

### Fixed

- A 15-minute (or higher) bar marked a symbol live before the feed sent any
  price, so signals opened or closed at the catalog's starting price (gold
  2384 against ~3600) and booked phantom TP and SL hits; 83 such trades were
  removed from the shared database. `lastLivePrice` now counts only a price
  the feed sent (1m bar or tick), and a disabled pair closes at that price or
  flat at entry, never at the starting price.

## 2026-12-17 — Results beyond ±20R left out of the statistics

### Fixed

- A stop recorded a hair from the entry made one trade read as hundreds of R,
  and a few such trades decided the leak finder and leak guard (a Mac showed
  buys "averaging -33.88R"). Leaks, *What works*, journal numbers, the day
  journal, the hour grid and auto-trade records now leave out results beyond
  ±20R (`statR`, `R_MAX`) and say how many were left out. The trade's own R
  and the export are unchanged.

## 2026-12-17 — Pine Script, candle patterns, real rates, calendar file, local dictation

### Added

- Chart → *Pine*: run a TradingView Pine v5/v6 indicator or strategy on the
  chart's bars with PineTS (AGPL-3.0, loaded on first use; `utils/pine.js`,
  `chart/usePine.js`).
- Chart → *Patterns*: classic reversal candle patterns after a move to reverse
  (`candlestick`, MIT; `utils/candlePatterns.js`). Trades store the pattern at
  entry; History and the leak finder group by it.
- Real rate gap under forex charts: BIS policy rate minus BIS consumer price
  inflation (`inflationRates`, `realRateTable`).
- News → *Add to calendar* (.ics) and the bridge's `/api/calendar.ics` (`utils/ics.js`).
- MCP tools `economic_calendar` and `market_context`.
- Local dictation with Whisper on the bridge (`FXORBIT_WHISPER=1`,
  `server/transcribe.js`, `/api/transcribe`); the browser's recogniser stays
  the fallback.

### Fixed

- Footprint's delta pane removed pane 1 whatever was in it; it now takes a pane
  of its own and removes only an empty one.

## 2026-12-17 — Leak guard, weekly review, blind drills, mentor view

### Added

- Leak guard: auto-trade skips signals inside a solid leak; the pre-trade
  checklist warns before a hand trade in one (`engine.leakFor`, `leakMatching`).
- History → *Weekly review*: copy, Markdown, print to PDF, Telegram, and an
  optional Sunday-evening send (`utils/weeklyReview.js`, `data/weeklyReview.js`).
- Trading day → *What your days show*: routine done vs not, and the R of
  missed trades (`utils/dayInsights.js`).
- Bar Replay → *Blind drill*: random instrument and date, hidden, prices
  rebased to 100; blind and normal results compared.
- History → *Export trades (CSV)* and *Export journal (JSON)* (`utils/exportData.js`).
- History → *Mentor view* (`utils/mentor.js`).

### Fixed

- *Ask your journal* kept the numbers from when the page opened: the engine
  changes its trade list in place, so the answer now follows the book's version.
- The History page works its leaks, Edge Score and groupings out again only
  when the book changes, not on every render.

## 2026-12-17 — Journal: trading day, leak finder, more imports, MCP

### Added

- History → *Trading day*: plan, routine checklist, the day's trades and P&L
  curve, notes and missed trades, kept per day in the browser and in the new
  `day_journal` table (`/api/days`, merged by the database merge driver).
- History → *Leak finder*: the costliest groups against the rest of the trades
  (Welch t), picked greedily, plus groups that started losing in the last 30
  days (`utils/leaks.js`).
- History → *Edge Score*, after LuxAlgo's open Edge Score v2 (`utils/edgeScore.js`).
- Trade import for TradingView Strategy Tester and Paper Trading exports and any
  one-row-per-trade CSV such as cTrader or FX Replay (`utils/fileImport.js`);
  these trades carry source *File Import*.
- A read-only MCP server for Claude and other AI apps (`server/mcp.js`, `npm run mcp`).
- Privacy mode (top bar eye) and browser dictation for notes.

## 2026-12-17 — Practice: prop challenges, tilt guard, ask your journal

### Added

- Bar Replay: a prop-firm challenge mode with FTMO-style rules, risk per trade, a
  time limit and a list of attempts; an open trade's worst point counts against the
  loss limits (`utils/replay.js`, `propCheck`'s `open`).
- Tilt guard: a pause after losses in a row and a daily cap on trades placed by hand,
  a warning soon after a loss, and a tilt meter in the pre-trade checklist
  (`utils/tilt.js`, `engine.tilt`).
- History: *Ask your journal*; the numbers come from the app, the AI model only words
  them (`utils/journalFacts.js`). A *Side* grouping in *What works*.

### Fixed

- An AI server's error message (for example Ollama's "model requires more system
  memory") is shown instead of "HTTP 500".
- Ollama models run through Ollama's own `/api/chat` with an 8,192-token context.
  Through `/v1`, `qwen2.5vl:7b` asked for 39.1 GiB of memory on a 23.5 GiB PC and
  failed; it now loads in about 13.6 GB.

## 2026-12-17 — Market context: COT, funding, policy rates, OANDA books

### Added

- A line under each chart: crypto funding rate, open interest and Bybit's long share;
  forex and metal carry, COT positioning and OANDA's long share (`server/marketData.js`,
  `components/MarketContext.jsx`).
- Dashboard panel with the CFTC's weekly speculator positioning per currency.
- Settings: policy rates filled from the BIS in one click.
- Liquidity page: OANDA's order and position books for forex, with an
  `OANDA_PRACTICE_TOKEN`. Not yet tried against OANDA itself (no token here).
- Desktop notifications for trades, signals, crossed lines and big orders.

## 2026-12-17 — Orders while away, big-order alerts, a clean chart

### Added

- Buy and sell stop orders, dragging an order's line, its stop or its target, and
  typing its price.
- The time the app was closed is replayed when it opens: orders fill and open trades
  close when and where they would have (`engine.replayMissed`).
- Liquidity page: the last 24 hours, and alerts on big orders.
- Forex order book from a cTrader demo account, read only, off until its keys are set
  (`server/ctrader.js`). Tested against a stand-in, not yet against cTrader itself.
- Clean chart (X).
- *What works*: the margin of error and a verdict on each group, in R. Auto-trade
  switches itself off on an instrument whose own record clearly loses.
- History asks for a review of the trades you placed yourself, one after the other.
- Bar Replay on every chart timeframe.
- `npm run stop`; `npm run dev` offers to close a copy that is already running.

### Changed

- Chart labels make room for each other, and the backtest line sits under the chart.
- A browser opened for the first time starts its own account now, instead of counting
  everyone's older trades against $100. A used-up account says so.

### Fixed

- After switching instrument the previous one's candles stayed up until the new ones
  loaded, and a line drawn then was saved at the wrong price.

## 2026-12-16 (night) — Buyers and sellers on forex charts, bridge restarts itself

### Added

- Forex and metal charts show the biggest sizes quoted in the last 6 hours: sellers
  red above the price, buyers green below it, like the waiting orders on crypto. The
  Liquidity page lists them with the time.

### Changed

- `npm run dev` restarts the bridge when its files change, so a pull no longer leaves
  the old bridge running behind a new page.
- The Liquidity page says when the bridge is old or not running, and what to do.

## 2026-12-16 (evening) — Liquidity page, limit orders, more timeframes

### Added

- Liquidity page: an order book heatmap for crypto (Coinbase, recorded by the
  bridge, `server/orderBook.js`) and the size quoted at the best bid and ask for
  forex and metals (Dukascopy). New bridge route `/api/depth`.
- Paper limit orders from the chart's position tool: shown on the chart, filled
  at their price, cancelled by hand or by the account rules.
- Chart overlays: high volume nodes (HVN), and the biggest limit orders waiting in
  the crypto order book. Both are switched on once for existing users.
- Volume profile: VAH, VAL and HVN can be switched on and off, and the value area's
  share can be set.
- 2m, 3m, 10m, 30m and 1W on the Charts page.

### Fixed

- Leaving the Charts page while price lines were on the chart (an active signal)
  repainted a removed chart and threw "Object is disposed".

## 2026-12-16 (later) — EMA cross

### Added

- EMA cross on the chart: EMA 9 and 26 with a dot at each cross and the trend
  now; both lengths can be changed and are saved (`emaCross`, `emaShort`,
  `emaLong`). It replaces the single EMA 20 while it is on.

## 2026-12-16 — Footprint you can read, undo/redo, alerts without the browser

### Added

- Line alerts sent by the bridge to Telegram (`TELEGRAM_BOT_TOKEN` and
  `TELEGRAM_CHAT_ID` in `.env`), also with the browser closed; the page then
  only shows them. The crossing rule moved to `src/utils/lineAlerts.js`.
- Undo and redo for every change to the drawings (Ctrl+Z, Ctrl+Y); Shift+click
  multi-select to move, hide, lock or delete several drawings at once.
- Clicking a trade marker on the chart opens that trade's window.
- Fine footprint (Overlays): 1H/4H/1D from 1-minute history, volume scaled to
  TradingView's.
- `npm run db:export` and `npm run db:merge-file` for copies of the archive.
- Browser tests against a stand-in bridge (`e2e/fakeBridge.js`), so the features
  that need real bars are tested too.

### Changed

- The footprint opens wide enough to show its numbers, and merges rows when
  zoomed out instead of hiding them.
- `.FxOrbit.qoder.site` and `telegram features checking.pdf` are no longer in the
  repository (kept on disk, listed in `.gitignore`).

### Fixed

- After switching timeframe with the footprint on, the chart was fitted to the
  previous timeframe's delta and opened with its bars squeezed to one side.

## 2026-12-15 (late night) — Footprint on every timeframe, wheel on macOS

### Fixed

- Footprint covered only the last ~3.5 days (5,000 one-minute bars): most 1H,
  4H and 1D candles had none. Each timeframe now reads the finest bars that
  reach back over all its candles (1m for 5m/15m, 5m for 1H, 15m for 4H, 1H
  for 1D). 1m reads 6 hours of ticks (all 300 candles), ending at the last
  candle so a closed market still shows them (`/api/footprint?end=`).
- Mouse wheel over a chart did not scroll the page in Safari's engine on
  macOS: the page is now scrolled by the app, not left to the browser.

### Removed

- PostgreSQL mode: `DATABASE_URL`, the `pg` dependency, `docker-compose.yml`,
  `docker/` and `npm run db:import` are gone. The bridge keeps only the SQLite
  archive in `data/fxorbit.db`; the Docker snapshot's trades and news were already
  in it.

## 2026-12-15 (night) — Chart overlays, journal heatmaps, risk panels

### Added

- Chart Overlays menu: your trades, high-impact news lines, session and kill-zone
  boxes, previous day/week levels and fair value gaps; with the footprint,
  stacked imbalances and delta divergence. Saved in Settings (`chartLayers`).
- Linked crosshair across a two or four chart layout.
- Drawings list: select, hide, lock, copy and delete; `hidden` and `locked`
  are stored and shared with each drawing. Chart screenshot as PNG.
- History: P&L calendar (UTC days) and average R by weekday and hour.
- Dashboard: currency exposure (risk at the stop per currency), pair
  correlation with a same-bet warning, and currency strength over 24 hours.
- Sessions: average range per UTC hour for an instrument.

## 2026-12-15 (evening) — Chart tools, alerts, strength meter, installable app

### Added

- Chart drawing tools: trendline, ray, horizontal line, rectangle, Fib circle,
  fixed range volume profile, text note, long/short position and anchored VWAP.
  Drawings can be selected, dragged by their body or handles, edited and
  deleted one by one.
- Volume footprint with imbalance marks and a cumulative-delta pane; session
  VWAP. All from tick volume and the 1-minute bars inside each candle: an
  estimate, not exchange order flow.
- Alerts on horizontal lines, trendlines and rays: fire once on a live
  crossing, in the app, on Telegram when set up and to the webhook.
- Drawings shared through the bridge's database (`chart_drawings`), with the
  newest edit winning in sync and in the git merge driver.
- Position tool with lots and dollar risk from your risk per trade, and a
  pre-trade checklist (Settings) before a paper trade from it.
- Keyboard shortcuts on the chart; a one, two or four chart layout.
- Currency strength meter on the Dashboard (live prices only).
- Installable app: manifest, icons and a service worker that caches this site's
  own files only.

## 2026-12-15 (later) — Audit fixes and journal tools

Re-run the backtest of every armed strategy: BACKTEST_VERSION is now 4
(slippage, entries after a market gap, weekend-only closes, swap to the exit
bar's close), so older passes show "Needs backtest" until re-run.

### Fixed

- An armed strategy traded once and then never again until the page reloaded.
- Two open tabs doubled every trade, signal and Telegram alert; a second tab
  now waits and takes over when the first closes. A closed trade can no longer
  be reopened in the archive by a stale tab.
- Live prices now come back after a sleep or network change (the bridge
  re-subscribes); a stop passed while the app was not watching fills at its
  level, not many R past it.
- AI stops inside the spread (instant stop-outs) are widened to two spreads,
  live and in the backtest.
- An AI reply can no longer arm a strategy that never passed a backtest. The
  AI plan's invented "backtest win rate" and drawdown are gone.
- Reversal backtests on long history no longer freeze the page (~23 s → <1 s).
- LAN mode no longer lets other websites reach the bridge; OANDA routes need
  this machine, a loopback Host and a JSON body.
- The balance reads the whole archived book, not the newest 500 trades.
- The forward test counts only the strategy's own trades and uses the
  two-sample error, so sound books are not disarmed by chance as often.
- Live and backtest now agree on market gaps, weekends, swap in R, the first
  trailing-stop bar and the 17:00 New York week (daylight time included).
- Strategy checks keep up in a background tab; prices re-render only the top
  bar; open signals count toward the daily loss limit.
- The news desk keeps every upcoming event; rescheduled events, malformed
  feeds, Finnhub times and Alpha Vantage throttling no longer lose data.
- Destructive buttons ask first; an emptied number field no longer saves 0.
- Accessibility: toggles reachable by keyboard, 4.5:1 text contrast, labels,
  a focus-managed trade window. Sessions and kill zones come from one table.
- `npm audit`: 0 vulnerabilities. `push.sh` keeps the token off the command line.

### Added

- **Bar replay** (new page): step through past bars and practise entries.
- **Trade journal**: tags, mistakes, emotion, rule check and notes per trade;
  History's "What works" groups by them.
- **Comments and screenshots** on each trade, for a mentor's review; kept
  through git merges.
- **What-if exits**: real trades replayed with other stops and targets.
- **Parameter sweep** heatmap per strategy (in a background worker).
- **Luck check**: each strategy card shows the deflated Sharpe ratio after the
  number of backtests and sweep cells tried.
- **Slippage** on market fills (Settings, default half a spread).
- **Prop-firm challenge check** on Portfolio (FTMO-style rules).
- **Webhook alerts** (Discord, Slack, any JSON receiver) for signals and trades.
- **MetaTrader import**: MT5/MT4 statements or CSV into the journal, never the
  paper balance.
- A test that runs the real bridge process; CI builds the vendored library for it.

## 2026-12-15 — Honest costs, forward tests, safe collaboration

### Added

- **Database merges:** a git merge driver (`scripts/merge-db.mjs`, registered
  on `npm install`) combines both collaborators' trades, headlines and deletions
  when both committed `data/fxorbit.db`.
- **Overnight swap:** financing per 17:00 New York rollover (Wednesday ×3) from
  policy-rate differences minus a markup. It is charged in backtests and on
  closed paper trades. Rates and markup are editable in Settings (defaults read
  2026-12-14; exotics blank until filled in).
- **Real spreads:** Dukascopy history carries ask − bid at each close, and a
  backtest entry pays the wider of that and the configured spread.
- **Forward tests:** each armed strategy's live paper trades are compared with
  its backtest. After 20 trades, a result more than 2 standard errors below the
  backtest disarms it.
- **8 years of 4H history** (Dukascopy 1H folded onto TradingView's 4H hours).
- **News pause in backtests**, from the archived high-impact calendar, with the
  coverage shown. High-impact events are no longer pruned from the archive.
- **Session filter** per strategy (Sydney / Tokyo / London / New York), live and
  in the backtest.
- **Backtest run counter:** after the first run, the card warns that the recent
  period is no longer unseen.
- **Test together:** armed strategies are replayed side by side: combined
  drawdown, positions open at once, and monthly correlation.
- **WebKit (Safari engine) browser tests** on macOS in CI.
- **Optional OANDA practice account:** an open paper trade can be mirrored on
  click, practice server only.

### Notes

- Lab rerun with all of this (swap, real spreads, news pause, 8 years of 4H,
  5 years of 1H): 4 pairs × 1H/4H × 9 rule versions = 72 combinations, **2
  passed**: USD/JPY SuperTrend on 1H (483 trades) and on 4H (264 trades).
  - Every gold 4H pass from the 2023–2026 data failed on 8 years with real
    costs. The closest was Keltner at profit factor 1.17.
  - Real spreads: gold's median is 4.2 pips at bar close against the 2.4
    configured; EUR/USD's is 0.3 against 0.6 (the wider one is charged).
  - Two passes in 72 tries is about what luck alone could produce. Paper-trade
    them through the forward test before trusting either.

### Changed

- `marketEngine.js` is split into `rules.js` (shared trading rules),
  `backtest.js` and the live engine. Imports are unchanged.

## 2026-12-15 — Long backtest history, consistency check, trade charts

### Added

- **Years of backtest history:** FX pairs and metals are backtested on Dukascopy
  bars through the bridge (2 years of 15m, 5 years of 1H) instead of
  TradingView's ~5000 bars (about 2.5 months of 15m). It uses `dukascopy-node`
  with its firewall bypass switched off. If Dukascopy refuses, the backtest uses
  TradingView's bars and the card says so. 4H, crypto, indices and stocks stay on
  TradingView. The card shows the source and date range.
- **Rolling-window check:** the history is cut into 5 consecutive periods, and a
  strategy must make money in at least 3 of them (a setting). Passes recorded
  before this check show **Needs backtest** until they are re-run.
- **More setups:** SuperTrend (10, 3) flips and Keltner channel (EMA 20 ± 2 ATR)
  breakouts, plus an optional **Chandelier trailing stop** (22, 3×ATR) that
  replaces the fixed target. All use textbook settings, the same rule live and
  in the backtest, and the backtest gate.
- **Charts:** an equity curve with drawdown below it (History, and every
  backtested strategy card), a histogram of results in R, and a best-vs-worst-move
  (MFE/MAE) scatter. "What works" can group by day and hour opened (UTC).
- **Optional headline sentiment** (FinBERT, local, off by default; see README).
  Its read only breaks ties where the keyword read finds no direction.

### Fixed

- **Pages would not scroll:** the app shell's row grew to the full height of the
  page's content, and `body` (overflow hidden) clipped the rest. The shell now
  holds one window-height row and each page scrolls inside it. Centred pages
  centre with padding, so the wheel also works over the side gutters. A plain
  wheel over a chart now scrolls the page; Ctrl/⌘ + wheel or a trackpad pinch
  zooms the chart, and a sideways swipe pans it. The Charts page keeps its
  520px chart and scrolls instead of squashing it. Browser tests cover all of
  this.

### Changed

- R is measured against a trade's first stop (`context.initialSl`), so a
  trailing stop does not distort it.

### Notes

- Lab rerun on the long history (pair spread, weekend close, 48-bar time stop,
  200 bars for trailing books): 4 pairs × 15m/1H/4H × 9 rule versions = 108
  combinations. 13 passed.
  - **None passed on 15m** over 2 years. The earlier 15m passes on 2.5 months of
    bars did not hold up on longer history.
  - Every failure was on average R or profit factor; the rolling-window check
    decided none of them.
  - On 1H, only USD/JPY SuperTrend passed (483 trades over 5 years).
  - Most passes are XAU/USD 4H (8 of 9 versions). That history is TradingView's
    2023–2026, which spans gold's long rally.
  - Also passed: EUR/USD 4H trend with the trail; USD/JPY 4H SuperTrend,
    reversal and trend with ADX.
  - With 108 tries, a few passes are expected by luck. Paper-trade a pass before
    trusting it.

## 2026-12-15 — Breakout setup, trend-strength filter, browser tests

### Added

- **Breakout setup** (Strategies → Edit → Setup): enters on the first close
  beyond the previous 20-bar Donchian channel (the classic Turtle entry), stop
  2×ATR, target at the book's R:R. Live trading and the backtest share one entry
  rule (`trendEntry`), so they cannot drift apart.
- **"Only when trending (ADX ≥ 20)"** option for trend and breakout books: skips
  entries while Wilder's ADX(14) is below 20. It is off by default. Turning it on
  disarms the book until it passes a new backtest.
- ADX and Donchian come from [`trading-signals`](https://github.com/bennycode/trading-signals)
  (MIT, no runtime dependencies). EMA and ATR stay the engine's own, so existing
  books' stops and crosses are unchanged.
- **Browser smoke test** (`npm run test:e2e`, Playwright + Chromium). Every page
  must render without an uncaught error, sidebar clicks must navigate, and prices
  must tick. It runs as a separate CI job.

### Changed

- An armed book trades only if its stored backtest pass is for the same setup
  and filter it uses now.

### Notes

- The new rules were replayed on 5000 real bars of XAU/USD, EUR/USD, GBP/USD and
  USD/JPY (15m, 1H, 4H), with a fixed 48-bar time stop, the weekend close and the
  pair's spread. That is 60 combinations, and 11 passed the gate. Neither the
  filter nor the breakout helps across the board. Their parameters are the
  textbook values, fixed before testing.
- Treat a single pass as a candidate to paper-trade, not proof. With 60 tries, a
  few passes are expected by luck. The 15m history covers only about 2.5 months,
  and some passes rest on 15–22 held-out trades. Arming on the Strategies page
  uses the book's own time stop, so its numbers differ from these.

## 2026-12-15 — Honest numbers and account risk limits

### Added

- **Backtests you can trust more:** a strategy must also make money on the most
  recent 30% of its history (held out), reach a minimum profit factor (default
  1.2) and trade at least 30 times (both settings). Results show the win rate
  next to the win rate needed to break even at the R actually made, and a
  95th-percentile drawdown from 1000 reshuffles of the trades (marked rough under
  200 trades). Backtests close FX/index trades before the weekend, as live does.
- **Account risk limits** (Settings → Trading Preferences): a daily loss limit
  (default 3% of the day's starting balance, open losses included) that stops new
  entries until 00:00 UTC, and a cap on positions leaning the same way on one
  currency (default 2; active signals count). Refused trades and signals say why.
- **Journal:** each trade's best and worst move (MFE/MAE, in R) is stored when it
  closes; History shows expectancy, breakeven vs actual win rate, average win and
  loss in R, the longest losing streak and the average best move.

### Changed

- **Time stops are enforced:** a trade with a maximum hold (a strategy's
  "exit after N hours", the News desk horizon) closes at the market when it runs
  out, and the backtest applies the same rule.
- **No more blur layers:** the ~15 `backdrop-filter` panels over the fixed
  full-screen background were re-composited on every price tick and froze the
  app in macOS fullscreen; panels are now opaque enough to stand without them.
- **Live fills pay the spread:** buys fill at mid + spread, sells at mid − spread,
  for trades and signals, matching the backtest. Paper P&L is lower and honest.
- Reversal strategies size their stop from their own timeframe's ATR, as the
  backtest does.

### Fixed

- A price tick can no longer open a higher-timeframe bar at the tick price; the
  feed's next 1m candle rolls bars with its own open. The chart repaints when the
  engine swaps in TradingView's own bars.
- The News desk says why a trade was refused (limits, no live price) instead of
  "Instrument unavailable". A trade placed from the News desk is not held by the
  news pause, which exists for automatic entries and signals.
- The same-currency cap counts FX pairs and metals only; an index, stock or coin
  quoted in USD is not a dollar bet.
- A daily-loss pause says so on Signals, with today's figure.
- A restored open trade whose stop was passed while the app was closed fills at
  its stop on the first live price, not at the whole gap.
- Strategy entries happen only on the bar that just closed (reversals no longer
  enter up to 3 bars late; a reload or a late arm no longer re-trades an old
  cross). A backtest that finishes after its book was edited is dropped.
- An empty calendar reply no longer switches the news pause off; headlines with
  no identifiable currency no longer move every pair's news bias.
- The refetch on bar close runs once at a time and keeps the forming bar when
  the reply lags; an older client can no longer erase a trade's stored context.

## 2026-12-15 — Backtested strategies, trade reasons, news pause, true charts

### Added

- **Strategies are backtested before they trade.** Auto-trade runs the book's own
  rule over up to 5000 past bars of its timeframe (TradingView history through the
  bridge), with the live stop/target math and the spread charged. It arms only with
  at least 20 trades and a positive average R; the card shows trades, win rate,
  R/trade, profit factor and max drawdown. Changing a book's trading rules disarms
  it until it passes again, and the engine ignores an armed book without a pass.
- **Every trade records why it was taken** (`trade_history.context`): RSI,
  momentum, score, spread, ATR, session, hour, news bias, and the caller's setup
  (strategy, momentum, news, AI vs engine signal). History → *What works* groups
  closed trades by setup, source, AI vs engine, session, news alignment or
  instrument, in R and P&L.
- **Entries pause around high-impact news.** No new trade or signal on an
  instrument from 15 minutes before to 15 minutes after a high-impact release on
  either currency (Settings → Trading Preferences; 0 turns it off). The calendar is
  refreshed every 5 minutes on every page, and Signals shows the pause.
- `npm run db:delete-trade -- <id>` removes a trade and blocks it from being
  written back by a stale browser tab (T-1023 had come back that way).

### Fixed

- Higher-timeframe bars built from live 1m candles now match TradingView's own
  15m and 1H bars exactly in a replay of real XAU/USD, EUR/USD, BTC/USD and US100
  data. A new bar opens at its first 1m open, not the previous close (US100 was off
  on every bar), and volume accumulates instead of staying 0. Crypto volume keeps
  4 decimals. After a market closure the first bar starts at the session open
  (US100 4H restarts at 23:00 on Sunday). TradingView's own 1m history can miss a
  session's first minutes, so when a built bar closes the timeframe is refetched
  and the closed bar becomes the feed's own.
- A live quote tick past a minute boundary no longer lands in the closed 1m bar
  (the feed sends ticks without a time; the clock decides). Verified against a
  4-minute live stream: every closed 1m bar matched the REST bars.
- The news pause reads the calendar from its own request, so a long headline
  feed can no longer push upcoming releases out of it. Headlines are polled only
  from the keyless RSS source, to spare quota-limited providers.
- The chart labels simulated bars and redraws when the real bars arrive; it used
  to show the walk unlabelled until the pair or timeframe changed. Same for the
  trade detail chart.
- Trend strategies cross the EMAs on their own timeframe's closed bars, once per
  cross (they used 1m closes whatever the timeframe).
- The signal-detail cache is keyed on score and price, not only the tick count.

## 2026-12-14 — Shared SQLite archive, bridge hardening

### Changed

- **Trade history and the news archive live in `data/fxorbit.db`** (SQLite, built-in
  `node:sqlite`, Node >= 22.13), committed with the repo so collaborators share one
  history through git. `DATABASE_URL` still selects PostgreSQL. `npm run db:import`
  copies the Docker snapshot or a live PostgreSQL database in. News keeps the newest
  5000 items.
- **Trade ids are `T-` + time + random** instead of `T-001…`, so two machines
  sharing the archive never mint the same id.

### Fixed

- The bridge refuses requests and websockets that carry a foreign `Origin`. CORS
  alone still let any site POST into `/api/trades` and open TradingView sessions.
  `TV_ALLOW_LAN=1` lifts the check along with the others.
- A websocket closing mid-subscribe no longer leaves TradingView watchers running.
- A higher-timeframe backfill no longer lets trades exit or fill on the seeded
  catalog price before the first live 1m price.
- Signal closes are not booked twice when a manual close races the tick loop.
  A model reply of `null` for stop or confidence now falls back to the defaults
  instead of 0.
- Live EMA-20 recomputes the forming bar from the last closed bar, instead of
  compounding on every tick.
- Strategy merge writes into the current library. A disarm or delete made while
  the model ran is no longer reverted.
- A malformed screenshot-analysis reply no longer crashes the News page.
- The History source filter lists Trade Signal and News AI, and unknown routes go to
  the dashboard.
- Signals are saved only on a live price, with their levels moved onto it. Before
  the feed connected, a signal priced off the simulated walk could be booked into
  the balance as a phantom TP or SL.
- A restored open trade whose stop or target is NULL no longer closes at price 0.
- When the feed drops, loaded timeframes are refetched on reconnect instead of
  keeping the walk's invented highs and lows in the 15m ATR and reversal scan.
- On a live symbol, stops and reversal reads use real bars only, never the seeded
  walk that stands in until a timeframe loads.
- Stops fill at the gapped price, not exactly at the level, for trades and
  signals. A 1m wick through a level counts for trades opened before that bar.
- A sell-only book no longer also buys because its rules say "short-term",
  "sell-side" or "long wick"; "close 1/2 at the target" is no longer read as 2R.
- The news desk closes and marks trades at the last live price.
- News feed: a slower, older refresh no longer overwrites a newer one.
- Trade detail updates when the trade closes, and picks a timeframe whose bars
  reach back to the open.
- Toasts no longer cut each other short (one shared `useToast` hook). Search
  results, History rows and show/hide-key buttons work from the keyboard and
  have accessible names.
- Dashboard, Portfolio and History recompute only when the trade book changes,
  not on every price tick. Portfolio's unrealized P&L uses the live price.
- PostgreSQL mode backs off only on an outage, not after one bad statement, and
  de-duplicates ids within an upsert.
- Default profile is a generic "Trader" with no email.
- Higher-timeframe bars roll from the feed's own last bar, so 4H/1D bars anchored
  at 22:00 UTC keep updating. A quote tick past a 1m boundary no longer lands in
  the closed bar.
- One position per symbol both ways: a manual, strategy, auto or news trade is
  refused while that symbol has an active signal.
- Signals use the same exits as trades: real 1m wicks count, the stop is assumed
  first, and a target fills at its level.
- List keys built from AI-written text include the index, so duplicate rules no
  longer drop items.
- CI (GitHub Actions, Node 22 and 24): lint, tests, build and an integrity check
  of `data/fxorbit.db` on every push and pull request.

## 2026-10-20 — Known limits closed

### Changed

- **Each instrument has its own pip value.** One lot is the instrument's contract —
  100,000 units of FX, 100 oz gold, 5,000 oz silver, 1/point index CFDs, 100 shares,
  1 coin — and a pip is converted to USD at live crosses. US100 is $1/point per lot
  (was $10), USD/JPY ~$6.7/pip. Sizing uses the same value, so a stop still costs
  exactly Risk Per Trade; a 30x exposure cap replaces the flat 10-lot ceiling.
- **Strategies carry explicit trade fields** — Setup (reversal / trend), Reward:risk
  and Max hold (hours) — editable in the strategy editor and returned by the AI
  analyst. Rule text is read only to fill them for older records. "Session
  liquidity" no longer marks a trend book as a reversal book.
- **Hold time is stored with each trade** (`max_hold_ms`, added in place to existing
  archives, including databases seeded from the Docker snapshot).
- **Signals expire** after the book's hold time, else 16 bars of their timeframe, and
  are booked "expired" at the live price before the next one is generated.
- **Reversal backtest on the chart:** every marked reversal replayed at the book's R:R
  and hold (pessimistic on bars touching both levels). On 300 real bars × 8
  instruments the default detector was positive on 15m (+0.3R/trade at 1:2.5) and
  1H at 1:4.5, negative on 5m and 4H — thresholds are left untuned on purpose.
- **News tone handles negation and extremes:** "fails to rally", "halts slide",
  "pares gains", "no rate cut", "18-month lows", "record high"; whole-word keys stop
  "Rosengren" and "missile" from scoring.
- **Pages load on demand:** the initial bundle fell from 646 kB to 284 kB.
- **Page tests:** every page is rendered against seeded state (balance window,
  R:R, reversal badge, expiry, strategy fields) — no new dependencies.

## 2026-10-20 — Account sizing, strategy R:R, reversals, news direction, Ollama

### Fixed

- **Trades could be far bigger than the account.** Every position was floored at
  0.01 lot ($0.10/pip): with $126 at 2% risk ($2.52) any stop wider than 25 pips
  overrode the risk setting, so a BTC/USD volatility stop lost $50–80 and its target
  paid ~$200. Lots are now fractional and rounded down, so a stop-out never costs more
  than Risk Per Trade.
- **Reloading the page inflated open trades.** The sim→live "rebase" multiplied trades
  restored from the archive by live price / catalog seed (≈1.7× on gold), stretching
  entry, stop, target and P&L. Removed — no trade is ever opened on a simulated price.
- **Trades were closed on the random walk.** With the feed down (or before it
  connected after a reload) TP/SL and Time Stop were judged against simulated prices.
  The book now only acts on live prices; a disabled pair or a desk close with no live
  price closes flat at entry.
- **Account window.** Portfolio → Edit → *Start account from now* makes the balance,
  best/worst trade and win rate count only trades closed after that moment. History
  is never deleted.
- **Signals ignored the strategy's R:R.** Targets were always 2.5R. The strategy's own
  rules ("TP at 1:4.5", "4.5R", "R:R of 3") now set the target for signals, the engine
  fallback and armed strategies; R:R displays as `1:4.5`.
- **Reversal signals.** Liquidity sweeps of an established swing (closed back inside
  the range) and first RSI-exhaustion breaks (≥75/≤25) are marked on the chart
  (SWP / RSI arrows), badged on signals and used as the signal side for reversal-type
  books (or with no book). Momentum alone used to call RSI 70 bullish.
- **News direction was often inverted.** The subject is now what the headline names
  first (codes, names like gold/yen/dollar/Fed, pairs, index names), not the feed's
  USD-first currency list — "Gold falls as dollar strengthens" is bearish gold, not
  bullish. Tone is read from the subject's own clause; unemployment/jobless claims
  score inverted; a currency none of the enabled instruments carries is never traded
  on the default pair; chips show the call for the traded pair; risk flags compare the
  pair direction, not the raw tone. AI replies get the pair side derived from the
  subject's tone. Server tagging uses word boundaries ("DECADE" is no longer CAD).
- **Signals and stops ran on invented candles.** The feed streams 1-minute bars only;
  every other timeframe was the seeded random walk unless the Charts page had loaded
  it — including the 15m ATR that sizes every stop, the bars the signal model reads
  and the reversal detector. Timeframes are now backfilled from the bridge on first
  use and kept current by folding each live update into their running bar.
- **The time stop fired after 3.6 minutes** (240 engine ticks), long before a 15m-sized
  stop or a 1:4.5 target could be reached. It is now wall-clock: the strategy's own rule
  ("exit after 4 hours"), the news plan's horizon, or 4 hours by default.
- **Armed reversal strategies traded the EMA cross**, a trend signal. They now trade
  live reversals on their own timeframe, once per print, at the book's R:R and hold time.
- **RSI 88 scored as a high-confidence LONG.** A stretched RSI (≥75 / ≤25) no longer adds
  trend points; the reversal detector decides whether it turned.
- **Trade archive never connected on Linux.** The default connection used TCP localhost,
  which Debian/Ubuntu Postgres protects with a password; it now uses the local socket
  (OS-user auth) when present. Setup for Debian/Ubuntu is documented in `server/db`.
- **`npm run dev` crashed with `ENOSPC`** when an editor held nearly all inotify
  watches. Vite now watches only the browser sources, falls back to polling when watches
  are short, and logs instead of crashing.
- **Ollama.** A blank model fell back to `gpt-4o-mini` (404 on Ollama); the documented
  `http://localhost:11434` (no `/v1`) 404'd; small models broke the JSON contract.
  Now: provider-default model, `/v1` appended, JSON mode for Ollama, actionable error
  messages, and Settings warns while AI changes are unsaved.
## 2026-10-20 — Database in Docker

The project's PostgreSQL now runs containerized, seeded from a snapshot of the live
database. The bridge works against either database unchanged — only the
`DATABASE_URL` differs.

### Added

- `docker-compose.yml` running `postgres:17-alpine` as `fxorbit-db`, published on
  **loopback-only host port 5433** (so it never fights a PostgreSQL already owning
  5432), with a healthcheck and a `fxorbit-pgdata` volume that survives `down`.
- `docker/init/01-fxorbit.sql` — a snapshot of the live `fxorbit` database
  (123 trades, 765 news items) that seeds the container on first boot;
  `docker compose down -v` erases the volume so the next `up` seeds it again.
- `docker/README.md` — running it, connecting
  (`postgres://fxorbit@localhost:5433/fxorbit`), pointing the bridge at it, and
  refreshing the snapshot.
- The container uses trust auth, the same no-password posture as the Homebrew
  default it mirrors — safe only because the port is bound to `127.0.0.1`; the
  two settings are documented as changing together.

## 2026-10-18 — Full QA and security pass

A professional QA pass over the bridge server, the market engine, the chart and both
storage layers: 24 defects found, fixed and regression-tested. Gate at push: oxlint
0 warnings / 0 errors, 143 tests (up from 119), `vite build` clean.

Commits: `153d4db` (bridge), `d99c83b` (engine, chart, storage), `8052012` (network).

### Security

- **The trade archive is no longer readable or writable from any web page.** Every
  endpoint answered `Access-Control-Allow-Origin: *` while the bridge bound `::`
  (all interfaces), so any site opened in the user's browser could fetch the full
  trade history or `POST` overwrites to it. Responses now echo a CORS header only for
  a local page origin.
- **DNS rebinding is blocked.** A rebinding attack arrives *from* `127.0.0.1`, so the
  peer check alone could not catch it; the `Host` header must now be a loopback name.
- **The bridge can no longer be crashed by a malformed request.** A bad `Host` header
  threw inside the async request handler — an unhandled rejection that killed the
  process, and `concurrently -k` then took the Vite dev server down with it. Requests
  are parsed defensively and handled behind a catch that answers 500.
- **Prototype-chain lookups removed.** `?tf=constructor` passed validation and
  `symbol=__proto__` returned `Object.prototype` where a symbol string was expected;
  all client-keyed lookups go through `hasOwn`.
- **WebSocket resource exhaustion bounded.** A single subscribe message could name
  thousands of symbols and open one TradingView session each — from any origin, since
  WebSockets are not CORS-gated. Subscriptions are now capped (40 symbols × 6
  timeframes), deduplicated, and applied one at a time so back-to-back messages can no
  longer orphan watchers.
- Hardening: 15s timeouts on every upstream news/RSS fetch, `X-Content-Type-Options:
  nosniff` and `Cache-Control: no-store` on all responses, a row cap on
  `POST /api/trades`, graceful `SIGINT`/`SIGTERM` shutdown that releases the port and
  the connection pool.
- Audited and found clean: all SQL is parameterized (no injection), no XSS sinks
  (no `innerHTML`/`dangerouslySetInnerHTML` anywhere), no credentials in code or logs.

### Fixed

- **The Charts page froze the entire terminal.** The 1-minute candle was streamed into
  whatever timeframe was displayed: on 15m it appended a bogus intraday bar every
  tick, then threw `Cannot update oldest data` from inside the engine's listener loop,
  which silently stopped every later subscriber — all pages and the topbar — from
  receiving prices. The chart now streams the displayed timeframe's own last bar.
- `engine.emit()` isolates a listener that throws, so one broken page can no longer
  silence the rest of the app.
- **A NULL column in the archive white-screened History, Portfolio, Dashboard and the
  News book.** Open trades legitimately have NULL `exit`/`pips`/`pnl`/`closed_at` and
  there was no error boundary at all; restored rows are coerced at load.
- **Pip size was guessed as `0.0001`** whenever a trade's pair had no live state —
  100× wrong for JPY crosses, 10 000× for DOGE. It now reads the universe catalog.
- **Switching an instrument off orphaned its open trade forever** (exits are only
  checked for live states) and later booked it at $0. It is now closed at the last
  price with reason "Pair disabled".
- `loadSettings` let a stored `null` override a default the pages dereference
  (`profileName.split`, `aiBaseUrl.replace`); stored values are validated by type and
  unknown keys are dropped.
- A signal-book entry without levels crashed the Signals page and could never be
  scored, so it stayed "active" forever. Malformed entries are discarded.
- `engine.start()` never emitted, so a hard reload rendered an empty chart for ~900 ms
  and a Generate button that silently did nothing.
- **Simulated candles ran ~8× faster than the clock** and painted bars minutes in the
  future while the bar countdown disagreed with them; they now roll on their own epoch
  boundary.
- **Armed strategies traded dead configuration.** The executor read
  `fastEma`/`slowEma`/`rsiFilter`/`slPips`/`tpPips`/`direction` — fields no UI can
  write — so every book used a hardcoded 12-pip stop and 24-pip target on every
  instrument (0.015% of price on BTC, stopped out by noise) and both directions were
  always allowed. It now uses the same volatility-derived levels as the signal desk and
  honours the direction the book's own rules describe.
- **Settings → "Risk Per Trade (%)" was decorative**; position sizing hardcoded 1%. It
  now reads the setting, clamped to 0.1–10%.
- A hung request permanently wedged a surface: News Refresh, the Signals busy flag and
  the trade-sync guard that never releases while a promise is pending. Every JSON call
  now has a deadline (bridge 10s, AI 5 min for a cold local-model load).
- `fetchTvHistory` parsed the body before checking `res.ok`, so a 502 HTML error page
  threw a misleading `SyntaxError` instead of the real reason.
- The AI base URL is scheme-validated before the `Authorization` header is attached, so
  a mistyped value can neither leak the key nor be fetched at an unexpected scheme.
- The Settings page fired `GET /models` on **every keystroke** in the AI base-URL
  field; the first check is debounced and the interval is re-armed.
- The News screenshot upload used a `FileReader` with no `onerror`, so an unreadable
  file hung the upload forever; it uses the shared `readFile()` now.
- Toast timers are tracked in a ref — a second message is no longer cut short by the
  first one's timer (placing a trade then immediately closing it showed nothing).
- Removing the signal price lines no longer touches an already-destroyed chart.

### Added

- `server/security.js` — access-control rules, safe URL parsing and subscribe-payload
  bounds, unit-tested in `tests/serverSecurity.test.js`.
- `server/feed.js` — symbol/timeframe mapping and candle serialization extracted from
  the bridge so they are testable without starting a server.
- `src/utils/http.js` — one `fetchJson()` with a deadline and a body that can never be
  half-parsed; all client JSON requests go through it.
- A page-level error boundary: a render failure now names what broke instead of
  blanking the window.
- 24 regression tests across `tests/serverSecurity.test.js`,
  `tests/settingsStore.test.js`, `tests/signalBookStore.test.js` and
  `tests/marketEngine.test.js`.

### Changed — behaviour to know about

- **The bridge no longer answers another machine on the network.** Start it with
  `TV_ALLOW_LAN=1` to share it deliberately.
- **Position sizes double for a funded account**, because the stored 2% Risk Per Trade
  is honoured instead of the old hardcoded 1%. A negative-equity book still floors at
  0.01 lots, so nothing changes until Initial Balance is raised in Portfolio.
- `/api/candles` returns at most 320 bars for any requested `count`, matching what it
  actually served before.

## Earlier on 2026-10-18

- Added a crypto universe (BTC, ETH, SOL, BNB, XRP, DOGE, ADA) that trades 24/7, with
  per-symbol market-close rules instead of one global weekend gate (`867a0b1`).
- The Signals desk is restricted to crypto pairs over the weekend: FX and index pairs
  are disabled with a "market closed" note and a banner explains the reopen time
  (`65c7041`).
- Fixed chart stat tiles colliding at narrow widths, and duplicate Ollama model keys
  causing ~100 React warnings (`ccc4ad9`).
- The Trading Sessions page shows the weekend closure across its clock, session cards
  and kill zones (`518ed35`).
