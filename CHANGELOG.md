# Changelog

All notable changes to FxOrbit are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); this project is versioned by
date and commit while it stays pre-1.0.

## 2026-12-27 — The course playlist, all 94 videos; Craig Percoco, 98 more; The Forex Guide, all 130; five beginner courses, 92

### Added

- **The thirty-second study** (`rules.js`): the playlist's other 61 videos (47 hours),
  condensed into eleven more files of the trading concepts handbook
  (`references/playlist/`) with the measurements in `references/playlist.md`.
  Twenty-eight lines not measured before, 168 cells: CCI, divergence on four
  oscillators, the "momentum candle", ATR-sized bars, the hour of a breakout, trailing
  exits, Turtle 55/20, Heikin Ashi, gaps, the Wyckoff spring, VWAP pullbacks and
  value-area rejections. All lose or do nothing after costs, except a 1-hour gap through
  the 60-bar high on gold and the US100 (+0.78R, 88 trades, t 2.6), which US100 buys
  carry and the sister indices do not show.
- Forward test rule `gap-high-1h`. No setup added, no book armed.
- The handbook's playlist reference compares the playlist's four "Claude with a chart
  platform" videos with what FX Orbit's tools already do.

- **Craig Percoco's channel, 98 more videos** (`references/percoco.md` in the trading
  concepts handbook): the channel by class, the trades its videos show (about 250 at
  44% wins against his own 36%), and the two changes of his 2025 sessions measured on
  1-minute bars: the limit at the gap's near edge and the 19:00 to 23:00 New York
  session. Both lose on every market (-0.13R to -0.74R); zero before costs. Forward test
  rule `percoco-evening` (39 rules).
- **The thirty-third study** (`rules.js`): The Forex Guide, a gold course channel
  teaching a "modified Volume Spread Analysis" (all 130 videos watched). Sixteen digest files and
  `references/forexguide.md` in the trading concepts handbook. Its rules on 15-minute,
  1-hour and 4-hour bars of the 20 markets with volume: 40 lines, 240 cells, none
  passes. The "climactic action bar" play wins 33% to 36% at 1:2 (claimed: 80% to 99%)
  and is zero before costs; reading the volume adds nothing; "a breakout must be on low
  volume" is backwards, if anything. Split by side, an RSI trend line break above the
  200-bar SMA passes on gold's 4-hour buys (+0.48R, 128 trades, gold itself up 2.9
  times): found, not proven. The last 14 videos (a 5-minute "sharp wave" gold scalp and
  nine live New York streams) added two rule families: the scalp makes -0.23R on
  15-minute bars and is zero before costs; the streams' "trigger line" retest is the
  worst line measured (-0.45R). On camera in the nine streams: 12 confirmed trades, 5
  won, 3 lost, 1 flat, 3 unresolved. Forward test rules `fg-climax-15m`,
  `fg-rsi-line-4h`, `fg-wave-15m` and `fg-trigger-15m` (43 rules).
- **The thirty-fourth study** (`rules.js`): five Urdu and Hindi forex courses for
  beginners (three playlists and two long videos, 92 videos, 34 hours). Nine digest
  files and `references/forexcourses.md` in the trading concepts handbook. Mostly
  broker sign-ups, pips and lot size; no course shows a record. The rules that differ
  from what was already measured (SMA 44 pullback, Supertrend 12/4.5, SMA 14/60 and
  100/200 crosses, Bollinger 60, a late Parabolic SAR entry, Stochastic 5,3,3, a wide
  candle on low volume, a pivot candle, a big-body break and retest): 19 lines, 120
  cells on 48 markets, none passes; a third winners at 1:2. The SMA 50 does what the
  SMA 44 does. Gold's buys pass on three cells split by side (SMA 44 on 4-hour bars
  +0.45R, 70 trades; late SAR on daily bars +0.32R, 61 trades): gold's trend, found,
  not proven. A claim checked: a GBP/USD trade 30 pips wrong after a day is back at its
  entry within three more days 55% of the time; the rest sit a median 226 pips down.
  Forward test rules `fc-sma44-4h` and `fc-sar-late-1d` (45 rules). Chart-desk skill: two table rows and picking rule 12.

### Checked

- Turtle 55/20 on Bitcoin as a video shows it (40 trades, 18 wins): 35 trades, 43% wins,
  +2.45R a trade here, with holding far ahead, as in the video.
- "Monthly buying beats a lump sum": the lump sum was ahead in 65% to 75% of 12-month
  windows on Bitcoin, the US500 and gold.
- "Bitcoin tops about 532 days after a halving" (three Percoco videos, projected for
  October 2025): day 526, 548 and 534 on the saved bars. Three cases.

## 2026-12-27 — A 94-video course playlist, first third

### Added

- **Pivot break on volume in `chart_read`** (`chartRead.js` `pivotBreak`): each timeframe's
  read says when the last closed bar is the first close through the latest 20/20 pivot,
  and whether its volume was twice the 20 bars before (`onVolume`). On daily bars that
  break made +0.30R at a 2 ATR stop and 2R (188 trades over 46 markets, t 2.7) and the
  same break on less volume -0.08R; on 4-hour and hourly bars volume sorts nothing.
  Found, not proven: forward test `pivot-volume-1d`, no book armed.
- **The thirty-first study** (`rules.js`): the first 31 videos of the Mind Math Money
  playlist (40 of 87 hours), watched by a video model and condensed by subject into the
  trading concepts handbook (`references/playlist.md`, `references/playlist/`). Seven
  rules not measured before, 126 cells: RSI and the 3/10 oscillator as filters on a
  flag, the failure test with RSI divergence or an RSI extreme, the Bollinger free bar,
  a reversal candle at a pivot, Elliott's wave 3. All lose or do nothing after costs;
  the volume break above is the one pass.
- `scripts/watch-zenmux.mjs --fps 0.2`: a frame every five seconds, 42% of the tokens.

## 2026-12-26 — Kill line and engine checks

### Fixed

- **An open window dropping to SIM after a source edit.** A hot update of a data module
  (`src/data`, `src/utils`) re-ran the engine, so the pages were left on a second, empty
  engine with no feed while the old one kept the socket: the badge showed SIM until the window
  was reloaded by hand. `vite.config.js` now reloads the window on a change to any source file
  that is not a component (`fxorbit:reload-on-data-change`). Checked in a browser: LIVE, edit,
  reload, LIVE again within 25 seconds; before the fix it stayed on SIM.

### Added

- **Kill line** (`backtest.js` `forwardVerdict`, `KILL_DD`): an armed book is disarmed once
  its live drawdown is twice the worst its backtest went through (the larger of the
  backtest's drawdown and its reshuffled 95th percentile), however few trades it has.
  Half-way there the Strategies page shows it on watch.
- **Engine checks on made-up bars** (`tests/engineCheck.test.js`): every setup gives the
  same entry with the later bars cut off, none makes money on a random walk, and a
  planted edge is found.
- **Trading concepts handbook** (`hermes/skills/fxorbit-trading-concepts`): 24 topics the
  owner listed (candle anatomy, trend, indicators, support and resistance, candle
  patterns, ICT, order block, FVG, liquidity, sessions, MMC, demand and supply, SMC,
  inducement, displacement, manipulation, TP and SL ratio, order types, price action,
  risk management, tools, strategies, trading styles, engulfing), each with its
  definition, how it is traded, outside evidence and FX Orbit's own measurement; the
  sourced research is in its `references` folder.
- **`scripts/watch-zenmux.mjs`**: a paid fallback for watching a YouTube video (Gemini through ZenMux,
  `ZENMUX_API_KEY` in `.env`) for when the `watch` skill's free key is refused; named in the
  `fxorbit-research` skill.
- **Refined zones (4H to 15m), measured** (a CoinDCX video): gold -0.18R on 80 trades, US100
  +0.05R on 77, no better than the same candle with no zone. Twenty-seventh study in `rules.js`,
  handbook topics 12 and 20, forward test rule `zones-4h-15m` (28 rules).
- **A four-hour price action course, learned and measured** (JeaFx, watched through ZenMux): notes
  module by module in the handbook (`references/price-action-course.md`). Its zone rule made
  -0.15R on gold (497 trades) and -0.09R on US100 (581); its top-down entry -0.02R on both;
  "one tap only", "needs an imbalance" and "never against the trend" separate nothing. Twenty-eighth
  study in `rules.js`, handbook topics 2, 12 and 19, forward test rules `pa-zone-4h` and
  `topdown-4h-1h` (30 rules).
- **Three more videos, learned and measured** (an opening-momentum stock strategy, a candlestick
  course, a six-hour course; watched through ZenMux): notes and tables in the handbook
  (`references/video-lessons.md`). The "Breakfast" rule won 48% of 115 trades on US stocks, not
  the 70 to 80% claimed; a candle checklist (level, confirmation) adds nothing; candle trades at
  2R lose on 4H and 1H and only the daily hammer holds; the Fibonacci "golden zone" catches a
  quarter of pullbacks; "strong" and "weak" levels are distance and nothing more. Twenty-ninth
  study in `rules.js`, handbook topics 3, 4, 5 and 22, forward test rules `breakfast-0935` and
  `candle-2r-1h` (32 rules).
- **Four more videos, learned and measured** (a 4-hour trendline method, the 3-candle CRT, a
  Fibonacci course, a stock champion's interview): notes and tables in the handbook
  (`references/video-lessons-2.md`). Trendline breaks make nothing on 20 markets and the touch
  count sorts nothing; the CRT wins 39 to 51%, not 70 to 85%; no Fibonacci zone pays and the
  1.618 target is reached one time in fourteen; the 9 EMA pullback makes +0.07R on stocks. Gold
  bought with a trailing exit is the one thing above zero in two of them (trendline break
  +2.39R on 51 trades, 9 EMA pullback +0.46R on 408). Thirtieth study in `rules.js`, handbook
  topics 2, 3, 6, 20 and 22, forward test rules `trendline-4h`, `crt-15m`, `fib-zone-1h` and
  `ema9-pullback-1d` (36 rules).
- **A dropped link no longer turns the terminal into a simulation.** With the live feed on, the engine
  used to start a random walk on every price whenever the bridge was restarting or still connecting, and
  the badge said SIM. Now nothing is invented: prices and bars hold at the last real quote, the history is
  asked for again on return, and the badge reads CONNECTING or WAITING. SIM appears only when the live
  feed is switched off in Settings. The page retries a local bridge every 3 seconds at most (was 10).
  `POST /api/rules-trial/refresh` reruns the forward test without a restart.
- **The vault opens in Obsidian.** Context Nest has no window of its own, so the vault folder now carries
  Obsidian settings (reading view by default, a graph coloured by folder with tags shown) and a `Home.md`
  that lists every document by title with a working link: the vault's own links are `contextnest://`
  addresses and many files are named by id. `server/nestMap.js` writes it; the team server rewrites it
  after each recorded decision, and `ctx list --json | node server/nestMap.js <vault>` does it by hand.
- **TradingAgents, copied** (TauricResearch, Apache-2.0; the owner's request):
  - *Full desk* on the Agent Team page (`server/team.js`, `depth: 'full'`): the bear answers the
    bull, a research manager judges on a five-tier scale, the trader plans, three risk analysts
    (aggressive, conservative, neutral) debate the plan, a portfolio manager gives the final
    rating with horizon and thesis. The plan passes the same gate as before. A quant analyst
    joins the analysts on both desks; every block of facts carries an evidence id the members cite.
  - Its compute code, unchanged, in `src/vendor/tradingagents` (`scripts/vendor-tradingagents.mjs`),
    behind new MCP tools on the saved daily bars: `returns_risk`, `correlation`, `portfolio_risk`,
    `optimize_portfolio`, `indicators`; also `news` (saved headlines and posts) and `evidence`
    (every tool result now carries an id an answer can cite).
  - Decision memory: every decision is settled five sessions on (the instrument's move, its
    benchmark's, the difference), a buy or sell rating gets a lesson, later runs read the last
    outcomes; the Team page and `team_decisions` show a scoreboard by rating.
  - `scripts/team-replay.mjs`: TradingAgents' own evaluation (a grid of instrument and date, only
    prices known at each close, each decision settled and scored beside rules that ask no model).
  - Skill `fxorbit-analyst`: its research workflows that apply here (full analysis, technical,
    macro outlook, market brief, comparison, portfolio review, risk assessment, scenarios, thesis
    review), with `references/proof.md`: what is proven and what is not.
  - The twenty-sixth study in `rules.js`: the published TradingAgents and Trading-R1 results
    checked against real 2024 prices, and the desk's replay.
- **The owner's course in `chart_read`** (`src/utils/ictRead.js`): `session` (true day open,
  the 07:00, 08:30 and 09:30 New York opens and the side the price is on, Asia's and
  London's range, the previous day, the course's window for the hour) and per timeframe
  `course` (dealing range with premium, discount and the optimal trade entry, fair value
  gaps open or inverted, unmitigated order blocks, fresh A, V and G levels).
- The owner's lecture notes (ICT lectures 1 to 11, weekly profile, SNR) in English in the
  trading-concepts skill, and the twenty-fifth study in `rules.js`: their rules measured
  on ten years of gold and US100 (true day open, the opens, London against Asia, the
  weekly profile, CRT, the first presented FVG, A, V and G levels). None pays alone. The true day open
  and the first presented FVG run in the forward test from 2026-12-23 (27 rules).
- The twenty-fourth study in `rules.js` and topic 11 of the handbook: Mirror Market Concepts
  (the owner's "MMC"; six Hindi lessons watched). Its copied-leg reversal area does not
  turn price more than neighbouring levels, and its two-candle entry loses after costs,
  first attempt or second.
- The twenty-third study in `rules.js`: order blocks, fair value gaps, liquidity sweeps,
  demand zones and displacement measured as events on 47 markets. Only displacement on
  daily bars is followed by anything (+0.11 ATR, t 3.2), and that is breakout momentum.
- The twenty-second study in `rules.js`, a row and picking rule 9 in the chart-desk skill:
  the failed breakout (a shooting star through a twice-tested level, then a confirming
  bar). 34 trades on hourly bars across 47 markets, +0.36R, not proven; -0.61R on
  1-minute bars after costs. Not a setup.
- The twenty-first study in `rules.js` and six rows in the chart-desk skill: the nine
  "bullish, buy" candles of a cheat sheet measured on 47 markets. Only the daily hammer
  after a fall was followed by a rise; hourly hammers and engulfings by more falling.
- The twentieth study in `rules.js`: the arming gate walked forward quarter by quarter on
  gold and US100 (passed cells make +0.01R the next quarter, failed cells -0.02R; daily
  and gold books hold, US100 intraday books do not), and a course's "core" switch measured.

## 2026-12-26 — Published rules for gold and US100, judged

### Added

- **Setup `friday`, "Friday trade (VIX band)"** (`rules.js` `fridaySignals`): on daily
  bars, buy Thursday's close and sell Friday's when Thursday's VIX is 0.91 to 1.00 of
  VIX3M. Gold: 278 trades in 19 years, +0.09R, t 3.9, profit factor 1.98. Book
  "Gold Friday trade (VIX band)".
- **Setup `weakclose`, "Weak-close reversal"** (`weakCloseSignals`): buy a close in the
  bottom fifth of its bar, out on the first close in the top fifth. US100 daily: 346
  trades in 10 years, +0.09R, t 3.5, profit factor 1.60; 20 years of the cash index
  agree (t 3.2). Book "US100 weak-close reversal".
- **Setup `noise`, "Noise-area momentum"** (`noiseSignals`): a half-hour close beyond
  the average move since the open, flat at 16:00 New York. Not proven on US100 (profit
  factor 1.04 over 13 years as a book): a trial book the page refuses to arm for now (26
  trades in the 15-minute history it loads) and a rule on the forward test.
- **`/api/vol`** (`server/vol.js`, `src/data/volCurve.js`): VIX over VIX3M by day from the
  feed, refreshed every 20 minutes and saved for the factory and the MCP tools.
- Rules on trial: `gold-friday-vix`, `us100-weakclose`, `us100-noise`: 25 rules.
- **The live feed is on by default** (`settings.js` `tvEnabled`). A browser that saved the
  old default is switched on once; turning it off in Settings afterwards sticks.
- The nineteenth study in `rules.js`: 26 published rules for gold and US100 through one
  court, what passed, what passed on five years and failed on fifteen, and what failed.

## 2026-12-26 — A trendline projection, measured

### Added

- **Setup `measured`, "Trendline measured move"** (`rules.js` `measuredMoveSignals`):
  after two lower swing highs (or two higher lows) the depth of the pattern is projected
  beyond its extreme as the target. A signal may now carry its own reward multiple
  (`rr`), which the backtest and the live engine use for the target. On the Strategies
  page, in the `backtest` tool and in the factory (3,612 cells).
- **MCP tool `measured_move`**: the newest such pattern on an instrument and timeframe,
  its entry, stop, target and what became of it; `draw: true` puts the line, the target
  and the stop on the chart. The chart-desk skill uses it as a level, not as a reason.
- **`stopOnClose`**, a study option of `backtestStrategy`: the stop counts only on a
  close beyond it. Nothing trades that way.
- Rules on trial: `overnight` (buy the 16:00 New York close, sell the 9:30 open) on
  US100, US500 and gold: 15 rules.

- **Three price patterns as setups** (`src/utils/pricePatterns.js`): `flag`, `flattop`
  and `abcd`, each mirrored for the short side. On the Strategies page, in the `backtest`
  tool and in the factory (4,386 cells).
- **`chart_read` reports patterns**: the reversal candles and price patterns completed on
  the last ten bars of each timeframe, EMA 9/20/200 and the last bar's volume against the
  usual. The chart-desk skill has a table of what each pattern means and what it was
  followed by on FX Orbit's bars.

- **Shapes in their place** (`candleShapes` in `pricePatterns.js`): doji, gravestone and
  dragonfly after a move, topping tail, a small bar after three long ones, double top and
  bottom, a round number tapped. `chart_read` lists them with the candle patterns.
- **Setup `flagtop`** ("Flag to the prior high"): up to five bars of pullback, the target
  is the top of the run (a per-signal target), taken only when it is as far as the stop.
- **Forward test**: the five pattern setups run by the app's backtest on 1H bars
  (`pat-measured`, `pat-flag`, `pat-flattop`, `pat-abcd`, `pat-flagtop`) and the daily
  hammer (`hammer-1d`): 21 rules.

- **Desk gate names reserved instruments**: a plan on an instrument an armed book trades
  was accepted by the bridge and refused by the trading window twenty seconds later. The
  bridge now refuses it at once, before it counts against the day's six, and
  `desk_status` lists `reservedForBooks`.

- **Setup `orb`** ("Opening-range breakout"): 15-minute bars, the first close beyond the
  09:30 New York bar, stop at its midpoint, flat at 15:45. A signal can now carry its own
  flat-by time (`flatAt`), which the backtest and the engine both honour.
- **Forward test**: `orb-15m` (22 rules).

### Measured (the eighteenth study in `rules.js`)

- Opening range on two years of 15-minute bars with the app's costs: US100 long +0.06R
  (342 trades, profit factor 1.13) with the most recent 30% losing, so it cannot be
  armed; gold -0.12R; US500 -0.21R. Nothing armed.

### Measured (the seventeenth study in `rules.js`)

- None of the shapes was followed by a move beyond chance (36 lines read).
- Waiting for a hammer's confirmation gives the move away; a MACD cross against a flag
  makes it worse; a touch of the 9-bar EMA changes nothing; the flag to the prior high
  lost -0.46R on 1H.

### Measured (the sixteenth study in `rules.js`)

- Flag, flat top and ABCD, 774 cells: no candidate; -0.13R to -0.25R a trade on 1H and 4H,
  about nothing on daily bars. With the 200-bar EMA they lose less than against it.
- Candles: only the daily hammer is followed by a move its way beyond chance (+0.20 ATR
  over five days, 59% of 858 cases); on 1H the bullish candles point the wrong way.

### Measured (the fifteenth study in `rules.js`)

- The measured move, 258 cells: no candidate; pooled -0.05R a trade on daily bars, -0.11R
  on 4H, -0.21R on 1H; target reached in about 3 of 10 trades held to the end.
- Stop on close against stop on touch, 42 books: +0.166R against +0.157R a trade, worst
  trade -7.4R against -2.8R. Not adopted.
- The night against the New York session, two years: the gains of US100, US500 and gold
  came outside the session; traded after costs and financing it made +0.024R a trade (t 1.2).

## 2026-12-25 — Trial books and an hourly desk

### Added

- **Twelve trial books** (`strategyBook.js`, version 6, ids `t-*`): factory cells that
  pass the Strategies page's backtest but not the factory's court (t 1.0 to 2.1 where
  2.5 is asked). Four hourly books (USD/JPY Keltner long, gold SuperTrend long, EUR/USD
  MACD short, GBP/USD squeeze short) and eight 4-hour crypto books. Armed to collect a
  forward record, not because they are proven.
- **A book can trade a fraction of the risk per trade** (`riskScale`,
  `marketEngine.bookShare`): the trial books take a fifth and are left out of the split
  between an instrument's other books, so arming one changes nobody else's size.
- **Hourly entry review** for Hermes (`fxorbit-entry-hourly`, minute 5 of every hour,
  every day): replaces the three weekday entry reviews, which are paused.
- **Three more trial books, on US100 and gold** (version 7): US100 EMA pullback daily,
  gold EMA cross 4H (buys) and gold Keltner breakout 4H (buys). The hourly cells of both
  markets fail the Strategies page's backtest (profit factor under 1.2), and US100 MACD 4H
  has only 14 trades on the app's index history where 30 are asked, so none of those can
  be armed. The desk's entry review now reads US100 and gold first.
- **Five trial books under the usual profit-factor bar** (version 8): gold Keltner 1H and
  55-bar breakout 1H (buys), gold 20-bar breakout 4H (buys), gold inside bar 4H, US100
  55-bar breakout 1H (sells). Profit factor 1.11 to 1.18 on the long history; each passes
  the page's other checks. They can be armed only where "Minimum profit factor" is set to
  1.1 (Settings); the paper runner's is. The default stays 1.2.

### Changed

- **The outside desk may hold three positions at once**, one an instrument, and stops
  after three losses in a UTC day (`OUTSIDE_OPEN`, `OUTSIDE_LOSSES_PER_DAY` in
  `server/team.js`). It was one position and two losses for a day; the owner asked for
  several trades open across the markets that are trading. The chart-desk skill allows
  two positions in one direction among markets that move together.
- **The bridge holds an outside desk to one position at a time and two losses a day
  (UTC)** (`server/team.js` `submit`, from the journal). Before, only the skill file said
  so, and a fourth plan went out after two losses.
- A plan on an instrument the trading window has not switched on is reported as
  refused; it used to wait unopened with no message (`src/data/team.js`).
- `fxorbit-chart-desk`: one plan a wake-up; markets that move together count as one
  idea; crypto only while the other markets are shut.

### Measured

- A weekly SPY call calendar from a YouTube interview (the fourteenth study in
  `rules.js`): claimed 72% wins and +$9,790 a contract before costs. Priced by a model
  on the S&P 500 and the CBOE volatility indices, 524 entries since 2016: 74% wins,
  +$8,027 before costs, +$3,520 after (+0.013R a trade, t 0.69, largest fall $6,295,
  7 of 11 years lost); a 10% lower volatility input turns it to a loss. Not a book;
  added to the rules on trial as `calendar-6090` (14 rules), model-priced.
- Claude Code's desk: 4 paper trades on 24 and 25 December, 0 won, -4.3R (three crypto
  shorts into a rally, one breakout long).

## 2026-12-24 — Chart desk for Claude (MCP)

### Added

- **Claude can read and mark up FX Orbit's chart.** Five tools on the MCP server
  (`server/mcp.js`), after the workflows of a "Claude + TradingView" course (market
  structure, key levels, indicator confluence, multi-timeframe read, a rule tested,
  position size and plan), on FX Orbit's own bars instead of a TradingView bridge:
  `chart_read` (swing structure, BOS/CHOCH, key levels, SMA/RSI/MACD/ATR per
  timeframe; `src/utils/chartRead.js`), `chart_draw` and `chart_clear` (levels and
  marks on the app's chart through the drawings archive; its own ids only),
  `backtest` (the app's backtest and costs for a named setup: US500 daily dip gives
  the Strategies page's 240 trades, +0.11R, profit factor 1.42) and `position_size`.
  No tool opens a trade.
- **Skill `fxorbit-chart-desk`** (`hermes/skills/`): the six workflows and the
  pre-trade checklist, for Claude Code and Hermes; a weekday morning-plan job for
  Hermes (levels drawn, a plan note in the vault, no orders).
- **Paper orders from Claude Code.** With `FXORBIT_PAPER_ORDERS=1` the MCP server
  offers `propose_trade`. The bridge gates the plan like the agent team's
  (`server/team.js` `submit`: stop 0.3 to 5 ATR, reward at least 1x, six a day) and
  the engine window opens it on the paper account with the engine's limits; source
  `Claude Code`. Off by default; no brokerage route.
- **Scheduled entry reviews (Hermes).** After a video of an AI running a trading
  challenge on scheduled wake-ups: three weekday jobs (London open, mid-London, New
  York open) read the morning plan and the last handoff, reconcile with the desk, send
  at most two paper plans through `propose_trade`, and leave a handoff note in the
  vault. Hermes' server entry sets `FXORBIT_PAPER_ORDERS`; `hermes/SOUL.md` names the
  one exception to "never trades". Paper account only.
- **Strategy factory** (`server/factory.js`, `npm run factory`), after a video of a
  "quant floor" run on Hermes (research, engineer, backtest court, forward test, edge
  decay). Here the grinding is code, not a model: 3,042 cells (setup x instrument x
  timeframe x direction) backtested once with the app's costs, judged by a fixed court,
  candidates tracked on their forward record with a decay state. First run: 7
  candidates against about 12 expected by luck (first reported as 12 against 14: four
  were USD/TRY cells with the carry left out, one a long-only setup counted twice; an
  instrument without a financing rate can no longer pass).
- **Day trader** (from github.com/jakeschincariol/day-trader-skill): MCP `time_machine`
  (seeded replays of the rest of a plan's session from the instrument's own bars, with
  a verdict), `holdMinutes` on `propose_trade` (a flat-by the engine enforces), the
  skill `fxorbit-day-trader`, and the pack's opening-range breakout in the forward test
  (two years: US100 +0.09R, US500 +0.10R, all seven markets together -0.21R; not armed).
- **Three hourly books on trial**: the factory's hourly candidates (USD/JPY SuperTrend long, gold MACD, USD/JPY 50-bar average long) are researched books (`strategyBook.js`, version 5), so the engine paper-trades them. 7 cells passed where about 12 would by luck: on trial, not found edges.
- **Paper check** (MCP `paper_check`, `server/paperCheck.js`): the armed books' trades
  on the saved bars since each was armed, matched one by one to the journal. The
  trading window now reports its armed books, and whether the engine trades each, to
  the bridge (`POST /api/team/armed`). Strategies page panel, MCP
  `factory_status`, bridge `/api/factory`, nightly Hermes job without a model.
- **Setup `sma50`** (close crosses above the 50-bar average, out on a close under
  it): the course's rule, tested (rules.js, tenth study) and added to the forward test.

## 2026-12-24 — Market Strategy finder

### Changed

- **Strategies → AI Market Strategy is now Market Strategy, a finder.** The old
  tab drew its plan at random (style name, EMA length, stop and target
  multiples; only the direction came from the market), and the saved book did
  not trade the numbers it showed. Six of its plans, saved and backtested in
  the app on two years of 15-minute bars, all failed: EUR/USD -0.25R a trade
  (1,092 trades), gold -0.08R, GBP/USD -0.18R, USD/JPY -0.32R, silver -0.41R,
  and Bitcoin -0.12R on five weeks. The finder runs every rule the app has on
  the instrument (1H, 4H, daily; long and short apart; 78 results), offers
  only what passes the backtest gate, and saves a pick as a book on exactly
  that rule, timeframe and side. Checked in the app: gold 10 of 78 pass,
  EUR/USD 5, USD/JPY 9, Bitcoin 8; the top pick of each then passed the page's
  full backtest (gold daily reversal long +0.27R over 70 trades; EUR/USD 1H
  MACD short +0.19R over 211; USD/JPY 1H SuperTrend long +0.21R over 326;
  Bitcoin daily Keltner long +0.70R over 54).
- Passing is not proof. Rows are labelled strong, possible or weak by t, the
  78 results count as trials in the book's deflated Sharpe (EUR/USD's top pick
  scores 0.26, the other three 0.65 to 0.77), and a rule already in the
  library is marked, not offered again.
- The tab's *Enable auto-trade* button never traded the plan: it switches on
  auto-trading of AI signals for the instrument. It now says so.

## 2026-12-24 — Seven more ready-made books

### Added

- **Seven books on the Strategies page**, graded unproven, each trading long and
  short with a 1:2.5 target: USD/JPY SuperTrend 4H, USD/JPY smart money 4H,
  Bitcoin EMA cross 1D, Bitcoin inside bar 4H, Solana EMA cross 1D, Solana
  Keltner 4H, Solana inside bar 1D. A library from before gets them once, unarmed.
  Measured with the page's own costs (`rules.js`, ninth study):

  | Book | Trades | Years | R a trade | t | R a year |
  |---|---|---|---|---|---|
  | USD/JPY SuperTrend 4H | 263 | 8 | +0.11 | 2.3 | 3.7 |
  | USD/JPY smart money 4H | 99 | 8 | +0.13 | 1.3 | 1.6 |
  | Bitcoin EMA cross 1D | 90 | 12 | +0.29 | 1.6 | 2.2 |
  | Bitcoin inside bar 4H | 96 | 2.3 | +0.17 | 1.0 | 6.9 |
  | Solana EMA cross 1D | 44 | 5.5 | +0.29 | 1.1 | 2.3 |
  | Solana Keltner 4H | 67 | 2.3 | +0.26 | 1.3 | 7.7 |
  | Solana inside bar 1D | 38 | 5.5 | +0.42 | 1.5 | 2.9 |

  All pass the gate; none reaches the bar for "supported" (t 2.5). The Bitcoin
  inside bar lost 0.05R a trade over 309 trades on Dukascopy's 7 years with its
  recorded spread. Long only, short only, a 1:1.5 target and a trailing stop
  were run beside each and change nothing worth keeping.

### Changed

- **Each armed book holds its own position.** The books of an instrument used to
  share one position, so the first to signal locked the others out. Replayed
  together on their common history, the 14 armed books lost these shares of
  their trades to that rule: gold 55-day breakout 93% (1 of 14 kept), gold 4H
  breakout 82%, gold 20-day breakout 65%, gold 4H pullback 56%, gold 1H
  pullback 48%, Solana books 34 to 50%, USD/JPY smart money 38%. Now only a
  book's own open trade, or a position that is not a book's (manual, signal,
  agent team), keeps it out, and two books may hold opposite sides.
- **The armed books of an instrument split the risk per trade** between them, so
  an instrument carries one trade's risk however many books trade it, and the
  same-currency limit counts an instrument once. R is unchanged by size.
- **The radar asks the team at 55 or more** (was 60). Measured first: scores of
  55 to 59 were followed by -0.07 ATR over 24 hours (1,916 readings, t -0.7)
  against +0.25 at 60 or more, but 50 to 54 made +0.12 and, on the four
  instruments the team trades, 60 or more made +0.06 (t 0.3). The score does not
  sort outcomes; the threshold sets the pace: about 59 asks a week instead of
  31 (roughly 470 Claude questions instead of 250).
- Not changed: the daily loss limit is shared by everything. Over the 1.7 years
  all six markets have bars for, no day lost the 4R that reaches it at 0.5% a
  trade (worst day -3.2R, closed trades only).

## 2026-12-23 — Agent team

### Added

- **Agent Team page** (`server/team.js`): four analysts, a bull and a bear, a
  trader and a risk manager decide BUY, SELL or WAIT for one instrument, each as
  one question to Claude on this machine's own login. Indicators are worked out
  in code, and a plan passes only with a stop 0.3 to 5 ATR away on the right side
  and a reward of at least 1x the risk; a veto or an unreadable approval waits.
- **Paper trades from approved plans** (source `Agent Team`), opened by the
  window that holds the live feed through `engine.openTrade`, so the risk per
  trade, daily loss limit, one trade per instrument and news pause apply. A plan
  for an instrument an armed strategy book trades is refused, so the team cannot
  take fills from that book's forward test. Off
  until switched on; so is the schedule that asks the team every 15 minutes to
  24 hours from the bridge.
- **Context Nest memory** (`FXORBIT_NEST`): each decision is a published note in
  the vault; published `#lesson` notes are given to the trader.
- **Radar** (`radarScore`, `GET /api/team/radar`): scores instruments 0 to 100 on
  1H bars alone (4H trend, hourly swings, RSI pullback, momentum, in ATR), after
  the technical pillar of Chris0x88/hyperliquid-agent. In radar mode the schedule
  scans its instruments and asks the team only about the best one at 60 or more.
  On saved 1H history (16 instruments, one reading a day, before costs) the next
  24 hours averaged +0.25 ATR in the radar's direction at 60 or more (1,674
  readings, t 2.4) against +0.03 under 40 (7,591, t 0.6): a weak screen, not a
  signal. `node scripts/radar-check.mjs` repeats the measurement.
- **MCP tools `team_run`, `team_decisions`, `desk_status` and `radar`**, and
  `hermes/` (persona, two skills, config snippet, setup steps) to run a Hermes
  agent as the desk's outside operator: a desk check every two hours and a
  nightly review that writes lessons for approval. It has no tool that trades.

Not measured: the team has no closed trades, so nothing is known about its results.

## 2026-12-23 — Rules from Reddit and YouTube, tested; one kept

### Added

- **Daily dip setup** (`dip`), from a rule posted on Reddit: long a daily close
  more than 2.5 average daily ranges under the 10-day high and in the bottom
  30% of its own bar; stop 2 ATR; out at the first close above the day before's
  high. Two ready-made books, *US500 daily dip* and *US100 daily dip*, graded
  unproven: +0.11R a trade over 240 trades in 19 years (t 2.3) and +0.16R over
  112 trades since 2017 (t 2.7), after costs and financing. They buy the same
  days: one bet. The post's 75% win rate holds (76% here without a stop).
- **A setup can name its own exit** (`rules.SETUP_EXITS`). The backtest closes
  such a trade at that bar's close and gives it no target; live trading closes
  it at the market when the bar is seen (`Rule Exit`), also for a close the
  app was not running for.

- **Rules on trial**: every rule from Reddit and YouTube that was coded keeps
  running on the real market's new 1-minute bars from 2026-12-23 on, and the
  Strategies page shows its record beside its author's claim and its backtest
  (`server/rulesTrial.js`, `/api/rules-trial`, `FXORBIT_RULES_TRIAL`).

### Tested, not added

Written up in `src/data/rules.js` (the seventh study). On 1-minute bars with
each bar's real spread, two years:

- Opening-range breakout with a 1-minute fair value gap (five Reddit posts):
  US100 0.00 to -0.09R a trade over 511 to 1,016 trades; 42% won against the
  60% one post reports. Worse on US500, US30 and gold.
- Gold, first inverted gap of the Asian session (67% wins claimed): 53%, -0.08R.
- Craig Percoco's 9:30 open strategy from YouTube (structure break, limit at
  the gap's midpoint, break-even, 1:4; 36% wins in his own 303-trade test):
  14 to 18% won; about zero before costs, -0.13R (US100) to -0.67R (Bitcoin)
  after. His other exit (half off at 1:2, the rest trailed) does the same.
  His pre-market range scalp (three averaged-down limit orders for a small
  target; 39 wins in 41 in his hand-tested week): 64 to 82% won where 83% is
  needed, -0.08R to -0.93R a trade, negative before costs too. His older
  scale-in grid and his "first 5-minute gap, out on RSI" rule: no edge on six
  markets (one run of thirty reached t 2.0).
- A Bitcoin daily trend rule from Reddit: no better than the 55-day breakout
  the playbook already trades there.
- Ten other published daily dip rules for stock indices (RSI(2), three lower
  closes, 7-day low, bar strength, Bollinger band, a 200-day filter), the
  eighth study: none adds trades with an edge that the daily dip book does
  not already take on both US500 and US100.

### Hermes

- `hermes/skills/fxorbit-research`: how an outside agent turns a video, a
  Reddit post or an X thread into a tested rule and records the result in
  Context Nest. For video it uses the `watch` skill of
  bradautomates/claude-video, installed beside it (not in this repo).

## 2026-12-23 — X and Reddit posts on the desk

### Added

- **Social feed** (`server/social.js`, off until `.env` names the scrapers). The
  bridge pulls five X accounts every 10 minutes and four subreddits every 20,
  as separate processes without its keys, and archives the posts with the
  headlines. The News page lists them with a `SOCIAL` chip.
- **Social bias**, recorded with each trade apart from the news bias, a
  *Social alignment* grouping on History, and `news.social` in a signal's
  review. It is recorded, not traded on: the one test run (r/Gold activity
  against the next XAU/USD daily bar, 232 bars) found no effect.

### Changed

- The news archive keeps 50,000 items, up from 5,000.

## 2026-12-23 — Strategies can hold over the weekend

#### A second search, nothing added

Run after the above to look for more: stop size (0.5 to 1.5 times) across 23
gold and coin cases, coins on 4H, a 200-day trend filter on 4H and 1H entries
(15 markets, 6 setups) and hour-of-day drift on 1H. Nothing new holds. One
result looked large and is not real: FX rises at 22:00 UTC (EUR/GBP t 14),
because the bars are bid prices and the spread opens to 5 pips at the
rollover; paying that spread leaves a loss of 3.3 pips a trade. Notes are in
`src/data/rules.js` (the fourth study).

### New markets tested, none added

Oil, natural gas, copper, platinum, palladium, bonds, grains and softs: 20
markets, daily futures bars 2007 to 2026 with contract rolls removed, retail
CFD costs. The trend rules that work on gold do not work there: the best,
the 55-day breakout long with a trailing stop, made +0.09R a trade over 858
trades (t 1.6) and +0.02R in the first half of the history. Energy alone
looked better (+0.23R, t 2.4) and did not last. Notes: the fifth study in
`src/data/rules.js`.

### YouTube strategies tested, none added

The 65 most viewed videos from 35 searches on trading strategies; 33
transcripts read, 20 rules coded as stated and run with costs on 2 to 19
years of bars. None holds: the best is within 0.04R of zero. Win rates the
videos claim (56%, 62%, 60%, 44%) measured 36%, 43%, 34% and 33% on the same
market and timeframe. Notes: the sixth study in `src/data/rules.js`.

## Why

Every FX, metal and index trade was closed on Friday. For a daily trend rule
that is most of the trade: 143 of the gold 55-day breakout's 153 backtest
trades ended at a Friday close, 9 at the stop and 1 at the target.

### Changed

- **A strategy can hold over the weekend** (a checkbox in its editor). The
  backtest then keeps the trade through the gap, and a stop the Monday open has
  gapped past fills at that open, in the backtest and live. A pass recorded
  without the hold does not cover the book with it.
- **Index financing is charged**: a long pays the index currency's rate plus
  the markup each night, a short earns the rate less the markup. It was zero,
  which made holding an index for weeks look free.
- **Ready-made strategies**: the gold 55-day and 20-day breakouts hold over the
  weekend with a trailing stop, the gold 4H 55-bar breakout holds with its 1:2.5
  target, and a gold 4H EMA pullback is added (unproven). A library that already
  has them gets the new rule for a copy never armed or edited; an armed or
  edited copy stays as it is. The 20-day breakout's stop line said 1.5 ATR; the
  rule trades 2 ATR and the line now says so.

### Measured (the app's backtest, all costs, saved history)

| | Before | After |
|---|---|---|
| R a year, each book over its own history, summed | 39.5 | 57.8 |
| All books together, last 5 years, R a year | 43.8 | 68.5 |
| The same, worst drawdown | 30.9R | 24.6R |
| The same, last 18 months, R a year | 38.5 | 66.5 |
| Books passing the gate | 9 of 11 | 10 of 12 |

1.45 times the R a year, not 100. Nine of the twelve books are long gold or
long coins: three bets, not twelve.

### Tested and not added

- Long US indices on daily bars held for weeks: +0.3R to +0.7R a trade before
  financing, +0.2R to +0.4R after (t under 2), the same as always being long.
- Long USD against the lira, rand and peso: t 5 in the backtest because the
  interest that position pays is not modelled. Not an edge.
- FX majors and crosses with the hold, and every rule on 1H: nothing.
- Holding the gold 1H pullback, the gold dip reversal and the index MACD shorts
  over the weekend: no better, or a deeper drawdown for the same return.

## 2026-12-23 — Wider news, released figures, news in the signal review

### Changed

- **Keyless headlines come from 24 feeds**, not 4: FXStreet (news and
  analysis), investingLive (ForexLive's new name; news and central banks),
  ActionForex, Investing.com (FX, economy, commodities, crypto), CNBC, WSJ
  Markets, FT Markets, the Fed, ECB, Bank of England, Bank of Japan, SNB, Bank
  of Canada, RBA, RBNZ, Cointelegraph, The Block and Decrypt. Each answered
  with dated items when added. A central bank's release is tagged with its
  currency when the title names none; bitcoin, ether, solana and XRP are
  tagged; a feed gets 8 seconds, and items older than three days are dropped.
- **The calendar shows the released figure.** ForexFactory's file has forecast
  and previous only, so no release could be read as a beat or a miss. The
  actual now comes from Myfxbook's public feed and is copied onto the matching
  ForexFactory event (same currency and minute, a figure in common). A release
  is read again when its figure prints.
- **A signal carries the news about its instrument**: high-impact releases due
  within two bars (one to six hours) and how the last six hours of headlines
  read for it. The card shows it, and the model that reviews a proposal gets it
  and may turn the trade down for a release due within a bar or high-impact
  news against it. It still cannot open or flip a trade.

- **The headline reader reads the subject's own clause.** It used to fall back
  on the whole title ("Euro dips on French turmoil, US dollar lifted" read
  bullish euro), took its subject from the summary when the title named none,
  and missed data headlines ("US retail sales 0.8% vs 0.3% expected"). Now: the
  clause that names the subject, a label handing over to the clause after its
  colon, the printed figure against the expected one, a country standing for
  its currency in a data headline only. On 98 archived headlines labelled by
  hand before the test, right went from 71% to 89%, the calls it makes from
  65% right to 87%, clear headlines caught from 58% to 80%.

### Measured: a headline read does not say where price goes next

- 1,156 archived headlines (28 Sep to 23 Dec) against the saved 15-minute
  bars, one instrument per headline. The read agrees with the move of the four
  hours BEFORE the headline 68% of the time (61% with the old reader), and with
  the next hour 48% and the next four hours 53% (t 0.0 and 1.0). Headlines
  report moves; they do not lead them. The news bias stays recorded with each
  trade and is not an entry rule.

### Tested and not added

- Macro filters on the playbook rule: gold's 55-day breakout only when the 10-year
  real yield, or the broad dollar, is below its 50-day average, or when
  speculators' net long (CFTC) is under its 3-year 80th percentile; the coins'
  only when Fear & Greed is under 80. None separated winners from losers (gap t
  between -1.2 and +0.9 on 153 and 97 trades), so none is in the app.
- FXStreet's calendar API answers only to requests that claim to come from its
  own site, Trading Economics has closed its guest key, and the free news APIs
  with keys (Marketaux: 3 articles a request) add little to the feeds above.

## 2026-12-23 — Trade Signals rebuilt on tested rules

### Why

The journal's 100 closed Trade Signals won 16% and lost 0.56R a trade. The
signal ignored the timeframe picked (it scored the 1-minute RSI and a 10-minute
price change), put stops a few hundredths of a percent away with 4.5R targets,
and opened the next signal the moment one closed: 41 of the 48 opened within
two minutes of a stop were stopped again.

### The study behind it

Every setup, the desk's read and four more rules (55-bar breakout, time-series
momentum, RSI(2) pullback, Bollinger fade), three exits each, long and short
apart, on 16 instruments: Dukascopy's 2 years of 15m, 5 of 1H and 8 of 4H bars
with recorded spreads, and daily bars back to 2007. Each history was cut in
three by time to see what lasts. Costs as live.

- FX (8 pairs): nothing works. Every rule loses after costs on every timeframe.
- 15m and 1H, any market: every rule loses (pooled t down to -12).
- Shorting gold or the US indices loses with every trend rule.
- Trend rules long on US indices, 4H: made money for six years, lost in the
  held-out last two. Not kept.
- Holds: daily channel breakouts, long only, on gold (55-bar: 153 trades in 19
  years, +0.13R each, t 2.6, up in 15 of 20 years) and on BTC, ETH and SOL
  (100 trades, +0.50R, t 2.8; few trades, and the coins move together). Support,
  not proof: about
  1,300 pooled results were looked at.

The full findings are in `src/data/rules.js`, above `PLAYBOOK`.

### Changed

- **Playbook.** With no strategy picked, the desk trades the rule the study
  supports for the instrument and timeframe (`rules.PLAYBOOK`: the 55-day
  breakout, long only, on XAU/USD, BTC/USD, ETH/USD and SOL/USD daily). Anywhere
  else it says no tested rule has an edge there, and its read is practice.
- **My Strategy trades the strategy's own setup** (EMA cross, 20-bar breakout,
  SuperTrend, Keltner, smart money, inside bar, reversal, 55-bar breakout), its
  directions and sessions, so the signal and its record are the rule the
  Strategies page backtests. A trigger price has moved away from is not chased.
- **New setup: 55-bar breakout (Turtle)** on the Strategies page.
- **Market research** on Trade Signals: tests every rule on the picked
  instrument, long and short apart, over the longest history there is, and
  lists them best first with the recent 30% beside each.
- **Track records use the deep history** (years, not TradingView's 5,000 bars
  alone), with financing, and report the most recent 30% apart.
- Stops come from the signal's own timeframe (ATR or the setup's level); a
  trade whose spread and slippage exceed 15% of its risk is refused.
- The AI model reviews the rules' proposal and can only turn it down. No model
  call is made for a WAIT.
- After a stop or target the pair is read again when the next bar closes. Two
  stops in a row on a pair end the day (UTC) for it.
- The invented confidence figure is gone; the record replaces it, and a rule
  that clearly loses on an instrument and timeframe is not traded there.
- **Auto-trade acts only on the playbook** (daily bars, once per bar). On any
  other instrument it opens nothing and says so when switched on.
- **Second study, three more setups, ready-made strategies.** Eight more rule
  families were tested on the saved history (47 instruments on daily bars, 16
  on 4H and 1H). Five were rejected (RSI(2) dip, bar strength, three closes
  down, turn of the month, 200-bar cross); FX failed again on 23 more pairs.
  Kept as setups on the Strategies page: **EMA pullback**, **MACD cross** and
  **Bollinger squeeze**. A **Researched strategies** panel there lists eleven
  ready-made books with their evidence and a grade, added to the library with
  a click: six "supported" (gold daily: 55-day breakout, 20-day breakout, dip
  reversal; BTC, ETH, SOL: 55-day breakout) and five "unproven" (gold EMA
  pullback 1H, gold 55-bar 4H, US100 and US500 MACD short 4H, BTC squeeze
  short). Each still has to pass its own backtest before it can be armed. The
  findings are in `src/data/rules.js`.
- **Today's board** on Trade Signals: for each researched strategy, whether its
  rule fired on the last closed bar, when it last did, and for a breakout the
  close it is waiting for. Read from the saved history; it places nothing.
- **The researched strategies are added to the library once**, unarmed, after
  the user's own (`settings.researchedAdded`). One deleted later stays deleted.
- **Price history is saved** in `data/history.db` (local, not committed): 15m,
  1H, 4H and 1D bars for 16 instruments, updated hourly by the bridge and with
  `npm run history`. Backtests, track records and the research scan read it,
  and Claude Code can read it through the MCP server (`price_history`,
  `history_coverage`). The MCP server still cannot place an order.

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
