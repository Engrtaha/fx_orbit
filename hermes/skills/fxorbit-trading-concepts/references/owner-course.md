# The owner's course notes (ICT lectures 1-11, weekly profile, SNR levels)

Given by the owner on 2026-12-26 in a mix of English and Roman Urdu, with the request to
learn and use them. This is a faithful English rendering, lecture by lecture, in the
owner's order. Where a line could be read two ways the reading taken is marked **(read
as)**. All clock times are New York time. What each rule did on FX Orbit's bars is in
the last section and in topic 6 of `SKILL.md`.

## Lecture 1: the frame

1. Price is pre-defined and repeats. The mechanism is called IPDA, the interbank price
   delivery algorithm. ICT concepts are built on IPDA. In ICT, time comes first, then price.
2. IPDA does two jobs: it generates liquidity and hunts it, and it creates a price
   imbalance and rebalances it.
3. Price action (the classic school) is all about patterns and support and resistance.
4. PD array stands for premium and discount array.
5. Once a leg is found, draw a Fibonacci on it: buy below 0.5, sell above 0.5.
6. ICT traders wait either for a reversal or for a retracement.
7. Inside the discount and premium zones are levels price reacts from: the OTE, optimal
   trade entry.
8. Wicks are noise; the body tells the story.
9. Fib levels: 0, 0.5, 0.62, 0.705, 0.79, 1. The "sniper" entries are 0.705 and 0.79.
10. On Monday ICT traders mostly trade time, not price.

## Lecture 2: order block and fair value gap

1. Order block: the opposite-colour candles at the origin of a leg (for a leg from its low
   to its high, the down candles at the low). This kind works most.
2. The last two or three such candles are the order block.
3. If the wick is small include it; otherwise mark the body only.
4. Breaker block: a failed order block. A bearish one that fails turns bullish.
5. FVG, also called imbalance: the gap inside three candles.
6. It acts as a magnet; the market tries to fill it.
7. The FVG matters more than the order block. Look for FVGs on the higher timeframe and
   order blocks on the lower.
8. Top-down analysis: direction from the PD arrays of 1W, 1D, 4H and 1H; entry on 15m, 5m, 1m.
9. With more than one FVG in a leg, use the OTE and look for the unfilled FVG.
10. The most important region is the sniper region of the OTE.

## Lecture 3: more arrays

1. An inverse FVG (IFVG) is a failed FVG.
2. BPR, balanced price range: where two FVGs overlap. Price taps the top of the region,
   then goes with the trend.
3. Vacuum block: appears on important news, or as a gap up or down at the open of a day,
   session, week or month.
4. It must be filled.

## Lecture 4: liquidity

1. Two kinds of liquidity: time based and price based.
2. Buy-side liquidity is above the highs, sell-side below the lows.
3. Internal liquidity: the FVGs.
4. External liquidity: the buy-side and sell-side pools (BSL, SSL).
5. Price moves from external to internal liquidity, then from internal to external.
6. A liquidity pool is where most retail stop losses rest.
7. The IFVG is the most important array and the first sign of a trend reversal.
8. An IFVG becomes very strong once price closes beyond it.

## Lecture 5: sequence of entries

1. An FVG with an order block on it: price taps there and the trend continues.
2. A fresh change of structure is an MSS (market structure shift); on it sits an IFVG.
3. First entry at the IFVG, then at the next PD array, then the next. Only three are respected.

## Lecture 6: reversals and targets

1. Reversals can be traded effectively.
2. When the previous day's high or low, or a session's liquidity, is raided, that is the trade.
3. CISD: change in the state of delivery (used when trading time).
4. Targets from the standard deviation projection on the fib: -2 and -2.5 for a 15m
   setup, -4 for a 1H setup.

## Lecture 7: sessions and two models

1. Order flow shows which PD array will be respected.
2. Asia ranges and builds liquidity, London manipulates, New York makes the real move.
3. Unicorn model: a breaker block and an FVG overlap; trade from there toward one side's liquidity.
4. Asian model: enter at 20:00, hold until 22:00, and close by 22:20 whether the target
   was hit or not **(read as: the note says "2:20pm"; taken as 22:20)**. First let the
   sell-side liquidity be taken, then use the entry model.

## Lecture 8: London and the New York opens

1. London: play the trade from 03:00 and close at 04:00 whatever happens. "Missing order
   flow" means the PD arrays were not being respected: wait until one is respected, then
   target the next. This is the reversal silver bullet of London.
2. Continuation London silver bullet: when the market is already respecting its PD arrays,
   a tap of any PD array sends it to the next.
3. On a high-impact news or event day: the big move comes in Asia, London manipulates or
   ranges, and in New York the liquidity is traded.
4. When London takes Asia's low, price then goes to Asia's high.
5. New York 00:00 is the true day open: above that line sell, below it buy.
6. London lunch, 05:00 to 07:00: no new trade. A running trade is left running.
7. New York is the most important session: 07:00 pre-open, 08:30 start, 09:30 equity open
   (the most important time). These opens work like premium and discount: above all of
   them sell, below all of them buy, targeting the next PD array. Above or below 09:30
   alone also counts. Close by 12:00 whether or not the target was hit.
8. If the major liquidity has already been taken, New York makes no move: a range.

## Lecture 9: macros and the equity open

1. A macro is the last 10 and the first 10 minutes of an hour.
2. New York macros: M1 08:50-09:10, M2 09:50-10:10 (the most important), M3 10:50-11:10,
   M4 11:50-12:10. In them the market goes for internal or external liquidity.
3. Equity open model, purely time based: enter at 09:30, exit at 10:00. Higher timeframe
   for the picture, order flow on 15m and 5m, execution on 1m. Target the opposing
   liquidity or a higher-timeframe PD array.
4. The first FVG formed after the equity open on the 1m chart is the first presented FVG
   (1-PFVG). It is the focal point until 15:45 and can be used in the equity open model.
   Do not take it from the 09:30 candle itself: take the one above or below it. Wait for
   its inversion; whichever way it inverts, target the opposing liquidity. Not after 15:45.
5. In New York trade only the morning: 08:30 to 12:00. No trade from 12:00 to 16:30.
6. The high of the previous New York session's 07:00 candle is time-based liquidity.

## Lecture 10: the New York silver bullet, CRT

1. New York silver bullet: 10:00 to 11:00, the same as London's (reversal and continuation).
2. PD arrays on 1M, 1W, 1D, 4H, 1H; execution and refinement on 15m, 5m, 1m.
3. CRT, candle range theory: in a downtrend, when the present day's candle takes the
   previous candle's liquidity (its high), target the previous candle's low: sell that day.
4. Bias comes from liquidity, the PD arrays, and structure on 15m and 5m.
5. An ICT trade lasts 90 minutes to 2 hours at most.
6. 09:30 to 11:00 is the best time when trading time.

## Lecture 11: putting it together

1. Order flow from the higher to the lower timeframe, refined on 15m and 5m, entry on 1m,
   traded in New York.
2. If the market is above the 08:30 or 09:30 open, look at the 1H and 4H PD array above:
   when price taps it and shows an inversion, sell toward the opposite side's liquidity.
   The mirror below. Mostly on news days.
3. On FOMC days watch 07:00 and 08:30: the manipulation happens there.
4. Price taps an IFVG; under it is an order block; under that, inside the order block, a
   propulsion block from which the market runs fast with its trend.

## The weekly profile

- If Monday sells, Tuesday and Wednesday sell too, in the New York session as well; the
  mirror if Monday buys.
- Thursday: New York still sells, but only until M3 starts (10:50); then bullish for the
  rest of the day. M3 and M4 are the reversal on Thursday. Put another way: on Thursday
  the sell comes first, and from the end of M2 it buys up to the next FVG above.
- Friday: sell in the New York session, buy in London.
- If the major liquidity is taken in the Asian session, New York's M1 and M2 sell and M3
  and M4 buy, following the PD arrays.
- After 10:45 take the longer holds on Thursday and Friday. On the other days trade
  London or Asia only, not New York's M3 and M4.
- Thursday: a long buy around 13:00. Friday: a reversal to the buy side around 14:00.

**(read as)** the Thursday and Friday lines describe a week that began with Monday selling.

## SNR (support and resistance levels)

**Types**

1. **A level** = resistance: at the level a green candle, then a red candle (the peak of an A).
2. **V level** = support: a red candle, then a green candle.
3. **G level** = gap level: two consecutive green candles; the price where the first closes
   and the second opens is the level (the mirror with two red candles). Price is expected
   to come back to it and reject, that is, follow the trend. Only count it when the second
   candle closes above the first candle (below, for sells).
4. **QM** (Quasimodo): left shoulder, QML, QMR, QMS.

**Fresh and unfresh**

- Fresh level: price has not come back to it yet.
- Unfresh level: price has come back; it can still react.
- Fresh, type 2: if a candle forms in the direction of the level, it still counts as fresh.

**Using a level**

- On a daily, 4H or 1H level: check for a rejection, then go to a lower timeframe and wait
  for the external breakout.
- Going two timeframes lower (from daily, 4H is one lower and 1H two): a wick breakout does
  not count, only a body breakout. That is for accuracy.
- Shift to the lower timeframe once a candle body has closed beyond the level.
- One breakout is good; two are better.
- Pick the gap level that broke an A or V level.
- Refine down to 15m at the lowest (daily, 4H, 1H, 30m, 15m), mark the entry zone, stop
  just beyond the zone: 30 to 40 pips.
- Refine when there is one confirmation. With two (a close beyond the previous candle,
  the breakout, and an inversion of an FVG) enter directly: price will shoot.
- A real trendline: the market taps it, moves (engulfing the previous candle), and the V
  level breaks.
- The rejection is read on H4 and H1; the breakout on 30m, 15m or H1.
- Rare case, or scalping: rejection on 30m, breakout on 5m.
- For a quick trade mark the wicks on 15m.

## What was measured for these rules

See topic 6 of `SKILL.md` ("The owner's course") and the twenty-fifth study in
`src/data/rules.js`. Script: `D:\social-lab\scripts\study\course.mjs`.
