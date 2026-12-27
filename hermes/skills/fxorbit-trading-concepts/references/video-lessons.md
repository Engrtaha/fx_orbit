# Three videos the owner sent on 2026-12-26: notes and what each rule measured

Watched by a video model (25-minute parts; times are hours:minutes into each video), then
tested on FX Orbit's own bars. None of the three shows a record of trades; all results
below are ours. Scripts are in `D:\social-lab\scripts\study\`.

## 1. "The Breakfast Trading Strategy" (Upsurge Club with Amarlal Bhatia, 42 minutes)

Youtube `-7ty8RhYIWc`. Indian stocks and stock options, the first twenty minutes of the day.

**The rule**

1. Watch the sector heat map from the open (09:15) to 09:20. For a buy take the top
   gaining sector, for a sell the top losing sector.
2. Inside that sector take the top gaining stock (for a sell the top loser). If it has
   already moved 5% or more, skip it and take the second or third: holders sell into a
   5% jump.
3. Enter at 09:20 to 09:21, the open of the second 5-minute candle. No indicators.
4. Target and stop 1% each when the index (Nifty) is moving the same way; 0.5% each when
   it is not. Out in 10 to 15 minutes. Put a target just inside a round number.
5. With options: read only the stock's chart, buy the at-the-money call or put, exit when
   the stock reaches its target or stop.
6. Do not wait until 10:00: the opening move is over by then.

**Claimed**: of 20 trading days, 2 or 3 with no setup, 2 or 3 stopped, 14 to 16 winners.
Shown: three replayed trades (17 August 2026), all winners. No record.

**Measured** (`breakfast_stocks.mjs`, `breakfast.mjs`)

| Test | Trades | Wins | Result |
|---|---|---|---|
| As the video runs it, on US stocks: eleven sector funds, eight large stocks each, 09:35 New York, 1% or 0.5% by SPY's direction, out at 09:50; 59 sessions (2 October to 24 December 2026), 2 basis points of cost | 115 | 48% | -0.07R, t -0.8 |
| Buys (top sector) | 58 | 43% | -0.22R, t -2.1 |
| Sells (bottom sector) | 57 | 53% | +0.09R |
| SPY agrees (1% each way) | 59 | 53% | +0.06R |
| SPY against (0.5% each way) | 56 | 43% | -0.20R |
| A middle sector's first stock, same side and distance | 115 | 47% | -0.05R |
| On indices, two years of 1-minute bars: of US100, US500 and US30 the one furthest from yesterday's close, 0.25% each way, out at 09:50 | 518 | 48% | -0.06R, t -1.8 |
| The same trade the other way | 518 | 49% | -0.02R |
| US100 alone | 518 | 49% | -0.07R, t -2.0 |
| 0.5% each way, held to 10:35 | 518 | 47% | -0.04R |

About half the trades win, as a coin would, and costs make that a small loss. Picking
the top stock of the top sector did the same as picking a stock from a middle sector.
The 1% against 0.5% split and the index filter do not separate anything reliably. A win
rate of 70 to 80% would have shown in 115 trades; it is not there. Not tested: Indian
stocks themselves (no minute history here) and the option leg. In the forward test as
`breakfast-0935` (US100 and US500, each on its own).

## 2. "Learn Candlestick Patterns Completely" (Trading with Groww, 78 minutes)

Youtube `giGznZfKFC0`. Candle anatomy, how to read a chart, 23 patterns, a checklist.

**Reading a candle** (0:01 to 0:30): the body is open to close, colour is close against
open, a long body is conviction, a wick is a price that was rejected. Six single candles:
long body with short wicks (strong), small body (mild), small body with a long lower wick
(buyers took it back: bullish, whatever its colour), small body with a long upper wick
(bearish), no body (indecision: wait). Rewind a candle in your head: a hammer was a long
red candle at its low. Higher timeframes are more reliable than 1 to 3 minutes.

**Three steps to a bias** (0:34 to 0:45): (1) which colour dominates; (2) which colour's
candles are larger (many small green candles and a few large red ones is a falling
market); (3) signs the move is tiring: candles getting smaller, price going sideways,
pullbacks as large as the trend's candles, volume falling while price goes on.

**The 23 patterns** (0:50 to 1:12). Single: hammer, inverted hammer, dragonfly doji,
bullish marubozu, hanging man, shooting star, gravestone doji, bearish marubozu, doji,
long-legged doji, spinning top. Double: bullish and bearish engulfing, piercing, dark
cloud cover, tweezer bottom and top, bullish and bearish harami. Triple: morning star,
evening star, three white soldiers, three black crows. One way to tell them apart: how
many candles; how the second relates to the first (covers it: engulfing; closes past its
middle: piercing or dark cloud; sits inside it: harami; shares its high or low: tweezer);
where it sits in the trend. After three soldiers or crows price is stretched: wait for a
pullback, do not chase. A doji counts only on daily or weekly bars.

**The checklist before a trade** (0:45 and 1:14): a clear prior trend; a proven support
or resistance; volume expanding; a confirmation candle closing beyond the pattern; a stop
at the pattern's far end with a worthwhile reward. Never trade the candle alone.

**Measured** (`candlecourse.mjs`; the app's own sixteen reversal candles after a move, all
saved markets, the move over the next 5 bars the way the candle points, in ATR, drift out)

| | Daily | 4-hour | 1-hour |
|---|---|---|---|
| A reversal candle, at its close | +0.04 (7,715 cases, t 2.6) | -0.03 | -0.03 (17,704, t -3.0) |
| At a proven level (two or more swing points within half an ATR) | +0.02 (2,234) | -0.03 | -0.05 (t -2.3) |
| Not at one | +0.05 (t 2.7) | -0.03 | -0.03 |
| The next candle confirms, entered at that close | +0.03 (2,471) | 0.00 | -0.04 |
| The next candle does not, same entry | +0.06 (t 3.2) | -0.04 | -0.02 |
| At a level and confirmed | +0.03 (696) | -0.06 | -0.10 (1,481, t -2.6) |
| Three shrinking candles after a move, a turn expected | +0.03 | -0.01 | -0.02 |

The checklist does not improve the candle. A pattern at a proven level did no better than
one elsewhere, and waiting for a confirming candle did no better than not waiting; on
1-hour bars the full checklist was the worst row. Shrinking candles say nothing about a
turn. On gold and US100 daily bars a candle at a level made +0.42 ATR, on 43 cases: one
figure of 36, too few to lean on. Volume could not be tested (these markets have none).
The patterns themselves were measured before (topic 5): only the daily hammer holds.

## 3. "DON'T Pay for a Trading Course Until You Watch This" (Mind Math Money, 5 hours 53 minutes)

Youtube `9A28tTKjBuA`. Three parts: fundamentals, price action and market structure,
order flow. Charts: gold daily, Alphabet daily and hourly, Bitcoin daily.

**Fundamentals** (0:00 to 1:30). A trade is an entry, a stop and a target set before
entering. Order types: market, limit, stop. Risk 0.5% to 1% of the account a trade; size
= risk in money / stop distance, so a wider stop means a smaller position. Expected value
= win rate x average win - loss rate x average loss; one trade says nothing. A good trade
is one that followed the plan, whether it won or lost. The learning path: backtest, demo,
journal, change things on data only, no real money before the edge is shown. A first
strategy: with the daily trend, an ascending triangle (a flat resistance with rising
lows), buy the close above it, stop under the last higher low, target 2R.

**Price action** (1:30 to 3:07). A momentum candle: a body at least twice the bodies of
the three to five candles before it, small wicks; a streak goes on while bodies stay as
large. Three candle strategies, each entered at the candle's close with the stop just
beyond it and a 2R target: hammer after a fall, shooting star after a rise at
resistance, engulfing at a level. Doji kinds. A level will hold when price is rejected
sharply and leaves fast; it will break when price presses into it with higher lows (or
lower highs), small candles cluster against it and volume rises. A valid breakout: a
momentum candle closing beyond a level tested at least twice, on twice the usual volume;
enter on that close, on the next candle, or on the retest. A false one: only a wick
beyond, low volume, an opposite candle at once.

**Market structure** (3:07 to 4:30). Macro and micro structure; major and minor swings;
impulse and pullback (simple or complex); four states: uptrend, downtrend, range, messy
(stay out). Three timeframes: high for bias, main for structure and levels, low for the
entry; a beginner uses two. Fibonacci: the "golden zone" is 38% to 62% back, "where the
vast majority of healthy pullbacks end"; a shallow 24% to 38% in strong trends. Measured
move: the next leg often equals the last. BOS is a break with the trend, CHoCH the first
break against it; a reversal is a CHoCH followed by a BOS the new way. Strong and weak
levels: the low a BOS came from is strong and tends to hold; the high above it is weak
and tends to be taken. Entry model A: in a trend, buy the pullback at support on a
hammer, or on the close above the pullback's falling line; stop under the pullback; target
the measured move or 2R. Entry model B (failure test, 2B, spring, up-thrust): price pokes
through a level and closes back inside; enter on that close, stop beyond the wick, 2R. A
trendline break is a warning, not a reversal. Smooth markets suit these models; in choppy
ones cut size or wait.

**Order flow** (4:30 to 5:53). Auction theory: balance (sideways, high volume) and
imbalance. Value area (70% of volume) and point of control. The order book and its
limits (spoofing, icebergs). Footprint charts: volume at bid and ask inside a candle, an
imbalance where one side is three times the other; absorption against initiation.
Cumulative volume delta and its divergences. Volume profile: high-volume nodes hold
price, low-volume nodes let it through fast. A setup: three or more candles with their
points of control at one price make a level; buy its retest when selling is absorbed.

**Measured** (`mmmcourse.mjs`; all saved markets; trades in R after costs)

| | Daily | 4-hour | 1-hour |
|---|---|---|---|
| Hammer: close entry, stop under it, 2R | +0.13R (875 trades, 39% wins, t 2.7) | -0.19R (1,310, t -4.3) | -0.32R (3,163) |
| Hammer, only with the trend | +0.04R (171) | -0.11R | -0.28R |
| Bullish engulfing, 2R | +0.02R (2,308) | -0.09R (t -2.8) | -0.25R |
| Bearish engulfing, 2R | -0.11R (2,544, t -3.9) | -0.11R | -0.20R |
| Momentum candle, next 5 bars its way (ATR) | +0.01 (18,391) | 0.00 | +0.01 |
| Momentum candle closing through the 20-bar extreme | 0.00 | +0.03 (t 1.2) | +0.02 |
| Pullbacks ending 38% to 62% back ("the vast majority") | 24% of 14,975 | 23% | 20% |
| Ending shallower / deeper / past the leg's start | 11% / 31% / 34% | 13% / 30% / 34% | 15% / 28% / 37% |
| Next leg within a fifth of the last leg's size ("measured move") | 31% (median 0.90) | 30% | 28% |
| Weak high taken before the strong low | 67% of 8,513 | 65% | 66% |
| The same from a coin-flip walk at those prices | 67% | 66% | 66% |

- The candle strategies lose on 4-hour and 1-hour bars, and the trend filter does not
  rescue them. The daily hammer is the exception, as every earlier study found; it is
  already in the forward test (`hammer-1d`). Shooting stars: the library marks too few
  after a rise to judge.
- A momentum candle is followed by nothing, with or without a level broken.
- The golden zone holds about a quarter of pullbacks, not most. A third of pullbacks go
  past the start of the leg.
- The measured move is right within a fifth about three times in ten; the next leg is
  a little smaller than the last on average.
- "Strong lows hold, weak highs get taken" is true two times in three, and that is
  exactly what distance alone gives: price is nearer the high when the test starts. The
  labels add nothing.
- Measured before, same answers: the ascending triangle (flat-top breakout -0.16R on
  1-hour bars, about zero on daily), the flag (-0.25R), the failure test (a sweep is
  not a signal, topic 9), break and retest (-0.08R to -0.14R).
- Not testable here: everything in the order flow part. Spot CFD feeds carry no traded
  volume, no order book and no bid and ask prints.

In the forward test as `candle-2r-1h` (gold and US100).

## What the desk takes from the three

1. The fundamentals of the six-hour course are already the desk's rules: a stop and a
   target before entry, 0.5% risk, size from the stop, judge a trade by whether the plan
   was followed, numbers before money.
2. Describe a chart in this order: state (trend, range, messy), the swing structure,
   levels, then the candle. In a messy market, no plan.
3. A candle, a level, a confirmation and a Fibonacci zone are descriptions. None of them,
   alone or stacked, is a reason to enter. The daily hammer after a fall is the only one
   worth a line in a plan.
4. Do not quote "strong" and "weak" levels or the golden zone as odds. The base rates
   above are the honest figures.
5. An opening-momentum trade in the first twenty minutes is a coin flip less costs.
