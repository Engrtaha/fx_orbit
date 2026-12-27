## Best VWAP Trading Strategy + TradingView Indicator Settings for Day Trading & Scalping (Mind Math Money, 16 minutes)

Youtube `sh7xjZXeFHw`. What session VWAP is and a pullback entry with a chart pattern.

**Concepts**:

- VWAP: sum of price times volume divided by total volume, from the session open. It resets each day. High volume bars move it much more than low volume bars. The notes do not say which price field is used.
- Trend bias: price consistently above VWAP is bullish for the day, below is bearish.
- Dynamic support and resistance: VWAP acts as support in an uptrend and resistance in a downtrend.
- Benchmark: large orders are often filled against VWAP. It is also used as a fair value gauge for the session.
- Settings: built in Volume Weighted Average Price, anchor daily session. Upper and lower band 1 are optional (no multiplier given).
- Stocks: use regular trading hours only, so extended hours volume does not distort VWAP. A community indicator, Session VWAPS by QuantVue, anchors it to chosen sessions on 24 hour markets (example Sweden 09:00 to 17:30 GMT+2).

**The rules**:

1. VWAP pullback, short. Crypto, forex, stocks. 1m or 2m for scalping, 5m, 15m, at most 30m. The session opens falling and price trades below a downward sloping VWAP. Price rallies back toward VWAP and forms a pattern into it (a rising wedge in the example). Enter short on the close of the candle that breaks below the wedge support line while price is rejected at or under VWAP. Stop just above the wedge high, which is just above VWAP. Target at least 2R, or trail for more (no trail method given). (0:05 to 0:10)
2. VWAP pullback, long. The mirror: price strictly above an upward sloping VWAP, pullback, pattern break. Only the bias is stated for longs. (0:05)
3. Stand aside. No longs below VWAP. No shorts above VWAP. Do not trade a bare VWAP touch. (0:05, 0:11)

**Shown as proof**: one chart example. The opening claim is that a $2,000 move was spotted 30 minutes early with one indicator.

**Tips and mistakes**:

- Do not use session VWAP on multi day or swing charts. Use Anchored VWAP there.
- Do not treat VWAP like a simple moving average.

**Left to the eye**: how steep VWAP must be to count as sloping, the wedge lines, how close the pullback must come, when to hold past 2R.

## The ONLY Moving Average Trading Video You'll EVER Need... (Mind Math Money, 52 minutes)

Youtube `ADRTal_rWFk`. Moving average uses, pullback and breakout entries, the 50/200 crosses, and SMA, EMA, HMA, ALMA and MACD.

**Concepts**:

- Moving average: smooths price. Length is the number of bars on the chart's own timeframe. Sources offered: close (default), open, high, low, hl2, hlc3, ohlc4. TradingView default length is 9.
- SMA: equal weights, slowest. EMA: more weight on recent bars, turns earlier. SMA 50 and EMA 20 are shown.
- HMA (Alan Hull): fast and smooth. Raise the default length 9 to 50. It gets crossed often in strong trends, giving false signals.
- ALMA (Arnaud Legoux): Gaussian weights. Window 50, offset 0.85, sigma 6. Slightly slower than HMA of the same length, crossed less, a cleaner dynamic support.
- MACD: EMA 12 minus EMA 26, signal EMA 9, histogram is their difference.
- Equilibrium: a flat average running through the middle of the bars. Its touches are random.
- Failed breakout: price pushes across the average and returns quickly.
- Momentum candle: body at least 2 times, preferably 3 to 4 times, the preceding bodies (compare with the last 3 to 5).

**The rules**:

1. Pullback with a bull flag. Any liquid market and timeframe. Uptrend of higher highs and higher lows, average (SMA 50 or EMA 20 shown) visibly rising. After an impulse, price pulls back into the average in a down sloping flag. Enter long on a confirmed bar break above the flag's upper line. No stop or target given. (0:11 to 0:13)
2. Average breakout. Shown on daily US100 and S&P 500, average 20 SMA, 50 SMA or EMA, or 200 EMA. All of: the crossing candle is a momentum candle (body at least 2 times the previous bodies); it closes far beyond the average without a long wick back; volume is visibly above recent bars. Then one confirmation: (a) a second candle also closes beyond the average, enter on that close; (b) price closes beyond the last swing low (short) or swing high (long); (c) after that break, price retests the level and rejects. No stop or target given. (0:17 to 0:23)
3. Death cross (EMA 50 below EMA 200) sells and golden cross buys. Shown only to advise against trading them mechanically. (0:23 to 0:28)
4. Stand aside. Flat average with price going both sides. In a broad range trade only the outer edges. Never trade an average alone. (0:15 to 0:16)

**Shown as proof**: historical examples on S&P 500 or US100 around the 2020 crash. No counts or win rates. The speaker says confluence will "improve our win rate" without a number.

**Tips and mistakes**:

- Do not believe cherry picked perfect bounces. An average is not a strict support line.
- Fast averages suit scalpers. Smoother ones such as ALMA suit breakout traders.

**Left to the eye**: trend clarity, slope, flag lines, "far" close, "elevated" volume, which swing to use.

## BEST Moving Average Indicator on TradingView (Settings & Strategy Guide) (Mind Math Money, 19 minutes)

Youtube `yfYC-UpVvD4`. Compares SMA, EMA, WMA, HMA and ALMA and gives a use for each. No full entry system.

**Concepts**:

- SMA, EMA, HMA, ALMA: as in `ADRTal_rWFk`. WMA: linearly declining weights, similar to EMA but jumpier. HMA is built from weighted averages with a square root length.
- Mean reversion: price stretched far from an average tends to return to it.
- Demonstration inputs for all five: length 100, source close (ALMA offset 0.85, sigma 6).

**The rules**:

1. Trend filter. Daily, weekly or 4H. Price holding above SMA 50 or 200 is an uptrend, below is a downtrend. (0:04)
2. EMA 9 or 21 on 5m, 15m, 1h, daily for short term momentum and swing pullbacks. (0:07)
3. WMA 10 on 5m for short term entries and crossovers. No second length given. (0:10)
4. HMA 21 on 1m, 5m, 15m crypto and forex for scalping turns. (0:12)
5. ALMA 50 (0.85, 6) on 4H as trend confirmation, dynamic support and mean reversion target. (0:15)
6. Stand aside in sideways, choppy markets. No stops or targets given for any use. (0:12, 0:14)

**Shown as proof**: chart illustrations only. No counts.

**Tips and mistakes**:

- Slow averages give fewer trades with possibly higher reward to risk; fast ones give more false signals (no measurement).
- Trade fast averages only on liquid assets to limit slippage.
- Tune ALMA offset and sigma per asset and timeframe.

**Left to the eye**: trending or choppy, whether price respects the line, ALMA tuning.

## Ichimoku Cloud Trading Strategy (Ichimoku Cloud TradingView Indicator) (Mind Math Money, 12 minutes)

Youtube `Ow0U7o5c0EM`. Ichimoku parts, one long setup and three setting profiles.

**Concepts**:

- Conversion line: midpoint of the 9 bar high and low. Base line: the same over 26. Leading span A: average of the two, shifted 26 forward. Leading span B: 52 bar midpoint, shifted 26 forward. Lagging span: close shifted 26 back, hidden here.
- Cloud green when span A is above span B, red otherwise. Thick cloud is strong support or resistance, thin is weak.
- Settings (conversion, base, span B, lagging): standard 9, 26, 52, 26. Fast or day trading 6, 13, 26, 26. Slow or swing 12, 24, 120, 26.

**The rules**:

1. Long. Any market, shown on BTC/USD 1H. Close above the cloud, cloud green, conversion above base. Enter when all three hold, confirmed by a structure or price action breakout (bullish pennant) with supporting volume. No stop, target or exit given. (0:07 to 0:09)

**Shown as proof**: one chart. No numbers.

**Tips and mistakes**:

- Do not trade line crosses alone. Faster settings mean more whipsaws.

**Left to the eye**: the pennant, how thick a cloud must be, how much volume.

## ATR Indicator Trading Strategy (+Special Settings), TradingView Indicator (Mind Math Money, 17 minutes)

Youtube `7S-Bse4fwk8`. ATR as a volatility measure and a breakout filter, with stop sizing.

**Concepts**:

- True range: the largest of high minus low, distance from high to previous close, distance from low to previous close. ATR (Wilder) averages it. It measures volatility, not direction.
- Default: length 14, smoothing RMA. Day trading and scalping (1m, 5m, 15m): 10 RMA, 7 RMA, or 7 EMA for the fastest. Long term: 20 or 50 RMA.
- Momentum candle: 2 to 3 times recent candles, or range at least 1.5 to 2 times ATR.

**The rules**:

1. ATR breakout. Any liquid market, shown on BTC/USD daily. Mark a horizontal level with several rejections. A candle closes through it and its high to low range is at least 2 times ATR(14) at that bar. Enter at that close. Stop 1.5 or 2 times ATR from entry. Target 2 to 1 on that stop, or 1 or 2 times ATR. Optional trail of 1.5 to 2 times ATR. (0:05, 0:07 to 0:13)

**Shown as proof**: one BTC daily example: ATR $2,576, threshold $5,152, candle range about $6,000, stop about $5,000 below entry near $71,000. No statistics.

**Tips and mistakes**:

- Never use ATR alone.
- ATR 7 with EMA reacts fast and gives more false breakouts.
- Avoid breakout or trend trades while ATR is below its usual level unless waiting for expansion.

**Left to the eye**: the level, 1.5 or 2 times, what ATR baseline counts as compressed.

## Parabolic SAR Trading Strategy & Best TradingView Indicator Settings (Mind Math Money, 19 minutes)

Youtube `1F4N1b4424s`. SAR flips as entries, pullbacks and trailing stops.

**Concepts**:

- SAR (Wilder): dots below price in an uptrend, above in a downtrend. A touch flips them. The acceleration factor tightens them as the trend runs.
- Settings (start, increment, maximum): standard 0.02, 0.02, 0.2. Fast 0.03, 0.03, 0.3. Slow 0.01, 0.01, 0.1.
- Filters: 50 or 200 EMA for direction; ADX above 20 to 25; RSI or Stochastic to avoid exhaustion.

**The rules**:

1. Long. Higher highs and lows or a resistance breakout, dots flip below price. Enter on that close, or wait 1 or 2 candles. Preferred: after the impulse, wait for a pullback toward the dots and a bullish engulfing. Stop just below the latest dot. (0:05 to 0:12)
2. Short. Mirror. Preferred: a bear flag breakdown or bearish engulfing near the dots. Stop just above the latest dot. (0:05, 0:13)
3. Exit. Move the stop to each new dot; exit when price touches it. (0:04, 0:06 to 0:07)
4. Stand aside in sideways markets or with ADX below 20 to 25. (0:02, 0:07, 0:11)

**Shown as proof**: one chart: US100 rose about 12% after an April flip. No statistics.

**Tips and mistakes**:

- Trading every flip is said to give net losses.

**Left to the eye**: trend or range, the pattern, waiting 0, 1 or 2 candles.

## BEST On Balance Volume Trading Strategy & Settings (OBV Indicator in TradingView) (Mind Math Money, 13 minutes)

Youtube `x5WApeLgOHo`. OBV calculation, trend confirmation, divergence and one confluence long.

**Concepts**:

- OBV: if close is above the previous close add the bar's volume, if below subtract it, if equal leave it unchanged. Only direction and swing points matter, not the value.
- Confirmation: price trend with OBV moving the same way is backed by volume. Price trending while OBV is flat or not following is weak and may reverse. A strong downtrend needs falling OBV.
- Bullish divergence: price lower low, OBV higher low. Bearish: price higher high, OBV lower high.
- Smoothing (advanced): a moving average on OBV, for example 20. OBV crossing above it is bullish momentum or breakout confirmation, crossing below is bearish. Indicator inputs shown: type None (MA or Bollinger Bands possible), length 14, BB standard deviation 2.
- Works better on stocks and crypto than forex, because forex volume is decentralized tick volume.

**The rules**:

1. OBV divergence at a retest, long. Shown on daily; said to work on any timeframe. A resistance level tested several times has broken; price pulls back to it as support. Price makes a lower low across two swing lows (about 1 month apart) while OBV makes a higher low. Enter on a bullish engulfing (or similar bullish candle) closing at or above support while the divergence is active. No stop or target given. (0:09 to 0:11)
2. OBV average cross, stated as a signal only. No entry, stop or target. (0:11 to 0:12)

**Shown as proof**: one hand picked chart. No numbers.

**Tips and mistakes**:

- Never trade OBV divergence alone. Use it with levels, structure and candles.

**Left to the eye**: zone thickness, which swing lows, stop and target.

## MASTER Volume Profile Trading in 71 Minutes (The Complete Course) (Mind Math Money, 72 minutes)

Youtube `8peJK-8BSQA`. Volume by price, its levels, profile types, and a rejection strategy.

**Concepts**:

- Volume profile: histogram of volume traded at each price over a chosen range. Normal volume is by time.
- POC: price row with the most volume, the fairest price.
- Value area: the range holding 70% of volume around the POC (50% for a tighter core). VAH is its top (resistance from below), VAL its bottom (support from above). Price chops inside it.
- HVN: any large volume peak; price stalls there and is drawn to it. LVN: a valley; price moves through fast, fastest between two HVNs.
- Naked POC: a POC price has not revisited. It is a target and magnet until traded through.
- Rejection: price dips into or past a level and closes back, with a long wick or reversal candle. At VAH or VAL it tends to send price back to the POC.
- Acceptance: consecutive closes beyond a level. It tends to lead to the next node or level.
- Profile trend: uptrend when each new value area or POC is higher than the last, downtrend when lower. One against the trend warns of an end or a range. A reversal needs at least two in a row the other way.
- Profile types: Fixed Range (hand picked start and end), Session (one per day, use 1m to 15m), Visible Range (changes with zoom and scroll), Periodic (each week or month).
- Settings: rows by number, row size 200 to 400 instead of the default (about 100 or less), volume Total, value area 70, extend right on, developing POC and value area off. Up and down splits are only a proxy from price movement.

**The rules**:

1. Anchoring. For a range, from the first candle of the consolidation to its last. For a swing, from swing low to swing high (or high to low), the same anchors as a Fibonacci retracement. Use only completed profiles, then extend POC, VAH and VAL to the right. (0:36, 0:39 to 0:41, 1:03)
2. Value area rejection, long. Shown on BTC/USD daily (also 5m). Profile a finished range or impulse. Wait for price to return to an extended level, for example VAL. Candles dip to or past it and close back above, with a piercing pattern, bullish engulfing or hammer. Extra confluence: bullish RSI(14) divergence between the swing lows. Enter at the open of the next bar. Stop past the rejection wick or swing low plus a buffer. Target 1 the range POC, target 2 VAH or a higher naked POC; or a fixed 2R or 3R (advised for beginners). Stated order: range, level, rejection, entry. (0:55, 1:02 to 1:09)
3. Acceptance. Closes beyond the value area point to a move to the next level. No entry, stop or target given. (0:47 to 0:48)
4. Do not buy or sell on a touch or with blind limit orders. Treat POC, VAH and VAL as zones. (1:00, 1:01)

**Shown as proof**: hand picked BTC charts. No statistics.

**Tips and mistakes**:

- Do not profile random areas, trade from Visible Range, or trade a profile still forming.
- The end of an uptrend often becomes a range before any downtrend.

**Left to the eye**: range and swing anchors (including whether to include spikes), zone width, stop buffer.

## TradingView Volume Footprint Chart (Best Settings & Trading Strategy) (Mind Math Money, 22 minutes)

Youtube `sagYBfVz5pM`. Footprint charts: buy and sell volume by price inside each bar. Needs bid and ask data, so it cannot be tested on OHLCV.

**Concepts**:

- Buying volume is market orders hitting the ask, selling volume is market orders hitting the bid. Delta is buying minus selling. Each bar also has total volume, a POC and a 70% value area.
- Settings: row size auto (ATR 14), type Delta, value area 70%, imbalance 300% (not explained). Needs a paid TradingView plan (Essential or Premium as noted).

**The rules**:

1. Breakout confirmation. Shown on BTC/USD daily. Resistance tested at least 3 or 4 times with higher lows into it. The breakout candle shows positive delta on most rows; a red row at the level must be followed by strong green above it. No stop or target given. (0:17 to 0:20)
2. Absorption. A down thrust or hammer with positive delta near the lows and at the POC: do not short, look for long. No entry, stop or target. (0:20 to 0:21)

**Shown as proof**: one BTC chart. No statistics.

**Tips and mistakes**:

- Do not use footprint on thin markets or alone.

**Left to the eye**: the resistance box, how large a delta is strong.
