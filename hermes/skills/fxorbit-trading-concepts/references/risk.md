# Trading concepts reference: exits, orders, risk, tools, strategies, styles

Researched 2026-12-26. Tables marked *computed* come from the formula stated beside them. Worked examples marked *assumed* use illustrative inputs, not market data. Where a figure could not be found or checked, the text says so.

## 1. TP and SL ratio (risk:reward)

### Definition and formulas
- **1R** = money lost if the stop is hit = |entry − stop| × size × value per point. **R-multiple** = trade P&L ÷ 1R (Van Tharp's unit; a stop-out is −1R).
- **Ratio 1:k** = risk 1R to make kR. k = |target − entry| ÷ |entry − stop|.
- **Break-even win rate**: p* = 1 ÷ (1 + k).
- **With costs** of c (in R, per round trip): a win pays k − c, a loss costs 1 + c, so p* = (1 + c) ÷ (1 + k), where c = (spread + commission + slippage + swap) ÷ stop distance.
- **Expectancy** per trade: E = p × W − (1 − p) × L (W, L = average win and loss). In R: E = p × k − (1 − p) = mean of all R-multiples. Money per trade = E × 1R.
- **System Quality Number** (Tharp, as given by secondary sources): SQN = mean(R) ÷ stdev(R) × √N.

Break-even win rate (*computed*):

| Ratio | No cost | Cost 0.1R | Cost 0.2R |
|---|---|---|---|
| 1:0.5 | 66.7% | 73.3% | 80.0% |
| 1:1 | 50.0% | 55.0% | 60.0% |
| 1:1.5 | 40.0% | 44.0% | 48.0% |
| 1:2 | 33.3% | 36.7% | 40.0% |
| 1:3 | 25.0% | 27.5% | 30.0% |
| 1:5 | 16.7% | 18.3% | 20.0% |

**Why a high ratio lowers the win rate.** For a driftless random walk the chance of reaching +k before −1 is 1 ÷ (1 + k) (gambler's ruin), which equals the break-even rate: expectancy is zero at every ratio before costs. The ratio moves results between "many small wins" and "few large wins"; it creates no edge.

### How it is applied
- **Stops**: beyond the structure that invalidates the idea (last swing low/high, far side of a range), or a volatility multiple: stop = entry ∓ m × ATR(n). Wilder's ATR uses n = 14; the Turtle rules used 2N (N = 20-day ATR); the Chandelier exit trails 3 × ATR from the highest high.
- **Targets**: a prior level (previous high/low, range edge); a measured move (height of the range or flagpole projected from the breakout point); or a fixed multiple (entry ± k × stop distance).
- **Cost example** (*assumed* round-trip cost on gold $0.30/oz): stop $5.00 → c = 0.06R; stop $1.50 → c = 0.20R. At 1:2 the break-even rises from 33.3% to 35.3% and 40.0%.
- **Partial exit** (*computed*, random-walk probabilities): half off at +1R, stop to entry, rest at +2R. Outcomes: −1R (50%), +0.5R (25%), +1.5R (25%); E = 0. Plain 1:2: +2R (33.3%), −1R (66.7%); E = 0. The partial halves the frequency of losing trades on paper and shrinks the average win by the same amount.
- **Trailing stop**: stop follows price by a fixed distance, an ATR multiple, a moving average or an n-bar low. It removes the fixed target and makes the R-multiple open-ended.
- **Move to break-even**: after +xR the stop moves to entry. It converts some −1R trades to 0R and some would-be winners to 0R.

### Common mistakes
- Quoting a ratio without the win rate, or a win rate without the ratio.
- Measuring the ratio from the planned entry rather than the fill.
- Ignoring costs when the stop is small: c scales with 1 ÷ stop distance.
- Reading a higher win rate after break-even or partial rules as higher expectancy.
- Placing the target beyond a level that price must break to reach it.

### Evidence
- Kaminski & Lo, "When Do Stop-Loss Rules Stop Losses?" (J. Financial Markets 2014): under a random walk a stop rule lowers expected return; it adds value only when returns have momentum. US monthly data 1950–2004: certain rules added 50–100 bp per month during stop-out periods. https://dspace.mit.edu/handle/1721.1/114876
- Clare, Seaton, Smith & Thomas (J. Asset Management 2013): on the S&P 500, breakout, trailing and purchase-cost stops added no value over the trend rule itself. https://openaccess.city.ac.uk/id/eprint/17842
- Break-even, measured: one self-published test (vendor blog, hypothetical). 56,724 random-entry gold trades per version, Jan 2021–Dec 2026, stop = ¼ of 14-day average range, target 2R, cost $0.30/oz:

| Break-even trigger | Expectancy before cost | Full losses | Closed at entry | Reached 2R |
|---|---|---|---|---|
| Never | +0.009R | 53.1% | 0% | 22.7% |
| +0.5R | +0.004R | 31.5% | 44.0% | 14.0% |
| +1R | +0.005R | 44.5% | 18.6% | 19.4% |
| +1.5R | +0.010R | 50.3% | 6.2% | 21.7% |

  After costs every version was about −0.03R. At +1R the rule rescued 16% of losers and gave up 15% of winners. https://www.mql5.com/en/blogs/post/784138. A second vendor post on a gold strategy reports break-even and trailing rules lowering drawdown and costing about half the profit. https://www.mql5.com/en/blogs/post/782899
- No peer-reviewed study of break-even stops was found. Tharp's and Vince's book texts were not retrieved; their definitions here come from secondary summaries.

## 2. Order types

### Definition and formulas
Buys fill at the **Ask**, sells at the **Bid**. Rules as documented for MetaTrader 5:

| Order | Placement vs current price | Triggers when | Used for |
|---|---|---|---|
| Market buy / sell | — | at once, at Ask / Bid | immediate entry or exit; price not guaranteed |
| Buy Limit | below current Ask | Ask ≤ order price | buying a pullback to support |
| Sell Limit | above current Bid | Bid ≥ order price | selling a rally to resistance; take-profit of a long |
| Buy Stop | above current Ask | Ask ≥ order price | breakout entry up; stop-loss of a short |
| Sell Stop | below current Bid | Bid ≤ order price | breakout entry down; stop-loss of a long |
| Buy Stop Limit | stop above Ask, limit below the stop | Ask reaches the stop, then a Buy Limit is placed | breakout, then entry on the retest |
| Sell Stop Limit | stop below Bid, limit above the stop | Bid reaches the stop, then a Sell Limit is placed | mirror case |

- **Stop Loss / Take Profit of a long** are checked against the **Bid**; **of a short**, against the **Ask**.
- **Limit** = that price or better; fill not guaranteed. **Stop** = becomes a market order at the trigger; price not guaranteed.
- **Slippage** = fill price − requested price. A **gap** through a stop fills at the first available price beyond it; a gap through a stop-limit can leave it unfilled.
- **Expiry** (MQL5 `ORDER_TIME_*`): GTC, day, specified time, specified day.
- **OCO** (one-cancels-other): two linked orders; the fill of one cancels the other. A position's attached SL and TP act as an OCO pair. MT5's documented order set has no standalone OCO type.

### How it is applied
- **Limit entry at a level** buys into falling price: better price, smaller stop, no confirmation, and the trade is missed when price turns before the level. **Stop entry on a breakout** buys into rising price: confirmation, worse price, larger stop, slippage in fast markets, and exposure to false breaks.
- Charts normally plot the Bid. A short is stopped when the Ask touches the stop, which can occur with the Bid chart never printing that price; spread widening (rollover, news) is the usual cause.
- **Backtest fill assumptions**: (1) a limit fills only if price trades through it, not merely touches; (2) a stop fills at the stop price plus slippage, or at the bar's open if the bar gaps beyond it; (3) when stop and target both lie inside one bar the order is unknown: count the stop first or resolve on lower-timeframe data (the gold test above counted the stop); (4) signals computed on a bar's close fill no earlier than the next bar's open; (5) longs enter at Ask and exit at Bid, so Bid-only data understates cost.

### Common mistakes
- Buy stop placed below price or buy limit above price (rejected, or filled at once as a market order in exchange execution).
- Treating a stop-loss as a guaranteed price.
- Backtesting limit fills at the touch.
- Leaving a pending order live through a scheduled release.

### Evidence
- MetaTrader 5 help, "Basic Principles": https://www.metatrader5.com/en/terminal/help/trading/general_concept
- MQL5 book, order types (stop = breakout, limit = rebound; Buy Limit above Ask fills immediately): https://www.mql5.com/en/book/automation/experts/experts_order_type
- SEC Investor.gov, "Types of Orders": https://www.investor.gov/introduction-investing/investing-basics/how-stock-markets-work/types-orders (returned HTTP 403 to automated fetch; not quoted).

## 3. Risk management

### Definition and formulas
- **Fixed fractional size**: size = (equity × risk%) ÷ (stop distance × value per point per unit).
- **Maximum drawdown**: MDD = max over t of (peak equity to date − equity at t) ÷ peak equity to date.
- **Recovery**: gain needed = L ÷ (1 − L).
- **Loss after n straight losses** at fraction r: 1 − (1 − r)^n.
- **Risk of ruin**, fixed bet, even payoff: RoR = (q ÷ p)^N, with p = win rate, q = 1 − p, N = capital in units of risk (ruin threshold ÷ risk per trade). Identical to ((1 − A) ÷ (1 + A))^N with A = p − q. For payoff b:1, RoR = x^N where x is the root in (0, 1) of p·x^(b+1) − x + q = 0. If p·b ≤ q, RoR = 1.
- **Kelly** (bet paying b:1): f* = (b·p − q) ÷ b = p − q ÷ b. Continuous form (Thorp, r = 0): f* = m ÷ s²; growth g(f) = m·f − s²·f² ÷ 2; at f = c·f*, growth = c(2 − c) × maximum, zero at c = 2. Probability of ever falling to fraction x of capital = x^(2/c − 1).
- **Optimal f** (Vince): choose f maximising TWR = Π (1 + f × (−trade_i ÷ largest loss)).
- **Two positions** with risks R₁, R₂ and correlation ρ: combined risk = √(R₁² + R₂² + 2ρR₁R₂); the worst case is R₁ + R₂.
- **Leverage** = notional ÷ equity. **Margin** = notional ÷ maximum leverage.
- **Streak**: P(next k trades all lose) = q^k; expected longest losing run in n trades ≈ ln(n·p) ÷ ln(1 ÷ q).

### How it is applied
Sizing examples (*assumed* $10,000 equity; contract values are the common convention and are broker-specific):

| Market | Risk | Stop | Value per point | Size |
|---|---|---|---|---|
| EURUSD | 1% = $100 | 20 pips | $10 per pip per 1.00 lot (100,000 units) | 100 ÷ (20 × 10) = 0.50 lot |
| Gold | 0.5% = $50 | $5.00 | $100 per $1 per 1.00 lot (100 oz) | 50 ÷ (5 × 100) = 0.10 lot |
| US100 CFD | 1% = $100 | 50 points | $1 per point per 1.00 lot | 100 ÷ (50 × 1) = 2.00 lots |
| Micro Nasdaq future | 1% = $100 | 50 points | $2 per point | 1 contract |

The E-mini Nasdaq ($20 per point) would risk $1,000 = 10% on the same stop: the minimum size sets a floor on risk. For pairs quoted in another currency, pip value converts at the current rate.

Loss after straight losses and recovery (*computed*):

| Risk per trade | After 10 losses | Losses to −10% | Losses to −20% |
|---|---|---|---|
| 0.5% | 4.9% | 22 | 45 |
| 1% | 9.6% | 11 | 23 |
| 2% | 18.3% | 6 | 12 |
| 5% | 40.1% | 3 | 5 |

| Loss | 5% | 10% | 20% | 25% | 30% | 40% | 50% | 60% | 75% | 90% |
|---|---|---|---|---|---|---|---|---|---|---|
| Gain to recover | 5.3% | 11.1% | 25% | 33.3% | 42.9% | 66.7% | 100% | 150% | 300% | 900% |

Risk of ruin (*computed*; N = 10 means 1% risk against a 10% loss limit, N = 20 means 0.5%):

| Payoff, win rate | N = 10 | N = 20 | N = 50 | N = 100 |
|---|---|---|---|---|
| 1:1, 50% | 100% | 100% | 100% | 100% |
| 1:1, 52% | 44.9% | 20.2% | 1.8% | 0.03% |
| 1:1, 55% | 13.4% | 1.8% | 0.004% | ~0 |
| 1:1, 60% | 1.7% | 0.03% | ~0 | ~0 |
| 1:2, 35% | 60.9% | 37.1% | 8.4% | 0.7% |
| 1:2, 40% | 14.2% | 2.0% | 0.006% | ~0 |
| 1:2, 45% | 3.4% | 0.12% | ~0 | ~0 |

Probability of at least one run of k or more losses in 100 trades (*computed*, independent trades):

| Win rate | k = 3 | k = 5 | k = 7 | k = 10 |
|---|---|---|---|---|
| 30% | >99.9% | 99.9% | 94.9% | 58.0% |
| 40% | >99.9% | 97.6% | 68.9% | 20.5% |
| 50% | >99.9% | 81.0% | 31.8% | 4.4% |
| 60% | 98.8% | 45.9% | 8.9% | 0.6% |
| 70% | 86.4% | 15.3% | 1.4% | <0.1% |

- **1% and 2% rules**: risk per trade capped at 1% or 2% of equity (the 2% rule and a 6% monthly cap are attributed to Alexander Elder; book text not retrieved).
- **Daily / weekly limits**: trading stops once the period's loss reaches a set fraction. A 2% daily stop at 0.5% risk equals four full losses.
- **Kelly example**: p = 0.40, b = 2 → f* = (0.8 − 0.6) ÷ 2 = 10% of equity. Half Kelly = 5%: three quarters of the growth; chance of ever losing half the capital falls from 1/2 to 1/8 (Thorp). Kelly needs the true p and b; estimates from a sample overstate f*.
- **Correlation**: two 1% positions carry 2.0% combined risk at ρ = 1, 1.9% at ρ = 0.8, 1.41% at ρ = 0.
- **Leverage and margin** (ESMA retail caps): 30:1 major FX (3.33% margin), 20:1 gold, major indices, non-major FX (5%), 10:1 other commodities and minor indices (10%), 5:1 single equities (20%), 2:1 crypto (50%); close-out at 50% of required margin, per account; negative balance protection. 0.50 lot EURUSD = €50,000 notional → €1,666.67 margin at 30:1. Margin limits the size that can be opened; the stop distance sets the risk.
- **Prop-firm rules** (FTMO two-step, as published): maximum daily loss 5% of initial balance, counting open positions' floating loss; maximum loss 10%; profit target 10% then 5%; minimum 4 trading days. Its one-step product lists 3% daily and 10% maximum. At 1% of initial balance per trade, five losses in a day or ten in total reach the two-step limits.

### Common mistakes
- Sizing by lot count or margin rather than stop distance.
- Treating correlated positions (gold and silver; US100 and US500) as independent.
- Raising risk after losses to recover faster.
- Applying full Kelly to estimated inputs.
- Reading the risk-of-ruin formula as exact: it assumes fixed bet size, fixed payoff and independent trades.
- Measuring a daily limit on closed trades when the rule counts floating loss.

### Evidence
- Thorp, "The Kelly Criterion in Blackjack, Sports Betting, and the Stock Market" (2006), eqs. 7.4, 7.6, 7.11, 7.13, read from the PDF: https://gwern.net/doc/statistics/decision/2006-thorp.pdf
- Kelly, "A New Interpretation of Information Rate", Bell System Technical Journal 35 (1956); overview https://en.wikipedia.org/wiki/Kelly_criterion
- Risk of ruin: classical gambler's-ruin result; trading sources attribute the ((1 − A) ÷ (1 + A))^N form to Kaufman and disagree on which book. https://en.wikipedia.org/wiki/Risk_of_ruin
- Longest-run approximation: Schilling, "The Longest Run of Heads", College Mathematics Journal (1990); no URL retrieved.
- ESMA product intervention (2018): https://www.esma.europa.eu/press-news/esma-news/esma-agrees-prohibit-binary-options-and-restrict-cfds-protect-retail-investors
- FTMO trading objectives: https://ftmo.com/en/trading-objectives
- A two-step programme with 4% daily and 8% maximum loss was not found in an official rulebook; variants seen in search results were 3% daily with a 12% static maximum, and 5% daily.
- Contract sizes (GC 100 oz; NQ $20, MNQ $2 per index point): CME contract specifications, https://www.cmegroup.com/markets/metals/precious/gold.contractSpecs.html

## 4. Tools

### Definition and formulas
| Tool | What it is for |
|---|---|
| Charting platform | price history, drawing levels, indicators, alerts, order entry |
| Economic calendar | date, time, consensus and prior value of scheduled releases |
| Position size calculator | the sizing formula in section 3, with contract value and currency conversion |
| Trade journal | every trade with entry, stop, target, size, exit, R, setup tag, screenshot |
| Backtest | a rule applied to history with costs |
| Forward (paper) test | the same rule on unseen live data, no money |
| Replay | bar-by-bar playback of history for discretionary practice without hindsight |
| COT report | CFTC futures positioning by trader class |
| Volume profile | volume by price; point of control = price with most volume; value area = range holding 70% of volume (convention) |
| DXY | ICE index of the dollar against six currencies (euro the largest weight); context for gold |
| Real and nominal yields | opportunity cost of holding gold |
| VIX | Cboe index of 30-day S&P 500 implied volatility, annualised; implied one-day move ≈ VIX ÷ √252 |
| Correlation matrix | rolling correlation of returns between instruments, for combined risk |
| Session clock | Tokyo, London, New York opens and overlaps; US cash session 09:30–16:00 ET |

Journal metrics: win rate = wins ÷ trades; average R = Σ R ÷ trades (= expectancy); profit factor = gross profit ÷ gross loss; maximum drawdown (section 3); **MAE** = largest adverse move during the trade; **MFE** = largest favourable move (Sweeney). MAE of winners indicates how tight the stop could have been; MFE of losers indicates what a nearer target would have captured.

### How it is applied
- Scheduled US releases: Employment Situation (nonfarm payrolls) 08:30 ET, normally the first Friday; CPI 08:30 ET monthly; FOMC statement 14:00 ET with press conference 14:30 ET, eight scheduled meetings a year. Others on the same calendars: PCE, GDP, retail sales, ISM, weekly jobless claims.
- VIX 16 implies about 16 ÷ 15.87 ≈ 1.0% one-standard-deviation daily move in the S&P 500.
- COT: published Friday 15:30 ET with Tuesday's positions, so it is three days old on release.

### Common mistakes
- Journal without the planned stop, so R cannot be computed.
- Profit factor quoted on a few dozen trades.
- A backtest with no costs, or a paper test whose fills ignore spread.
- Reading the gold–dollar or gold–yield relation as constant.

### Evidence
- Elder, Miao & Ramchander, "Impact of macroeconomic news on metal futures" (J. Banking & Finance 2012; intraday 2002–2008): metals react fast; the 08:30 releases, nonfarm payrolls and durable goods in particular, have the largest impact; better-than-expected data tends to lower gold and silver. https://ideas.repec.org/a/eee/jbfina/v36y2012i1p51-65.html
- Savor & Wilson (JFQA 2013; 1958–2009): average US equity excess return 11.4 bp on CPI/PPI, employment and FOMC announcement days against 1.1 bp on other days. https://ideas.repec.org/a/cup/jfinqa/v48y2013i02p343-375_00.html
- Lucca & Moench, "The Pre-FOMC Announcement Drift" (NY Fed Staff Report 512; J. Finance 2015): S&P 500 rose 49 bp on average in the 24 hours before scheduled announcements, Sept 1994–Mar 2011, 131 meetings. https://www.newyorkfed.org/medialibrary/media/research/staff_reports/sr512.pdf
- Barsky, Epstein, Lafont-Mueller & Yoo, "What Drives Gold Prices?" (Chicago Fed Letter 464, 2021): gold tracked inflation expectations 1971–2000; the negative link to long real rates appears only after 2001; the drivers often move together. https://www.chicagofed.org/publications/chicago-fed-letter/2021/464
- CFTC COT: https://www.cftc.gov/MarketReports/CommitmentsofTraders/index.htm. A CFTC release of October 2026 announced a move to two reports a week; rollout status not verified.
- Schedules: https://www.bls.gov/schedule/news_release/ and https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm. VIX: https://www.cboe.com/tradable_products/vix/
- DXY weights and the 70% value-area convention were not re-checked against primary documents.

## 5. Strategies

### Definition and formulas
| Type | Standard mechanical rule | Large-sample evidence |
|---|---|---|
| Trend following, MA cross | long when the fast SMA is above the slow SMA (50/200 daily, or price above the 10-month SMA); flat or short otherwise | century-long positive results across asset classes; contested since 2020 (below) |
| Trend following, Donchian | buy a 20-day high, exit at a 10-day low; or 55-day entry, 20-day exit; stop 2 × ATR(20) (Turtle rules; secondary sources) | same family as time-series momentum |
| Pullback in trend | trend filter up (price above the 200-day SMA); buy a retracement to the 20-period MA or a short-term oversold reading; stop under the pullback low | no dedicated large-sample study found; overlaps the RSI(2) rule |
| Breakout | buy stop above the range high; stop inside the range | see Donchian and opening range |
| Breakout-retest | after a close beyond the level, buy limit at the level; stop beyond it | none found |
| Mean reversion, RSI(2) | close above the 200-day SMA and RSI(2) below 5 (variant 10): buy at the close; exit on a close above the 5-day SMA (variant: RSI(2) above 70) | practitioner backtests only |
| Mean reversion, Bollinger | bands = SMA(20) ± 2 standard deviations; buy a close below the lower band, exit at the middle band | none found for this rule |
| Range trading | in a defined range, buy limit at the low, sell limit at the high, stop outside | none found |
| Opening-range breakout | range = high and low of the first n minutes; buy stop above, sell stop below; stop at the opposite side; flat at the close | mixed, cost-sensitive |
| Momentum | time-series: long if the past 12-month return is positive, short if negative, monthly rebalance; cross-sectional: long past 3–12-month winners, short losers | strong historically |
| News trading | positions around scheduled releases, sized to the surprise against consensus | announcement-day premia documented; the fast reaction leaves little after it |
| Carry | long high-yield currency, short low-yield; return = rate differential ± spot change | positive on average, with crash risk |
| Seasonality | hold equities from the last trading day of the month through the first three of the next | long-sample support |

**Validity.** A rule counts as evidence only with: enough trades for the mean R to be distinguishable from zero (t = mean(R) ÷ stdev(R) × √N); costs included; out-of-sample data untouched during design; walk-forward (fit on window i, trade window i + 1, roll, and report only the stitched out-of-sample segments); a count of every variant tried; and stability across neighbouring parameters and markets.

### How it is applied
Break-even check before any test: a 1:2 rule with cost 0.1R needs a win rate above 36.7% (section 1). A 40% win rate on 100 trades at 1:2 gives mean 0.20R, stdev ≈ 1.47R, t ≈ 1.36, which is not significant; about 220 trades are needed for t = 2 and about 490 for t = 3 (*computed*).

### Common mistakes
- Choosing the best of many parameter sets and reporting it as one test.
- Tuning on the full sample, then calling the last part out-of-sample.
- Testing without spread and slippage, most damaging for intraday rules.
- Treating a high win rate as evidence when average loss exceeds average win.

### Evidence
- Moskowitz, Ooi & Pedersen, "Time Series Momentum" (JFE 2012): 58 futures; 12-month rule profitable in every contract; persistence 1–12 months, partial reversal after. https://papers.ssrn.com/abstract=2089463
- Hurst, Ooi & Pedersen, "A Century of Evidence on Trend-Following Investing" (JPM 2017): 67 markets since 1880, positive with low correlation to stocks and bonds, net of simulated costs. https://www.aqr.com/Insights/Research/Journal-Article/A-Century-of-Evidence-on-Trend-Following-Investing
- Huang, Li, Wang & Zhou, "Time series momentum: Is it there?" (JFE 2020): asset-by-asset evidence weak; the strategy performs about the same as one needing no predictability. https://econpapers.repec.org/RePEc:eee:jfinec:v:135:y:2020:i:3:p:774-794
- RSI(2) rule description: https://chartschool.stockcharts.com/table-of-contents/trading-strategies-and-models/trading-strategies/rsi-2. No peer-reviewed test found. One third-party S&P 500 CFD backtest (Oct 2016–Oct 2026, 73 trades) reported a 71.2% win rate, average win 1.22% against average loss 2.10%, and a return far below buy-and-hold.
- Zarattini & Aziz, "Can Day Trading Really Be Profitable?" (SSRN 2023): 5-minute opening-range rule on QQQ/TQQQ, 2016–2023, stop at the far end of the first candle, target 10R; 1,484% on TQQQ against 169% for holding QQQ, per the authors' follow-up paper. Charges commission only: no spread, no slippage, no out-of-sample period. https://papers.ssrn.com/abstract=4416622
- Holmberg, Lönnbark & Lundström (Finance Research Letters 2013), opening-range breakout on crude oil futures: results not retrieved (paywall). https://ideas.repec.org/a/eee/finlet/v10y2013i1p27-33.html
- Gao, Han, Li & Zhou, "Market intraday momentum" (JFE 2018): the first half-hour return of the S&P 500 ETF predicts the last half-hour, 1993–2013. https://econpapers.repec.org/RePEc:eee:jfinec:v:129:y:2018:i:2:p:394-414
- McConnell & Xu, "Equity Returns at the Turn of the Month" (FAJ 2008): US 1926–2005, mean daily return 0.15% over the four turn-of-month days against about 0% on the others (value-weighted); present in 31 of 35 countries. https://rpc.cfainstitute.org/research/financial-analysts-journal/2008/equity-returns-at-the-turn-of-the-month
- Harvey, Liu & Zhu (RFS 2016): a new factor should clear t > 3.0. https://www.nber.org/papers/w20592. Bailey et al., "The Probability of Backtest Overfitting": https://papers.ssrn.com/abstract=2326253; "The Deflated Sharpe Ratio": https://papers.ssrn.com/abstract=2460551
- Carry crash risk (Brunnermeier, Nagel & Pedersen 2008) and cross-sectional momentum (Jegadeesh & Titman 1993) are cited from memory; not re-checked.

## 6. Position trading, swing trading, day trading, scalping

### Definition and formulas
Conventional definitions; the ranges are usage, not measurements.

| Style | Holding time | Chart timeframe | Trades per month | Stop size | Overnight exposure |
|---|---|---|---|---|---|
| Position | weeks to months | weekly, daily | 0–5 | several daily ATRs | yes; swap accrues |
| Swing | days to weeks | daily, 4-hour | 5–20 | about 1–2 daily ATRs | yes |
| Day | minutes to hours; flat by the close | 5-minute to 1-hour | 20–100+ | a fraction of the daily ATR | none |
| Scalping | seconds to minutes | tick to 1-minute | hundreds | a few spreads | none |

Cost share: c = round-trip cost ÷ stop distance (in R). Annual cost drag = trades per year × c × risk per trade.

### How it is applied
Worked example (*assumed*: gold, $0.30/oz round trip, 0.5% risk; stop sizes and trade counts illustrative):

| Style | Stop | c | Break-even at 1:1 | Break-even at 1:2 | Trades per year | Cost per year |
|---|---|---|---|---|---|---|
| Scalp | $1.50 | 0.200R | 60.0% | 40.0% | 2,500 | 500R = 250% of equity |
| Day | $5 | 0.060R | 53.0% | 35.3% | 500 | 30R = 15% |
| Swing | $25 | 0.012R | 50.6% | 33.7% | 72 | 0.9R = 0.4%, plus swap |
| Position | $80 | 0.004R | 50.2% | 33.5% | 12 | 0.05R, plus swap |

The cost per trade is fixed in price terms while the expected move shrinks with the holding period, so cost as a share of the move rises as the horizon shortens. Longer horizons trade that for financing cost, gap risk and a slower sample: at 12 trades a year a 200-trade record takes over 16 years.

Capital and time: screen time rises from minutes a week (position) to the full session (scalping). Per-trade risk in money is the same at equal risk%; wider stops mean smaller size. Minimum contract sizes bind small accounts with wide stops. US margin accounts flagged as pattern day traders have carried a $25,000 minimum equity rule (FINRA 4210); a 2025 proposal to replace it was not checked for current status.

### Common mistakes
- Comparing styles by win rate without cost share.
- Scalping with retail spreads where c exceeds 0.2R.
- Counting swap as zero on multi-week positions.
- Judging a low-frequency style on a dozen trades.

### Evidence
- Barber, Lee, Liu & Odean, "The Cross-Section of Speculator Skill: Evidence from Day Trading" (J. Financial Markets 2014; Taiwan 1992–2006): fewer than 1% of day traders predictably earn positive abnormal returns net of fees; day traders' aggregate net performance was negative in each of the 15 years. https://ideas.repec.org/a/eee/finmar/v18y2014icp1-24.html
- Same authors, "Do Individual Day Traders Make Money? Evidence from Taiwan" (2004 working paper; 1995–1999): in a typical six-month period more than eight in ten day traders lose money (wording from secondary copies of the abstract).
- Same authors, "Just How Much Do Individual Investors Lose by Trading?" (RFS 2009): individual investors' aggregate portfolio loses 3.8 percentage points a year; losses equal 2.2% of Taiwan's GDP; nearly all trace to aggressive orders. https://ideas.repec.org/a/oup/rfinst/v22y2009i2p609-632.html
- Chague, De-Losso & Giovannetti, "Day Trading for a Living?" (SSRN; Brazil, equity futures, entrants 2013–2015): of those who day traded more than 300 days, 97% lost money; 1.1% earned more than the minimum wage; 0.5% more than a bank teller's starting salary. https://papers.ssrn.com/sol3/papers.cfm?abstract_id=3423101
- ESMA (2018): national regulators found 74–89% of retail CFD accounts lose money, average loss per client €1,600 to €29,000 (URL in section 3). Each provider must publish its own percentage.
- FCA CP16/40 (2016): 82% of clients in a sample from eight CFD firms lost money; average outcome a £2,200 loss. https://www.fca.org.uk/publication/consultation/cp16-40.pdf
- US retail forex dealers must disclose quarterly the share of profitable accounts (CFTC rule, 2010); a single aggregate figure was not verified. https://www.federalregister.gov/documents/2010/09/10/2010-21729/regulation-of-off-exchange-retail-foreign-exchange-transactions-and-intermediaries
- Barber & Odean, "Trading Is Hazardous to Your Wealth" (J. Finance 2000): most active US households earned 11.4% a year against 17.9% for the market, 1991–1996 (from memory; not re-checked).
- No large-sample study of retail profitability split by swing or position style was found; the evidence above covers day trading and CFD accounts in aggregate.
