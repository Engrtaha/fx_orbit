# fx_orbit

## Halal build (this branch)

`src/data/halal.js` sets `HALAL = true`: the terminal lists only Shariah-screened
companies (AAPL, NVDA, AVGO, CSCO, TSLA, LLY, MU, XOM: held by both the SPUS and
HLAL Shariah ETFs and rated compliant by Zoya and Musaffa, December 2026), buys
only (no short selling), pays every position from the balance (no leverage),
charges no overnight interest, and trades stocks in US exchange hours only.
Screens change every quarter: check a company again before buying. Not a
religious ruling.

It runs on its own ports, page **http://localhost:5174** and bridge **:5179**, with
its own trade book `data/fxorbit-halal.db`, so it shares nothing with the main
build and both can run at once.

## Running it

```bash
npm run dev     # Vite on :5173 + TradingView bridge on :5178
npm run stop    # ends a copy that is still running (npm run dev does this first)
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

## Local dictation (optional)

The *Dictate* buttons use the browser's own speech recognition, which in
Chrome sends your voice to Google and does not exist in Firefox. With Whisper
on, they record up to 60 seconds and the bridge writes the text on this
machine instead. Same library as the headline model; the model
(`Xenova/whisper-base`, multilingual, about 80 MB) downloads on first use:

```bash
npm run whisper:setup        # per machine: installs the library (~460 MB), downloads the model, checks it
FXORBIT_WHISPER=1 npm run dev
```

The library is not saved to `package.json`, so `npm ci`, a fresh clone or an
`npm install` removes it; run `npm run whisper:setup` again then.

`/api/status` reports `whisper.ready`. The first clip after a start can take a
while; later ones take a few seconds.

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

## Market context (read only)

The bridge reads public data and shows it beside the prices (`server/marketData.js`).
None of it is a signal; none of it places anything.

- **Under each chart**: for crypto, Bybit's funding rate, open interest and its 24 h
  change, and the share of Bybit accounts long. For forex and metals, the carry for a
  buy (from the policy rates in Settings), the real rate gap (each currency's
  BIS policy rate minus its consumer price inflation), the two currencies'
  lines from the COT report and, with an OANDA token, the share of OANDA
  clients long.
- **Dashboard → Speculator positioning (COT)**: the CFTC's weekly Commitments of
  Traders, the share of large speculators' contracts that are long in each
  currency's future (against the dollar; USD is the dollar index). Released on
  Fridays for the Tuesday before.
- **Settings → Update from central banks (BIS)**: fills the policy rates from the
  BIS's daily series; *Save Settings* keeps them.
- **Liquidity page, forex**: OANDA's order book and position book, where OANDA
  clients' orders and positions sit around the price, updated every 20 minutes.
  Needs `OANDA_PRACTICE_TOKEN` in `.env` (an OANDA practice account's API token;
  no account id needed for this). Local-only, like the other OANDA routes.
- **Alerts page → Desktop notifications**: the browser's own pop-up for trades,
  signals, crossed lines and big orders, while a tab of FX Orbit is open.

- **News → Add to calendar**: the coming events in the view as an `.ics` file for
  Google, Apple or Outlook Calendar. A calendar app on the same computer can
  subscribe to `http://localhost:5178/api/calendar.ics?impact=high,medium&ccy=USD,EUR`
  instead (impact defaults to high; no `ccy` means all). The events are
  ForexFactory's, whose terms forbid passing the schedule on: keep it for yourself.

Sources: publicreporting.cftc.gov, api.bybit.com, stats.bis.org,
api-fxpractice.oanda.com. No key is needed apart from OANDA's. Retail sentiment
comes from OANDA's position book and Bybit's account ratio; Myfxbook was left
out because its API sends the account password in the URL.

## Pine Script and candle patterns on the chart

- **Pine**: paste a TradingView Pine v5 or v6 indicator or strategy and press
  *Run on chart*. It runs on the bars the chart holds and again when a bar
  closes. Lines and histograms are drawn (on the price, or in a pane below for
  indicators like RSI), `plotshape`/`plotchar` as marks, and a strategy's
  trades as marks with a summary in pips (no costs or spread). Labels, boxes,
  tables and fills are not drawn, and some Pine functions are not supported
  yet; the error says which. Runs with [PineTS](https://github.com/LuxAlgo/PineTS)
  (AGPL-3.0), loaded the first time a script runs. Only paste scripts you trust.
- **Patterns**: engulfing, hammer, shooting star, morning and evening star and
  other classic reversals (the [candlestick](https://github.com/cm45t3r/candlestick)
  library), marked on closed bars, and only after a move to reverse (the 10
  bars before went the other way by at least two average bar ranges). New
  trades store the pattern the last closed 15m bar completed, so History →
  *What works* and the leak finder can group by *Candle pattern (15m)*.

## Forex order book from cTrader (optional)

A cTrader broker streams its own depth of market. With a free demo account the
Liquidity page and the forex charts can show it instead of the quoted sizes:

1. At https://openapi.ctrader.com add an application and wait for its approval.
2. Open its *Playground*, choose the scope **accounts** (view only) and get a token.
3. Put the keys in `.env`, then restart:

```
CTRADER_CLIENT_ID=...
CTRADER_CLIENT_SECRET=...
CTRADER_ACCESS_TOKEN=...
CTRADER_REFRESH_TOKEN=...
```

Read only: the bridge connects to cTrader's demo server and has no order message at
all. It shows one broker's book, not the whole forex market. The token lasts about 30
days and is renewed by itself; the new one is kept in `~/.cache/fxorbit`. With
several demo accounts, `CTRADER_ACCOUNT` names the one to use.

## Practice and review tools

- **Chart drawing tools** (Charts page, above the chart): Trendline, Ray,
  Horizontal line, Rectangle, Fib retracement, Fib circle, Fixed range volume profile (buy/sell
  volume per price row, POC and value area), Text note, Long/Short position
  and Anchored VWAP. Pick a tool and click one or two points. Click a drawing to
  select it: drag it or its handles to move it, Delete removes it, and the bar
  that opens over the chart edits it (note text, a position's R:R). Undo
  (Ctrl+Z) and Clear work per instrument.
- **Fibonacci levels**: select a Fib retracement or Fib circle and type its
  levels (`0, 0.382, 0.5, 0.618, 1, 1.618`; `61.8%` works too). *Reset* puts the
  standard levels back; *Set as default* makes new drawings of that tool start
  with yours. A retracement has 1 at the first point and 0 at the second, as on
  TradingView (drawn low to high, 0.618 is the 61.8% pullback from the high).
- **Volume profile levels**: select a volume profile and tick what it marks:
  value area high (VAH), value area low (VAL) and its high volume nodes (HVN).
  *Value area* sets the share of the volume it holds (70% by default).
- **White or dark chart**: the sun/moon button on the chart toolbar; remembered.
- **Drawing look and templates**: a selected drawing's bar sets its colour,
  line width and style. *Save as template…* keeps that look plus the tool's
  own settings (Fib levels, a position's R:R) under any name; pick a template
  from the list to apply it to the selected drawing of the same tool. Templates
  are kept per tool in this browser.
- **Keyboard shortcuts** on the chart last clicked: T trendline, Y ray,
  H horizontal line, R rectangle, G fib retracement, C fib circle, V volume profile, N note,
  L long, S short, W anchored VWAP, F footprint, A VWAP, Del delete, Ctrl+Z undo,
  Esc cancel, ? list them. Keys are ignored while typing in a field.
- **Shared drawings**: kept in the browser and, through the bridge, in the
  shared database (`chart_drawings`), so a collaborator gets them after a git
  pull. Every 10 s the app pulls the rows the database took since its last
  pull (a git pull's rows included) and pushes the edits it has not sent; the
  newest edit wins, and a delete travels as a row too, including through the
  database merge driver.
- **Alerts on lines**: select a horizontal line, trendline or ray and press
  *Alert off* to arm it. When the live price crosses the line the alert fires
  once and disarms: a note in the app, a Telegram message when Telegram is set
  up, and your webhook when one is set. A trendline counts as extended both ways
  and is measured in trading time with weekends skipped, close to how the chart
  draws it. Stocks alert on horizontal lines only (their bars skip each night).
  Alerts run in the tab that trades, only while it is open, and only on live
  prices.
  With `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` in `.env` (your bot, as on
  the Telegram page), the bridge watches the armed lines itself and sends the
  Telegram message, so an alert fires with the browser closed; the line is
  disarmed in the archive and the page shows it fired after its next sync. The
  page then sends nothing for line alerts, so one crossing is sent once.
- **Position tool and pre-trade checklist**: the Long/Short box shows the stop
  and target in pips, the lots your risk per trade gives and the dollar risk.
  *Paper trade…* opens your checklist (Settings → Trading Preferences, one rule
  per line); with every rule ticked it opens a paper trade **at the market price
  now** with the box's stop and target distances. Signals and armed strategies
  do not go through the checklist.
- **Paper orders** (limit and stop): draw a Long or Short box with its entry where
  you want to trade and press *Pending order…*. On the better side of the market
  it is a limit order, on the other a stop order. It shows on the chart with its
  stop and target and in a list under the chart and on Trade Signals. Drag its
  line to move it (stop and target go along), drag the stop or target alone, or
  type a price in the list. A limit fills at its own price; a stop fills past it
  when the market jumps, plus slippage. If the account rules refuse it at that
  moment (an open trade on the instrument, the daily loss limit, the news pause)
  it is cancelled, and a notice says why. Orders are kept in this browser.
- **While the app is closed**: the next time it opens, the minutes it missed are
  fetched and replayed, and orders fill and trades close at the time and price
  they would have (1-minute bars for about the last 3 days, longer bars before
  that; a bar that reaches both stop and target counts as a loss). Trailing
  stops do not trail over that time, and today's settings apply. With Telegram
  set in `.env`, the bridge sends a message when an order's price is reached
  with the browser closed; the trade itself is booked by the app.
- **Volume footprint** (same toolbar): zoomed in, each candle becomes a grid of
  price rows on shared price steps, sell (left) and buy (right) volume in each,
  shaded by volume; the busiest row is boxed, imbalance numbers are bold (red:
  sellers traded 3x buyers, blue: the reverse), the candle body is a thin bar
  beside the grid, a boxed "D ±x" under it is the delta (buy − sell: positive
  means buyers were more aggressive, negative sellers), and a table along the
  bottom gives delta, max and min delta inside the candle, volume and delta %.
  Zoomed out it is a two-sided histogram per candle. A pane under the chart
  shows the cumulative delta, reset at 17:00 New York. Built from the smaller
  bars inside each candle by where each closed in its range: 1-minute bars on
  2m to 15m charts, 5-minute on 30m and 1H, 15-minute on 4H, hourly on 1D and
  daily on 1W, so every candle on screen has one (1D: about the last 200 days). An estimate: FX/CFD
  volume is tick volume, not exchange order flow. Needs the bridge (real bars);
  zoom in for numbers. On 1m a candle is a single 1-minute bar, so its footprint
  comes from the ticks inside it instead: Dukascopy's ticks for the 6 hours up
  to the last candle (so a closed market still shows them; FX and metals only), each
  tick one unit of volume, buy or sell by the tick rule (uptick buy, downtick
  sell), shifted by whole rows onto the chart's candles because the two feeds
  sit a few cents apart.
  Switching it on spaces the candles so the sell × buy numbers show at once, as
  a footprint chart opens on TradingView; when zoomed out, neighbouring rows are
  drawn added together so every row stays tall enough for its numbers. Overlays
  → *Fine footprint (1-minute)* builds the footprints of 30m and above from Dukascopy's
  1-minute history (FX and metals, about the last 40 days; the first download
  can take a few minutes), its volume scaled to TradingView's.
- **VWAP**: session VWAP (resets at 17:00 New York) from the toolbar, and
  anchored VWAP as a drawing: click a bar to anchor it (it snaps to the bar,
  drag it to move the anchor); it runs to the latest bar with ±1σ (filled) and
  ±2σ (dashed) standard-deviation bands and its value on the price axis, as on
  TradingView. Tick volume again. VWAP, anchored VWAP and the
  volume profile draw nothing on simulated bars (their volume is made up).
- **Clean chart** (chart toolbar, or X): only the candles, volume, your drawings
  and your orders. Press again and everything is back as it was.
- **EMA cross** (chart toolbar, or E; on by default and remembered): two
  exponential moving averages of the close, 9 (blue) and 26 (orange) bars, as
  TradingView's EMA Cross. Short above long reads as an uptrend, below as a
  downtrend (shown beside the button); a dot marks each cross on a closed bar.
  Type other lengths in the two boxes (1 to 200, short below long); they apply to
  every chart. Switched off, the chart shows its single EMA 20 again. The chart
  holds about 300 bars, so a long length can differ slightly from TradingView's.
  Display only: strategies keep their own 9/21 EMA rule.
- **Timeframes** on the Charts page: 1m, 2m, 3m, 5m, 10m, 15m, 30m, 1H, 4H, 1D
  and 1W. TradingView does not serve 2m and 10m to a free client, so the bridge
  adds them up from 1m and 5m bars. Signals, strategies and backtests keep to
  1m, 5m, 15m, 1H, 4H and 1D.
- **Liquidity** (its own page): a heatmap of where buyers (green) and sellers
  (red) wait, over time, with the trades as circles and bars for what is waiting
  now. For crypto it is Coinbase's whole order book, sampled every 2 seconds.
  Past books are not published, so it is recorded while the page or a crypto
  chart is open, or an alert is on: the last hour in full and the last 24 hours in
  30-second columns, kept on this machine (`~/.cache/fxorbit/book`).
  *Alert on orders from* sends a notice (and a Telegram message, when set in
  `.env`) when an order that big has waited 20 seconds within 2% of the price,
  when the price reaches it, and when it goes away first. At most 12 an hour.
  Forex and metals have no shared order book: the page shows the size Dukascopy
  quoted at its best bid and ask over the last 6 hours, and says so, unless a
  cTrader account is set up (below). Indices and stocks publish neither for free.
  Orders can be pulled before the price reaches them.
- **Multi-chart layout**: one, two or four charts on the Charts page, each with
  its own instrument and timeframe; the layout is remembered. In a two or four
  chart layout the crosshair is linked: hover one chart and the others show the
  same moment on their own bar.
- **Overlays** (chart toolbar, remembered): your paper trades (entry arrow,
  stop, target and exit, grouped per bar), high-impact calendar releases for the
  pair's currencies (past week and the days ahead), Tokyo/London/New York
  session boxes and the kill zones (1H and below), previous day high/low/close
  and previous week high/low, high volume nodes (HVN: up to five prices where
  most volume traded over the bars loaded, the busiest being the POC), the market's
  buyers (green, below the price) and sellers (red, above it): for crypto the biggest
  orders waiting in the book within 3%, for forex and metals the biggest sizes
  quoted there in the last 6 hours (up to three a side), and fair value gaps (shaded until filled). With
  the footprint on, stacked imbalances (three or more imbalance rows in a row,
  extended until price returns) and delta divergence (a new high won by
  sellers, a new low won by buyers). News shows on any bars; the rest needs real
  bars from the bridge. Descriptions of the past, not signals.
- **Drawings list** (chart toolbar): every drawing on the instrument; select,
  hide (an armed alert on a hidden line still fires), lock (it cannot be
  dragged), copy or delete it. Hidden and locked travel with shared drawings;
  restart the bridge after updating so it keeps them.
- **Undo, redo and several at once**: Undo (Ctrl+Z) and Redo (Ctrl+Y or
  Ctrl+Shift+Z) step back and forward through every change to an instrument's
  drawings: adding, moving, styling, deleting, clearing (an alert firing is not a
  change of yours). Quick repeats of one edit, like typing a note, are one step.
  The history lasts until the page reloads. Shift+click selects more drawings;
  drag one of them to move them all, or hide, lock or delete them together.
- **Trades on the chart open their window**: click just above or below a bar
  with a trade marker to open that trade (chart, journal, screenshots).
- **Chart screenshot** (camera button): the chart with its drawings and
  overlays as a PNG, with the instrument and time on top.
- **Currency strength** (Dashboard): each currency's average 24 h change across
  your enabled FX pairs, live prices only, and the pair you have that is
  furthest apart; *Last 24 h* draws each currency's change since 24 hours ago,
  hour by hour from hourly bars, one line per currency (*Now* counts from the
  previous daily close, so the two can differ). It describes the day so far; it is not a forecast. With mostly USD
  pairs enabled, other currencies are each ranked from one pair.
- **Currency exposure and pair correlation** (Dashboard): open trades' risk at
  their current stop, netted per currency (long right, short left); and the correlation
  of hourly returns over the last 120 hours between your live instruments, with
  a warning when two open trades are close to one bet (|correlation| ≥ 0.7).
- **P&L calendar and hour grid** (History): the paper account's daily P&L as a
  month calendar (UTC days), and average R by the weekday and hour a trade
  opened (UTC; slots with under three trades are faded).
- **When it moves** (Sessions): each UTC hour's average range in pips for one
  instrument, from its last ~300 hourly bars, with the sessions underneath.
- **Install as an app**: Chrome or Edge offer *Install* in the address bar on a
  production build served from this machine (`npm run build && npm run preview`;
  the bridge answers local pages only). The installed app opens its shell
  offline; prices, trades and alerts always come from the network. On a phone
  the bridge is not reachable (it accepts this machine only), so the app shows
  simulated prices there and no paper book.
- **Bar Replay** (sidebar): load a pair's history from a date and step through it
  bar by bar; Buy/Sell at the latest close with a stop in ATR and a target in R.
  Practice trades stay in the browser and never touch the paper account. A
  closed trade's window has *Practise this setup in Bar Replay*.
- **Prop-firm challenge** (Bar Replay): pick FTMO-style rules, a balance, the risk
  per trade and a time limit, then trade the replayed bars until you pass or
  fail. Each trade risks that % of the balance at entry; an open trade's worst
  point on each bar counts against the loss limits, as a real challenge's
  equity does. Attempts are listed with their result. A challenge lasts while
  the page is open, and passing one is practice, not a real evaluation.
- **Tilt guard** (Settings → Trading Preferences): after 2 losses in a row on
  trades you placed yourself, new ones and new orders wait 30 minutes (60 after
  a third loss, and so on); 8 hand-placed trades a day is the most. A trade
  within 10 minutes of a loss gets a warning, and the pre-trade checklist shows
  a tilt meter. Signals and armed strategies are not affected. All of it can be
  changed or turned off.
- **Ask your journal** (History): ask about your trades in plain English. The
  app works out the numbers (win rate, R with its margin of error and verdict,
  by source, instrument, side, session, day, hour, setup, mistake, emotion and
  tag, and the latest trades) and the AI model from Settings only puts them
  into words; the numbers it was given are shown under the answer. With a
  local Ollama model the trades never leave the machine.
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
- **Trade import** (History): an MT5 Trade History Report (HTML), MT4
  statement, a TradingView Strategy Tester *List of trades* (the instrument is
  read from the file name, which TradingView sets to
  `<strategy>_<EXCHANGE>_<SYMBOL>_<date>.csv`), TradingView Paper Trading order
  history (fills paired flat to flat), or any CSV with one row per trade and
  columns for symbol, side, open/close time and open/close price, as cTrader
  and FX Replay export. Imported trades feed the journal and statistics, never
  the paper balance. Times are read as UTC. A file without a stop column has
  no R, so the R-based numbers leave those trades out.
- **Trading day** (History): for each day, a plan and a routine checklist
  before the session, that day's trades and P&L curve, notes after it, and
  *missed trades* (seen but not taken, never counted in any statistic). Saved
  in the browser and in the shared database (table `day_journal`).
- **Leak finder** (History): up to three groups of 20 or more trades, by
  something known when the trade opened (instrument, side, session, hour,
  setup…), that do clearly worse than the rest of your trades, plus groups that
  started losing in the last 30 days. *Show trades* filters the table to them.
  Many groups are compared, so treat *likely* as a lead and *solid* as real.
- **Edge Score** (History): a 0-100 score from win rate, profit factor, average
  win vs loss, drawdown, recovery and consistency, after LuxAlgo's open Edge
  Score v2. The weights are opinion; the verdicts in *What works* are the test.
- **Privacy mode** (the eye in the top bar): every dollar amount shows as
  `$•••`, for screenshots and screen sharing. Charts keep their shape.
- **Leak guard** (History → Leak finder, on by default): auto-trade skips a
  signal that falls in a *solid* leak and says so once, and the pre-trade
  checklist warns before a trade you place in one. A skipped signal adds no
  new record, so switch the guard off for a while to see whether a leak has
  gone.
- **Weekly review** (History): one page per Monday-to-Sunday week: results,
  discipline, routine, missed trades, day notes and leaks. Copy it, download
  it as Markdown, print it to PDF or send it to Telegram; or tick *Send it by
  itself* and it goes out on Sunday from 18:00 (Telegram when set up, and a
  desktop notification).
- **What your days show** (Trading day): days with the whole routine done
  against days without it, once there are 5 journaled trading days of each,
  and what the missed trades would have made by your own estimate.
- **Blind drill** (Bar Replay): a random instrument and start with the name
  and dates hidden and prices rebased to 100. *Reveal* shows what it was;
  practice results compare blind drills with normal replays.
- **Export** (History): every trade as CSV (the import reads it back) and the
  whole journal, day journal included, as JSON.
- **Mentor view** (History): trades still waiting for a review, rule breaks,
  losing streaks that hit the tilt guard's limit, mistakes and the day
  journal since this browser last looked; *Mark all as seen* moves the mark.
- **Dictation**: the trade review and the day's notes have a *Dictate* button
  that uses the browser's own speech recognition (Chrome, Edge, Safari; Chrome
  sends the audio to Google). Hidden where the browser has none.
- **Slippage** (Settings): charged on entries and stops in backtests and paper
  fills, as a share of the typical spread (default 0.5).

## Journal for Claude and other AI apps (MCP, read only)

`server/mcp.js` lets Claude Desktop, Claude Code or any MCP client read the
journal: summary, breakdowns, leaks, Edge Score, trades and the day journal,
plus the economic calendar the app archived and the market context (COT
positioning and real rates, fetched from the CFTC and BIS when asked).
It reads `data/fxorbit.db` and cannot place, change or delete anything. The
numbers it returns are your paper journal, so the AI app you connect sees them.

```bash
claude mcp add fx-orbit -- node /path/to/fx_orbit/server/mcp.js
```

Claude Desktop (`claude_desktop_config.json`):

```json
{ "mcpServers": { "fx-orbit": { "command": "node", "args": ["/path/to/fx_orbit/server/mcp.js"] } } }
```

## Shared database (SQLite, in the repo)

Trade history, drawings and journals live in **`data/fxorbit.db`**, a SQLite file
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
Headlines are not shared: each machine keeps its own news cache in `data/news.db`
(not committed; newest 5000 items, high-impact calendar events kept for backtests).
A shared file from before this has its news moved there on the bridge's first open.
`npm run db:sync` saves a copy to `backups/` before every merge and keeps the newest 10.

**Keep two machines the same:** `npm run db:sync` on either one commits its
`data/fxorbit.db` (that file only), pulls and merges the other side's row by row,
checks the result and pushes it. Run it on both machines, one after the other,
and both hold every trade. It needs push access to the repository; without it,
hand the file over as below.

A copy to keep or to hand over without git: `npm run db:export` writes a
consistent copy to `backups/fxorbit-YYYYMMDD-HHMM.db` (safe while the bridge
runs; `backups/` is not committed). `npm run db:merge-file -- <file.db>` merges
such a copy into `data/fxorbit.db` by the same rules as `git pull`: nothing is
lost, the newer copy of a row wins.

Each trade row carries its version (`updated_at`). A tab only bumps it when it
changed the trade, and the archive refuses an older version, so a tab left open
across a `git pull` or a fix cannot write its old copy back.

`npm run db:check` (CI runs it on every push) fails on rows that look like the
phantom trades of Nov-Dec 2026: an exit over 20% from the entry, a result beyond
±20R on a trade this app booked, a close the engine flagged *suspect*, or a
deleted id back in the book. A close more than 3 stop distances (and over 1%)
from the last real price is booked but marked SUSPECT in History and kept out of
the balance and the statistics until you delete it.

Remove a bad trade for good (a browser tab that still holds it cannot write it back):

```bash
npm run db:delete-trade -- T-1023 "bad price"
```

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
| `FXORBIT_DB_FILE` | Use another SQLite file (tests use this). |
| `FXORBIT_HISTORY_CACHE` | Where Dukascopy history is cached (default `~/.cache/fxorbit/dukascopy`). |
| `FXORBIT_SENTIMENT` / `FXORBIT_SENTIMENT_MODEL` | `1` turns on the FinBERT headline model; the second picks another model id. |
| `FXORBIT_WHISPER` / `FXORBIT_WHISPER_MODEL` | `1` turns on local dictation (Whisper); the second picks another model id. |
| `FXORBIT_POLL` | `1` forces Vite to poll for file changes, `0` forbids it. |
| `OANDA_PRACTICE_TOKEN` / `OANDA_PRACTICE_ACCOUNT` | Turn on the OANDA practice mirror (see above; environment only). The token alone, in the environment or `.env`, turns on OANDA's order and position books (*Market context*). |
| `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID` | Line alerts sent by the bridge, also with the browser closed (see *Alerts on lines*). Read from the environment or `.env` (only these keys are read from it). `FXORBIT_BRIDGE_ALERTS=off` turns it off. |
| `CTRADER_CLIENT_ID` / `_SECRET` / `CTRADER_ACCESS_TOKEN` / `_REFRESH_TOKEN` | A forex order book from a cTrader demo account, read only (see above). |
| `FXORBIT_AUTO_SYNC` | `1`: `npm run dev` runs `npm run db:sync` first (commits and pushes the database without asking; a failure only warns). Off by default. |
| `FXORBIT_LOCAL_DIR` | Where this machine's own files go: recorded order books, alerts, waiting orders (default `~/.cache/fxorbit`). |
| `OLLAMA_BIN` / `OLLAMA_HOST` | Where `npm run dev` finds and serves Ollama for local AI. |
| `FH_BASE` / `AV_BASE` / `FF_BASE` | Override the Finnhub, Alpha Vantage and ForexFactory URLs (for a proxy or a test server). Your news API key is sent to whatever `FH_BASE`/`AV_BASE` names, so only point them at a server you trust. |

## Licence

GNU Affero General Public License v3.0 or later (see [LICENSE](LICENSE)). The Pine
Script runner (`pinets`) is AGPL, so the app that ships it is too: anyone you let use
it over a network may ask for its source.
