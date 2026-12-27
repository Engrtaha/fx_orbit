## How to make your own risk calculator? (The Forex Guide, 24 minutes)

Youtube `ftT24hu0gpk`. Lot size maths, a spreadsheet calculator, funded account risk and an unleveraged long gold holding.

**Concepts**:

- Gold units: 1 pip is 10 points. SL points = SL pips x 10.
- Risk amount = account balance x risk percent.
- Lot size (gold) = risk amount in USD / stop loss in points.
- Spreadsheet: account size, risk percent, risk amount = size x percent / 100, SL pips, SL points = SL x 10, lots = risk amount / SL points. Example inputs: 100000, 1 percent, 120 pips.
- Average stop sizing for a live account: average the stops of the last 30 days (for example 10 trades), size one fixed lot from that average, and use it for all of next month.

**The rules**:

1. Funded account limits. Gold or one pair, 15m (5m allowed in high volatility). Daily drawdown 5 percent, overall 8 to 10 percent. Risk 0.5 to 1 percent a trade, aggressive cap 1.5 percent. Minimum reward to risk 1:2. Up to 5 trades a day at 1 percent, or 8 to 10 trades before the drawdown limit. No entry given. (0:04 to 0:12)
2. Long gold with no liquidation. Buy only, no stop. Standard account: hold a balance equal to the gold price for each 0.01 lot (4,560 dollars at a price of 4,560; 9,120 for two). Cent account: about 450 dollars (45,000 cents) for 0.10 cent lot (0.001 standard lot), 900 dollars for a second. Add the second only after a drop of 2,000 to 4,000 pips. Take profit by judgement. (0:17 to 0:23)

**Shown as proof**: No trade data. Arithmetic only: at 1 percent risk and 1:2, "3 to 4 winning trades" reach the 8 percent target (this assumes almost no losses). Claim that strict 1 percent risk survives 100 trades.

**Tips and mistakes**:

- Do not use one lot size across very different stop sizes (except in the monthly average method above).
- Stick to one instrument. Prove consistency on a small account first.
- A second gold position without doubled capital raises the liquidation price from 0 to about 2,250.

**Left to the eye**: entries (refers to the rest of the course), target placement, partials.

## Why your stop losses are huge & what's the fix? (The Forex Guide, 15 minutes)

Youtube `wjaXGJTisGQ`. Volume Spread Analysis climax setup and an earlier "No Supply" entry that shrinks the stop.

**Concepts**:

- Climactic action bar: after a sharp drop, a wide bar with a long lower wick on ultra high volume that stands clearly above the bars around it.
- Trigger lines: horizontal lines at that bar's high (upper) and low (lower).
- No supply candle: narrow spread, volume lower than each of the two bars before it, whatever their colour.
- CISD (change in state of delivery): an early shift of order flow at the lows after the climax. Named, not defined further.
- Broker account types: premium (wider spread, no commission), zero spread (commission, for example 0.60 or 1 dollar), pro (tight spread, often a minimum deposit such as 100 dollars or more).

**The rules**:

1. Climax reversal long. Gold, forex, oil, crypto; 1m to daily. Downtrend. Climax bar prints. Price wicks below the lower line and closes back inside, or breaks below it. Buy the break above the upper line. Stop below the lowest point of the sweep. Target at least 1:2 to 1:3, extended 1:7 to 1:10. (0:02 to 0:03)
2. No supply early entry. After the climax bar and the sweep or break of the lower line, wait for a no supply candle. Price sweeps its low and breaks its high, on the same or next candle. Buy the break of its high. Stop just below the swept low. Target 1 the upper line; if it breaks, hold for high multiples. (0:08 to 0:11)
3. Extra risk trimming. Base risk 1 percent, up to 2 or 3 percent total on a strong setup. Close the extra part after 40 to 50 pips on 15m, 80 to 100 pips on 1H. If price returns to a fair value gap or untouched zone, add 1 percent again with the stop below the new structure. (0:04 to 0:07)

**Shown as proof**: a daily gold chart with drawn examples. Banner "Trade with 95%+ Win Rate". Says a 5m setup gives 30 to 40 pips and a 15m setup 40 to 60 pips before failing. No data.

**Tips and mistakes**:

- Holding 3 percent risk all the way can breach a funded daily limit.
- Trim only the added risk, leave the core position to run.

**Left to the eye**: how high "ultra high" volume is, how narrow a "narrow spread" is.

## How to Calculate Lot Size & Manage Risk on MT5 | Forex Risk Management (The Forex Guide, 21 minutes)

Youtube `1_g6nFJkkA4`. Lot sizing, partial closes, break even and limit orders on MT5.

**Concepts**:

- As in `ftT24hu0gpk`: 10 points is 1 pip; lots = risk dollars / stop in points.
- Examples: 3,000 balance at 2 percent is 60 dollars, 600 point stop gives 0.10 lot. 500 balance at 3 percent is 15 dollars, 600 points gives 0.025, rounded down to 0.02 (12 dollars risk).
- Partial close, break even (stop moved to entry), buy limit (below price), sell limit (above price).

**The rules**:

1. Management. Gold, 1H shown. In clear profit, close 75 to 90 percent (0.15 of 0.20 lot) and move the stop to entry. (0:13 to 0:16)
2. Limit orders. Always attach stop and target. If you cannot watch the screen, cut risk from 2 percent to 0.5 to 1.5 percent. A buy limit is shown at the middle of a fair value gap. (0:17 to 0:20)

**Shown as proof**: none.

**Tips and mistakes**:

- Ten wins worth 1,000 dollars can be lost on one oversized trade taken from greed, fear or revenge.
- Always set the stop at once. Round lots down. Do not read 697 points as 697 pips (it is about 69.7).

**Left to the eye**: the fair value gap entry level, when a trade is far enough in profit for partials.

## How to Calculate Equity and Balance Drawdowns in Your Trading Account l Equity vs Balance Drawdown (The Forex Guide, 25 minutes)

Youtube `JY7e8p3Ioqw`. Choosing a prop firm, balance versus equity drawdown, and consistency rules.

**Concepts**:

- Balance based drawdown: daily (5 percent) and overall (10 percent) limits are fixed on the starting balance. On 100,000 that is 5,000 and 10,000. Profit does not enlarge the daily limit: at 101,000 or 103,000 it is still 5,000.
- Equity based (trailing) drawdown: measured from the highest open equity. A trade floats to +3,000 and then hits a stop at 2,000 below the start: the fall is 5,000 and the account is breached. Even a break even exit counts as 3 percent lost.
- Consistency rule (FundedNext Express shown): week 1 is free. From week 2 the limits are the average per active day of all earlier weeks, doubled (maximum) and halved (minimum), for trades and for lots. Example: 4 active days, 70 trades, 56 lots; averages 17.5 and 14; limits 35 and 8.75 trades (read as 9), 28 and 7 lots. The video calls these weekly average limits.
- Consistency breach: in profit, the account resets at the end of the month with no payout; in any loss, even 1 or 2 percent, it is closed.

**The rules**:

1. Firm filter. Trustpilot at least 10,000 reviews and 4.5 score. A new firm can pass on its parent broker's score. His ranking: FTMO (15,000 reviews, 4.8), IC Funded (parent IC Markets 39,000, 4.8), FundedNext (22,000, 4.5). Rejected: The Funded Trader (3.3), Skilled Funded Trader (1.1k, 4.0), Alpha Capital Group (6.3k, 4.4). (0:02 to 0:08)
2. Own daily limit of 4,000 on 100,000 (80 percent of allowed), for spread, slippage and commission. (0:11)
3. Avoid equity based accounts and consistency accounts. (0:15, 0:18)

**Shown as proof**: review pages and the firm's help page. No trading data.

**Tips and mistakes**:

- Payouts of 500 to 1,200 dollars are usually paid; on 8,000 to 15,000 or more, weaker firms look for rule breaks to refuse.
- A disciplined trader takes 1 to 3 trades a day.

**Left to the eye**: trusting a new firm with few reviews.

## Maximum risk per trade? how to adjust lot size? | Risk Management Last Part (The Forex Guide, 28 minutes)

Youtube `zBeS5L5Chq8`. How much to risk by account size, partial exits and pip targets by timeframe.

**Concepts**:

- As in `ftT24hu0gpk` for the formula. Examples: 1,700 at 2 percent is 34; 3,500 at 1 percent is 35; 3,500 at 1.5 percent is 52.50, with a 600 point stop 0.0875 lot (0.08 or 0.09). 570 at 3 percent is 17.10, with a 450 point stop 0.04 lot.
- Accounts under 1,000 dollars: use a cent account for practice. Recommended real minimum 1,000 dollars.

**The rules**:

1. Risk by account. About 1,000: 1 to 2 percent. Under 1,000: 2 to 3 percent, never above 3. Personal account example: 1 to 1.5 percent. 10,000 and up or funded: at most 1, recommended 0.5. (0:05 to 0:20)
2. Funded high probability setup: risk 2 percent (2,000 on 100,000, daily limit 5,000) for a 3 to 4 percent gain (1:1.5 to 1:2). (0:20 to 0:21)
3. Scaled setup: 1 percent base plus 3 percent extra. Close the extra at the first target, move the rest to break even or leave the stop, run to the previous swing high (long) or low (short). (0:22 to 0:24)
4. First partial targets: 1m 15 to 20 pips, 3m 20, 5m 25 to 30, 15m 35 to 40, 30m 60, 1H at least 100. Close 80 to 90 percent at major targets and trail the rest. Never widen a stop. (0:24 to 0:27)

**Shown as proof**: claims above 90 to 95 percent accuracy for the VSA setup and passing a challenge in 2 to 3 trades or 3 to 6 days. No backtest.

**Tips and mistakes**:

- At 10 percent risk two losses cost 20 percent and fear then makes you cut winners at 20 to 30 dollars.
- Risk is right when a stop out does not make you sweat.

**Left to the eye**: what makes a setup "high probability", break even or not.

## Risk Management Series Part II. Pips count and lot size calculation. #gold #forex #forextrading (The Forex Guide, 18 minutes)

Youtube `P1D8iJjqGEI`. Pips, points and lot values on gold.

**Concepts**:

- 10 points is 1 pip. A 1 dollar gold move is 100 points or 10 pips; 10 dollars is 1,000 points or 100 pips.
- 0.01 lot: 1 dollar per 10 pips. 0.10 lot: 1 dollar per pip. 1.00 lot: 10 dollars per pip. So 0.09 is 9 dollars per 10 pips, 5.00 lots 50 dollars per pip, 10.00 lots 100.
- A 50 pip target on a buy at 2400.00 is 2405.00.

**The rules**: none beyond the conversions.

**Shown as proof**: none.

**Tips and mistakes**:

- A 0.01 lot trade cannot be partly closed.
- Memorise lot values before a setup triggers. Size from equity and risk percent (1 or 2), not from pride.
- One spoken example (0:09) wrongly treats 10 dollars as 10 pips.

**Left to the eye**: nothing.

## Manage your trading risk, Use of MT 5 | Part 01 #riskmanagement (The Forex Guide, 28 minutes)

Youtube `OvMRMML2fUE`. MT5 walkthrough: order types, partial closes, break even, trailing.

**Concepts**:

- TradingView for planning, MT5 for execution.
- Buy limit below price, sell limit above, buy stop above, sell stop below. Good till cancelled keeps an order until filled or removed.
- Fixed 1 percent rule: size from the stop distance so a stop out loses 1 percent on any account size.

**The rules**:

1. One trade a day or one every two days, not 10 to 30. (0:04)
2. Staged exit on a gold long, 0.10 lot. Close 0.02 in early profit, then 0.04 mid way, move the stop to entry (2325.99), then lock about 3 dollars of profit and close 0.02 more, run the last 0.02, close by hand. No fixed triggers. (0:20 to 0:25)

**Shown as proof**: demo orders only. Market buy 2323.87, stop 2321.87 (20 dollars), target 2329.47. Buy limit 0.20 lot at 2318.09, stop 2315.00, target 2322.00. Results not stated.

**Tips and mistakes**:

- Never enter without a stop or a plan drawn in advance. SL and TP can be dragged on the chart.
- Break even may include spread and commission.

**Left to the eye**: entry zones, stop and target placement, partial timing and size.

## How to Get a Funded Account A Step by Step Tutorial l Funded Trading Account Explained (The Forex Guide, 28 minutes)

Youtube `v2VcTm6oc2k`. The two phase prop challenge. A paid group is pushed.

**Concepts**:

- Example: 50,000 account, fee about 300. Phase 1 target 8 percent (4,000), FTMO 10 percent. Phase 2 target 5 percent (2,500). Daily limit 5 percent (2,500), overall 10 percent (account closes at 45,000 equity). Touching a limit is a breach.
- Split 80/20 (up to 95 with an add on). Fee refunded with the first payout after passing. Payout monthly, biweekly with an add on. FundedNext may pay 15 percent of evaluation profit.
- Minimum days per phase: FundedNext 5, FTMO 4, IC Funded 5 in phase 1. No maximum time.
- News trading allowed at FundedNext; some firms block 5 minutes before and after high impact news.
- IC Funded sizes 5,000 to 500,000, leverage 1:50 on FX and gold, 1:10 on indices.
- True risk capital: only the 5,000 loss room is yours, so a 4,000 target is an 80 percent return on it.
- Balance and equity drawdown: as in `JY7e8p3Ioqw`, balance based is better.

**The rules**: none for entries.

**Shown as proof**: firm websites and arithmetic only.

**Tips and mistakes**:

- Beware of people who offer to pass accounts or manage money.
- Do not trade alone. Survive the early months; deep early losses leave scars.
- Check each firm's own rules page, not another firm's comparison table.

**Left to the eye**: which firm suits you.

## Funded (Prop) Firms A-Z explained | How & what to do? (The Forex Guide, 19 minutes)

Youtube `eypnHPfJ7i0`. A New York session volume climax setup on 5m gold for passing a challenge.

**Concepts**:

- Trigger bar: the 5m candle with the highest red volume inside the New York session (marked by the TradingView indicator "NY Session in RED"; no clock hours given). Lines at its high and low, as in `wjaXGJTisGQ`.
- High probability: price breaks below its low first, then above its high. Low probability: price sweeps an outside level, forms the bar, then breaks its high directly.

**The rules**:

1. New York climax long. Gold 5m, never lower. 1H bullish means longs only (shorts allowed if 1H is making lower lows). One trade a day. A 5m candle closes above the trigger bar's high with volume lower than the trigger bar. Buy at that close. Stop just below the lowest point since the trigger bar. Target 2R. No early exit; a trade may last over 24 hours. Risk 2 percent if the low was broken first, 1 percent if not. (0:04 to 0:12)

**Shown as proof**: hand reviewed trades over Wednesday to Friday, three wins of +4, +2 and +4 percent (10 percent in total). One trade took 25 hours (294 bars). Says high probability setups rarely fail. No sample.

**Tips and mistakes**:

- Funded accounts are harder than live ones because of the 5 and 10 percent limits.
- Phase 2 can be done in 3 trades at 1 percent risk for 2.
- Do not short gold in a 1H uptrend. Set alerts and walk away.

**Left to the eye**: the 1H trend.

## Smart Ways to Invest Your Money l Best Investment Strategies for 2025 (The Forex Guide, 18 minutes)

Youtube `jSHqcI1vRa8`. Property against shares and forex, for a Pakistani audience. A paid group is pushed.

**Concepts**:

- Property is not liquid; shares can be sold in part the same day. Shares give dividends (quarterly) and capital gain.
- Forex is 24/5, leveraged, and dangerous without skill and risk control.

**The rules**:

1. Buy listed companies monthly from as little as 1,000 PKR (adding for example 200 or 500), hold for years. (0:09)

**Shown as proof**: one Bitcoin trade, bought 29 August near 58,000, closed by hand at 84,000; price later reached 90,000. No stop given. A search result that finance makes 15 to 16 percent of millionaires and billionaires.

**Tips and mistakes**:

- Use regulated Pakistan Stock Exchange brokers. Apps that promise to double money are Ponzi schemes.

**Left to the eye**: company choice, timing, sector split.

## Applying our strategies to Forex & Crypto (All Pairs) (The Forex Guide, 20 minutes)

Youtube `VoaaPUt1uQI`. The climax trigger line setup on many markets, both directions, with a higher timeframe trend filter.

**Concepts**:

- Trend on daily or weekly: higher highs with swing lows holding, or the reverse (a sweep of a swing high does not break a downtrend).
- Climax bar: ultra high volume on a red candle in a pullback means buying; on a green candle in a rally means selling.
- Momentum candle: a decisive body through the other trigger line, on less volume than the climax bar.

**The rules**:

1. Long. As in `wjaXGJTisGQ` rule 1, with: daily or weekly uptrend; entry on 1D, 4H, 1H, 15m or 5m; a momentum candle closes above the upper line on lower volume than the climax bar. Stop below the lowest low of the structure. At 1R take partials or go to break even; run to 2R, 3R, 7R or more. (0:04 to 0:11)
2. Short. Mirror: downtrend, green climax bar in a rally, price tests or breaches the upper line, then a momentum candle breaks the lower line on lower volume. Stop above the highest high. Partial at 1R, then swing targets. No trade if the other line never breaks. (0:04 to 0:11)

**Shown as proof**: chosen charts. Claims above 90 percent win rate on his record "since March 2025/2023 cohort" (unclear in the notes) and a demo account profitable for about a year, down to 30 seconds. Bitcoin daily entries near 15,000 to 21,000 ran over 1:16 to 1:17; says up to 1:40 or 1:50 on low timeframe entries.

**Tips and mistakes**:

- Counter trend trades: exit at 1R or 2R.
- "Never turn a winning match into a loss." A volume spike alone is not a signal.

**Left to the eye**: ultra high volume, momentum candle, how many sweeps before entry.

## Types of trading explained! (The Forex Guide, 18 minutes)

Youtube `kb-h5npP7ko`. Spot, futures, options and binary, with the teacher's Islamic view (says he is not a mufti).

**Concepts**:

- Spot: immediate purchase, no expiry. Held permissible; leverage only if swap free with no interest or fee.
- Futures: fixed price for a later date. Held impermissible by most scholars.
- Options: pay a non refundable premium for the right, not the duty, to trade later.
- Binary: fixed odds bet on the next candle (5 seconds or 1 minute). Called gambling and banned in many places.

**The rules**: none.

**Shown as proof**: says an account open since March of the previous year is still profitable. No figures.

**Tips and mistakes**:

- Never use binary. Use swap free accounts.
- Expect 1 to 1.5 years to learn. Do not trade with debt or living money; have a separate income.

**Left to the eye**: religious judgement.
