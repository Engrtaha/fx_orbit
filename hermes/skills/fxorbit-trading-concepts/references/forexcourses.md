# Five Urdu and Hindi forex courses for beginners: what they teach, what they show, what it measured

The owner sent three playlists and two single videos on 2026-12-27: 92 videos, 34 hours,
spoken in Urdu or Hindi. A video model watched each video in parts of at most 25 minutes
and wrote English notes with times; the notes were condensed into the 9 files in
`references/forexcourses/`. Everything under "Measured" is ours: FX Orbit's saved bars,
the app's costs, the court's pass mark.

Source: the part notes in `D:\social-lab\data\youtube\forexcourses\`, the list
`forexcourses.json` there (each video with its playlist), the study
`D:\social-lab\scripts\study\forexcourses.mjs`.

## The five sources

| File | Source | Videos | What is in it |
|---|---|---|---|
| `01-urdu-course-basics-brokers.md` | "Complete Forex Trading Video Course in Urdu" (2020), part 1 | 18 | what forex is, MetaTrader 4, pairs, sessions, chart types, broker types, two "proof" videos |
| `02-urdu-course-indicators.md` | the same playlist, part 2 | 21 | support and resistance, trend lines, channels, one indicator a video: SAR, Stochastic, ADX, RSI, Bollinger, MACD, moving averages, Ichimoku, a private "round price" ribbon |
| `03-urdu-course-strategies.md` | the same playlist, part 3 (2025 videos) | 12 | stop placement, EMA 20/50 cross, a Supertrend variant, the 44 SMA, a journal, Fibonacci, a gold scalp, TradingView |
| `04-forexlancer-a.md`, `05-forexlancer-b.md` | "Forex Trading Complete Course in Urdu 2025" (Forexlancer) | 15 | account opening, pips, leverage, margin, lot size, candles, pending orders, "top 5 indicators", broker models |
| `06-zero-to-hero.md` | "Forex Trading for Beginners: Zero to Hero" (2026), lessons 0.1 to 5.2 | 24 | who loses and why, scams, brokers, pips, lot size, costs, leverage, margin call, legality, MT5 |
| `07-jaffery-course.md` | Shafique Jaffery, one 92-minute course | 1 | MT5, "top and bottom confirmation" by a pivot candle, volume read by eye |
| `08-p4-course-a.md`, `09-p4-course-b.md` | P4 Provider, one 9.1-hour course | 1 | platform, orders, risk, news, structure, then VSA and a 5-minute gold strategy on a "trigger bar" |

One video of the first playlist (`6MFzBxUIXsE`, "3 types of analysis") reached the model
with no spoken commentary; it is not in the notes.

## In one paragraph

Four of the five are broker funnels with a course wrapped around them: most of the
hours go to opening and verifying an account, deposits, MetaTrader menus, pips, lots and
margin, and each pushes a broker sign-up (Exness in four, XM in two). The trading rules
are the textbook indicator defaults, usually with no stop and no target. The exception
is "Zero to Hero": it sells no broker, cites regulators' loss figures, and its lessons on
cost, leverage and margin call are correct and worth reading. The 9-hour course ends in
the same volume play as The Forex Guide (a "trigger bar", then a close beyond it on lower
volume): see `references/forexguide.md` for what that measured.

## What the videos show as proof

Counted from the video model's notes; nothing here is audited.

- **No course shows a record.** No backtest, no log, no losing trade taken live.
- **"Live earning proof of $3,500 in a single day"** (`BiyPDItJ1xE`): one MetaTrader
  screen, two crude oil buys opened the day before, about $3,500 of open profit on a
  $10,000 balance, never closed on camera, a stop so far away it is no stop, demo or
  real not said.
- **"Live proof $58"** (`TjDTXhBrcpc`): a $58 withdrawal from a broker to a wallet. It
  shows a transfer, not a trading result.
- **A day of gold scalps** (`YORsm5U6Y3U`): 8 closed trades, all positive, about $2,100,
  at up to 2 lots on about $30,000 with no hard stop.
- **The 9-hour course**: "94% accurate signals", "94% to 95% for all students", a
  student journal of 25 trades with 21 wins, a group's 13 spot trades with 10 wins. Three
  replayed gold wins. No list behind any of it.
- **Said, never shown**: RSI with a candle "wins 80% to 90%" (`_pYC7E5lG_E`); resistance
  2 "reverses to support 2 with a 90% chance" (`w-6MdgW5ays`); "$100 a day", "100%
  positive trade", retests that pay "1:10 to 1:15".
- **The 44 moving average "two-month experiment"** (`ydEZWg0I6a8`): the notes hold no
  result at all, only the advice to test 100 trades first.
- **The one set of sourced numbers** ("Zero to Hero"): 74% to 89% of retail accounts
  lose (the European regulator's range); 43 million EUR/USD trades at one broker, 61%
  winners, +48 pips on a winner against -83 on a loser, about -3 pips a trade; a 1.5-pip
  cost lifts the break-even win rate at 1:2 from 33% to 43% on a 5-pip stop and to 34%
  on a 50-pip stop. The sums check out.

## Measured (the thirty-fourth study, 2026-12-27)

`forexcourses.mjs`: 19 lines, each as a buy on the bars and as a sell on the bars upside
down, on 1-hour, 4-hour and daily bars (15-minute too for the candle and volume rules) of
48 markets, and gold alone: 120 cells. Average R a trade after the app's costs, trades in
brackets. Only rules that differ from what the handbook already measured are here; the
rest (RSI 30/70, MACD, Bollinger 20, Ichimoku, EMA 20/50, 50/200, candle patterns,
support and resistance, Fibonacci) are in topics 3 to 5. Where a video gives no stop or
target the choice is ours and is named.

| Line | 1H, 48 markets | 4H | 1D | Gold 1H | Gold 4H | Gold 1D |
|---|---|---|---|---|---|---|
| **SMA 44 pullback**: above a rising SMA 44, a green bar dips to it, its high is broken, stop under it, 2R | -0.23R (5,676) | -0.11R (2,235) | -0.13R (2,333) | +0.00R (340) | +0.19R (120) | -0.14R (53) |
| the same, 3R | -0.26R (5,340) | -0.11R (2,105) | -0.17R (2,190) | +0.01R (311) | +0.36R (113) | +0.10R (52) |
| of it: RSI 14 between 40 and 50 at the test (his filter) | -0.28R (1,696) | -0.17R (734) | -0.18R (671) | -0.16R (112) | +0.07R (37) | +0.06R (14) |
| control: the same pullback on the SMA 50 | -0.25R (5,149) | -0.10R (2,104) | -0.12R (2,117) | -0.01R (311) | -0.02R (115) | -0.25R (49) |
| **Supertrend 12/4.5** turns green: in at the close, stop under its line, out when it turns red | -0.04R (7,151) | +0.01R (3,017) | -0.04R (2,587) | +0.05R (413) | +0.14R (168) | +0.18R (64) |
| green Supertrend and a close over the 20-bar high, out on RSI turning down from 70 or a red ribbon | -0.08R (15,699) | -0.03R (7,210) | -0.04R (6,518) | -0.02R (1,007) | +0.00R (430) | +0.06R (196) |
| the same entry, 2R | -0.08R (7,576) | -0.01R (3,215) | -0.07R (2,980) | +0.02R (442) | +0.06R (184) | +0.21R (77) |
| control: the same break while the Supertrend is red | -0.10R (5,974) | -0.10R (2,481) | -0.10R (2,467) | +0.02R (336) | -0.02R (135) | -0.03R (62) |
| SMA 14 crosses SMA 60, out on the cross back (risk unit 2 ATR) | -0.10R (10,702) | -0.02R (4,580) | -0.01R (4,294) | +0.03R (599) | -0.00R (264) | +0.32R (96) |
| SMA 100 crosses SMA 200, out when the close or the 100 falls under the 200 | -0.09R (2,281) | +0.12R (894) | +0.08R (841) | +0.27R (128) | +0.27R (46) | +0.73R (21) |
| Bollinger 60/2: green bar back inside the lower band, target the middle band | -0.27R (18,639) | -0.16R (7,952) | -0.08R (7,826) | -0.19R (1,050) | +0.02R (432) | +0.04R (200) |
| Parabolic SAR, "not the first dots": first close above the highest dot of the fall before, out on the flip | -0.08R (12,750) | -0.05R (5,662) | -0.02R (5,926) | -0.01R (741) | +0.00R (301) | +0.16R (116) |
| Stochastic 5,3,3 crosses up under 20, above the SMA 200, 2R | -0.28R (16,178) | -0.13R (6,541) | -0.09R (6,269) | -0.05R (905) | -0.10R (365) | +0.01R (140) |
| 20-bar high broken by a body twice the 12-bar average, half the bar given back, a green close: 2R | -0.24R (12,351) | -0.17R (5,291) | -0.09R (4,716) | +0.00R (706) | +0.09R (306) | -0.13R (132) |
| control: the same break and retest with an ordinary body | -0.28R (11,592) | -0.15R (5,630) | -0.10R (6,403) | -0.07R (708) | +0.02R (337) | +0.00R (165) |
| the big-body break itself, bought at its close | -0.15R (15,965) | -0.08R (6,824) | -0.03R (6,240) | +0.02R (941) | +0.06R (391) | +0.05R (184) |

| Line (intraday, as taught) | 15m | 1H | 4H | Gold 15m | Gold 1H | Gold 4H |
|---|---|---|---|---|---|---|
| "wide candle on LOW volume continues": largest body of 11 on under 70% of the volume, 2R | -0.49R (7,493) | -0.27R (3,302) | -0.17R (1,462) | -0.18R (395) | +0.06R (178) | -0.23R (77) |
| control: the same candle on normal or high volume | -0.29R (41,429) | -0.16R (28,265) | -0.07R (11,113) | -0.06R (2,599) | -0.06R (1,600) | +0.06R (627) |
| "pivot candle" confirmation: a green close above the last bar that closed under its prior bar's low, 2R | -0.25R (42,596) | -0.16R (29,082) | -0.10R (12,293) | -0.03R (2,574) | -0.04R (1,692) | -0.04R (700) |
| the 15-minute break and retest with a big body (same rule as above) | -0.40R (18,418) | | | -0.04R (1,202) | | |

**No cell passes** (60 trades, t of 2.5, both halves, four of five periods, the latest
30%). What the table says:

1. **Every rule wins about a third of the time at 1:2**, on every timeframe: 31% to 36%
   pooled. Before costs the pooled lines sit between -0.10R and +0.09R, the slowest
   cross apart (SMA 100/200: +0.22R on 4-hour bars, t 2.1, and on daily bars, t 1.6),
   which is the trend-following drift the handbook already records in topic 2. After
   costs that cross makes +0.12R and +0.08R, with a t of about 1.
2. **The number 44 is nothing.** The same pullback on the SMA 50 gives the same result
   on the pool (-0.25R against -0.23R on 1-hour bars, -0.10R against -0.11R on 4-hour).
   His RSI filter makes it worse.
3. **The Supertrend is a break-even trend follower**, like every other one measured
   here: -0.04R, +0.01R, -0.04R. It does filter breakouts a little (a 20-bar break with
   the ribbon green -0.01R on 4-hour bars, with it red -0.10R), not enough to pay.
   His indicator is a private variant; ours is the standard one with his settings.
4. **"A wide candle on low volume continues"** (Jaffery) is the worst line here:
   -0.49R on 15-minute bars, -0.27R on 1-hour, and below zero before costs (-0.10R,
   t -6.5). The same candle on normal volume does better. It is the second teacher whose
   low-volume rule points the wrong way (see `references/forexguide.md`).
5. **Waiting for the retest costs money.** Buying the big-body break at its close:
   -0.15R on 1-hour bars; waiting for half of it to be given back: -0.24R. A big body
   against an ordinary one changes nothing.
6. **Late beats early on the SAR only on gold's daily chart**, and only as a buy (below).

### Three gold cells that pass as buys only

Split by side, gold passes on 4-hour buys of the SMA 44 pullback (70 trades in eight
years, 51% winners, +0.45R, t 2.5; with 3R +0.77R, t 3.1) and on daily buys of the late
SAR entry (61 trades since 2007, 56%, +0.32R, t 2.6).

Against them: they are three cells of 120 split two ways; gold rose 2.9 times in the
4-hour years; the sells of the same rules lost (-0.17R, -0.02R); the SMA 50 control on
the same 4-hour buys made +0.20R on 65 trades, so most of it is gold, not the average;
the SMA 44 buys lost in 2023 and 2026. This is the second study in a row in which a
long-only gold rule on 4-hour bars "passes" (`fg-rsi-line-4h` in `references/forexguide.md`): the
finding is that gold trended, not that any of these triggers works. Found, not proven.
No book armed.

Forward test (45 rules): `fc-sma44-4h` (gold 4H buys: 70 trades, 51% winners, +0.45R)
and `fc-sar-late-1d` (gold daily buys: 61 trades, 56%, +0.32R).

### A claim checked: "if it goes against you, hold, it comes back"

The Forexlancer course (`aQ8psC8XNH0`) teaches holding a losing GBP/USD trade for two to
four days with no stop "because it returns to the entry". On 5,002 daily bars: of 3,244
entries that were more than 30 pips wrong after one day, **55% were back at the entry
price within days 2 to 4.** The other 45% were a median 226 pips under water at their
worst by day 4, and one in ten more than 416 pips. With the lot size the same video
recommends (the deposit divided by 1,000, on leverage of 1:1000), an ordinary account does
not survive one of those. Never hold a loser to wait for the entry price.

### Not measured, and why

- **The "Power Root SuperTrend"** ribbon, its plotted lines and its take-profit marks,
  and the **"RoundPrice" ribbon**: private indicator code, formula not given.
- **The gold scalp** (`YORsm5U6Y3U`): a pivot range, a hand-drawn trend line and a
  forecast, with no stop.
- **Support 2 and resistance 2** (`w-6MdgW5ays`): no formula for the levels.
- **The 9-hour course's 5-minute "trigger bar" strategy and its VSA test bar**: the same
  plays as The Forex Guide's climax bar and no supply bar, measured there on 15-minute
  bars and up (one third winners, zero before costs). Its management, 80% off at 1R and
  the rest at 2R with the stop at entry, makes a full winner 1.2R and a half winner
  0.8R: the course's own table ("1:2 needs 40% winners") does not apply to it; it needs
  45% to 56%.
- **The ADX rule's exit** (out when ADX turns down): the entry is measured in topic 3;
  only the exit differs.
- **Every news rule** (actual against forecast, rate decisions): needs a calendar.

## Wrong or dangerous in the videos

Do not repeat any of this to the owner as advice.

1. **Sizing**: "lots = deposit / 1,000" (true only on an account where 1 lot is $1 a
   pip; on a standard account it is ten times too big); 0.90 lot on a $1,000 account;
   $10 of capital for each 0.01 lot of gold; 5 lots on a demo as the example.
2. **Leverage** of 1:1000 and 1:2000 recommended; one course says never above 1:100.
3. **No stop**: the scalper, the crude oil "proof", the hold-for-days rule.
4. **Identity**: one video advises opening the broker account with another person's
   documents (`5rPBQN1vHfI`); two advise a VPN or mirror domains where the broker is
   blocked. "Zero to Hero" says sending money abroad for margin forex is barred in
   Pakistan and India.
5. **Wrong sums**: a day's projected profit given as $1,083 where the video's own
   numbers make $333; "50 losses at 2% empty the account" (36% is left if the 2% is of
   what remains); "10% a month is 120% a year"; "0% risk" for a position that loses 10%
   on a 100-pip move.
6. **Wrong facts**: lower interest rates as a sign of a stronger dollar; binary options
   treated as ordinary options; the MACD called a leading indicator.

## What the desk takes

1. Nothing to trade. The indicator settings these courses teach (44, 14/60, 60-period
   bands, 5,3,3, Supertrend 12/4.5) are no better than the defaults already measured.
2. A long-only rule on gold's 4-hour chart that "passes" is evidence about gold, not
   about the rule. Before believing one, run the same entry with a neighbouring setting
   and as a sell.
3. A retest is not safer than the break. On 48 markets waiting for it cost 0.1R.
4. "It comes back to the entry" is true 55% of the time and ruinous the rest. Every
   plan keeps its stop.
5. For a beginner who asks what to read first, the cost, leverage and margin-call
   lessons of "Zero to Hero" (`06-zero-to-hero.md`) are sound. The app's limits stand
   (0.5% a trade, 2% a day).
6. An "earning proof" is a screenshot of an open position or of a transfer. Ask for the
   closed-trade list.
