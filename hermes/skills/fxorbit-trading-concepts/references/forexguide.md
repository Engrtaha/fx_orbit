# The Forex Guide channel: what it teaches, what it shows, what it measured

The owner asked for this channel on 2026-12-26 ("add this to your watch list too"): 130
videos, 92 hours, spoken in Urdu. A video model watched each video in parts of at most 25
minutes and wrote English notes with times; the notes were condensed by subject into the
16 files in `references/forexguide/`. All 130 videos are in this file (the last 14, five
short 2022 lessons and nine live New York session streams, were added on 2026-12-27).
Everything under "Measured" is ours: FX Orbit's
saved bars with tick volume, the app's costs, the court's pass mark.

Source: the part notes in `D:\social-lab\data\youtube\forexguide\`, the study
`D:\social-lab\scripts\study\forexguide.mjs`.

## The channel in one paragraph

A Pakistani course seller (classes in batches, a paid Discord group) teaching gold on
1-minute to 15-minute charts with what it calls a modified Volume Spread Analysis, and
around it the usual Smart Money vocabulary (order blocks, fair value gaps, liquidity,
sessions) and an RSI series. One play carries the channel: the **climactic action bar**
(CAB). In a pullback, the bar with the highest volume and a wide range is marked at its
high and low. Price sweeps the low, then a "momentum" candle closes above the high on
less volume than the CAB: buy that close, stop under the sweep, target the prior swing
high or 1:2. Sells are the mirror. Every other VSA signal it teaches is a way of reading
the same few bars: no supply, effort against result, shakeout, two bar reversal,
absorption. Its one rule that differs from the textbooks: **a breakout must come on low
volume; a high-volume break is called a trap.**

## The files

| File | Videos | What is in it |
|---|---|---|
| `01-vsa-core.md` | 12 | effort against result, no supply and no demand, absorption, the three CAB scenarios, "Gold Supreme" |
| `02-vsa-setups-gold.md` | 12 | 1-minute gold scalps, the Wyckoff rally pattern (double sweep), two bar reversal, the sandwich pattern |
| `03-rsi-order-blocks.md` | 12 | RSI trend line breaks, divergence with the EMA 5 or the RSI's own average, order blocks filtered by volume |
| `04-power-of-three-timeframes.md` | 7 | structure, level marking, confirmations, timeframe pairs, top-down analysis |
| `05-power-of-four-ict-liquidity.md` | 9 | session liquidity, seven ICT concepts, fake breakouts, the sandwich |
| `06-structure-level-marking.md` | 5 | long sessions on structure, levels, the Quasimodo, risk |
| `07-risk-prop-firms.md` | 12 | lot size, drawdown, funded accounts, risk a trade |
| `08-podcasts.md` | 6 | interviews and podcasts |
| `09-psychology-journey.md` | 17 | psychology, mistakes, his own losses, community announcements |
| `10-roadmap-classes.md` | 7 | orientation and first classes of course batches |
| `11-live-batches-a.md` to `13-live-batches-c.md` | 17 | recorded live classes: the same rules, with questions |
| `14-short-lessons-streams-a.md` | 8 | the 5-minute "sharp wave" gold scalp, candle patterns, Fibonacci, TradingView, forex basics; three live New York streams |
| `15-streams-b.md`, `16-streams-c.md` | 6 | live New York streams on gold: the "trigger line" of the session's loudest bar, news scalps, trades on camera |

## What the videos show as proof

Counted from the video model's notes; nothing here is audited.

- **The claim**, in nearly every class: 80% to 95% winners, "up to 99%", a stop that is
  "100% safe", "no losing week in a year and a half", 15% to 25% a month.
- **The one log that is counted on camera**: his March 2026 live month, 21 trades, 9
  targets, 11 stops, 1 break-even, +1,120 pips (`mu9v2gzhMDU`). That is 43% winners. The
  same channel's "Why 90% of traders fail" video opens with that losing stretch after
  "two to three profitable years".
- **A week reviewed on a chart**: 24 setups, 22 winners, 9 to 13 September 2024
  (`c8LcGA1kBeA`); and "393 trades, 315 wins, 80.15%" stated twice with no list
  (`NR7ReNPsZa0`, `SnfFewUovHM`). A six-year backtest is "under way, two years done", no
  result shown.
- **The nine live New York streams** (21 hours, 2023): the notes confirm an order in
  four of them, 12 trades in all: 5 won, 3 lost, 1 break-even, 3 with no outcome
  stated. Four of the 12 come from an account history shown at the end of one stream
  (two wins of $167.00 and $43.80 on 0.50 and 0.10 lot, two 10-pip stops), not from
  entries watched live. Five streams show levels and position tools and no order. On
  the same streams: "80 wins in 100 trades" (`iM6lmmmcOWs`), "75% to 85% accuracy"
  (`cPw9EqUgKNo`), "70 to 80 of 100" for the news scalp (`rSsVNFfyLE8`). No account
  balance is shown in any of them.
- **Everything else** is a chart picked after the fact, shown as a winner: about 75
  examples across the first 116 videos against about 5 losses.
- **His own losses**: 3,400,000 rupees (about $12,000) in one day, told in two videos;
  gold buys held with no stop in another.
- No definition anywhere of "ultra high" volume, "wide", "narrow", "momentum" or the
  zone. Two bar reversal volume, the number of sweeps needed and the stop size differ
  between classes.

## Measured (the thirty-third study, 2026-12-27)

`forexguide.mjs`: 40 lines, each as a buy on the bars and as a sell on the bars upside
down, on 15-minute bars (two years), 1-hour (five) and 4-hour (eight) of the 20 markets
whose saved bars carry volume (gold, silver, three US indices, eight currency pairs,
seven coins), and gold alone. 240 cells. Average R a trade after the app's costs, trades
in brackets. Where the teacher says "by eye" the choice is ours: ultra-high volume =
twice the 20-bar average and the highest of 20 bars; wide = one ATR; a CAB stays live 20
bars; "at a level" = a 20-bar low; the trend = the close against the 200-bar SMA; entry
on the close of the signal bar; a sharp wave = 2 to 7 bars covering two ATR, its loudest
bar at twice the 20-bar average; the session = 07 to 21 UTC; a retest = within 10 bars,
a close back beyond the line. His hand-picked zone is not modelled.

| Line | 15m, 20 markets | 15m, gold | 1H, 20 markets | 1H, gold | 4H, 20 markets | 4H, gold |
|---|---|---|---|---|---|---|
| CAB low swept, close back above it on less volume, target the CAB high | -0.42R (14,647) | -0.06R (736) | -0.27R (12,221) | -0.07R (712) | -0.24R (4,320) | -0.41R (205) |
| the same entry, 2R | -0.38R (17,728) | -0.14R (904) | -0.26R (14,060) | -0.05R (819) | -0.19R (4,771) | -0.24R (227) |
| **CAB low swept, then a close above its high on less volume, 2R** (the core play) | -0.15R (7,254) | -0.06R (373) | -0.09R (4,874) | +0.03R (272) | -0.01R (1,723) | +0.04R (68) |
| of it: the sweep was a wick only ("scenario 2") | -0.18R (4,100) | -0.19R (209) | -0.10R (3,155) | -0.01R (178) | -0.06R (889) | +0.12R (33) |
| of it: the sweep closed under the low ("scenario 3") | -0.15R (3,902) | -0.03R (206) | -0.08R (2,220) | +0.07R (117) | -0.02R (1,016) | -0.07R (40) |
| of it: break bar on half the CAB volume or less | -0.19R (2,473) | -0.08R (137) | -0.08R (2,661) | +0.11R (151) | -0.05R (948) | -0.07R (26) |
| core, no target: out after two closes under the EMA 9 | -0.18R (8,788) | -0.11R (449) | -0.12R (5,907) | -0.02R (324) | -0.03R (2,138) | +0.04R (83) |
| of it: CAB above the 200-bar SMA (a pullback in an uptrend) | -0.15R (3,216) | -0.04R (166) | -0.12R (2,105) | +0.03R (118) | -0.07R (774) | -0.32R (24) |
| core with 3R | -0.18R (6,712) | -0.08R (354) | -0.09R (4,519) | +0.04R (257) | +0.00R (1,576) | +0.10R (65) |
| core with 1R | -0.17R (8,062) | -0.11R (417) | -0.08R (5,448) | -0.03R (298) | -0.03R (1,945) | -0.03R (77) |
| core with 0.6R ("100 pips for a 150-pip stop") | -0.17R (8,492) | -0.07R (440) | -0.08R (5,726) | -0.01R (312) | -0.03R (2,045) | -0.07R (80) |
| of it: entered 07 to 09 or 12 to 17 UTC (his hours) | -0.17R (3,656) | -0.14R (202) | -0.10R (1,797) | -0.14R (105) | none | none |
| CAB high broken with no sweep ("scenario 1") | -0.18R (5,846) | +0.11R (286) | -0.18R (4,672) | +0.07R (277) | -0.01R (1,484) | -0.12R (67) |
| control: widest red bar, volume never read, same play | -0.12R (8,664) | -0.01R (540) | -0.10R (4,521) | +0.02R (264) | -0.05R (1,867) | -0.13R (103) |
| effort against result at a 20-bar low, 3R | -0.35R (5,546) | -0.13R (335) | -0.20R (4,746) | -0.15R (219) | -0.10R (1,024) | -0.28R (63) |
| effort against result anywhere, 3R | -0.41R (12,073) | -0.09R (652) | -0.22R (9,492) | -0.05R (423) | -0.17R (2,175) | -0.34R (137) |
| control: the same bar on less volume, 3R | -0.45R (27,546) | -0.10R (1,676) | -0.33R (19,233) | -0.13R (1,064) | -0.24R (7,648) | -0.17R (366) |
| close above a swing high on LESS volume than the bars that made it | -0.19R (7,342) | -0.04R (473) | -0.10R (4,095) | +0.06R (235) | -0.02R (2,288) | +0.06R (122) |
| the same break on MORE volume (his "trap") | -0.13R (7,379) | -0.04R (445) | -0.09R (4,575) | +0.09R (249) | -0.01R (1,510) | +0.03R (89) |
| no supply bar, its low swept, its high broken | -0.27R (10,554) | +0.01R (676) | -0.20R (10,136) | +0.07R (606) | -0.06R (4,501) | +0.01R (244) |
| no supply bar, its high broken within 5 bars | -0.32R (12,491) | -0.01R (784) | -0.25R (11,497) | +0.02R (731) | -0.10R (5,398) | -0.02R (288) |
| two bar reversal, engulfing bar on LESS volume | -0.22R (3,450) | +0.04R (212) | -0.21R (1,991) | -0.18R (101) | -0.05R (683) | +0.20R (22) |
| two bar reversal, engulfing bar on MORE volume | -0.17R (2,048) | -0.01R (115) | -0.09R (1,816) | +0.01R (98) | -0.02R (398) | +0.00R (33) |
| fast fake breakout (loud close out, quiet close back within 4 bars) | -0.27R (6,351) | -0.17R (313) | -0.16R (4,621) | +0.00R (231) | -0.12R (1,551) | -0.04R (50) |
| sandwich, buy the return to the doji | -0.28R (3,633) | -0.03R (207) | -0.13R (2,027) | -0.09R (151) | -0.02R (816) | +0.20R (48) |
| sandwich, buy the third bar's close | -0.20R (4,338) | +0.03R (271) | -0.07R (2,592) | +0.05R (178) | +0.05R (998) | +0.32R (67) |
| RSI line break after RSI 25, close over the EMA 9 | -0.16R (2,036) | -0.13R (129) | -0.12R (1,440) | -0.09R (95) | -0.00R (632) | -0.14R (46) |
| RSI line break at the EMA 100/200 in a trend | -0.22R (7,901) | +0.01R (443) | -0.14R (5,075) | +0.12R (283) | +0.03R (2,123) | +0.20R (111) |
| RSI line break on the trend side of the SMA 200 | -0.25R (15,958) | +0.07R (1,000) | -0.13R (10,512) | +0.09R (612) | -0.01R (4,312) | +0.21R (231) |
| RSI divergence, in on the close over the EMA 5 | -0.23R (2,564) | -0.13R (156) | -0.19R (2,136) | +0.06R (123) | -0.15R (879) | -0.18R (46) |
| Asian low pierced on twice the volume, the bar's high broken | -0.21R (4,171) | -0.25R (176) | -0.09R (4,970) | -0.10R (288) | none | none |
| New York: close above the session's loudest red bar, one a day | -0.18R (6,683) | -0.03R (417) | -0.16R (7,142) | +0.13R (427) | none | none |
| sharp wave on ultra-high volume, first opposite bar on 70% of it, target the wave origin | -0.27R (5,954) | -0.10R (350) | -0.16R (3,284) | -0.01R (142) | -0.09R (571) | +0.17R (30) |
| the same entry, 2R | -0.23R (7,447) | -0.10R (411) | -0.12R (4,540) | +0.21R (195) | -0.08R (755) | +0.24R (43) |
| of it: at the London or New York open (07 to 09, 12 to 14 UTC) | -0.22R (2,635) | -0.18R (130) | -0.13R (618) | +0.24R (28) | none | none |
| the same wave, the opposite bar on UNDER 70% of the volume (he stands aside) | -0.36R (6,405) | -0.19R (303) | -0.22R (6,150) | -0.00R (317) | -0.12R (3,378) | -0.19R (142) |
| control: the same wave and bar, volume never read | -0.37R (62,738) | -0.13R (3,979) | -0.23R (41,604) | -0.08R (2,451) | -0.17R (19,049) | -0.09R (1,079) |
| trigger line: close beyond the session's loudest bar, stop at its other end | -0.22R (21,370) | -0.05R (1,556) | -0.14R (20,706) | -0.02R (1,267) | none | none |
| trigger line retested within 10 bars and rejected, stop past the retest bar | -0.45R (14,335) | -0.16R (937) | -0.38R (11,036) | -0.22R (618) | none | none |
| anchor: the loudest bar of 300, its line broken then retested | -0.42R (3,370) | -0.28R (211) | -0.30R (2,239) | +0.02R (126) | -0.17R (1,091) | +0.15R (55) |

**No cell passes** (60 trades, t of 2.5, both halves, four of five periods, the latest
30%). What the table says:

1. **The core play wins a third of the time at 1:2**: 33% to 36% on every timeframe, on
   gold and on the pool, where 33% is break-even before costs. Before costs it is zero:
   +0.005R on 15-minute bars over 7,254 trades, 0.00R on 1-hour, +0.05R on 4-hour (t 1.4).
   The costs are the whole result.
2. **A high win rate can be bought with a small target, not with the setup.** With a
   target of 0.6 times the stop (his "100 pips for a 150-pip stop") the core play wins
   60% to 64%, where 62.5% is break-even: -0.07R on gold 15-minute, -0.17R pooled.
   Nothing reaches 80%.
3. **The volume reading adds nothing.** The same play on the widest red bar with volume
   never looked at: -0.12R against -0.15R on 15-minute bars, -0.10R against -0.09R on
   1-hour. Effort against result (more volume on the reversal bar) against the same bar
   on less volume: both lose. The wick-only sweep and the closing sweep ("scenario 2"
   and "3") are the same; the break with no sweep ("scenario 1", which he says to skip)
   is no worse on gold.
4. **"A breakout must be on low volume" is backwards, if anything.** A close above a
   swing high on less volume than the bars that made it: -0.19R on 15-minute bars,
   -0.10R on 1-hour. The same break on more volume: -0.13R, -0.09R. Before costs the
   low-volume break is below zero (-0.045R, t -2.8) and the loud one is not (+0.005R). The two bar
   reversal says the same: the engulfing bar on less volume -0.22R, on more -0.17R.
5. **His hours do not help.** The core play entered 07 to 09 or 12 to 17 UTC (his 12 to
   14 and 17 to 22 Pakistan time): -0.17R on 15-minute bars against -0.15R for all hours.
6. **No supply, the sandwich, the fake breakout, the session sweep, RSI divergence with
   the EMA 5**: -0.06R to -0.32R pooled; on gold between -0.25R and +0.32R, none near the pass mark
   (largest t 1.7, on 67 trades).
7. **The 5-minute "sharp wave" scalp** (`ub_zumAib_E`, measured on 15-minute bars and
   up): 32% to 34% winners at 1:2, -0.23R pooled on 15-minute bars, -0.10R on gold.
   Before costs it is zero (-0.004R over 7,447 trades), and so is the version he says
   to skip, the opposite bar on under 70% of the wave's volume (+0.004R). After costs
   the skipped version is worse (-0.36R) only because a quiet bar is a small bar and the
   stop is tighter. Aiming at the wave's origin in place of 2R: 40% winners, -0.27R.
   His session opens: -0.22R. Gold's 1-hour bars stand out (+0.21R, 195 trades, t 1.9;
   buys +0.32R, t 2.3), under the pass mark and one cell of many.
8. **The "trigger line" of the live streams** (the high and low of the session's
   loudest bar): a close beyond it makes -0.22R on 15-minute bars and -0.14R on 1-hour,
   a third winners. The retest entry he prefers, with its tight stop behind the retest
   bar, is the worst line in the study: -0.45R and -0.38R pooled, -0.16R and -0.22R on
   gold, below zero before costs too (-0.06R, t -5.3; -0.10R, t -7.2). The "anchor"
   version on the loudest bar of 300: -0.42R, -0.30R, -0.17R.

### One cell worth following: the RSI line on gold's 4-hour chart, buys only

Split by side, one gold cell passes the court: above the 200-bar SMA, RSI 14 closes
over the falling line through its last two peaks, buy the close, stop under the 10-bar
low, 2R (`aeWiIohA1Ow`, `oGOu93YYJuI`). 128 trades in eight years, 52% winners, +0.48R,
t 3.7, every year from 2019 to 2026 positive.

Against it: it is one cell of 240 split by side; gold went up 2.9 times in those years,
and the sells of the same rule lost (-0.13R, 103 trades); any up-close above the 200-bar
SMA with the same stop and target made +0.19R (186 trades, t 1.7, four years of eight
positive), so about 0.3R is the trigger's and the rest is gold; on 1-hour bars the rule
(+0.15R) is no better than that plain trend buy (+0.16R), and on 15-minute bars it is
+0.06R. Found, not proven. On the forward test as `fg-rsi-line-4h`; no book armed.

Forward test (43 rules): `fg-climax-15m` (the core play on gold's 15-minute bars, both
ways; two years: 373 trades, 33% winners, -0.06R), `fg-rsi-line-4h`, `fg-wave-15m` (the
sharp wave, gold 15-minute, both ways: 411 trades, 32%, -0.10R) and `fg-trigger-15m`
(the trigger line retest, gold 15-minute, both ways: 937 trades, 31%, -0.16R).

### Not measured, and why

- **1-minute to 5-minute bars**, where most of his trades are: the saved bars with
  volume stop at 15 minutes. Costs weigh more there, not less: the stop
  shrinks and the spread does not.
- **The zone** he picks by hand before any of this (an order block, a gap, the 50% to
  61.8% pocket): order blocks, gaps and Fibonacci pockets were measured alone in topics
  3, 7 and 8, and lose.
- **Pre-news entries** ("volume shows the direction 10 to 20 seconds before a release"):
  needs ticks and a calendar. Do not trade it.
- **Broker tick volume**: his is OANDA's, ours Dukascopy's. Tick counts differ by feed;
  the ranking of bars by volume mostly does not.
- **The news rules of the streams** (the second 1-minute bar after a release pierces or
  closes beyond the first; sell the retest from bar 3): need 1-minute bars with volume
  and a calendar.
- **The scalp's exit** (half off at 2R, stop to entry, the rest to the wave's origin):
  the bench takes one exit a trade; the 2R line and the origin line stand either side
  of it and both lose.

## What the desk takes

1. Nothing to trade from the channel's own play. It is a break of a bar's high after a
   poke under its low: one third winners at 1:2, zero before costs.
2. Tick volume on a 15-minute or 1-hour bar does not tell a true break from a trap, in
   either direction. Never write "low volume, so the breakout is safe" or "high volume,
   so it is a trap" in a plan. The same goes for a line drawn at the loudest bar's high
   or low: a break of it, or a retest of it, is no better than any other level. (The playlist's opposite claim, volume confirms a
   breakout, held only as a weak daily effect: topic 4.)
3. A win rate quoted without the target and the stop is not a number. Ask what the
   target is in R: 60% winners at 0.6R loses money.
4. One counted live month (43%) outweighs every "95%" said in class. Nine live streams
   add 12 confirmed trades: 5 won, 3 lost, 1 flat, 3 never resolved on camera.
5. On gold's 4-hour chart an RSI line break above the 200-bar SMA may be named in a plan
   as found, not proven, long only.
6. Never follow the sizing in the podcasts: no-stop gold holds, 4% on "high
   probability" setups, 10% to 25% on side accounts. The app's limits stand (0.5% a
   trade, 2% a day).
