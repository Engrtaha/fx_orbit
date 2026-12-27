# What is proven, and what is not

Written 2026-12-26. Every figure here was computed on this machine; the script that
produced it is named so it can be rerun.

## 1. The arithmetic is the original's, and it is tested

`src/vendor/tradingagents/` is TradingAgents' compute code (repo commit named in that
folder's README) with TypeScript types removed and nothing else changed
(`node scripts/vendor-tradingagents.mjs <checkout>` rebuilds it). `tests/quant.test.js`
checks the adapter on hand-checkable series: a known return and drawdown, beta 1
against itself, risk-parity weights, an SMA crossing, settlement and the scoreboard.

## 2. The published results, checked against real 2024 prices

Script: `D:\social-lab\scripts\study\tradingagents.mjs` (Yahoo adjusted closes).

**TradingAgents (arXiv 2412.20138), table for AAPL, GOOGL, AMZN.**

- The printed buy-and-hold rows (-5.23%, +7.78%, +17.10%) fit January to mid-March
  2024 best: 2 January to 19 March gives -5.03%, +6.41%, +17.32% over about 53
  sessions. They do not fit June to November 2024 (+22.6%, -2.2%, +16.6%).
- The printed "annualized" return is not annualized. 26.62% printed beside 30.5% a
  year implies a test of about 10.6 months; buy and hold's -5.23% is printed as -5.09%
  a year where 53 sessions annualize to -21.8%.
- AAPL: the printed 26.62% is more than a trader who knew every next day's direction
  and could only be long or flat would have made in the closest window (23.7%; 28.9%
  over the whole quarter, in which 24 of 60 days rose). GOOGL and AMZN reach 51% and
  44% of that ceiling.
- Printed Sharpe ratios of 8.21, 6.39 and 5.60 with worst drawdowns of 0.91 to 2.11%.
- One sampling a cell, three tickers, one quarter.

Reading: these figures cannot be taken as evidence of an edge. That is a statement
about the table, not about the design of the desk.

**Trading-R1 (arXiv 2509.11420), June to August 2024.** The paper prints no
buy-and-hold row. Added here:

| Ticker | Trading-R1 | Buy and hold |
|---|---|---|
| NVDA | 8.08% | 3.81% |
| AAPL | 5.82% | 18.16% |
| MSFT | 2.38% | 1.06% |
| AMZN | 5.39% | 0.09% |
| META | 5.12% | 9.29% |
| SPY | 3.34% | 7.14% |

Ahead on three of six; mean 5.02% against 6.59%; drawdowns of 1.5 to 4.7% against 8
to 27%, because it is in the market part of the time. The paper's text gives a Sharpe
of 1.88 for NVDA where its table prints 2.72. Trading-R1 is a trained model and was
not copied.

## 3. The desk's own calls, on a replay of past dates

Script: `node scripts/team-replay.mjs` (TradingAgents' `backtest.py` method): a grid of
instrument and date, only the bars known at each session's close, each decision
settled five sessions on from the next close, scored beside rules that ask no model
on the same cells. Past dates have no archive of headlines, releases or posts, so the
replayed desk had its technical and quant analysts only. `--summary` prints the table.

Run of 2026-12-26: gold and US100, every third session from 1 September to 15 December
2026, 52 cells, every one settled. US100 is measured against US500; gold has no benchmark.

| | Calls | Direction right | Mean move its way | t |
|---|---|---|---|---|
| Full desk, final buy and sell ratings | 11 | 73% | +0.60% | 0.59 |
| Full desk, research manager's verdicts | 39 | 59% | +0.45% | 1.06 |
| Lean desk, buy and sell ratings | 1 | 100% | +1.96% | - |
| Always buy | 52 | 42% | -0.47% | -1.35 |
| Always sell (the mirror of always buy) | 52 | 58% | +0.47% | 1.35 |
| MACD above zero (12, 26) | 52 | 60% | +0.47% | 1.35 |
| Up over the last 20 sessions | 52 | 56% | +0.29% | 0.83 |
| Close above its 50-day average | 52 | 56% | +0.18% | 0.51 |
| Against the last 5 sessions | 52 | 56% | +0.12% | 0.33 |

Ratings: full desk 41 Hold, 10 Underweight, 1 Overweight; lean desk 51 Hold, 1 Sell.
By instrument (full desk): gold 9 calls, 78% right, +0.62%; US100 2 calls, 1 right,
+0.51%. The research manager called a direction in 39 of 52 cells (35 bearish, 4
bullish); 28 of those ended as Hold: the trader waited, or the portfolio manager
or the gate stopped the plan.

Reading:

- Nothing here is distinguishable from chance. No line reaches t 2, the cells are
  three sessions apart with five-session windows, so neighbours overlap and the t
  values overstate what is known.
- Gold fell through the window (always buy -0.98% a cell). A desk that leaned bearish
  throughout was right for that reason alone: its verdicts did the same as "always
  sell". A window in which the market rises is needed to tell a view from a lean.
- What the replay does establish is behaviour: on prices alone the desk ends on Hold four
  times in five, the full desk commits eleven times as often as the lean one, and no
  cell failed (52 of 52 produced a decision, about 51 seconds each).
- The replayed desk is not the live desk: live it also reads positioning, real rates,
  the calendar, headlines and posts.

## 4. Side by side with the original tool

2026-12-26, 17:57 to 18:01 UTC, markets shut, last close 24 December. The original
(TradingAgents 1.0.4, built from its repository, `-p` one-off question, model
`anthropic/claude-haiku-5.5` through ZenMux, no Tauric key so prices from Yahoo) against
FX Orbit's full desk (`team_run`, daily bars, depth full).

| | Original tool | FX Orbit's full desk |
|---|---|---|
| Gold | Hold, 6 months, on GLD as a proxy | Hold, 1 to 2 days (research manager Underweight, the trader's short refused by the portfolio manager: stop inside one ATR) |
| Nasdaq-100 | Hold, 12 months, on QQQ | Hold (research manager Hold, the trader waited) |
| Gold's deepest drawdown | -34.9%, 2026-01-29 to 2026-11-20 (GLD) | -34.88%, 2026-01-28 to 2026-11-20 (spot) |
| Nasdaq-100's deepest drawdown | -19.9%, 2026-10-06 to 2026-11-20 (QQQ) | -19.29%, same dates (US100) |
| Nasdaq-100 beta to the S&P 500 | 1.45 | 1.44 |
| Gold, year to date | -16.1% (GLD) | -15.83% (spot) |
| Tool calls that failed | 9 of 15 and 5 of 14 | none (13 and 8 members answered) |
| Time, cost | 65 s and 60 s; 816,000 tokens, $0.09 | 87 s and 36 s; on the Claude plan |

Reading: the same rating on both instruments, and the risk figures agree to within the
difference between a fund and the instrument itself, as they should: both run the same
compute code. Two agreeing Holds are not evidence of skill. The differences are in what
each could see. Without a Tauric key the original has no gold future or spot (it fell back
to GLD), no technicals, news, market overview or estimates; FX Orbit's desk had its chart
levels, CFTC positioning, saved headlines and posts. The original gives a view over months
and no order; FX Orbit's desk gives a view over days with a stop and target that must pass
the gate. The original used one agent in both runs (it briefed no specialist).

## 5. From now on

The Team page's scoreboard and `team_decisions` settle every live decision five
sessions on. Until about sixty buy and sell calls are settled the scoreboard proves
nothing either way.
