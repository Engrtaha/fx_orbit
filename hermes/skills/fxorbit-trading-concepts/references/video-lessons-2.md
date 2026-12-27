# Four more videos the owner sent on 2026-12-26: notes and what each rule measured

Watched by a video model (times are hours:minutes into each video), then tested on FX
Orbit's own bars. Two of the four show a record (a journal of fourteen trades; a
competition record of about a thousand trades a year); neither is a test of the rule as
taught. All results below are ours, in R after costs unless a line says otherwise.
Scripts are in `D:\social-lab\scripts\study\`.

A fifth link in the same message, the Groww candlestick course, is in
`video-lessons.md`, section 2.

## 1. "Making $500,000 Using This SIMPLE Futures Strategy" (Chart Fanatics with Tori Trades, 71 minutes)

Youtube `VTEQ2fhGLqE`. Trendlines on 4-hour bars of futures (platinum, copper, gold), no
indicators. "One timeframe, one instrument, one strategy."

**The rules**

1. Draw a line through two swing lows (rising) or two swing highs (falling), anchored at
   the extreme. Draw it thick and without the magnet tool: a wick may poke it. Extend it
   as a ray and put an alert on it (0:03, 1:01).
2. **Data**: more than a week between the line's first point and the entry (0:12).
3. **Action line and safety line** (0:31). The action line is the one whose break gives
   the entry. The safety line is the opposing one, from the peak through a lower high:
   the stop goes beyond it and is trailed along it, about once a day; the trade ends
   when price crosses it. No scaling out, no fixed target.
4. **Trendline break** (the setup she now trades): enter the moment price crosses the
   action line; on 4-hour bars she does not wait for a close or a retest (0:45). A+ is a
   line with three or more touches; a two-touch break is the B setup.
5. **Skip** a break straight off a high with no lower high yet (there is no safety line),
   and any break far from the safety line: "high risk" (0:32, 0:44, 1:05).
6. **Trendline bounce** (the setup she mostly passes on): buy the third touch, stop beyond
   the line, out when the line breaks.
7. Double confirmation: a range and a trendline broken together (0:38). A fan of lines:
   the second point of a higher-timeframe line starts the next, steeper one (0:34).
8. Ranges do not suit it (EUR/GBP named); platinum "respects trendlines" more than crude
   oil, gold, silver or copper.

**Shown** (1:08): a journal over three to four years: $427,741 net, 62% wins, profit
factor 3.98. By setup: three-touch break 8 trades (75% wins, profit factor 11.3),
two-touch break 5 trades (80%), bounce 1 trade. Fourteen trades.

**Measured** (`trendline.mjs`: 4-hour bars of 20 markets, a swing = 3-bar fractal, the
thick line = a quarter ATR each side, one trade at a time per market)

| | Trades | Wins | Result |
|---|---|---|---|
| A+ break: 3+ touches, safety line within 2 ATR | 1,572 | 24% | -0.09R, t -1.5 |
| 3+ touches, safety line further ("high risk") | 2,164 | 26% | +0.04R |
| B break: 2 touches, safety line within 2 ATR | 1,104 | 26% | -0.02R |
| 2 touches, safety line further | 1,873 | 26% | -0.02R |
| A+ break, sells only / buys only | 816 / 756 | 22% / 26% | -0.16R (t -2.1) / -0.03R |
| Bounce: buy the third touch | 5,023 | 24% | +0.08R, t 1.8 |
| 12 bars after any break of a 3+ touch line, the break's way | 8,320 | | -0.01 ATR |
| The same after a 2-touch line / with no lower high yet | 5,008 / 5,079 | | -0.07 / -0.02 ATR |
| Gold and US100, A+ break | 190 | 31% | +0.57R, t 1.7 |
| Gold alone, buys | 51 | 45% | +2.39R, t 2.1 |
| Gold alone, sells | 61 | 23% | -0.13R |
| US100 buys / sells | 36 / 42 | 39% / 17% | +0.16R / -0.29R |
| Silver buys | 52 | 15% | -0.75R, t -2.1 |

- Across twenty markets a trendline break is followed by nothing, and the grading does
  not sort trades: three touches did no better than two, and the "high risk" breaks she
  skips did no worse than the ones she takes.
- A quarter of the trades win, not 75%; the method lives on a few long runs.
- Gold buys are the exception: +2.39R on 51 trades, up in four of five periods, two
  winners of 45R and 31R; without the best three, +0.67R. Gold's own rise over the same
  bars and stops gives +0.70R, so about a third of it is the market, and it is one cell
  of forty (twenty markets, two sides). It agrees with the earlier studies:
  a trailing stop on a gold up-move pays. It is a forward-test candidate, not a finding.
- Not tested: platinum and copper (no bars here), the hand-drawn judgment.

In the forward test as `trendline-4h` (gold and US100; on the app's saved 4-hour bars
+1.05R on 112 gold trades and -0.34R on 76 US100 trades).

## 2. "He Made $400,000 With Just 3 Candles" (IQCapital with Mike Babayan, 74 minutes)

Youtube `z1Z72VJGt08`. The 3-candle CRT (candle range theory) on index futures.

**The rules**

1. Candles of 15 minutes, 30 minutes or 1 hour; whichever forms the setup first after the
   09:30 New York open. Sessions: 09:30 to 12:00, and 20:00 to 22:00 as a second choice
   (0:16). One or two trades a day.
2. **Candle 1** sets the range: its high and low. **Candle 2** wicks under candle 1's low
   and closes back inside the range (over its high and back inside, for a sell). If
   candle 2 closes outside, it becomes the new candle 1 (0:25). **Candle 3** must break
   candle 2's high: that is the entry. If candle 3 does not, the setup is dead (1:05).
3. **Exit**: target candle 1's far end with the stop at 1/1.5 of that distance, or the
   stop under candle 2 and the target at 1.5R (0:18, 0:45). Set and forget.
4. **Rebreak entry** (0:27): on 1-minute bars wait for the first break of the level, a
   pull back under it, and enter the second break.
5. **Bias** (0:38): only with the 1-hour swing trend, unless a 1-hour swing low or high
   has just been swept and rejected. A level with one or two bodies closed beyond it is
   broken, not swept (1:10).
6. No trade when the first hour's 1-minute bars alternate large green and red candles or
   carry long wicks both ways (0:32). Markets ranked: Nasdaq, S&P 500, gold last.

**Claimed**: 70 to 80% wins at 1.5R, up to 85% with the rebreak; $350,000 to $400,000
over two and a half years. Shown: broker and bank transfer slips, three replayed trades
(two winners, one loser). No record of the rule.

**Measured** (`crt.mjs`: US100, US500 and gold, two years of 1-minute bars with their
spreads, 09:30 to 12:00 New York, both sides, at most two trades a day)

| | 15-minute | 30-minute | 1-hour |
|---|---|---|---|
| Target candle 1's far end, stop at 1/1.5 | -0.28R (2,093 trades, 39% wins) | -0.25R (1,019, 39%) | -0.11R (515, 43%) |
| Stop under candle 2, target 1.5R | -0.09R (2,736, 42%) | -0.02R (1,300, 45%) | +0.06R (630, 51%, t 1.8) |
| Rebreak entry, same exit | -0.09R (1,938, 42%) | -0.05R (979, 45%) | +0.05R (493, 51%) |
| No sweep in candle 2 (control), same exit | -0.12R (2,896, 40%) | -0.07R (1,537, 42%) | -0.02R (758, 44%) |

| All three candle sizes together | Trades | Wins | Result |
|---|---|---|---|
| Target candle 1's far end | 3,627 | 39% | -0.25R, t -12 |
| Stop under candle 2, 1.5R | 4,666 | 44% | -0.05R, t -3.2 |
| With the 1-hour trend / against it (target candle 1) | 1,072 / 1,051 | 39% / 40% | -0.24R / -0.23R |
| Asia, 20:00 to 22:00 | 1,342 | 42% | -0.26R |

- The setup wins 39 to 51% of the time, not 70 to 85%. At 1.5R it needs 40% before costs.
- The sweep adds about three points of win rate over the same entry without one
  (44% against 41%): real, small, and less than the costs.
- The rebreak entry, the 1-hour trend filter and the Asia session change nothing.
- The 1-hour candle with the stop under candle 2 is the only form above zero (+0.06R,
  t 1.8, 630 trades; US100 alone +0.12R on 219 trades, 54% wins, t 2.0): inside chance
  among the dozen forms tried, and too few trades to arm anything.
- Yesterday's daily candle traded the same way was measured before: -0.17R on gold,
  -0.02R on US100 (topic 6).

In the forward test as `crt-15m` (US100, US500 and gold).

## 3. "MASTER Fibonacci Trading in 85 Minutes" (Mind Math Money, 85 minutes)

Youtube `ryq0FBCyOLM`. Retracements for entries, extensions for targets.

**The teaching**

- Ratios 0.236, 0.382, 0.5, 0.618, 0.786; "think zones, not lines". The 38 to 62% span is
  Dow's old one-third to two-thirds pullback (0:11). Why it works: Dow theory and a
  self-fulfilling crowd.
- Drawing (0:20): one impulse leg, from the swing low to the swing high (the high to the
  low for a down leg), wick to wick or body to body, never mixed.
- **Three zones** (0:25): shallow 38.2 to 50% (strong trends), golden 50 to 61.8% (normal
  trends), deep 61.8 to 78.6% (weak trends; ICT's "optimal trade entry" of 62 to 79% is
  this zone renamed).
- **Targets** (0:31): the old high; the 1.0 extension (the leg's length again from the
  pullback's low, the measured move); 1.618 in strong trends; 2.618 in price discovery.
  Take part off at 1.0.
- **Confluence** (0:43): never a Fibonacci level alone. A second reason at the same
  price: a broken resistance now support, a moving average, a volume node, a second
  Fibonacci drawing.
- **Stops** (0:53): under the trigger candle (tightest, his favourite), under 78.6%, or
  under the leg's start. No zone reached, no trade.
- **The strategy** (1:11): trend, then zone, then a trigger candle (hammer or bullish
  engulfing) entered at its close, then the targets. Timeframes: zone on the higher,
  trigger on the lower. Elliott: wave 3 "typically" reaches 1.618.
- Mistakes: drawing against the trend, mixing wicks and bodies, forcing a drawing onto a
  range, buying a level blind.

**Claimed**: no numbers; chart examples on Bitcoin.

**Measured** (`fibcourse.mjs`: every saved market; the first hammer or bullish engulfing
of a pullback after a leg that broke the prior high, entered at its close, stop under it,
target the old high; sells mirrored)

| Where the trigger candle's low sat | Daily | 4-hour | 1-hour |
|---|---|---|---|
| Shallow, 38 to 50% | +0.37R (77 trades, t 1.7) | -0.19R (88) | -0.24R (240) |
| Golden, 50 to 62% | -0.23R (161) | +0.09R (149) | -0.17R (388) |
| Deep, 62 to 79% | -0.38R (321, t -4.1) | +0.03R (298) | -0.14R (705) |
| Any of the three zones | -0.23R (557, 23% wins, t -3.0) | +0.02R (531, 21%) | -0.17R (1,328, 21%, t -2.4) |
| Zone with the broken high inside it (a second reason) | -0.24R (344) | -0.09R (317) | -0.14R (798) |
| Zone with no second reason | -0.23R (215) | +0.14R (220) | -0.22R (532) |
| Stop under 78.6% instead | -0.12R (550, 39%) | -0.03R | -0.11R (t -2.6) |
| Stop under the leg's start | 0.00R (539, 54%) | -0.03R (513, 49%) | -0.03R (1,298, 51%) |
| Target 2R instead of the old high | -0.03R (559, 34%) | -0.07R | -0.26R (t -6.4) |

| After a pullback that ended in the zone | Daily | 4-hour | 1-hour |
|---|---|---|---|
| Shallow: a new high / 1.0 extension / 1.618 | 65% / 15% / 5% | 64% / 16% / 4% | 57% / 15% / 5% |
| Golden | 58% / 22% / 6% | 56% / 23% / 7% | 50% / 21% / 7% |
| Deep | 51% / 28% / 10% | 49% / 29% / 10% | 46% / 27% / 11% |

- No zone is better than another and none pays. The golden zone is not special.
- The second reason (the broken high inside the zone) changes nothing.
- A wider stop raises the win rate (21% to about 50%) and leaves the result at zero.
- The extension targets are reached rarely: the measured move about one time in five,
  1.618 about one in fourteen. Wave 3 does not "typically" reach 1.618. (The deep
  zone's higher figures are arithmetic: its targets start from a lower low.)
- Gold and US100 alone: 19, 55 and 138 trades, +0.76R, +0.18R and -0.09R; too few.

In the forward test as `fib-zone-1h` (gold and US100).

## 4. "+2115% Return In 1 Year - Trading Pullbacks & Shorts over Breakouts" (TraderLion with Martin Luk, 3 hours 40 minutes)

Youtube `-XRflzsd2H0`. A US Investing Championship winner on stocks: daily charts with the
9, 21 and 50 EMA (150 on the daily, 9 on the weekly), entries on 1 to 15-minute bars.

**His record, on screen** (0:05): 2026 to November 219 wins and 769 losses (22.7%),
average win 13.8%, average loss 1.7%, winners held 5.6 days and losers 1.4. 2025: 209
and 731 (22.2%), 14.1% and 2.1%. The whole result is the 7 or 8 to 1 payoff.

**The teaching**

- **Pullbacks over breakouts** (2:25): more than 80% of his trades are pullbacks into
  the 9, 21 or 50 EMA, the weekly 9 EMA, an old gap or an anchored VWAP; the stop is
  close (the day's low or the entry candle's low) so the payoff is large. Breakouts
  fail and shake out more often.
- **Undercut and reclaim** (0:43, 2:30): a leading stock (9 over 21 over 50 EMA, a huge
  volume gap out of a long base behind it) dips under the EMA or yesterday's low in the
  morning and takes it back: buy the 15-minute reclaim, stop at the day's low. Out on a
  daily close under the 9 EMA; sell a third to a half when it has run three or four
  weeks without touching the 9 EMA.
- **Parabolic short** (0:07): gold and silver funds more than 17% above the weekly 9 EMA
  (about ten daily ranges), three gap-ups, ranges and volume expanding. Enter on the
  1-minute bar that loses the opening VWAP and the prior bar's low; stop within 0.5%;
  cover part on the first flush and the rest at the 21 or 50 EMA. Then the re-short
  (0:27): weeks later, the rally into the unfilled gap and the VWAP from the peak that
  fails; half the risk.
- **Pullback short** (1:27): under a falling 21 or 50 EMA, a gap or rally into the EMA
  cluster or the broken low; sell the 5-minute bar that loses the opening range; stop
  the day's high; cover at the weekly 9 or 21 EMA or the old low.
- **Stretched below** (2:30): far under the 9 and 21 EMA into an old low or VWAP: buy
  the intraday reversal for the 9 EMA, then the 21.
- **Watchlist** (2:10): leading (above the 50 and 150 EMA), mediocre (between), lagging
  (below both); names sliding from leading to lagging mean breadth is failing.
- **Risk**: 0.3 to 0.5% of the account a trade, 1% on a rare best setup; 5 to 8
  positions, 10 to 15 at most; a third of the size in a 3x fund. **Size up slower than
  the account grows** (2:55): after doubling, raise the risk part of the way; the worst
  drawdowns follow the best runs. Withdraw part of a run to "create a drawdown" and
  reset. Open five or more positions within one to three days only when the market
  turns and there is a cushion; never in a drawdown. Expect every trade to stop out.

**Measured** (`luk.mjs`: daily bars only, entry at the close of the signal day, stop at
its low, out on a daily close through the 9 EMA; 100 large US stocks and funds over five
years at 4 basis points a round trip, and FX Orbit's 46 daily markets at two spreads)

| | 100 US stocks | 46 markets | Gold and US100 |
|---|---|---|---|
| Buy: pullback under the 9 EMA, reclaimed | +0.07R (5,815, 26% wins, t 1.9) | -0.04R (9,582) | +0.50R (384, 33%, t 2.9) |
| Buy: pullback under the 21 EMA, reclaimed | +0.06R (4,603, 30%) | -0.05R (8,247) | +0.29R (333, 37%) |
| Buy: close over the 20-day high | +0.10R (2,776, 30%, t 2.0) | +0.11R (3,791, t 2.4) | +0.47R (178, 40%, t 2.5) |
| Buy: any day of the uptrend (control) | +0.05R (12,071, 29%) | -0.06R (18,673) | +0.24R (743, 30%, t 2.2) |
| Sell: rally over the 9 EMA, lost again | -0.20R (4,405, 23%, t -6.5) | -0.18R (8,812) | -0.03R (245) |
| Sell: any day of the downtrend (control) | -0.19R (10,142) | -0.26R (17,396) | -0.03R (504) |
| Stretched 6 ATR above the 45-day EMA, sold, next 10 days | +0.11 ATR (206) | -0.49 ATR (170) | too few |
| Stretched 8 ATR above | 3 cases | -1.83 ATR (17, t -3.9) | none |

- Done by rule on daily bars, the pullback wins 26% of the time, about his rate, at
  3 to 1, not 8 to 1: +0.07R on stocks, and that list is today's large names, which
  flatters it. His payoff comes from the stock picking and the intraday entry with a
  stop under 2%, which daily bars cannot reproduce.
- The pullback is not better than the breakout, and barely better than buying any day of
  the uptrend. What pays is being long a rising market with a trailing exit.
- Shorts lose by rule everywhere (-0.2R); a downtrend's rallies are sharp.
- Selling a stretched market by rule loses on FX Orbit's markets; the parabolic short
  as he trades it needs the intraday failure, and a ten-range stretch almost never
  occurs (3 cases in 125,500 stock days).
- On gold and US100 the 9 EMA pullback made +0.50R against +0.24R for any day of the
  uptrend: the pullback adds about a quarter of an R on 384 trades.

In the forward test as `ema9-pullback-1d` (gold and US100; on the app's saved daily bars
gold +0.46R on 408 trades, t 2.8, US100 +0.06R on 221).

## What the desk takes from the four

1. Gold, long, with a trailing exit is the one thing that keeps turning up: the
   trendline break (+2.4R, 51 trades), the 9 EMA pullback (+0.46R, 408 trades), the
   daily breakout (topic 2). Three views of one effect, gold's trend, not three
   edges. Both new forms are in the forward test; neither is armed.
2. A trendline's touch count, a "safety line" distance, a Fibonacci zone, a second
   reason and a swept candle are descriptions. None sorts winners from losers.
3. A win rate quoted without the trade count is not evidence: 75% of 8 trades, 70 to
   80% with no record. The honest figures for these entries are 21 to 51%.
4. From Luk, kept as desk rules because they are about risk, not entries: risk 0.3 to
   0.5% a trade; raise size more slowly than the account grows; do not add exposure in
   a drawdown; expect each trade to stop out; a low win rate is fine when the losses
   are a fraction of the wins.
5. Shorts by rule lose on everything measured here. A short needs its own evidence.
