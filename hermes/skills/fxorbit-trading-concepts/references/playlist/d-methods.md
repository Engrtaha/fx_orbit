## How to Build a Trading Strategy From Scratch in 76 Minutes (Mind Math Money, 76 minutes)

Youtube `xAXisBRDDHM`. A four-pillar framework for building a strategy (level, trigger,
confirmation, risk management), worked through with a failure test plus RSI divergence
on GOOG, followed by testing and journaling advice.

**Concepts**:
- Trading strategy: a fixed set of entry and exit rules that says where, when and how much.
  It is written as IF condition A and B and C THEN action, for entry, stop and target. If it
  cannot be written down in simple rules it is not yet complete.
- Level (pillar 1, where): an area where price reacted strongly before. Support and
  resistance drawn as rectangles, supply and demand zones, order blocks, liquidity levels,
  moving averages, trendlines, chart patterns, all-time highs, major swing lows.
- Trigger (pillar 2, when): a specific, repeatable price event such as a candle pattern,
  a confirmed breakout close, a failure test, an engulfing candle or a breakout-retest.
- Confirmation (pillar 3): a second independent signal that agrees with the trigger. RSI
  divergence, MACD or MACD divergence, volume, higher timeframe trend, order flow.
- Risk management (pillar 4, how): position size, stop, target, capital protection.
- Liquidity sweep: a brief push past a key level that triggers orders and stops, then
  reverses.
- Breakout: a clear close beyond a level, pattern boundary or zone. A real breakout holds
  and continues. A false breakout snaps back inside the range.
- Momentum candle: range at least 2 times that of the previous 3 candles (one part says
  "the preceding three candles", another says their average size).
- Failure test: price pokes through a level and closes back inside the range. The stops of
  breakout traders give liquidity to large players, and trapped traders fuel the reversal.
- Bear flag: sharp fall, then an upward sloping parallel channel; a break below the lower
  line continues the fall.
- Breakout-retest: price breaks resistance, returns to test it as support, and continues.
- RSI: momentum oscillator, 0 to 100, length 14, overbought above 70, oversold below 30.
- Bullish divergence: price makes a lower low, RSI a higher low (compare swing lows only).
- Bearish divergence: price makes a higher high (or an equal high), RSI a lower high
  (compare swing highs only).
- Confluence: several independent signals in one direction at one place and time. One part
  says two or more, another says three or more (level, trigger and confirmation).
- Drawdown asymmetry: after losing 50% a 100% gain is needed to recover.
- Edge: positive expected value from win rate combined with reward to risk.

**The rules**:
1. Do nothing until price reaches a level marked in advance. No trades between levels.
   (0:16)
2. Bear flag short. Shown on BTC/USD daily (also said to apply to stocks and forex). After a
   strong fall and a rising parallel channel, short on a candle close below the channel's
   lower line. No stop or target stated in the notes. (0:20)
3. Valid breakout. Level with multiple historical touches. The candle must close beyond it,
   and clearly beyond (marginal closes are discarded). Volume visibly above average. Range
   at least 2 times the previous 3 candles. Enter at market on that close, long above
   resistance, short below support. No stop or target stated. (0:22)
4. Failure test short. In a range, price goes above resistance and the candle closes back
   below it (shooting star or bearish engulfing are examples). Short at that close. Stop just
   above the wick high of the false breakout. (0:29)
5. Failure test long. Price goes below support and the candle closes back above it (for
   example a hammer). Long at that close. Stop just below the wick low. (0:35)
6. Divergence confluence. Any liquid market and timeframe (GOOG 4H shown). RSI 14 on close.
   Long: price lower low at support or liquidity with RSI higher low, plus a failure test.
   Short: price higher high at resistance with RSI lower high, plus a failure test. (0:48)
7. Complete failure test short (GOOG 4H; said to work on stocks, crypto and forex).
   RSI 14, RSI-based moving average off. Level: a major swing level or all-time high zone
   tested at least twice. Trigger: price pushes above the zone and closes back inside.
   Confirmation: price equal or higher highs while RSI shows clearly lower highs. Enter
   short at that candle's close. Stop just above the wick high with a little extra room.
   Target 2 times the stop distance, or the next major support level. No trailing stop or
   break-even move stated. Stand aside if the candle closes above the zone or RSI does not
   diverge. (0:59)
8. Risk 1% to 2% of equity per trade. Size = equity x risk% / |entry - stop|. Set stop and
   target before entering. (0:55)
9. Breakout-retest is named as a trigger: break, pull back to the old resistance, continue.
   No entry, stop or target given. (1:09)
10. Validate by backtesting on history, then forward testing on live data, with paper
    trading before real money. (1:11)
11. Journal date, ticker, setup type, profit and loss, and emotional state. (1:12)
12. When improving a strategy, change one rule, variable or pillar at a time. (1:13)

**Shown**:
- "A very good strategy" wins 60% to 70% and none wins 100%. Illustrative; no dataset. (0:07)
- Confirmation is said to raise win rate, for example from 55% to 62% over 100 to 1,000
  trades. Hypothetical numbers, no backtest. (0:38)
- 2:1 reward to risk is said to stay profitable even at a 50% win rate. Arithmetic, not a
  measurement. (1:06)

**Tips**:
- Draw zones, not thin lines. Prominent levels (all-time highs, major swing lows) draw the
  most attention.
- A level alone is not a trigger. Triggers must recur, not be one-off events.
- Do not chase the first push through a level; many clean breakouts fail.
- Do not sell only because RSI is above 70 or buy only because it is below 30.
- A 70% win rate still blows up with oversized risk. Protect the downside first.
- Markets change, so a strategy needs ongoing review. Predefined rules limit fear, greed,
  FOMO and revenge trading.

**Left to the eye**:
- Zone width, wick or body placement, and which level or level type matters.
- Which swing points anchor a divergence, and when a swing is confirmed.
- How far past a level a close must be, and how much volume is "a lot".
- The buffer added to the stop beyond the wick.
- Flag channel slope and anchor points.

## MASTER Elliott Wave Trading in 66 Minutes (Mind Math Money, 66 minutes)

Youtube `NeSyZ26yjzA`. Elliott Wave structure, validity rules, corrective shapes and
Fibonacci guidelines, with a wave 3 entry and a wave 5 reversal short.

**Concepts**:
- Markets move in impulses and pullbacks (from Dow, 1890s) and are fractal across all
  timeframes.
- 5-3 cycle: a motive wave of 5 (1 to 5) with the larger trend, then a corrective wave of
  3 (A, B, C) against it.
- Impulse moves are 1, 3, 5, A and C. Pullback moves are 2, 4 and B.
- Every motive wave has exactly 5 subwaves; a structure that does not is corrective.
- Three elements in order of importance: form (the count), ratio (price Fibonacci), time
  (time Fibonacci).
- Laws must hold for a count to be valid. Guidelines are tendencies only.
- Diagonal: a rare wedge-shaped impulse with converging lines where wave 4 may overlap
  wave 1. Leading diagonal sits in wave 1 or A. Ending diagonal sits in wave 5 or C and
  signals exhaustion, often with MACD divergence.
- Wave 1: born in doubt, often the weakest. Wave 3: strongest, fastest, usually longest.
  Wave 5: euphoria with weaker momentum.
- Zigzag: sharp A-B-C, subwaves 5-3-5, B never retraces beyond the start of A.
- Flat: sideways A-B-C, subwaves 3-3-5. Regular: all end near equal levels. Expanded: B
  breaks past the start of A and C passes the end of A. Running: B breaks past the start of
  A but C does not reach the end of A.
- Triangle: sideways A to E, usually contracting, or expanding; ascending, descending,
  symmetrical.
- Combination: two or three corrections joined by a wave X.
- Extension: wave 1, 3 or 5 subdivides into its own 5 waves; wave 3 most often.
- Truncation: wave 5 fails to pass the end of wave 3; a strong reversal warning.
- Alternation: if wave 2 is sharp, wave 4 is usually sideways, and the reverse.
- Equality: when wave 3 extends, waves 1 and 5 tend to be about equal.
- Wave 2 usually retraces 0.5 to 0.618 of wave 1. Wave 4 is shallower, often 0.382 of
  wave 3.
- Wave 3 often reaches 1.618 times wave 1, projected from the end of wave 2.
- Wave 5 often equals wave 1, or is 0.618 of the net move from the start of wave 1 to the
  peak of wave 3.
- Time extensions of 1.618, 2.618 or 4.618 can project turns; price ratios are called much
  more reliable than time ratios. Price and time agreement is called a stronger signal.
- Dark cloud cover: a strong bullish candle, then a bearish one that opens above its high
  or close and closes below the middle of its body.

**The rules**:
1. Wave 2 never retraces 100% or more of wave 1. In an uptrend its low stays above the start
   of wave 1 (mirrored in a downtrend). A touch of the origin invalidates the count. (0:20)
2. Wave 3 is never the shortest of waves 1, 3 and 5, and its close must pass the end of
   wave 1. (0:21, 0:22)
3. Wave 4 never enters wave 1 territory (uptrend: low of 4 strictly above the high of 1).
   The stated exception is a leading or ending diagonal; one part states the rule with
   "never" and no exception. (0:16, 0:23)
4. Confirm the count first, then price ratios, then time. (0:20)
5. Wave 3 breakout long (any liquid market; no timeframe stated). Filter: wave 1 (itself a
   5-wave move), then a wave 2 that holds above the origin. Enter on a break or close above
   the wave 1 high. Stop below the wave 2 low. Minimum target: wave 3 at least as long as
   wave 1. (0:28)
6. Wave 5 divergence (any market). Wave 5 makes a higher price high than wave 3 while RSI
   or MACD (standard settings) makes a lower high. Exit longs and open no new ones. Short on
   confirmation of the breakdown, aiming at the ABC correction. (0:29)
7. Wave 2 bull flag long (GOOG daily). A breakout to a new all-time high is wave 1. Wave 2
   is a falling or sideways flag channel. Aggressive entry on the break of the flag's upper
   line; conservative entry on a close above the wave 1 high. Stop below the low of wave 2.
   Target 1.618 of wave 1. (0:57)
8. Wave 5 exhaustion short (any liquid chart, GOOG daily shown). Filter: a complete valid
   5-wave count. Confluence: bearish RSI divergence between the wave 3 and wave 5 peaks,
   and a narrowing wedge into wave 5. Trigger: a reversal candle at the wave 5 peak (dark
   cloud cover shown; shooting star, engulfing or pin bar also named). Enter at its close.
   Stop just above the wave 5 high. Target 3R. No other management. (0:54, 0:58)
9. Never trade a wave count alone; require independent confluence. (0:53, 1:04)

**Shown**:
- One GOOG daily wave 5 short reached 3R. A single hindsight example, no sample. (1:00)
- Wave 3 extends most often, wave 1 is usually weakest, waves 1 and 5 tend to be equal
  when 3 extends. No measurements. (0:27, 0:40, 0:43)
- The course teaches more than 99% of traders know. Rhetorical, no measurement. (1:03)

**Tips**:
- Do not buy the euphoric wave 5; check for divergence.
- Beginners should not count every lower-timeframe subwave.
- If a count makes the chart harder to read, discard it.
- Hindsight charts look clean; live counting is ambiguous.
- Two skilled traders can produce different valid counts, so manage risk.

**Left to the eye**:
- Where waves start and end, the wave degree, and the timeframe mapping.
- Whether a structure is a flag, an ABC, a flat of which type, or a diagonal.
- Diagonal trendline anchors.
- Whether a wave 2 or 4 is too deep or shallow, and sharp or sideways.
- A truncated 5th versus an unfinished wave 4.

## The Only Top Down Analysis Trading Video You'll Ever Need... (Mind Math Money, 31 minutes)

Youtube `Dggu6VBQQyM`. A three-timeframe method, worked on BTCUSD from a daily divergence
to a 4H retest to a 30 minute entry.

**Concepts**:
- Top-down analysis: high timeframe for direction, major levels and divergence; middle for
  intermediate levels and structure; low for entry and exit triggers.
- Styles: day trading uses 1H down to 1m, swing trading daily down to 1H, investing monthly
  down to daily.
- Timeframe ratio: higher divided by lower, between 4 and 8.
- Downtrend channel: lower highs and lower lows between parallel falling lines.
- RSI bullish divergence: two lower price lows while RSI makes higher lows.
- Stronger form: RSI and MACD histogram both diverge.
- Ascending triangle: flat resistance with higher lows; usually continuation.
- Bullish pennant: impulse up, then a tight range of higher lows and lower highs that
  breaks upward.
- Role reversal: broken resistance retested from above and holding becomes support.
- Bullish engulfing: a green body covering the prior red body at support.
- Volume confirmation: a breakout bar with much more volume than surrounding bars.

**The rules**:
1. Keep each timeframe step between 4:1 and 8:1. Swing set: daily, 4H, then 30m (8:1) or 1H
   (4:1). Day set: 1H, 15m, 3m. (0:08, 0:12)
2. Daily structure: mark swing highs and lows; lower highs and lower lows mean a downtrend.
   Draw the falling resistance line and copy it to the swing lows. At the third test of the
   lower line, look for long reversals on lower timeframes. (0:13)
3. Daily bias: at major support or the lower channel line, two lows fairly close in time,
   price lower low, RSI 14 higher low and MACD histogram higher low. Both diverging gives a
   long bias. (0:15)
4. 4H: wait for a clean break above key horizontal resistance, then a pullback that holds it
   as support. (0:20)
5. 30m entry A: long at the close of a bullish engulfing candle on the retested 4H support.
   (0:24)
6. 30m entry B: bullish pennant at or above that support; long on a close above its upper
   line, with a clear volume spike. (0:25, 0:28)
7. Stop slightly below the swing low formed just before the breakout. Target 2 times the
   stop distance. No trailing or break-even. (0:26)
8. Do not buy just under 4H resistance, and do not buy support in a downtrend without
   divergence or a reversal pattern. (0:15, 0:21)

**Shown**:
- Top-down is said to give higher probability and profit than one timeframe. No numbers.
  (0:12)
- 2:1 reward to risk is said to be profitable below a 50% win rate, for example 45%.
  Arithmetic only, no backtest. (0:28)

**Tips**:
- Zoom out; small swings look like big trends and lead to trading against the main trend.
- 30m gives twice the candles of 1H, so finer entries.
- Continuation patterns work best after an established uptrend.
- A low-volume entry signal is less convincing than a volume-backed breakout.

**Left to the eye**:
- Which wicks or bodies anchor trendlines, and whether overshoots are allowed.
- How close together two lows must be.
- Pattern boundaries, stop buffer, and what volume counts as significant.

## Fibonacci Trading Full Course, Retracement, Extension, Entries & Targets (Mind Math Money, 50 minutes)

Youtube `tM1o5Zii0qI`. Fibonacci retracement for entries and trend-based extension for
targets, with TradingView level presets and a confluence strategy.

**Concepts**:
- Ratios: 0.618 = a Fibonacci number divided by the next; 0.382 = divided by the one two
  places ahead. 0.5 is not a Fibonacci ratio but a geometric halfway level.
- Retracement: depth of a pullback into a prior impulse; used for entries.
- Trend-based extension: three points (swing low, swing high, pullback low); for targets.
- Measured move: 1.0 extension, a second leg equal to the first, from the pullback low.
- Golden zone: 0.5 to 0.618.
- Shallow zone: 0.382 to 0.5, for strong trends where pullbacks stay shallow.
- Golden pocket: 0.618 to 0.65. The 0.65 value has no mathematical basis.
- Wick-to-wick anchors use swing extremes; body-to-body anchors use the extreme closes.
- A pullback past 0.618 and then beyond the 1.0 origin warns the trend has ended.

**The rules**:
1. Any market and timeframe (daily shown). Anchor on the latest clear swing low and swing
   high (mirrored in a downtrend). Use wicks or closes, but the same method throughout.
   (0:13, 0:14)
2. Entry zones: golden 0.5 to 0.618, or shallow 0.382 to 0.5. (0:22, 0:24)
3. Extension targets: 0.786, then 1.0, then 1.618 of the impulse, from the pullback low.
   (0:17, 0:21)
4. Strong trend setup (DXY daily shown). Filter: steep trend of higher highs and higher
   lows (or lower) with strong impulses. Levels 0, 0.382, 0.5, 1. Enter after a pullback to
   0.382 to 0.5 prints a reversal candle such as a bullish engulfing. Stand aside in weak or
   choppy markets. No stop or target given for this setup. (0:33)
5. Full confluence strategy. Draw retracement over the impulse; wait for price to enter
   0.382 to 0.618; never buy on the touch alone. Trigger: break out of the counter-trend
   corrective channel at or within the zone. (0:45)
6. Stop for rule 5: conservative below the origin swing low (1.0 level); aggressive below
   the local low of the pullback. (0:45 to 0:48)
7. Targets for rule 5: first at the 1.0 extension; optional second at 1.618, or 2.618 in
   price discovery at all-time highs (crypto named). (0:48)
8. Level presets: golden zone 0, 0.5, 0.618, 1; strong trend 0, 0.382, 0.5, 1; beginner
   0, 0.382, 0.618, 1; targets 0, 1, 1.618, optional 2.618. (0:30 to 0:43)

**Shown**:
- The golden zone is called one of the most reliable reversal zones, and 0.382 to 0.5
  underrated. No win rates. (0:22, 0:24)
- Situation-specific settings are said to potentially raise win rate. No numbers. (0:29)

**Tips**:
- Retracement is for entries, extension for exits; do not mix them up.
- Treat the golden pocket with caution or leave out 0.65.
- A wider zone catches more reversals but gives a less precise entry.
- Paper trade custom settings first.

**Left to the eye**:
- Which swings are significant.
- Wick or body anchors; the speaker switches between them without a rule.
- What makes a trend "strong" (no ADX or slope threshold).
- How the pullback channel lines are drawn.

## MASTER Technical Analysis Trading in 62 Minutes (Complete TA Course) (Mind Math Money, 62 minutes)

Youtube `R3lFBU0R76A`. A beginner course on candles, market structure, price action,
support and resistance, candle and chart patterns, RSI, volume and risk.

**Concepts**:
- Technical analysis: study of price and volume to find positive-expectancy setups.
- Uptrend: higher highs and higher lows (the notes ask for at least two of the sequence).
  Downtrend: lower highs and lower lows. Range: neither, between horizontal boundaries.
- Break of structure (BOS): price breaches and closes beyond the latest swing high in an
  uptrend or swing low in a downtrend.
- Change of character (CHoCH): price breaks the swing that originated the last BOS (in an
  uptrend, the low before the highest high). A warning only.
- Major swings produce breaks of structure; minor swings are pullbacks inside a leg.
- Price action: how price moves now. Large fast bodies show urgency; overlapping grinding
  bars show hesitation.
- True BoS: a large candle closing well beyond the level. Failed BoS: a long wick beyond it
  and a small body near or back under it.
- Support and resistance: multi-touch zones drawn as rectangles.
- Hammer: after a fall; small body at the top; lower wick at least 2 times the body; little
  or no upper wick; either colour, green stronger.
- Shooting star: the mirror after a rise; upper wick at least 2 times the body; red
  stronger.
- Doji: almost no body. Spinning top: very small body with wicks both sides. Both mean
  indecision.
- Bullish engulfing: after a fall; small red body fully covered by a green body; wicks
  ignored. Stocks open below the prior close; 24/7 markets may open at it but must close
  well above the prior open.
- Bearish engulfing: after a rise; small green body or doji covered by a red body that
  closes below its open.
- RSI 14 with 70, 50, 30; RSI-based moving average off.
- Price gap: a jump with no trading between, often on news outside market hours.
- Bullish divergence: price lower low, RSI higher low.
- Reversal patterns: head and shoulders, double and triple top or bottom, wedges.
  Continuation patterns: triangles, flags, pennants.
- Bull flag: strong rise, downward sloping parallel channel, upward breakout.

**The rules**:
1. BOS marks continuation: draw a line at the latest swing and wait for price to pass it.
   (0:14)
2. A CHoCH is an alert. A reversal to a downtrend is confirmed only after a later lower high
   and a bearish BOS to a lower low. (0:15, 0:17)
3. Engulfing long at support (NVDA daily shown, said to apply to any timeframe). Multi-touch
   support from prior swing lows; price pulls into it; red candle then a green candle
   engulfing its body. Long at the green close. Stop below that candle's low or just below
   the zone. Target 1.5R, single exit, no trailing. (0:36)
4. Hammer long at support (NVDA daily). In a fall into support, price dips below the zone
   and closes back above it as a hammer (lower wick at least 2 times the body). Long at the
   close. No stop or target stated for this one. (0:37)
5. RSI divergence reversal (NVDA daily). Price at major support, lower low with RSI 14
   higher low, then a bullish candle such as a hammer closing at or above the zone. Long at
   its close, stop just below its low, target 3R. (0:47)
6. Bull flag breakout (XAGUSD daily). Prior impulse up, falling parallel channel, strong
   green candle closing above the upper line with volume above the flag's bars. Long at the
   close. Stop below the flag's lowest point or the swing low before the breakout. Target
   1.5R to 3R. (0:51, 0:54)
7. Risk 1% to 2% of equity per trade; size = equity x risk% / |entry - stop|; aim for at
   least 2R to 3R; take the loss at the stop without moving it. (0:56)
8. Five steps: define trend and structure; mark zones; wait for price action at a zone;
   check RSI and volume; size the trade, set stop and target, manage it. (1:00)

**Shown**:
- Example: 70% chance of winning 100 dollars and 30% of losing 100 is profitable over a
  large sample. Arithmetic only. (0:02)
- At 1:3 risk to reward a win rate above 25% is enough, before fees, commissions and
  slippage. Arithmetic only. (0:58)
- NVDA daily 1.5R illustration. No win rate or sample. (0:36)
- Breakouts without high volume are said to fail significantly more often. No numbers.
  (0:49)

**Tips**:
- Nothing predicts with certainty; candle signals are odds.
- Do not buy just because price reached support; hesitation there warns it may break.
- Do not mistake minor swings for major ones.
- Use candle patterns at key levels, not in the middle of nowhere.
- Indicators only confirm; a cluttered chart means they are used wrongly.
- Do not short only because RSI is above 70.
- Volume on spot gold and silver is broker-specific, so less precise than exchange volume.

**Left to the eye**:
- What makes a swing major rather than minor.
- What counts as a touch, and how wide a zone is.
- How small a "relatively small" body or a doji is.
- Wick or body placement of flag lines.
- What volume counts as "elevated".
