# fx_orbit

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

### Saved history

The bridge keeps the bars it fetches for backtests in `data/history.db` (15m,
1H, 4H and 1D; this machine's own file, not committed). A backtest, a track
record and the Market research scan then read the same bars every time, and
only the bars since the last one saved are downloaded. Saved series are brought
up to date hourly while the bridge runs, so daily history grows past
TradingView's 5,000 bars.

```bash
npm run history              # download or update 16 instruments, then list them
npm run history -- status    # list what is saved
npm run history -- XAU/USD   # only these instruments
```

The first full download takes 10 to 20 minutes and about 150 MB. Indices and
BTC/ETH also get Dukascopy's own intraday series, kept apart from the chart's
(another venue's prices). A hole of more than four days in a series is counted
under `gaps`. Delete the file to start over; nothing else depends on it.

## Headline sentiment model (optional)

The bridge can read RSS headlines with FinBERT running on your machine. It is off
by default and needs a ~111 MB model download on first use:

```bash
npm i --no-save @huggingface/transformers   # per machine; npm ci removes it
FXORBIT_SENTIMENT=1 npm run dev
```

`/api/status` reports whether the model is ready. Its read only breaks ties:
it counts where the keyword read found no direction.

## X and Reddit posts on the desk (optional)

The bridge can collect posts from five market accounts on X and four trading
subreddits (the lists are in `server/social.js`) every 10 and 20 minutes,
whether or not a page is open. They appear on the News page with a `SOCIAL`
chip and are saved in `data/news.db` with the headlines (the newest 50,000
items are kept).

Nothing trades on them. Each new trade records a **social bias** next to its
news bias, and History → What works → *Social alignment* shows whether trades
with the chatter did better. A signal's review sees the posts as `news.social`
and is told they are no reason to take or skip a trade. Measured before this
was built: r/Gold activity against the next XAU/USD daily bar, 232 bars, no
effect (every |t| under 1.2). On the first live pull 9 of 161 posts read a
direction for a currency, 8 of them from X.

The scrapers are not dependencies of this app. Install them anywhere and name
them in `.env`; a missing line leaves that source off:

```bash
npm i xactions@5.0.0                       # X, no login
pip install reddrix && reddrix install     # Reddit, no login (downloads a browser)
```

```
FXORBIT_SOCIAL_XACTIONS=D:/social-lab/node_modules/xactions
FXORBIT_SOCIAL_PYTHON=D:/social-lab/.venv/Scripts/python.exe
```

Each runs as its own short process without the bridge's keys. `/api/status`
shows the last pull of each under `social`. Without a login X serves a current
timeline for few accounts, and no search. Both sites' terms restrict scraping:
check them before relying on this.

## Claude as the app's AI (optional)

Settings → AI Model Integration → **Claude Code (my plan)** needs no API key. The
bridge runs the `claude` command signed in on this machine, with no tools, and each
question counts against that person's Claude plan limits. Everyone who clones the
repo uses their own login; the route answers this machine only. **Claude (API key)**
calls Anthropic directly instead and is billed per use.

## Agent team (optional)

The **Agent Team** page runs a desk in the order of the TradingAgents paper
(arXiv 2412.20138). The lean desk has nine members: five analysts (technical,
quant, macro, news, sentiment) each read their own slice of the facts, a bull and a
bear argue the two sides, a trader writes one plan (BUY, SELL or WAIT, with a stop
and a target) and a risk manager approves or vetoes it. Each member is one question
to Claude through the `claude` command signed in on this machine (`server/team.js`):
nine questions and one to three minutes a decision, no API key.

- **Full desk (TradingAgents' whole pipeline).** With *Full desk* on, the bear
  answers the bull's argument, a research manager judges the debate on a five-tier
  scale (Buy, Overweight, Hold, Underweight, Sell), the trader plans, three risk
  analysts (aggressive, conservative, neutral) debate the plan in turn and a
  portfolio manager gives the final rating with its horizon and thesis: about
  fourteen questions when the trader finds a trade, nine when it waits. The plan
  still has to pass the same gate. Prompts follow TradingAgents v0.7.1.
- **Evidence.** Each block of facts carries an id (`[e1]` price, `[e2]` the quant
  figures, and so on) and every member cites the blocks a claim rests on. The
  quant figures (returns over windows, volatility, drawdown, VaR, beta) are worked
  out by TradingAgents' own compute code, copied unchanged into
  `src/vendor/tradingagents` (Apache-2.0; `scripts/vendor-tradingagents.mjs`).
- **Scoreboard and lessons.** Every decision is settled once five sessions have
  traded after it: the instrument's move from the first close after the decision,
  its benchmark's (US500 for an index, Bitcoin for a coin) and the difference. A buy
  or sell rating then gets a short lesson, and the next run on that instrument
  reads the last outcomes and lessons. The page shows, per rating, how many, how
  often the direction was called and the mean alpha. This is TradingAgents' own
  measure of a desk; under about sixty calls it proves nothing either way.
- **Replay.** `node scripts/team-replay.mjs` runs the desk over a grid of past
  dates with only what was known at each close (prices: no archive of news exists
  for past dates), settles each decision and scores them beside rules that ask no
  model. Resumable; results in `~/.cache/fxorbit/team-replay.json`.

- **What the code decides, not a prompt.** The bars, ATR, EMAs and RSI are worked
  out before any model sees them. A plan passes only with a stop on the right
  side, 0.3 to 5 ATR from the price, and a target at least as far away; a veto,
  or an approval that cannot be read, is a WAIT. A closed market costs no questions.
- **Trading.** With *Open a paper trade from each approved plan* on, the window
  that holds the live feed opens the trade through the same engine as every other
  source (source `Agent Team` in History): your risk per trade, the daily loss
  limit, one trade per instrument and the news pause all apply. A plan older than
  10 minutes, or one the price has moved away from, is left alone. So is a plan for
  an instrument an armed strategy book trades: a team position there would keep
  the books out, and their forward test comes first. These are paper
  trades; the team is not connected to a broker.
- **On its own.** *Ask the team on a schedule* runs the chosen instruments every
  15 minutes to 24 hours from the bridge, with the browser closed too (a trade
  still needs the app window open).
- **Radar.** With *Let the radar choose* on, each turn scores the instruments 0 to 100 on 1H
  bars alone (4H trend, hourly swings, RSI pullback, momentum, in ATR; after the
  technical pillar of
  [Chris0x88/hyperliquid-agent](https://github.com/Chris0x88/hyperliquid-agent))
  and asks the team only about the best one at 55 or more (`RADAR_MIN` in
  `server/team.js`), so a quiet market costs no questions. The threshold sets
  how often the team is asked, not how good the ask is. On saved 1H history (16
  instruments, one reading a day, before costs) the next 24 hours averaged
  +0.25 ATR in the radar's direction at 60 or more (1,674 readings, t 2.4), but
  -0.07 at 55 to 59, +0.12 at 50 to 54 and +0.03 under 40: the bands do not
  rise with the score, and on the four instruments the team trades 60 or more
  made +0.06 ATR (t 0.3). At 60 the team was asked on 26% of hours (about 31
  times a week), at 55 on 49% (about 59). `node scripts/radar-check.mjs`
  repeats the first measurement.
- **Memory (Context Nest).** Set `FXORBIT_NEST` to a
  [Context Nest](https://github.com/promptowl/contextnest) vault (`npm i -g
  @promptowl/contextnest-cli`, `ctx init`) and every decision is written there as a
  published note under `nodes/decisions/`. Notes tagged `#lesson` are given to the
  trader once they are published, so a lesson an agent wrote waits for your
  `ctx review approve`.
- **Hermes and other agents.** The MCP server (below) has `desk_status`, `radar`,
  `team_run` and `team_decisions`; `hermes/README.md` sets up a
  [Hermes](https://github.com/NousResearch/hermes-agent) agent as the desk's
  outside operator (persona, a desk check every two hours, a nightly review that
  writes lessons to the vault for your approval). An outside agent can scan, ask
  and read; it has no way to open a trade.

Not measured: whether the team's decisions make money. It has no closed trades yet,
and free model discretion has no tested edge here. Judge it in History by source
once it has a few dozen trades.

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

## Rules taken from Reddit and YouTube

Posts and videos that state a full rule (entry, stop, exit) were coded as
written and run with the app's costs; the notes are in `src/data/rules.js`
(the seventh study). One held up and is a setup you can pick on the Strategies
page: **Daily dip** (long a daily close far under the 10-day high and low in
its own bar, out at the first close above the day before's high), with two
ready-made books for US500 and US100, graded unproven. The opening-range and
fair-value-gap day-trading rules, the ones most often posted, lost after costs
on every market tested. The scripts that ran the tests are outside this repo.

**Above the average (sma50).** A setup from a "Claude + TradingView" course: long the
first close above the 50-bar average, out on the first close under it, 3 ATR stop. The
course's claim holds on Bitcoin's daily bars (3.75x buy and hold since 2015, ahead in
each third) and fails on gold, US500 and EUR/USD; as a setup with costs no market
reaches t 2 (rules.js, tenth study). No ready-made book; it is in the forward test.

**Strategy factory.** `npm run factory` (`server/factory.js`) backtests every setup on
every instrument with saved bars, on 1H, 4H and 1D, both ways, long only and short only,
once each, with this page's costs, and keeps the pipeline in `~/.cache/fxorbit/factory.json`.
A fixed court judges each cell: 60 or more trades, t of 2.5 or more, positive in both
halves and in 4 of 5 periods. The first full run (2026-12-24): 3,042 cells, 7 passed,
and about 12 pass that t test by luck alone, so the panel says so and a pass makes a
*candidate*, never an armed book. No cell passes on an instrument whose overnight
financing is not in the rate table (USD/TRY and the other exotics, HK50): the carry it
leaves out can be most of the result. A setup that trades one way counts as one try. Each later run recomputes a candidate's forward
record (its trades since the day it was tested) and its state: forward (too early),
alive, soft, decaying or dead. The Strategies page shows the pipeline; MCP
`factory_status` serves it; a Hermes job without a model runs it nightly
(`hermes/scripts/fxorbit_factory.py`) and only speaks when a state changes.

**Day trader.** The method of the "Day Trader skill" pack
(github.com/jakeschincariol/day-trader-skill, US stocks) on FX Orbit's own instruments
and paper account: the skill `hermes/skills/fxorbit-day-trader` takes one trade from
scan to paper order (closed-bar entry, stop and target before the entry, odds, size,
gate, flat-by). MCP `time_machine` (`src/utils/timeMachine.js`) replays the rest of a
plan's session 10,000 times from the instrument's own last 60 days of bars, each bar
drawn from the same time of day, and returns target first / stop first / neither, the
average R before and after the spread, the same distances at the same clock on each
past day, and a verdict that weighs the target's size; seeded, so a run repeats.
`propose_trade` takes `holdMinutes`: the engine closes the trade at the market when
the time is up. The pack's opening-range breakout was measured, not armed: +0.09R and
+0.10R a trade on US100 and US500 (t 1.3 and 1.4, two years), negative on five other
markets, -0.21R together; it runs in the forward test.

**Trial books.** Twelve books with ids `t-*` (`src/data/strategyBook.js`) are factory
cells that pass the page's backtest but not the factory's court. They are armed to
collect a forward record and trade a fifth of the risk per trade (`riskScale`), outside
the split between an instrument's other books. An outside desk (Claude Code, Hermes)
is held by the bridge to three positions at once, one an instrument, and three losses
a day (UTC).

**Paper check.** MCP `paper_check` (`server/paperCheck.js`) answers "does the paper
account trade the rule that was backtested?". The trading window reports its armed books
to the bridge, with whether the engine trades each (an armed book whose stored backtest no
longer covers it is skipped silently). For each, the trades its rule makes on the saved
bars since it was armed are matched one by one to the journal: trades missing from the
journal, journal trades the replay does not have, and the average difference in R.

**Rules on trial.** A rule that lost its backtest is not dropped and forgotten:
the Strategies page lists each one with its author's claim, its backtest and
its record on the real market since 2026-12-23, the day after the backtests
end. The bridge runs the job named by `FXORBIT_RULES_TRIAL` in `.env` every
three hours (`server/rulesTrial.js`); it replays each rule on the new days'
1-minute bars with their real spreads. Nothing in it opens a position. The
daily dip, the one rule that passed, is traded on paper by its two books.
One rule there is not a spot rule: a weekly SPY call calendar (`calendar-6090`),
priced by a model from the S&P 500 and the CBOE volatility indices because FX Orbit
has no option prices; its trades count once they close.

Seven more ready-made books (2026-12-24, the ninth study in `rules.js`), all graded
unproven: USD/JPY SuperTrend 4H and smart money 4H, Bitcoin EMA cross 1D and
inside bar 4H, Solana EMA cross 1D, Keltner 4H and inside bar 1D. Each passes
the page's backtest with costs (38 to 263 trades, +0.11R to +0.42R a trade), and
only USD/JPY SuperTrend is above t 2 (263 trades in 8 years, t 2.3). They were
picked because they had passed before, so a pass proves little; the Bitcoin
inside bar loses on a longer history with a wider spread. Each card says what
was measured.

**Market Strategy finder** (Strategies → Market Strategy). Pick an instrument
and it runs every rule the app has there, long and short apart, on 1H, 4H and
daily history (78 results), with live costs. Only results that pass the
backtest gate are offered; *Use* saves one as a book on that rule, timeframe
and side, and *Auto-trade* on its card runs the full backtest before it can
trade. Each row carries an evidence label: with 78 results the best reaches
t 2 to 2.5 by luck, so *strong* needs t 3 or more and a recent 30% that made
money. The 78 are kept on the saved book as trials for its deflated Sharpe.
It replaced a generator that drew a style name, EMA length and stop and target
multiples at random: six of its plans, saved and backtested on two years of
15-minute bars, lost 0.08R to 0.41R a trade.

**Several armed books on one instrument.** Each armed book holds its own
position, and the armed books of an instrument split the risk per trade between
them (six books on gold risk together what one trade does), so each book's
forward test is made of its own trades. A manual trade, a signal or an agent
team trade still takes the instrument whole: one of those and the books wait.
Before 2026-12-24 the books shared one position; replayed together, the fastest
book took it and the gold 55-day breakout kept 1 of its 14 trades.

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

## Journal and chart desk for Claude and other AI apps (MCP, no trading)

`server/mcp.js` lets Claude Desktop, Claude Code or any MCP client read the
journal: summary, breakdowns, leaks, Edge Score, trades and the day journal,
plus the economic calendar the app archived, the market context (COT
positioning and real rates, fetched from the CFTC and BIS when asked) and the
saved price history (`price_history`, `history_coverage`).
It reads `data/fxorbit.db` and `data/history.db` and cannot place, change or delete anything. The
numbers it returns are your paper journal, so the AI app you connect sees them.
With the app running, `desk_status` gives the desk at a glance, `radar` scores
instruments on price alone, `team_decisions` reads the agent team's decisions and
`team_run` asks it for a new one (eight questions on your Claude plan); none of
them opens a trade.

**Chart desk.** The same server lets Claude work on FX Orbit's chart the way the
"Claude + TradingView" setups do on TradingView's, with no TradingView bridge:

| Tool | What it does |
|---|---|
| `chart_read` | Per timeframe (default 1D, 4H, 1H): the patterns completed on the last ten bars (reversal candles; flag, flat-top and ABCD breakouts), EMA 9/20/200, trend from swing highs and lows, the last break of structure or change of character, key support and resistance (swing clusters, range extremes, round numbers; distance in ATR), SMA 20/50/200, RSI 14, MACD, ATR |
| `chart_draw` | Draws levels (resistance red, support green) and marks (HH, HL, BOS…) on the app's chart; they show within ten seconds |
| `measured_move` | The trendline projection: a line over two lower swing highs (or under two higher lows), the pattern's depth projected beyond its extreme as the target; the newest one, its entry, stop, target and what became of it; `draw: true` puts it on the chart. A level, not a rule: it lost on every timeframe tested |
| `chart_clear` | Removes what it drew (ids starting `claude-`), never your drawings |
| `backtest` | Runs one of the app's setups on all saved bars with the app's own backtest and costs; the same numbers as the Strategies page, without the news pause |
| `position_size` | Units and lots for a stated risk |

Ask in plain words: "Read gold on the daily, 4-hour and hourly, draw the key levels,
then give me a plan with 0.5% risk." What the terms mean (ICT, SMC, order block, fair
value gap, liquidity, MMC, risk and order types, 24 topics) and what was measured for
each is the `fxorbit-trading-concepts` skill (`hermes/skills/fxorbit-trading-concepts`).
The `fxorbit-chart-desk` skill
(`hermes/skills/fxorbit-chart-desk`; copy it to `~/.claude/skills/` for Claude Code)
holds the workflows and the pre-trade checklist. `chart_draw` and `chart_clear`
write drawings through the running app and nothing else.

**Paper orders from Claude Code (off unless you switch it on).** Register the
server with `FXORBIT_PAPER_ORDERS=1` and it also offers `propose_trade`:

```bash
claude mcp add fx-orbit -e FXORBIT_PAPER_ORDERS=1 -- node /path/to/fx_orbit/server/mcp.js
```

Claude sends a plan (side, stop, target, its reasons); the bridge judges it with the
agent team's gate (stop and target on the right side, stop 0.3 to 5 ATR away, reward
at least 1x the risk, at most six plans a day), and the window that holds the engine
opens it on the **paper** account at the live price, so your risk per trade, the daily
loss stop, one position an instrument and the news pause apply. Instruments an armed
strategy book trades are refused. The trade's source is `Claude Code` (History page
filter; `desk_status` keeps its record). "Paper trade from each approved plan" on the
Agent Team page is the off switch. No tool reaches a brokerage account.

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
| `FXORBIT_SOCIAL_XACTIONS` / `FXORBIT_SOCIAL_PYTHON` | Turn on X and Reddit posts on the desk: the installed `xactions` package, and a Python that has `reddrix` (see above; environment or `.env`). |
| `FXORBIT_NEST` / `FXORBIT_NEST_CLI` | The agent team's memory: a Context Nest vault folder, and the CLI's `dist/index.js` when it is not in npm's global folder on Windows (see *Agent team*; environment or `.env`). |
| `FXORBIT_WHISPER` / `FXORBIT_WHISPER_MODEL` | `1` turns on local dictation (Whisper); the second picks another model id. |
| `FXORBIT_POLL` | `1` forces Vite to poll for file changes, `0` forbids it. |
| `OANDA_PRACTICE_TOKEN` / `OANDA_PRACTICE_ACCOUNT` | Turn on the OANDA practice mirror (see above; environment only). The token alone, in the environment or `.env`, turns on OANDA's order and position books (*Market context*). |
| `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID` | Line alerts sent by the bridge, also with the browser closed (see *Alerts on lines*). Read from the environment or `.env` (only these keys are read from it). `FXORBIT_BRIDGE_ALERTS=off` turns it off. |
| `CTRADER_CLIENT_ID` / `_SECRET` / `CTRADER_ACCESS_TOKEN` / `_REFRESH_TOKEN` | A forex order book from a cTrader demo account, read only (see above). |
| `FXORBIT_AUTO_SYNC` | `1`: `npm run dev` runs `npm run db:sync` first (commits and pushes the database without asking; a failure only warns). Off by default. |
| `FXORBIT_LOCAL_DIR` | Where this machine's own files go: recorded order books, alerts, waiting orders (default `~/.cache/fxorbit`). |
| `OLLAMA_BIN` / `OLLAMA_HOST` | Where `npm run dev` finds and serves Ollama for local AI. |
| `FH_BASE` / `AV_BASE` / `FF_BASE` / `MYFX_BASE` | Override the Finnhub, Alpha Vantage, ForexFactory and Myfxbook (released figures) URLs (for a proxy or a test server). Your news API key is sent to whatever `FH_BASE`/`AV_BASE` names, so only point them at a server you trust. |

## Licence

GNU Affero General Public License v3.0 or later (see [LICENSE](LICENSE)). The Pine
Script runner (`pinets`) is AGPL, so the app that ships it is too: anyone you let use
it over a network may ask for its source.
