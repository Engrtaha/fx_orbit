---
name: fxorbit-trading-concepts
description: The trading concepts handbook behind FX Orbit's desk - candle anatomy, trend, indicators, support and resistance, candle patterns, engulfing, price action, ICT, SMC, MMC, order blocks, fair value gaps, liquidity, inducement, displacement, manipulation, supply and demand, sessions, order types, TP and SL ratio, risk management, tools, strategies and trading styles. Each with its exact definition, how it is traded, what outside evidence says and what FX Orbit's own bars say. Use when asked what a trading term means, how a concept is traded, whether a concept or setup works, to explain a chart in ICT or SMC language, or before building a plan or a rule on any of these ideas.
---

# FX Orbit trading concepts

The desk's knowledge base: 24 topics, in the order the owner listed them (2026-12-26).
Every entry has the same parts:

- **Is**: the definition, mechanical enough to code. Notation: O, H, L, C of a bar;
  body = |C - O|; range = H - L; ATR = Wilder's 14-bar average true range.
- **Traded**: how the idea is used for an entry, a stop and a target.
- **Evidence**: independent tests outside FX Orbit. "None found" means none was found.
- **Here**: what FX Orbit's own bars say (47 markets, after spread, slippage and
  financing unless a line says otherwise; the studies are in `src/data/rules.js`).
- **Desk**: what follows for a plan.

Full sourced research with links: `references/classic.md` (topics 1-5, 19, 24),
`references/smc.md` (6-16), `references/mmc.md` (11), `references/risk.md` (17, 18, 20-23).
The owner's own lecture notes (ICT lectures 1-11, the weekly profile, SNR levels):
`references/owner-course.md`. A four-hour price action course the owner had watched
(structure, zones, efficiency, liquidity, momentum, top-down), module by module with what
each rule measured here: `references/price-action-course.md`. Three more videos (an
opening-momentum stock strategy, a candlestick course, a six-hour course on price action,
structure and order flow) with their measurements: `references/video-lessons.md`. Four more
(4-hour trendline breaks, the 3-candle CRT, a Fibonacci course, a stock champion's pullbacks
and shorts): `references/video-lessons-2.md`. A 94-video course playlist (Mind Math
Money: candles, chart patterns, structure, SMC, ICT, liquidity, zones, order flow, RSI,
MACD, Bollinger, VWAP, volume, Elliott wave, Fibonacci, swing and futures trading, risk,
psychology, Claude with TradingView), by subject, with what its rules measured:
`references/playlist.md` and the notes in `references/playlist/`. One day-trading channel
in full (Craig Percoco, all 173 videos: its two rule sets, the trades it shows and
what they measured): `references/percoco.md`. One gold course channel (The Forex Guide,
all 130 videos: a "modified VSA" built on one high-volume bar, an RSI series, the
Smart Money vocabulary, and what its rules measured): `references/forexguide.md` and
the notes in `references/forexguide/`. Five Urdu and Hindi beginner courses (92 videos:
brokers, pips, lot size, the textbook indicators with odd settings, and what those
measured): `references/forexcourses.md` and the notes in `references/forexcourses/`.
Read the reference
before quoting a figure from outside.

**The one rule over all of it.** A concept describes a chart; it does not earn a trade.
A trade needs a rule that was measured after costs (an armed book's setup, a factory
candidate, a court pass). Most of what is taught under these names has no measured edge
on these markets; a few plain things do, and they are listed at the end.

## 1. Candle anatomy

- **Is**: one candle is all trades of one interval: open (first), high, low, close (last).
  The body spans open to close; the wicks run from the body to the high and low. Colour
  is close against the open of the same bar. Size is relative: judge body and range
  against ATR, not in points. A long body means one side held the interval; a long wick
  means price went there and was rejected by the close. Gap: this bar's low above the
  last bar's high (or the mirror). Heikin Ashi candles are averages, not traded prices.
- **Closed against forming**: high, low and close move until the interval ends. A
  pattern, a breakout or an indicator value exists only on a closed bar.
- **Timeframes**: a higher-timeframe candle is the sum of lower ones; a lower-timeframe
  pattern is often one wick above. In 24-hour markets the daily bar depends on the
  cut-off (FX Orbit's gold and index daily bars start at 18:00 New York).
- **Evidence**: single candles act close to randomly (Bulkowski, 4.7 million daily US
  stock candles). No test of forming-bar against closed-bar signals was found.
- **Here**: every book, `chart_read` and the pattern marks drop the forming bar. A
  breakout that existed only inside a forming bar is the trap of topic 16.
- **Desk**: read closed bars only; size everything in ATR.

## 2. Trend

- **Is**: Dow: an uptrend is higher swing highs and higher swing lows, a downtrend the
  mirror. A swing high is a bar whose high is above the n bars each side (n 2 to 5); it
  is known only n bars later. Other definitions: close above a rising moving average
  (50 or 200); a trendline through two higher lows, valid on the third touch; ADX above
  25 means trending, under 20 a range (ADX has no direction). A pullback ends above the
  last higher low; a reversal is a lower high then a close under the last higher low.
- **Traded**: with the trend on a pullback to a moving average, trendline or old swing;
  stop beyond the last swing; target the old extreme. Ranges are faded at their edges.
- **Evidence**: trend persistence over 1 to 12 months is the best documented effect in
  futures (Moskowitz, Ooi and Pedersen: 58 markets). Moving-average rules worked on the
  Dow 1897-1986 and failed after 1987 and after costs; in FX they were gone by the
  early 1990s. Hand-drawn trendlines and multi-timeframe alignment: no test found.
- **Here**: trend rules pay only on daily bars and only long: gold daily channel
  breakouts (+0.13R a trade, t 2.6, up in 15 of 20 years; +0.5R to +0.7R held through
  the weekend with a trailing stop) and coins daily. Shorting gold or indices with a
  trend rule loses (t -2 to -4). FX: nothing on any timeframe. On 1H every trend rule
  loses to costs. Taking 4H and 1H entries only on the side of the 200-day average
  adds nothing; but a pattern traded against the 200-bar EMA of its own timeframe
  loses about twice as much as one traded with it.
- **Here, top-down** (a 4-hour structure break, a pullback, then a 1-hour close back
  through the pullback's last swing, stop behind the pullback, 2R; taught in two videos
  the owner sent): gold -0.02R (585 trades in 11 years), US100 -0.02R (646 trades).
  Every 1-hour shift with no 4-hour filter: -0.02R and -0.09R. So alignment adds nothing
  on gold and 0.07R on US100, and makes nothing. A pullback into the discount half of
  the leg did worse than a shallow one (-0.06R against +0.01R, -0.12R against +0.04R).
  A 30-minute trigger or the old high as the target: the same. In the forward test as
  `topdown-4h-1h`.
- **Here, trendlines** (a video's method: on 4-hour bars a line through two swings with
  over a week of data; trade its break at once, stop trailed along the opposing line;
  three touches graded above two): 20 markets, 1,572 three-touch breaks -0.09R (24%
  wins), two-touch -0.02R, the third-touch bounce +0.08R (5,023, t 1.8); twelve bars
  after a break, nothing. Touch count and distance to the opposing line sort nothing.
  Gold buys alone +2.39R (51 trades, t 2.1; +0.70R of it gold's own rise): one cell of
  forty, the gold trend again. Forward test: `trendline-4h`.
- **Here, a moving-average pullback** (a stock champion's entry: 9 over 21 over 50 EMA,
  a day that dips under the 9 EMA and closes back over it, stop its low, out on a close
  under the 9 EMA): 100 US stocks +0.07R (5,815 trades, 26% wins, 3 to 1), no better
  than a 20-day breakout (+0.10R) or any day of the uptrend (+0.05R); 46 markets
  -0.04R; gold and US100 +0.50R (384, t 2.9) against +0.24R for any day of the
  uptrend. The mirrored shorts lose 0.2R everywhere. Forward test: `ema9-pullback-1d`.
- **Desk**: state the trend of the plan's own timeframe and the one above. Never send a
  plan against the 200-bar EMA on the strength of a pattern.

## 3. Indicators

All are arithmetic on past prices, so all lag; none adds information the bars lack.

| Indicator | Construction (default) | Standard reading |
|---|---|---|
| SMA / EMA | mean of n closes / EMA with alpha 2/(n+1); 9, 20, 50, 200 | trend side, crosses, moving support |
| RSI | 100 - 100/(1 + average gain / average loss), Wilder 14 | above 70 overbought, under 30 oversold, divergence |
| MACD | EMA12 - EMA26, signal EMA9 of it, histogram the difference | signal cross, zero cross, divergence |
| Stochastic | %K = 100 (C - low14)/(high14 - low14), %D = SMA3 | above 80, under 20, crosses |
| Bollinger Bands | SMA20 plus and minus 2 standard deviations | volatility envelope, squeeze, band walk |
| ATR | Wilder average of true range, 14 | volatility unit for stops and size, no direction |
| ADX | smoothed directional movement, 14 | above 25 trend, under 20 range, no direction |
| VWAP | sum(price x volume) / sum(volume) from the session start | session fair value |
| OBV | running sum of volume signed by the close's change | volume confirming a move |
| Ichimoku | midpoints of 9, 26, 52-bar ranges, cloud drawn 26 ahead | above the cloud bullish |
| Fibonacci | 23.6, 38.2, 50, 61.8, 78.6% of a leg | where a pullback may end |
| Pivot points | P = (H+L+C)/3 of the prior session, R1 = 2P - L, S1 = 2P - H | intraday levels |

- **Misuse**: selling because RSI is above 70 in a trend; counting three indicators built
  from the same closes as three confirmations; tuning lengths on the test sample.
- **Evidence**: moving averages as in topic 2. RSI and MACD beat holding on one UK index
  over 60 years and not elsewhere. Bollinger Bands lose after costs. Ichimoku: nothing
  on currencies. No clustering of retracements at Fibonacci ratios (Dow 1914-2002).
  Stochastic, ADX, VWAP, OBV: no test found.
- **Here**: 19 popular rules (Ichimoku, squeeze, RSI(2), RSI divergence, MACD, Bollinger,
  Parabolic SAR, Stochastic, DMI and others) on 16 markets and four timeframes beside
  random entries:
  pooled, none reached t 2; the best were Donchian 55, Keltner and MACD on daily bars
  (t 1.2 to 1.6). Stochastic + RSI + MACD as a video teaches it: 56% wins claimed, 36%
  measured. Bollinger re-entry -0.09R to -0.11R. RSI divergence loses (t -3.9). VWAP is
  not on FX Orbit's chart, and nothing from order flow (order book, footprint, delta,
  volume profile) can be used or tested here: the feed's volume is a bar total (the
  broker's tick count on currencies and indices, exchange volume on coins), with no bid
  and ask split and no book.
- **Here, indicators as filters** (a course playlist, the thirty-first study): a flag
  with RSI on its side of 50 is the same trade as any flag (-0.03R daily, -0.22R on 1H);
  a flag after an extreme of Raschke's 3/10 oscillator is no better than one without;
  RSI above 70 or under 30 at a twice-tested level, faded on a close back inside,
  -0.23R to -0.40R; a candle wholly outside a (10, 1.5) Bollinger band followed by a
  reversal candle -0.05R to -0.20R. Volume is the exception: see topic 4.
- **Here, the rest of the indicator shelf** (the same playlist, the thirty-second study;
  daily, 4-hour, 1-hour, both ways, 2R unless said): CCI(20) in on a cross above +100
  and out when it falls back -0.02R, -0.06R, -0.13R; CCI back above -100 on a green
  candle -0.06R to -0.18R; divergence at a 5/5 pivot on CCI, Stochastic RSI, OBV or the
  MACD histogram -0.04R to -0.16R, each like RSI divergence; a Heikin Ashi turn after
  three red bars with no upper wick -0.09R, -0.09R, -0.21R (the same with an exit at the
  first red bar); a pullback to a rising VWAP with a green close back above -0.09R,
  -0.15R, -0.29R; a dip through the value-area low of a bar-built volume profile and a
  close back above -0.08R, -0.20R, -0.32R. None is a reason to enter. Numbers:
  `references/playlist.md`.
- **Here, Fibonacci** (pullbacks after a leg that broke structure, about 15,000 on daily
  bars and 38,000 on 1H): 20% to 24% ended in the "golden zone" (38% to 62% back),
  11% to 15% shallower, about 30% deeper, and 34% to 37% went past the leg's start.
  The "measured move" (next leg equals the last): within a fifth in about 30% of
  cases, median 0.9.
- **Here, the Fibonacci strategy** (a course: a hammer or bullish engulfing in the
  shallow 38-50%, golden 50-62% or deep 62-79% zone, stop under it, target the old
  high): any zone -0.23R daily (557 trades, t -3.0), +0.02R on 4H, -0.17R on 1H (1,328,
  t -2.4); no zone better than another; a broken high inside the zone ("confluence")
  adds nothing; a wider stop lifts the win rate from 21% to 50% and leaves zero. After
  a pullback that held, the 1.0 extension was reached 15% to 29% of the time and 1.618
  4% to 11%. Forward test: `fib-zone-1h`. Notes: `references/video-lessons-2.md`.
- **Here, odd settings from five beginner courses** (92 videos, 48 markets, 1-hour to
  daily bars): a pullback to the SMA 44 -0.23R to -0.11R, and the SMA 50 does the same;
  Supertrend 12/4.5 flips -0.04R to +0.01R; SMA 14/60 and 100/200 crosses, Bollinger 60,
  Stochastic 5,3,3, a late Parabolic SAR entry: all at or below zero, a third winners
  at 1:2. A setting is not an edge. Gold's 4-hour buys "pass" for the SMA 44 as they did
  for an RSI line: that is gold's trend. Numbers: `references/forexcourses.md`.
- **Desk**: ATR for stops and size; EMA 9/20/200 and MACD as context in `chart_read`.
  An indicator reading is never the reason for a plan.

## 4. Support and resistance

- **Is**: a price area where buying (support) or selling (resistance) has turned price.
  Sources: confirmed swing highs and lows, the prior day's and week's high and low,
  session opens, round numbers (00 and 50), moving averages. Treat as a zone 0.25 to
  0.5 ATR wide, not a line. Flip: resistance closed above becomes support. Breakout: a
  close beyond the zone. Fakeout: a trade beyond and a close back inside. Retest: a
  return to the broken level from the other side.
- **Traded**: bounce (rejection candle at the zone, stop beyond it, target the opposite
  zone); breakout (close beyond, stop back inside); retest; fade of a failed break.
- **Evidence**: the strongest in this handbook, and modest: levels published by FX firms
  turned price 60.8% of the time against 56.2% for arbitrary levels (Osler 2000,
  1-minute FX). Levels several firms agreed on were no better. Take-profit orders
  cluster at round numbers and stops just beyond them (Osler 2003), so price tends to
  reverse at a round number and accelerate once through it. Touch count, zone width and
  the flip: no test found.
- **Here**: round-number taps: nothing (37,000 cases). Double top and bottom: nothing,
  and on 1H the level broke more often than it held. Break and retest on 5-minute bars:
  -0.08R to -0.14R (t -4 to -7). Daily channel breakouts on gold are the one level rule
  that pays (topic 2).
- **Here, strong and weak levels** (the low a break of structure came from "holds",
  the high above it "gets taken"): from the pullback's first swing low the high was
  reached first in 65% to 67% of 8,500 to 21,000 cases on daily, 4H and 1H bars; a
  coin-flip walk from the same prices gives 66% to 67%. The labels say only that price
  is nearer the high. A momentum candle (body twice the five before it) through a
  20-bar level: 0.00 to +0.03 ATR over 5 bars, nothing.
- **Here, a break on volume** (the thirty-first study; a close through a 20/20 pivot,
  a high or low with 20 bars each side, stop 2 ATR, target 2R): daily -0.05R (2,523
  trades); on twice the 20-day average volume +0.30R (188 trades over 46 markets, 46%
  wins, t 2.7), on less -0.08R (t -2.8). Neighbouring settings agree (10/10 pivots
  +0.24R, 30/30 +0.29R; 1.5 times the volume +0.08R, 3 times +0.38R) and it is spread
  over crosses, indices and coins; buys carry it (+0.51R against +0.16R). On 4-hour and
  hourly bars volume sorts nothing. Rare (12 trades a year over all markets; gold 5,
  US100 none), so found, not proven: forward test `pivot-volume-1d`; `chart_read` marks
  it as `pivotBreak`.
- **Here, volume read bar by bar (VSA)** (the thirty-third study, The Forex Guide; 20
  markets with volume, 15-minute, 1-hour and 4-hour bars, both ways): the "climactic
  action bar" (the highest-volume wide bar of a pullback, its low swept, then a close
  above its high on less volume, 2R) -0.15R, -0.09R, -0.01R, on gold -0.06R, +0.03R,
  +0.04R; 33% to 36% winners against a claimed 80% to 99%, zero before costs. The same
  play with volume never read does the same. Effort against result, no supply, the two
  bar reversal and the fake breakout lose -0.1R to -0.4R. An RSI trend line break is
  -0.13R to -0.25R pooled; on gold's 4-hour chart, long only, +0.48R (128 trades, t 3.7,
  with gold itself up 2.9 times): found, not proven. Numbers: `references/forexguide.md`.
- **Here, what is said to confirm a breakout** (the thirty-second study; a close above
  the 20-bar high, stop under the 10-bar low, 2R: -0.07R daily, -0.04R on 4H, -0.09R on
  1H): a "momentum candle" (body twice each of the last five) changes nothing; a bar of
  2 ATR changes nothing; that body with twice the volume is the one daily line above
  zero (+0.11R, 210 trades, t 1.1), the volume again and not the body; breakouts after
  16:00 UTC did no worse than those before. A Wyckoff spring (a poke under the 40-bar
  low and a green close back above) loses -0.10R to -0.21R, on twice the volume -0.10R
  to -0.15R. The opposite teaching, that a true breakout comes on LOW volume and a
  loud one is a trap (The Forex Guide): a close above a swing high on less volume than
  the bars that made it -0.19R on 15-minute bars and -0.10R on 1-hour, on more volume
  -0.13R and -0.09R. Volume on the break bar sorts nothing either way. Gaps: rare on 24-hour markets (184 daily cases); a 1-hour gap through the
  60-bar high or low on gold and the US100 made +0.78R at a 5R target (88 trades, 31%
  wins, t 2.6), carried by US100 buys since 2021 and absent on the US500 and US30:
  found, not proven, forward test `gap-high-1h`.
- **Here, fading a level** (the same study): a poke through a swing point with a close
  back inside ("failure test", "liquidity grab"), stop past the wick, 2R: -0.20R daily,
  -0.25R on 4H, -0.37R on 1H (70,000 trades); at a level tested twice or more it is
  worse; RSI divergence makes it lose a third less and still lose.
- **Desk**: `chart_read` draws the levels; use them for stops and targets, not as the
  reason to enter. More than a handful of levels on a chart means every price is "at
  a level".

## 5. Candle patterns

- **Is**: named shapes of one to three closed candles, each needing a move before it.
  Shape rules (convention: doji body under 10% of range; long body over 60%):

| Pattern | Shape | Read as |
|---|---|---|
| Doji (dragonfly, gravestone) | open about equal to close; long lower or upper wick | indecision after a move |
| Hammer / hanging man | lower wick at least twice the body, body in the top third; after a fall / after a rise | turn up / turn down |
| Inverted hammer / shooting star | upper wick at least twice the body, body in the bottom third; after a fall / after a rise | turn up / turn down |
| Marubozu | no wicks | momentum |
| Spinning top | small body, wicks both sides | indecision |
| Engulfing | topic 24 | reversal |
| Harami | small body inside the long body before it | weak reversal |
| Piercing / dark cloud | opens beyond the prior bar, closes past the middle of its body | reversal |
| Tweezer top / bottom | two bars with the same high / low | reversal |
| Morning / evening star | long bar, small bar beyond it, long bar back past the middle of the first | reversal |
| Three white soldiers / black crows | three long bars one way, each opening inside the last body | continuation in practice |
| Inside bar / outside bar | range inside / covering the bar before | contraction / expansion |
| Pin bar | one wick two thirds of the range, sticking out beyond its neighbours | rejection |

- **Traded**: at a level or the end of a move; entry at the pattern's close or the break
  of its extreme; stop beyond its other end. A pattern gives no target.
- **Evidence**: Bulkowski's rates count only a close beyond the pattern, not a profit:
  hammer about 60%, doji and harami about 50%, hanging man continues more often than
  it reverses. Dow stocks 1992-2002: candle rules have no value (Marshall, Young and
  Rose); 5-minute Dow stocks: nothing after costs.
- **Here** (move over the next 5 bars in ATR, drift out): daily hammer after a fall
  +0.17 (950 cases, t 3.2, 58% up), the only one that does what it is said to. Three
  white soldiers leans up wherever it prints (1H +0.29, t 2.6). Hourly hammer and
  bullish engulfing after a fall: more falling (-0.08 and -0.06, t -2.9 and -2.8).
  Doji, topping tail, tweezer, harami, marubozu, piercing: nothing. Waiting for a
  hammer to be "confirmed" gives the move away.
- **Here, the checklist** (a course: never the candle alone; a proven level, a
  confirming candle): on daily bars a reversal candle at a level +0.02 ATR against
  +0.05 elsewhere; confirmed +0.03 against +0.06 unconfirmed; on 1H the full checklist
  was the worst row (-0.10, t -2.6). Three shrinking candles before a turn: nothing.
- **Here, as trades** (close entry, stop beyond the candle, 2R, after costs, all
  markets): daily hammer +0.13R (875 trades, 39% wins, t 2.7), with a trend filter
  +0.04R; 4H hammer -0.19R, 1H -0.32R; bullish engulfing +0.02R daily, -0.09R on 4H,
  -0.25R on 1H; bearish engulfing -0.11R to -0.20R. In the forward test as
  `candle-2r-1h` and `hammer-1d`. Notes: `references/video-lessons.md`.
- **Desk**: the full table with numbers is step 2c of `fxorbit-chart-desk`. A daily
  hammer at a daily support is worth a line in a plan; an hourly pattern is not.

## 6. ICT (Inner Circle Trader)

- **Is**: a discretionary method taught in video lectures (no written canon). Premise:
  price is delivered between pools of resting orders (liquidity, topic 9) and price
  inefficiencies (gaps, topic 8). Core vocabulary:
  - **BOS**: a close beyond the last swing with the trend. **MSS / CHoCH**: a close beyond
    the last swing against it, after a raid and with displacement (topic 15).
  - **Dealing range, premium and discount**: range between a swing low and high; the
    midpoint is equilibrium; above it is premium (sell), below it discount (buy).
  - **OTE**: an entry 62% to 79% back into the impulse leg, 70.5% preferred.
  - **Kill zones** (New York time): Asia 20:00-00:00, London 02:00-05:00, New York
    morning 07:00-10:00 (indices 08:30-11:00), afternoon 13:30-16:00. **Silver bullet**:
    a gap entry inside 03:00-04:00, 10:00-11:00 or 14:00-15:00.
  - **Power of three (AMD)**: accumulation near the open, manipulation (a false move,
    the **Judas swing**), distribution (the real move). Asia, London open, London and
    New York in the usual mapping.
  - **PD arrays**: the list of reference points in a range: old high or low, order block
    (7), fair value gap (8), breaker (a failed order block after a raid), equilibrium.
  - **SMT divergence**: one of two related markets makes a new extreme and the other
    does not (US100 against US500, gold against silver).
  - **2022 model**: mark the pools; a raid of one in a kill zone; a 1 to 5-minute
    displacement through the last opposing swing leaving a gap; limit entry in the gap;
    stop beyond the raid; target the opposite pool.
- **Evidence**: no audited record for any ICT model. A 2026 preprint coded six ICT and
  SMC rules on four FX pairs with walk-forward tests: "no evidence that ICT/SMC concepts
  work as literally taught". An open test on 50 years of FX: optimal trade entry and
  SMT inside what luck gives; only break-of-structure follow-through above luck, which
  is ordinary trend persistence. Kill zones, silver bullet: no independent test found.
- **Here**: the sweep, shift and gap-retest model is setup `smc`; with it in the kill
  zones, the Judas swing and the optimal trade entry were run on 16 markets and four
  timeframes: none reached t 2 pooled. A 9:30 model taught on YouTube (structure break
  leaving a 1-minute gap, limit at its middle, 1:4): 36% wins claimed, 14 to 18%
  measured, US100 -0.13R over 975 trades, gold -0.36R. One book, USD/JPY 4H, passes the
  page gate and trades on paper; one cell of hundreds.
- **Desk**: use the vocabulary to describe a chart when asked. Do not send a plan because
  a chart "fits the model".

- **Here, the channel that model comes from, in full** (`references/percoco.md`; 98
  more videos on 2026-12-27): its 2025 sessions move the limit to the gap's near edge
  and trade 19:00 to 23:00 New York. Near edge at 09:30: -0.13R on the US100, -0.30R on
  gold, -0.59R on Bitcoin; in the evening -0.36R, -0.47R and -0.71R (2,200 to 2,700
  trades each, 12% to 15% wins); half off at 1:2 or a 15-minute gap gate change
  nothing. Before costs all are zero: a stop one 1-minute candle wide costs 0.1R in
  spread on the US100 and 0.6R to 0.7R on coins. The videos show about 250 trades at
  44% wins; his own long-run figure is 36% to 37%. Forward test `percoco-evening`.
  One claim held: Bitcoin's cycle high about 530 days after a halving (day 526, 548
  and, projected a year ahead, 534: 2025-10-06). Three cases; a date, not a rule.

### The owner's course (11 lectures, weekly profile, SNR levels)

The owner's own notes, in English, are `references/owner-course.md`: read them before
answering in the course's terms. In short: IPDA (price is delivered by an algorithm that
builds liquidity and hunts it, makes an imbalance and rebalances it); time first, then
price; fib of a leg with buys below 0.5 and sells above, sniper entries at 0.705 and
0.79; order block = the last two or three opposite candles at a leg's origin; the FVG
ranks above the order block and the inverted FVG (IFVG) above both, as the first sign of
a reversal; breaker, BPR, vacuum block, unicorn (breaker and FVG overlapping),
propulsion block; price runs from external liquidity to internal and back; direction
from the 1W to 1H arrays, entry on 15m to 1m; a trade lasts two hours at most.
Its clock (New York): Asia ranges, London manipulates, New York moves; London silver
bullet 03:00 to 04:00; no new trade 05:00 to 07:00; the 00:00 true day open and the
07:00, 08:30 and 09:30 opens act as premium and discount (above them sell, below them
buy); equity open model in at 09:30, out at 10:00; New York silver bullet 10:00 to
11:00; macros M1 to M4 around 09:00, 10:00, 11:00 and 12:00; out by 12:00. SNR: A level
(green then red candle, resistance), V level (red then green, support), G level (the
price between two candles of one colour), fresh until price returns; a rejection on the
higher timeframe, then a body breakout on the lower.

- **Here** (the twenty-fifth study; gold since 2016 and US100 since 2014 on 15-minute
  bars, in 15-minute ATR after costs; the mechanical skeleton of each rule, not the
  discretion the course adds to it):

| Rule in the notes | Gold | US100 |
|---|---|---|
| True day open: at 09:30 sell above, buy below, out 12:00 | -0.32 (2,832 trades, t -5.9); the opposite -0.10 | -0.14 (t -1.2) |
| Above or below the 00:00, 07:00 and 08:30 opens at 09:30 | -0.26 (t -3.7) | -0.01 |
| Equity open window 09:30 to 10:00, that side | -0.25 (t -8.9) | -0.06 |
| Silver bullet window 10:00 to 11:00, that side | -0.25 (t -7.4) | -0.09 |
| London takes one side of Asia: the other side reached first, against an equal distance further | 985 days against 1,115 | 1,133 against 1,091 |
| Traded: toward the other side of Asia, out 12:00 | -0.62 (t -4.0) | -0.19 |
| Weekly profile: Tuesday / Wednesday New York go Monday's way | 48% / 51% of 510 weeks | 48% / 48% of 600 |
| Thursday against Monday after 10:45; Friday New York Monday's way | 51%; 46% | 47%; 54% |
| CRT: yesterday's extreme taken and closed back, target its other end | -0.17R (987, t -2.0) | -0.02R (1,134) |
| 3-candle CRT on 15-minute candles, 09:30 to 12:00 (a video: 70 to 80% wins claimed): candle 2 sweeps candle 1 and closes back inside, enter on the break of candle 2, target candle 1's far end | -0.39R (571, 38% wins) | -0.20R (827, 39%) |
| The same with the stop under candle 2 and a 1.5R target; 1-hour candles | -0.19R (932); -0.02R (197) | -0.03R (904); +0.12R (219, 54% wins, t 2.0) |
| First presented FVG after 09:30, traded on its inversion (1-minute bars, two years) | +0.01R (379) | +0.09R (308, t 1.1) |

  The first presented FVG over eight markets: -0.22R (3,210 trades, t -7.4); US100 and
  US30 are the two above zero, inside chance. SNR on 47 markets: a first return to a
  fresh A, V or G level that holds is followed by nothing (-0.01 to +0.02 ATR); a body
  close through an A or V level is followed by a little more the same way (daily +0.05
  ATR, 14,566 cases, t 3.9; 4H +0.03): the notes' "body breakout, not a wick" is right
  in direction and too small to pay costs. Not coded, because the notes give a picture
  and not a rule: unicorn, BPR, propulsion block, the standard deviation targets, the
  macros.
- **Desk**: `chart_read` returns the course's levels: `session` (true day open, the
  opens, Asia's and London's range, previous day, the window for the hour, which side of
  Asia London took) and per timeframe `course` (dealing range with premium, discount
  and the OTE prices, FVGs open or inverted, order blocks, fresh A, V and G levels).
  When the owner asks for a read or a plan in the course's terms, give it in them, top
  down: the higher-timeframe arrays, the side of the opens, the window, the nearest
  array for the stop and the opposing liquidity for the target; keep the course's time
  discipline (no new trade 05:00 to 07:00 or after 12:00, two hours at most). And say
  with it what the table says: none of these rules alone has made money here.

## 7. Order block

- **Is**: bullish: the last down-close candle before an impulsive rise that closes above
  a prior swing high. Bearish: the last up-close candle before an impulsive fall
  through a swing low. Zone: that candle's high to low (variants: its body). Mean
  threshold: the zone's middle. Valid only with displacement behind it. Mitigated:
  price has come back into it. Invalid: a close through its far edge.
- **Traded**: limit at the near edge or the middle on the first return; stop beyond the
  far edge; target the next pool or opposing zone.
- **Evidence**: one placebo-controlled test (FX, Bitcoin, S&P futures, 23 estimates):
  order blocks did 0.9 points worse than matched random zones; no setting passed.
  Whether a block marks institutional orders cannot be seen in price data.
- **Here** (first return into the block that holds, next 5 and 10 bars in ATR): daily
  -0.03 and -0.05; 4H -0.06 and -0.11 (2,750 cases, t -2.6); 1H -0.04. In the discount
  half no better (daily -0.21 over 10 bars, t -2.5). Nothing, slightly the wrong way.
- **Desk**: an order block is a place a stop can sit behind, nothing more.

## 8. FVG (fair value gap, imbalance)

- **Is**: three candles; bullish when the third's low is above the first's high; the
  zone is between those two prices. Bearish mirrored. Consequent encroachment: the
  zone's middle. Inversion gap: one that price closes through; it then counts for the
  other side. Not the same as an opening gap between sessions.
- **Traded**: limit at the near edge or the middle after displacement, in its direction;
  stop beyond the far edge or the first candle; target the opposite pool.
- **Evidence**: "gaps usually fill" is a base rate: on 5-minute gold 85% of gaps filled
  by the day's close against 84.7% for a same-width zone with no gap; on a simulated
  random walk 83.4% against 83.5%. No peer-reviewed study.
- **Here**: a gap forming is followed by a little more of the same (+0.02 ATR over 5
  bars, t 1.6 to 2.5). The first return that holds: +0.01 to +0.02 (nothing); in the
  discount half on 1H +0.06 (11,960 cases, t 3.5), gone by 10 bars. As trades the gap
  retest made -0.03R to -0.11R on 5-minute bars, and the opening range with a 1-minute
  gap on US100 0.00R to -0.09R (42% wins against the 60% a post reports).
- **Desk**: a gap is a level for a stop or a target. Never an entry by itself.

## 9. Liquidity

- **Is**: here it means resting stop and breakout orders, not market depth. Buy-side
  liquidity: buy stops above highs. Sell-side: sell stops below lows. Pools: the prior
  day's, week's and session's highs and lows, swing points, equal highs or lows (two
  swings within a fraction of ATR), round numbers. Sweep (grab, raid, stop hunt): a
  bar trades beyond the level and closes back inside. A close beyond with follow-
  through is a breakout. External liquidity is beyond the range; internal is the gaps
  and blocks inside it.
- **Traded**: the pool is the target; the entry comes after a sweep and a structure
  shift, on the retrace into the gap or block of the reversal leg; stop beyond the wick.
- **Evidence**: stops do cluster just beyond round numbers and trends accelerate when
  they are hit (Osler 2003, 2005), which supports continuation through a level, not
  reversal. The 2026 preprint agrees: a swept level predicted continuation in 65 of 66
  selections. Retail CFD stops sit on the broker's own book and are small against
  about $9.6 trillion a day of FX turnover.
- **Here**: sweep of the 20-bar low or high with a close back inside: -0.01, 0.00 and
  -0.02 ATR over the next 5 bars on daily, 4H and 1H (over 100,000 cases). Sweep of
  equal lows: +0.05 on 4H and 1H (t 1.4 and 1.8), nothing. The 10:00 New York sweep on
  5-minute bars: no better than +0.02R.
- **Desk**: put a stop beyond the obvious pool, not on it. A sweep is not a signal.

## 10. Market sessions

- **Is**: conventions, not exchange hours. In UTC (northern winter; one hour earlier in
  summer for London and New York): Sydney 20:00-05:00, Tokyo 00:00-09:00, London
  08:00-17:00, New York 13:00-22:00. London and New York overlap 13:00-17:00 UTC
  (08:00-12:00 New York), the busiest hours. FX week: Sunday 17:00 to Friday 17:00 New
  York. US cash session 09:30-16:00 New York; main US data at 08:30. For a few weeks in
  March and autumn the US and UK clocks differ by 4 hours, not 5.
- **Levels**: the Asian range, London open, 00:00 and 09:30 New York opens, the prior
  session's and day's high and low.
- **Traded**: Asian range as the box; breakout or fade at the London and New York opens;
  opening-range rules at 09:30.
- **Evidence**: sessions explain volatility and volume very well, direction hardly at
  all. The published 5-minute opening-range result on the Nasdaq (+0.13R gross) fell to
  +0.002R after spread and slippage in a replication on index CFDs.
- **Here**: no hour of the day stands out beyond chance. London-range breakout on gold:
  t 1.1 over 11 years; on Nasdaq 5-minute bars 33% wins against the 44% claimed. Long
  gold from 17:00 to 03:00 New York passed on 2022-26 and made nothing on 2012-21. The
  night against the cash session (buy the 16:00 close, sell the 9:30 open): +0.024R,
  t 1.2, on the forward test as `overnight`. The opening range as a book is on trial.
- **Desk**: use sessions for when a move can happen and how big (and when spreads
  widen: the 17:00 New York rollover), not for which way. `killZoneUtc` in `rules.js`
  converts the windows for the day.

## 11. MMC (Mirror Market Concepts)

The owner means Mirror Market Concepts: a Hindi course by "Candle King" (YouTube, taught
mostly on Bitcoin and gold, 5-minute entries, analysis on 15-minute to 4-hour bars).
Not the Market Maker Cycle (Asia accumulation, London stop hunt, M and W: that is the
power of three in topic 6), and not the left-and-right chart mirroring some TradingView
posts describe.

- **Is**: "mirror" means repetition of structure (ROS): a leg is expected to repeat the
  size of an earlier leg of the same direction (bullish with bullish, bearish with
  bearish).
  - **QFL (Quantity Following Line)**: the ruler. The height of a leg measured body to
    body, one or two small opposite candles ignored. Unrelated to the crypto "QFL"
    base-break method of the same letters.
  - **Quantity box = reversal area**: copy the QFL to the start of the new leg; where
    the copy ends is where price is expected to turn. The same box read the other way
    is a retesting area. If price runs through, double the measure ("double demand").
    Half the measure is the **central area**.
  - **Central zone**: also the middle ground between the major support and resistance; a
    W or M that forms there without touching the major level is called "90% fake".
  - **Candles**: at a top an inverted hammer or shooting star, at a bottom a hammer or
    hanging man, and never alone: it must be followed by a "healthy" marubozu (body
    larger than its wicks), the two-candle module (his positive, bullish, negative and
    bearish engulfing). A "burned" candle (body gone into a wick by the close) is
    ignored. **CCC**, candle combination: two candles merged can hide a hammer.
  - **After effect / FMFR** (first move fake, then reversal): the first module at the
    zone fails (price trades through it); a second, usually larger, forms; that one is
    the trade.
  - **SRB interchange**: a crossed resistance block that prints a bullish pattern on the
    return becomes support (the flip of topic 4). Order block, FVG, liquidity sweep and
    the "institutional funding candle" are borrowed from SMC.
  - Also named: trend bending (TBC: a trend that curves, read from the slope between
    swings), the black mind curve (a curve through the opens of red candles; its break
    is the breakout), ellipse, blue ray, rat trap (patterns measured the same way).
- **Traded**: (1) a zone: the quantity box, an order block or plain support or resistance;
  (2) a long-wick candle there; (3) preferably let the first module fail; (4) enter at
  the close of the marubozu that confirms the second; (5) stop just beyond the pattern's
  wick plus the spread (one lesson says the recent swing instead); (6) target the
  opposite leg measured with QFL. Zone trades are taught at 1:1.2 to 1:3, candle-timed
  entries at "1:7 and more". Risk 2% a trade in his example.
- **Evidence**: none independent: no backtest, audit or criticism found. Which leg to
  copy, half, full or double, and the box's size are left to the trader ("it depends
  person to person"), so as taught it cannot be wrong. The 78% and 90% he quotes come
  with no data.
- **Here** (legs from a zigzag on candle bodies, a turn confirmed after 3 ATR; 47 markets
  on daily, 4H and 1H bars and eight on 5-minute bars; the twenty-fourth study):
  - Does price turn where the copy ends? No. Move against the leg over the next 5 bars,
    in ATR: daily +0.03, 4H -0.04, 1H -0.05, 5-minute 0.00 (22,000 cases). The levels
    beside it (0.75 and 1.25 of the leg) do the same, and so do half and double. About
    a third of legs reach the full copy at all.
  - The entry at the box, reward 1.5: daily -0.11R, 4H -0.05R, 1H -0.21R (t -5.6),
    5-minute -0.36R (t -14); 38% wins where 40% are needed before costs.
  - The after effect: the second module after a failed first does no better than the
    first: 5-minute -0.47R against -0.36R, 1H -0.20R against -0.21R.
  - At the taught 1:7: 11 to 13% wins against the 12.5% that breaks even before costs;
    -0.11R to -0.28R after them.
  - His own markets on 5-minute bars: gold +0.07R over 266 trades (t 0.9), inside
    chance; Bitcoin -0.31R (t -5.2).
- **Desk**: speak the course's language when the owner uses it (QFL, quantity box, after
  effect, SRB interchange). A copied leg is a level like any other: usable for a target,
  never the reason to enter. Full notes and the lessons watched: `references/mmc.md`.

## 12. Demand and supply

- **Is**: a zone is a base (one to about six small overlapping candles) that price left
  with an impulsive leg. Demand: drop-base-rally (reversal) and rally-base-rally
  (continuation). Supply: rally-base-drop and drop-base-drop. Distal line: the base's
  far extreme. Proximal line: its near edge. Fresh: never revisited. A zone is valued
  untouched and weakened by each test, the opposite of support and resistance, which
  gain weight with touches. An order block is one candle; a zone is the whole base.
- **Traded**: limit at the proximal line, stop beyond the distal line, target the nearest
  opposing zone, usually asking 2:1 or more.
- **Evidence**: no controlled study found. "Unfilled orders remain at the base" is an
  inference; price data cannot show resting orders.
- **Here**: first return into a demand or supply zone that holds: -0.03, -0.02 and
  -0.01 ATR over 5 bars on daily, 4H and 1H (about 3,700 cases): nothing. A YouTube
  supply and demand rule with the EMA 8: -0.06R to -0.16R.
- **Here, refined zones** (a 4-hour zone, the fresh 15-minute zones inside it, the top
  two only, a reversal candle closing back out, a stop order past the candle, half off
  at 1R then the stop to entry, the rest at 2R; a CoinDCX video that shows one 1:7
  trade): gold -0.18R (80 trades in 11 years, t -1.6), US100 +0.05R (77 trades, t 0.4;
  the last 30% of the bars -0.33R). Any fresh 15-minute zone in a 4-hour zone: -0.27R
  and -0.05R. The 4-hour zone unrefined: -0.16R and -0.07R. The same candle and order
  with no zone at all: -0.17R and -0.09R on about 20,000 trades each. Refining a zone
  makes the stop small and the trades rare; it does not make them win. A looser or
  stricter "sharp move" (0.8 or 1.6 ATR) changes nothing. In the forward test as
  `zones-4h-15m`.
- **Here, the course rule** (the last opposite candle before a 4-hour structure break,
  wick to wick, an imbalance left behind, first tap only, with the trend, a limit at the
  near edge, stop past the far edge, target the old extreme; a 4-hour course that shows
  trades at 1:4 to 1:7): gold -0.15R (497 trades, 24% wins), US100 -0.09R (581 trades,
  22% wins); winners average about 3R. Its validity rules do not separate anything:
  no imbalance -0.06R and -0.28R, tapped after the trend turned -0.08R and -0.16R, the
  second tap -0.08R and -0.15R (the same as the first: "one tap only" is not in the
  data). Its momentum filter leans the right way, not significantly: a slow return into
  the zone -0.25R and +0.22R, a fast one -0.33R and -0.18R. In the forward test as
  `pa-zone-4h`. Notes: `references/price-action-course.md`.
- **Desk**: a zone is where a stop or target can go. Not an entry.

## 13. SMC (smart money concepts)

- **Is**: the community's repackaging of ICT's vocabulary, with roots in Wyckoff
  (accumulation and distribution by a "composite operator", the spring and upthrust)
  and supply and demand. Structure: BOS with the trend, CHoCH the first close against
  it. Swing structure (long lookback) sets the trend; internal structure (short
  lookback) warns early. In an uptrend the low that produced the last BOS is the strong
  low (invalidation) and the current high the weak high (expected to be taken).
- **Entry model**: (1) higher-timeframe bias from swing structure; (2) mark the pools;
  (3) wait for a sweep, usually at London or New York; (4) displacement the other way
  making a CHoCH and a gap; (5) enter at the order block or gap of that leg, in
  discount for a long, often after inducement (14) is taken; (6) stop beyond the sweep,
  target the opposite pool.
- **Evidence**: as topic 6. A large SMC indicator vendor's own page: no rigorous public
  evidence that the framework carries an edge. Criticism: hard to falsify (a failed
  zone "lacked inducement", a reversal was "a raid"), easiest to label in hindsight.
- **Here**: every block of the model measured apart (topics 7, 8, 9, 12, 15): only
  displacement shows anything, and that is breakout momentum. The model as a rule is
  setup `smc`: no pooled result beyond chance.
- **Desk**: translate freely between SMC words and plain ones (order block = last
  opposite candle before a breakout; liquidity = stops beyond a level). Plans follow
  measured rules.

## 14. Inducement

- **Is**: the minor pullback swing between price and the point of interest (the block
  or gap at the origin of a leg). Traders who enter on that shallow pullback leave stops
  just beyond it; the model expects price to take that swing first. Strict marking:
  after a BOS, the first valid pullback inside the leg that made it; it is taken when
  price trades beyond it. A zone with no inducement in front of it is called weak, on
  the reasoning that no stops are there to fuel the reaction.
- **Traded**: the point of interest is live only after the inducement is swept; enter
  there, stop beyond it.
- **Evidence**: none found. It also adds an excuse after the fact.
- **Here**: not coded apart: it is a sweep of a minor swing, and sweeps show nothing
  (topic 9).
- **Desk**: vocabulary only.

## 15. Displacement

- **Is**: a fast one-way leg: one or more large-bodied candles with small wicks that
  close beyond a prior swing and usually leave a gap. No canonical threshold; code uses
  a body of 1.5 times the average, or a leg of 2 ATR. It is the confirmation step of
  the models: a sweep without displacement is no trade, and a block without it is
  "just a candle".
- **Evidence**: no test isolates it. Volatility clusters, which explains bursts of long
  candles without any intent behind them.
- **Here**: a body of 1.5 ATR closing through the 20-bar high or low is followed by
  more: daily +0.11 ATR over 5 bars and +0.15 over 10 (3,057 cases, t 3.2 and 3.0), 4H
  +0.07 (t 2.8), 1H +0.02 (nothing). This is the daily breakout the channel books
  already trade.
- **Desk**: on daily bars a strong close through a 20-bar extreme is context in favour
  of that direction. Not on 1H.

## 16. Manipulation

- **Is** (teaching sense): a move read as engineered to trigger stops or trap breakout
  traders before the real move: the stop hunt, the Judas swing, the fake breakout,
  Wyckoff's spring (dip under a range that returns) and upthrust. Mechanical proxy: a
  break of a range extreme with a close back inside within a few bars.
- **Is** (legal sense): spoofing (bidding or offering with intent to cancel before
  execution) and wash trading (trades with no change of ownership). These need proof of
  intent and specific order conduct; a chart shape proves neither.
- **Traded**: wait for the break of an obvious level to fail, trade back the other way,
  stop beyond the false break.
- **Evidence**: the stop-clustering part is real; the reversal part is not supported
  (topic 9). No large test of the Judas swing or of springs found.
- **Here**: the failed breakout with a shooting star and a confirming bar: 34 trades on
  1H across 47 markets (+0.36R, t 1.1, unproven), -0.61R on 1-minute bars; without the
  confirming bar -0.36R on 1H (t -2.9). Failed-breakout fade of the opening range on
  5-minute bars: nothing.
- **Desk**: the lesson that holds is the closed bar (topic 1). Call a move manipulation
  only as a description, never as a forecast.

## 17. TP and SL ratio

- **Is**: 1R is the money lost if the stop is hit. A ratio 1:k risks 1R to make kR.
  Break-even win rate = 1 / (1 + k); with a round-trip cost of c (in R) it is
  (1 + c) / (1 + k). Expectancy = win rate x k - (1 - win rate) = the mean of all
  results in R.

| Ratio | Break-even, no cost | Cost 0.1R | Cost 0.2R |
|---|---|---|---|
| 1:1 | 50.0% | 55.0% | 60.0% |
| 1:1.5 | 40.0% | 44.0% | 48.0% |
| 1:2 | 33.3% | 36.7% | 40.0% |
| 1:3 | 25.0% | 27.5% | 30.0% |
| 1:5 | 16.7% | 18.3% | 20.0% |

- **The ratio is not an edge**: on a random walk the chance of reaching +k before -1 is
  exactly 1 / (1 + k). A wider target is hit less often by the same amount. Partial
  exits and a stop moved to break-even change how often a trade loses, not what the
  trades make.
- **Stops**: beyond the structure that would prove the idea wrong, or a multiple of ATR.
  **Targets**: a level, a measured move, or a fixed multiple.
- **Evidence**: stops add value only where returns trend (Kaminski and Lo). One large
  random-entry test on gold: moving to break-even left expectancy unchanged at any
  trigger. No peer-reviewed study of break-even stops.
- **Here**: cost is what the ratio hides: random entries lose 0.33R a trade on
  15-minute bars, 0.16R on 1H and 0.04R on daily, to costs alone. Three exits (1:1.5,
  1:2.5, a trailing stop) across the first study: no exit wins everywhere; a trailing
  stop pays on gold's daily breakouts held through the weekend and not on coins. No
  stop size wins across cases. A stop judged on the close instead of the touch made a
  hair more and turned the worst loss from -2.8R to -7.4R: not adopted. A taught 1:4
  model with a break-even rule: a fifth of trades ended at break-even, and it lost.
- **Desk**: the gate asks a stop of 0.3 to 5 ATR and a reward of at least 1x. Quote the
  break-even win rate of a plan's ratio beside what `time_machine` replays.

- **Here, trailing exits** (the thirty-second study, on a 20-bar breakout): a stop
  trailed 2 ATR under the highest high -0.06R daily, -0.07R on 4H, -0.12R on 1H; trailed
  5% under it -0.09R, -0.04R, -0.04R; the Turtle exit under the 20-bar low after a
  55-bar break -0.01R, 0.00R, -0.12R at 26% to 29% wins. An exit changes the win rate
  and the size of the winners, not the sum of a losing entry.

## 18. Buy limit and sell limit (order types)

- **Is**: buys fill at the ask, sells at the bid.

| Order | Placed | Used for |
|---|---|---|
| Market | fills at once | immediate entry; price not guaranteed |
| Buy limit | below price | buy a pullback to support; fills at that price or better, or not at all |
| Sell limit | above price | sell a rally to resistance; take-profit of a long |
| Buy stop | above price | breakout entry; stop-loss of a short; becomes a market order |
| Sell stop | below price | breakdown entry; stop-loss of a long |
| Stop limit | a stop that places a limit | breakout, then entry on the retest |

- A long's stop and target are checked against the bid, a short's against the ask: a
  short can be stopped at a price the (bid) chart never printed when the spread widens.
  A gap through a stop fills at the first price beyond it.
- **Limit against stop entry**: a limit buys into falling price (better price, smaller
  stop, no confirmation, missed when price turns early); a stop buys into rising price
  (confirmation, worse price, slippage, false breaks).
- **Backtest fills**: a limit fills only when price trades through it; a stop fills at
  its price or the bar's open if it gapped; when stop and target lie in one bar, count
  the stop; a signal on a close fills no earlier than the next open.
- **Here**: books and the desk enter at market on a closed bar; `propose_trade` places
  no pending order. The backtest counts the stop first inside a bar and charges spread
  and slippage. The taught limit entry at a gap's middle lost (topic 6).
- **Desk**: describe a level entry as "wait for a close there", since that is what the
  platform can do.

## 19. Price action

- **Is**: trading from bare price: structure (the swing sequence), levels and candle
  shapes, no indicators. Its setups: break of structure and the pullback after it;
  breakout and retest; the pin bar at a level with the higher trend; the inside bar
  after a strong bar, traded on the break of the mother bar. Confluence: two or more
  reasons at one price. Momentum is read from bodies: large and closing at the extreme
  with little overlap is strong; shrinking with wicks against the move is fading.
- **Evidence**: discretionary price action cannot be tested until it is written as
  rules. The one test bearing on confluence is negative (levels several firms agreed on
  were no better). Detected chart patterns shift the odds slightly on US stocks (Lo,
  Mamaysky and Wang) with no profit test.
- **Here**: every pattern traded on sight loses after costs: flag -0.25R on 1H, flat-top
  breakout -0.16R, ABCD -0.20R, trendline measured move -0.21R; about zero on daily
  bars. The inside bar pooled about zero on 4H and daily (two paper books trade it).
  The second flag of a run does worse than the first.
- **Here, Elliott's wave 3** (a higher low, then the first close above the first leg's
  high, stop under the higher low; the thirty-first study): -0.12R daily (3,245 trades,
  t -5.0), -0.03R on 4H, -0.13R on 1H; the leg's length again or 1.618 of it as the
  target changes the win rate (41% to 49%), not the result.
- **Here, a full course** (structure by body closes, external against internal
  structure, last-candle zones, efficiency, liquidity, momentum, top-down; four hours,
  no win rate or sample given): its two codable rules make -0.02R (lower timeframe back
  in line with the higher) and -0.09R to -0.15R (the zone) on gold and US100. Worth
  keeping from it: the order of reading a chart, and noting whether price came back to a
  level slowly or fast. `references/price-action-course.md`.
- **Desk**: workflows 1 to 4 of `fxorbit-chart-desk` are price action done with
  measured numbers beside each step.

## 20. Risk management

- **Size**: units = (equity x risk%) / (stop distance x value per point). Size comes
  from the stop distance, never from margin or a lot count.
- **Loss tables**: ten straight losses cost 4.9% at 0.5% risk, 9.6% at 1%, 18.3% at 2%.
  A loss of 10% needs 11.1% to recover, 20% needs 25%, 50% needs 100%.
- **Streaks**: in 100 trades a run of 5 losses is 81% likely at a 50% win rate and 98%
  likely at 40%; a run of 7 is 32% and 69%. In 500 trades at 50% a run of 9 losses is
  38% likely (a video states it as certain); the median longest run is 8, and 11 at a
  40% win rate. At 0.5% a trade a run of 9 is a 4.4% drawdown: size so that run is
  bearable before it comes.
- **Process checks** (from a 60-minute interview, Brad Goh and a swing trader; no
  numbers of their own): top-down in three steps (the higher timeframe for direction,
  the middle one for the zone, the lower one for the trigger); "if I were not in this
  trade, would I enter it now?" decides whether to hold; after entry look at a higher
  timeframe, not the entry one; track how far price ran against a trade and beyond its
  exit (History shows both) before widening a target; a setup that is not obvious is no
  trade. Their guardrails (trades a day, daily loss, a trading window, a news block)
  are the desk gate below.
- **Risk of ruin** (the chance of losing 10% at 1% risk a trade): 45% at 1:1 with 52% wins;
  14% at 1:2 with 40% wins; 61% at 1:2 with 35% wins. With no edge it is certain.
- **Kelly**: fraction = win rate - loss rate / payoff. It needs the true odds; estimates
  overstate it, so half or less. Half Kelly keeps three quarters of the growth.
- **Correlation**: two 1% positions that move together are one 2% position (gold and
  silver; US100 and US500; the coins).
- **Limits**: a daily loss stop; a maximum drawdown; prop-firm rules are typically 5% a
  day counting open losses and 10% in all.
- **Evidence**: 74 to 89% of retail CFD accounts lose (ESMA); fewer than 1% of day
  traders are predictably profitable (Taiwan); 97% of those who persisted 300 days lost
  (Brazil).
- **Here, "hold it, it comes back to your entry"** (taught in a beginner course with no
  stop): on 5,002 daily GBP/USD bars, of entries more than 30 pips wrong after a day,
  55% were back at the entry within days 2 to 4; the other 45% were a median 226 pips
  down at their worst, one in ten more than 416. The same courses size by "deposit /
  1,000 = lots" on 1:1000 leverage. `references/forexcourses.md`.
- **Here**: 0.5% a trade, daily loss stop 2% (four full losses), trial books at a fifth
  of that. The desk gate: 6 plans a day, 3 positions at once, 3 losses a day. A book is
  disarmed when its forward record falls below its backtest or its live drawdown is
  twice the worst it was tested through (the kill line), and trades only while its
  backtest still passes the page gate. An instrument with an armed book is reserved.
- **From a championship record** (Martin Luk: 22% wins, average win 13.8% against an
  average loss of 1.7%, about a thousand trades a year): risk 0.3 to 0.5% a trade;
  raise size more slowly than the account grows, because the worst drawdowns follow
  the best runs; no added exposure in a drawdown; expect each trade to stop out. A low
  win rate is sound only when losses are a fraction of wins.
- **Desk**: these limits live in the bridge, not in a prompt; never argue a plan past
  them. Paper only until the owner says otherwise.

## 21. Tools

| Tool | For | In FX Orbit |
|---|---|---|
| Chart with levels and patterns | structure, levels, marks | `chart_read`, `price_history`, the Charts page |
| Economic calendar | payrolls and CPI at 08:30 New York, FOMC at 14:00 | `economic_calendar` |
| Position size calculator | topic 20's formula | `position_size`; the engine sizes every trade from its stop |
| Journal | every trade with stop, result in R, setup, pattern | `list_trades`, History page |
| Backtest with costs | does a rule pay | `backtest`, Strategies page, `server/factory.js`, the court |
| Forward (paper) test | does it pay on unseen bars | the paper runner, `forward.mjs` (45 rules) |
| Replay of one plan | the odds of this stop and target | `time_machine` |
| Paper against backtest | is live matching the test | `paper_check`, the forward verdict |
| Market context | speculators' positioning (the weekly COT report), policy and real rates per currency | `market_context` |
| Volatility | VIX and its 3-month twin | `/api/vol` (the gold Friday rule reads it) |
| Session clock | kill zones in UTC for the day | `killZoneUtc` |

- **Journal metrics**: win rate; average R (expectancy); profit factor = gross profit /
  gross loss; maximum drawdown; t = mean / standard deviation x sqrt(trades).
- **Evidence**: payrolls move metals most; US stocks earn most of their excess return on
  announcement days; gold's link to real yields appears only after 2001 and is not
  constant.
- **Not here**: volume profile, footprint and VWAP (the feed has a volume total a bar,
  the broker's tick count on currencies and indices, but no prices inside the bar).

## 22. Strategies

| Family | Standard rule | Outside evidence | Here |
|---|---|---|---|
| Trend following, channel breakout | buy a 20 or 55-bar high, stop 2 ATR | a century of support, contested since 2020 | gold and coins, daily, long: pays. Elsewhere not |
| Pullback in a trend | above the 200-day, buy a retrace | none dedicated | gold 4H EMA pullback held over the weekend +0.34R; pooled loses |
| Breakout and retest | close beyond, buy the return | none found | -0.08R to -0.14R on 5-minute bars |
| Mean reversion (dip buying) | weak close or RSI(2) low above the 200-day; exit on strength | practitioner tests only | US100 daily close in the bottom fifth of the bar: +0.089R, t 3.5, 9 of 10 years (armed) |
| Range fade, Bollinger | fade the band or range edge | loses after costs | -0.09R to -0.11R |
| Opening-range breakout | first n minutes, trade the break, flat by the close | gross edge gone after spread | on trial, not armed |
| Momentum | long if the past 12 months rose | strong historically | pooled loses on these markets |
| Calendar | a fixed day or hour | turn of the month in stocks | gold Thursday to Friday when VIX/VIX3M is 0.91-1.00: +0.088R, t 3.9 (armed); turn of the month nothing |
| News | trade the release | fast reaction leaves little | not built |
| ICT, SMC, patterns | topics 5 to 16 | none | nothing beyond chance |

- **What makes a rule count**: enough trades (60 or more, t at least 2.5 here; 3 in the
  literature), costs in, a part of the history never used for the design, both halves
  and four of five periods positive, the neighbours of its settings also positive, and
  a count of everything that was tried (of 1,125 rule-and-market cells here, 5.9%
  passed the page gate, against 5.5% for random entries).
- **The gate walked forward**: books that passed the arming gate made +0.01R a trade
  the next quarter and those that failed -0.02R. Gold daily and hourly held; US100
  4-hour and hourly lost. Passing the gate keeps a book from losing; it is not proof.
- **An opening-momentum stock strategy** ("Breakfast": five minutes after the open buy
  the top stock of the top sector, sell the bottom of the bottom, 1% each way, out in
  15 minutes; 14 to 16 winning days in 20 claimed): on US stocks as the video runs it,
  115 trades in 59 sessions, 48% wins, -0.07R; a stock from a middle sector did the
  same. On US100, US500 and US30 over two years: 48% wins, -0.06R. A coin flip less
  costs. Forward test: `breakfast-0935`.
- **The 3-candle CRT as a day-trading system** (US100, US500 and gold, two years, three
  candle sizes): 39% to 51% wins against 70% to 85% claimed; -0.25R with the taught
  target, -0.05R with a 1.5R target; the sweep adds three points of win rate over the
  same entry without one; the rebreak entry and the 1-hour trend filter add nothing.
  Forward test: `crt-15m`.
- **Desk**: the `backtest` tool before any new idea; a court pass before calling it found.

- **Here, two claims from a course playlist**: Turtle 55/20 on Bitcoin's daily bars,
  long only, shown as 40 trades, 18 wins, +729% while holding made +336,185%; here 35
  trades, 43% wins, +2.45R a trade (t 1.9) while holding made 133 times the money from
  2014: real, and no match for holding. "Monthly buying beats a lump sum": over every
  12-month window the lump sum was ahead in 68% of windows on Bitcoin, 75% on the
  US500, 65% on gold.

## 23. Position, swing, day trading and scalping

| Style | Held | Bars | Stop | Cost a trade (gold example) |
|---|---|---|---|---|
| Position | weeks to months | weekly, daily | several daily ATR | 0.004R, plus financing |
| Swing | days to weeks | daily, 4-hour | 1 to 2 daily ATR | 0.012R, plus financing |
| Day | minutes to hours, flat by the close | 5-minute to 1-hour | a fraction of the daily ATR | 0.06R |
| Scalping | seconds to minutes | 1-minute | a few spreads | 0.20R |

- **Why the short styles are hard**: the cost is fixed in price while the expected move
  shrinks with the holding time. At 0.20R a trade a 1:1 scalp needs 60% wins; 2,500
  such trades a year cost 500R. The long styles trade that for financing, weekend gaps
  and a slow record: at 12 trades a year, 200 trades take 16 years.
- **Evidence**: all the retail studies in topic 20 are of day trading. None split by
  swing or position style was found.
- **Here**: random entries lose 0.33R on 15-minute bars, 0.16R on 1H, 0.04R on daily.
  No rule tested on 1-minute bars made money beyond chance. Nothing pooled reaches t 2 on 1H. Everything
  that passed the court is on daily bars (gold and coin breakouts, the gold Friday
  trade, the US100 weak close). The arming gate has out-of-sample value on gold daily
  bars (+0.06R the next quarter, t 2.7) and none on US100 4-hour or hourly bars.
- **Desk**: daily over intraday, always. An intraday plan needs a stop wide enough that
  the cost is under a tenth of it.

## 24. Engulfing

- **Is**: two candles. Bullish: a down candle, then an up candle whose body covers the
  first body (opens at or below its close, closes at or above its open), after a fall.
  Bearish mirrored, after a rise. Variants: in 24-hour markets the second opens at
  about the first's close (no gap); range engulfing (an outside bar with a directional
  close) is stricter; the retail "close beyond the whole prior candle" stricter still.
  In SMC the first candle of a bullish engulfing that breaks structure is the order
  block (topic 7).
- **Traded**: enter at the close of the second candle, on a break of its high, or on a
  retrace to its middle; stop beyond the pair's extreme; target the next level or 2R.
  Read as strongest when the pair pierces a support and closes back above it.
- **Mistakes**: no prior move to reverse; entering before the second candle closes; a
  tall second candle makes the stop wide and the ratio poor.
- **Evidence**: Bulkowski: bearish engulfing "reverses" 79% and bullish 63% of the time,
  and both rank near the bottom for what follows (91 and 84 of 103). Without the right
  prior trend the same shape is a continuation 65 to 68% of the time.
- **Here**: bullish engulfing after a fall: nothing on daily bars (2,691 cases, -0.01
  ATR), the wrong way on 4H and 1H (-0.09 and -0.06, t -2.8 both). Bearish engulfing
  on daily bars: +0.09 ATR over 10 days (t 2.2), weak. On gold and US100 alone:
  nothing.
- **Desk**: never buy an hourly fall on an engulfing candle. On daily bars it is context
  at a level, not a trigger.

## What holds up, in one place

1. Closed bars only; ATR as the unit; costs decide everything under the daily bar.
2. Daily trend following, long, on gold and coins (channel breakouts).
3. Daily dip buying on the US100 (a close in the bottom fifth of the day's range).
4. Gold from Thursday's close to Friday when VIX/VIX3M sits between 0.91 and 1.00.
5. A daily hammer after a fall; a strong daily close through a 20-bar extreme; a daily
   close through a 20/20 pivot on twice the usual volume (found on 188 trades, on the
   forward test).
6. Levels turn price a little more than chance (61% against 56%); round numbers attract
   take-profits and hide stops just beyond.
7. Size from the stop, 0.5% a trade, a daily stop, a kill line: survival is the part of
   trading that is certain to work.

Everything else in this handbook is vocabulary for describing a chart: useful for
talking to the owner in the terms a course uses, not for deciding a trade.
