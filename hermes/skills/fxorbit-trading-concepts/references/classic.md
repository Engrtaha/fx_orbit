# Classic technical analysis: reference

Notation: O, H, L, C = open, high, low, close of one bar. `body = |C − O|`, `range = H − L`, `upper wick = H − max(O,C)`, `lower wick = min(O,C) − L`. Subscripts 1, 2, 3 = first, second, third candle of a pattern. "White" = C > O, "black" = C < O.

Source grades: **[P]** read in the primary document; **[A]** from the paper's abstract; **[S]** secondary summary, not checked against the original. Shape rules follow Nison, Murphy, Edwards & Magee, Wilder (1978) and Bulkowski. Thresholds marked "convention" are common coding defaults; the textbooks state them qualitatively.

---

## 1. Candle anatomy

**Definition**
- One candle summarises all trades in a fixed interval: O (first), H, L, C (last). Body spans O–C; wicks (shadows) span body to H and L. Colour records C vs O of the same bar, not C vs the prior close.
- Size is relative: "long" = larger than recent bars (Bulkowski: taller than the average candle of the past week or two; convention: body above the 14-bar average body).
- Reading: long body = one side controlled the interval; small body = balance; long upper wick = prices above were rejected by the close; long lower wick = prices below were rejected; no wick on the close side = close at the extreme.
- **Closed vs forming bar.** O is fixed at the first tick; H, L, C change until the interval ends. A pattern or indicator value exists only on a closed bar; anything computed on the forming bar can vanish ("repaint").
- **Timeframes.** Higher-timeframe candles aggregate lower ones: a lower-timeframe pattern is often one wick on the higher. In 24-hour markets the daily candle depends on the session cut-off (a 17:00 New York close gives five daily bars a week).
- **Gap (window).** Rising: `L2 > H1`; falling: `H2 < L1`. Edwards & Magee classify gaps as common, breakaway, runaway (measuring) and exhaustion; the class is known only afterwards. Common in session markets; in spot FX mostly at the weekly open.
- **Heikin Ashi.** `HAclose = (O+H+L+C)/4`; `HAopen = (HAopen₋₁ + HAclose₋₁)/2`; `HAhigh = max(H, HAopen, HAclose)`; `HAlow = min(L, HAopen, HAclose)`. A smoothed, recursive chart: colours run in streaks, gaps disappear, and HA open/close are not traded prices.

**How traders use it**
- Entry at the close of a signal bar or on a break of its extreme; stop beyond its opposite extreme.
- Heikin Ashi as a trend filter (same-colour run without opposite wicks); orders priced from the real chart.

**Common mistakes**
- Acting on a forming bar; backtests that use the final close for a mid-bar decision (look-ahead).
- Size judged in points instead of against ATR; stops or fills taken from Heikin Ashi prices.

**Evidence**
- Single candles: Bulkowski: the belt hold family is "one of the few single-line candles that do not act randomly"; gravestone and dragonfly doji take an average of three days to close beyond their own range [P] ([Bulkowski, S&C May 2011](https://www.fidelity.com/bin-public/060_www_fidelity_com/documents/InvestmentCandles2.pdf)).
- Gaps: rising window continues upward 75%, falling window downward 67%; daily US stocks, bull market [P] (same source).
- Heikin Ashi: no large-sample, out-of-sample, cost-adjusted test found; only its mechanical limits are documented ([BabyPips](https://www.babypips.com/learn/forex/heikin-ashi-limitations)).
- Bar-close versus intrabar signals: no study found.

---

## 2. Trend

**Definition**
- **Swing point (codable).** Swing high at bar *i* if `H[i] > H[i±k]` for k = 1..n (n = 2 is the Williams fractal; 3–5 common); swing low mirrored. Confirmed only n bars later. Alternative: zigzag with a minimum reversal (percentage or ATR multiple).
- **Dow theory.** Uptrend = successively higher swing highs and higher swing lows; downtrend = lower highs and lower lows. Three degrees: primary (a year or more), secondary (three weeks to three months, retracing one-third to two-thirds), minor (under three weeks). A trend is assumed intact until a definite reversal signal; volume should expand in the trend's direction.
- **Trendline.** Up: straight line through two successive higher swing lows; the third touch validates it. Channel: parallel line through the intervening swing high.
- **Moving-average trend.** Up if `C > MA(n)` and MA slope > 0; or fast MA > slow MA (50 > 200 = "golden cross", reverse = "death cross").
- **ADX** (formula in §3): > 25 trending, < 20 non-trending (Wilder's convention); direction from +DI vs −DI.
- **Range.** No higher-high/higher-low or lower-high/lower-low sequence; price alternates between a horizontal high and low; ADX < 20; flat MAs.
- **Break of trend.** Uptrend ends when price closes below the last confirmed higher low (Dow), below the trendline (Murphy's filters: a close 3% beyond for stocks, 1% for futures, or two consecutive closes), or below the MA.
- **Pullback vs reversal.** Pullback = counter-trend leg that ends above the last higher low (commonly 33–62% of the prior leg). Reversal = lower high followed by a close below the last higher low.
- **Multi-timeframe.** Direction from a timeframe about 4–6× higher (Elder's triple screen); entry on the lower one.

**How traders use it**
- Enter with the trend on a pullback to a trendline, MA or prior swing; stop beyond the last swing; target the prior extreme or channel line; trail under higher lows or an MA.
- Ranges are faded at the edges, stop outside the range.

**Common mistakes**
- Trendlines redrawn after the fact, through wicks or bodies as convenient.
- Swing points used before confirmation (look-ahead).
- Reading rising ADX as "up" (it has no direction).
- Trend rules applied in a range (whipsaw); every pullback called a reversal before structure breaks.

**Evidence**
- Trend persistence: significant time-series momentum in each of 58 liquid futures (equity index, currency, commodity, bond); returns persist 1–12 months, then partly reverse [A] ([Moskowitz, Ooi & Pedersen 2012](https://econpapers.repec.org/RePEc:eee:jfinec:v:104:y:2012:i:2:p:228-250)).
- MA and range-break rules: DJIA 1897–1986, 26 rules; buy signals earned more than sell signals and were less volatile; returns not explained by four standard null models [A] ([Brock, Lakonishok & LeBaron 1992](https://ideas.repec.org/a/bla/jfinan/v47y1992i5p1731-64.html)). Robust to data-snooping in-sample across ~7,846 rules, but the best rule was not superior in 1987–1996 [A] ([Sullivan, Timmermann & White 1999](https://econpapers.repec.org/RePEc:bla:jfinan:v:54:y:1999:i:5:p:1647-1691)). Same rules, DJIA 1897–2011: in-sample performance fully offset by low transaction costs [A] ([Bajgrowicz & Scaillet 2012](https://econpapers.repec.org/RePEc:eee:jfinec:v:106:y:2012:i:3:p:473-491)).
- FX: filter and MA profits of the 1970s–80s were genuine but gone by the early 1990s [A] ([Neely, Weller & Ulrich 2009](https://econpapers.repec.org/RePEc:cup:jfinqa:v:44:y:2009:i:02:p:467-488_09)). 21,000+ rules, 30 currencies, 45 years of daily data: significant predictability after data-snooping control [A/S] ([Hsu, Taylor & Wang 2016](https://ideas.repec.org/a/eee/inecon/v102y2016icp188-208.html)).
- Survey: of 95 modern studies, 56 positive, 20 negative, 19 mixed; positive results often suffer from data snooping, ex-post rule selection and weak cost/risk treatment [A] ([Park & Irwin 2007](https://ideas.repec.org/a/bla/jecsur/v21y2007i4p786-826.html)).
- 10-month SMA on the S&P 500 from 1900: similar return, lower volatility and drawdown, before costs [S] ([Faber 2007](https://papers.ssrn.com/abstract=962461)).
- Hand-drawn trendlines, channels, ADX thresholds, multi-timeframe alignment: no large-sample test found.

---

## 3. Indicators

All are functions of past price or volume, so all lag. "Leading" is a convention for oscillators that can turn before price and for levels fixed in advance.

| Indicator | Construction and defaults | Standard reading | Typical misuse | Class |
|---|---|---|---|---|
| SMA | Mean of last n closes. Lengths 9/10, 20/21, 50, 100, 200 | Price above rising MA = uptrend; fast/slow cross; dynamic S/R | Whipsaw in ranges; fitted lengths; treating the MA as an exact level | Lagging (≈ (n−1)/2 bars) |
| EMA | `EMA = α·C + (1−α)·EMA₋₁`, `α = 2/(n+1)`, seeded with an SMA | As SMA, faster | Same; values differ by seed and history length | Lagging |
| RSI (Wilder) | Gains/losses of close; first average = SMA(14); then `avg = (avg₋₁·13 + x)/14`; `RSI = 100 − 100/(1 + avgGain/avgLoss)`. n = 14 | > 70 overbought, < 30 oversold; divergence; failure swings | Selling because > 70 in a strong trend; EMA-smoothed variants give different values | Called leading |
| MACD (Appel) | `MACD = EMA12 − EMA26`; `signal = EMA9(MACD)`; `histogram = MACD − signal` | Signal cross; zero cross (= EMA12/26 cross); divergence | Unbounded, so not an overbought gauge; crosses in ranges | Lagging |
| Stochastic (Lane) | `%K = 100·(C − LL14)/(HH14 − LL14)`; `%D = SMA3(%K)`; slow = %K smoothed by 3 again (14,3,3) | > 80 / < 20; %K/%D cross; divergence | Stays pinned at the extreme in trends | Called leading |
| Bollinger Bands | Middle = SMA20; bands = ± 2 population standard deviations of 20 closes. `%B = (C − lower)/(upper − lower)`; `BandWidth = (upper − lower)/middle` | Volatility envelope; squeeze (low BandWidth) precedes expansion; price can "walk the band" in a trend | A band touch treated as a reversal signal by itself | Lagging |
| ATR (Wilder) | `TR = max(H−L, abs(H−C₋₁), abs(L−C₋₁))`; `ATR = (ATR₋₁·13 + TR)/14` | Volatility unit for stops (multiples of ATR), sizing, thresholds | Read as direction; comparing raw ATR across instruments | Lagging, non-directional |
| ADX (Wilder) | `+DM = H−H₋₁` if it exceeds `L₋₁−L` and 0, else 0; −DM mirrored; Wilder-smooth 14; `±DI = 100·smoothed(±DM)/smoothed(TR)`; `DX = 100·abs(+DI − −DI)/(+DI + −DI)`; ADX = Wilder-smoothed DX | > 25 trend, < 20 none; DI cross gives direction | Read as direction; falling ADX read as reversal | Very lagging |
| VWAP | `Σ(TP·V)/ΣV` from session start, `TP = (H+L+C)/3`; resets each session; anchored VWAP starts at a chosen bar | Session fair value; execution benchmark; above = average buyer of the session in profit | Spot FX has no consolidated volume (tick-count proxy); used across sessions without anchoring | Lagging |
| Volume / OBV (Granville) | `OBV = OBV₋₁ + V` if C > C₋₁, `− V` if lower, unchanged if equal | Volume should expand with the trend and on breakouts; OBV divergence | OBV's level is arbitrary; broker tick volume ≠ market volume | Called leading |
| Ichimoku (Hosoda) | Tenkan = (HH9 + LL9)/2; Kijun = (HH26 + LL26)/2; Senkou A = (Tenkan + Kijun)/2 plotted 26 ahead; Senkou B = (HH52 + LL52)/2 plotted 26 ahead; Chikou = close plotted 26 back | Above cloud bullish; Tenkan/Kijun cross; cloud as S/R; Chikou confirms | Shift errors create look-ahead in code; one component read alone | Lagging (cloud is drawn ahead from past data) |
| Fibonacci retracement | Up-leg from swing low A to swing high B: `level = B − r·(B − A)`, r = 0.236, 0.382, 0.5, 0.618, 0.786 (0.5 is not a Fibonacci ratio) | Pullback expected to end near a level, 38.2–61.8% most cited | Subjective swing choice; five levels plus tolerance make a "hit" nearly certain | Fixed in advance |
| Pivot points (floor) | Prior session: `P = (H+L+C)/3`; `R1 = 2P − L`; `S1 = 2P − H`; `R2 = P + (H − L)`; `S2 = P − (H − L)`; `R3 = H + 2(P − L)`; `S3 = L − 2(H − P)` | Above P bullish bias; S/R levels as intraday targets | Session ambiguity in 24-hour markets; mixing variants (Woodie, Camarilla) | Fixed in advance |

Wilder smoothing is an EMA with α = 1/n (EMA length 2n − 1); platforms using a standard EMA give different RSI/ATR/ADX values ([TA-Lib ADX](https://ta-lib.org/functions/adx), [StockCharts ADX](https://chartschool.stockcharts.com/table-of-contents/technical-indicators-and-overlays/technical-indicators/average-directional-index-adx), [Macroption ATR](https://www.macroption.com/atr-calculation/)).

**How traders use them**: trend filter (MA, ADX, Ichimoku); trigger (crosses, RSI/Stochastic leaving an extreme); stop distance (ATR); targets (pivots, Fibonacci extensions 1.272/1.618, opposite band).

**Common mistakes**: indicators built from the same closes counted as independent confirmation; parameters optimised on the test sample; divergence found with hindsight; oscillator readings in trends, trend readings in ranges.

**Evidence**
- Moving averages: §2. Positive historically in equities and FX; absent after costs or decayed in later samples.
- RSI and MACD: FT30, 60 years; both beat buy-and-hold "in most cases" [A] ([Chong & Ng 2008](https://ideas.repec.org/a/taf/apeclt/v15y2008i14p1111-1114.html)); a follow-up across other markets found the rules not robust to subperiods [S] (Chong, Ng & Liew 2014).
- Bollinger Bands: after transaction costs, consistently unable to beat buy-and-hold; a contrarian use did better [A] ([Lento, Gradojevic & Wright 2007](https://ideas.repec.org/a/taf/raflxx/v3y2007i4p263-267.html)).
- Ichimoku: four stock indices 1995–2018 and four currency pairs 2003–2018; some rules profitable on indices under a parameter sweep, none on currencies [A] ([Deng et al. 2021](https://ideas.repec.org/a/wly/ijfiec/v26y2021i4p5321-5336.html)).
- Fibonacci: DJIA 1914–2002, block bootstrap; no evidence that trend ratios cluster at Fibonacci ratios [S] ([Batchelor & Ramyar 2006](https://openaccess.city.ac.uk/16276/)).
- Pivot points: one non-peer-reviewed test on 1-minute data reports the standard levels "work" 51–60% of the time [S] ([Bulkowski](https://thepatternsite.com/PivotPoints.html)); no academic test found.
- Stochastic, ATR, ADX, VWAP, OBV: no independent large-sample test of predictive power found.

---

## 4. Support and resistance

**Definition**
- Support = "a level or area on the chart under the market where buying interest is sufficiently strong to overcome selling pressure"; resistance is the opposite (Murphy, quoted in Osler 2000).
- Sources of levels (codable): confirmed swing highs/lows; prior day/week/month high, low and close; session open; round numbers (FX: prices ending 00 or 50; equities: whole units); moving averages and VWAP (dynamic); pivots; Fibonacci levels.
- **Zone vs line.** Swing points within a tolerance (convention: 0.25–0.5 × ATR) merge into one zone bounded by the outermost wick and the nearest body edge. Touches = separate swing points inside the zone.
- **Role reversal (flip).** Resistance closed above becomes support, and vice versa.
- **Breakout.** A close beyond the zone; filters: distance (percentage or ATR fraction), two consecutive closes, above-average volume.
- **Fakeout.** Price trades beyond the level and closes back inside on the same or a following bar (bull/bear trap; Wyckoff spring/upthrust).
- **Retest.** After a breakout, price returns to the level from the other side (Bulkowski: throwback after an upward break, pullback after a downward break).

**How traders use it**
- Bounce: enter at the zone on a rejection candle; stop beyond the zone; target the opposite zone.
- Breakout: enter on the close beyond; stop back inside; target the range height projected from the break.
- Retest: enter when the flipped level holds; stop beyond it. Fakeout: enter against the failed break; stop beyond its wick.

**Common mistakes**
- So many levels that every price is "at a level"; exact lines instead of zones; levels drawn with hindsight.
- Breakouts entered on a forming bar; stops exactly at round numbers.
- Any reaction read as proof: prices bounce at arbitrary levels more than half the time (below).

**Evidence**
- Published FX levels: six firms, USD/DEM, USD/JPY, GBP/USD, Jan 1996–Mar 1998, one-minute quotes 9:00–16:00 New York, about 64,000 levels. Hit = within 0.01%; bounce = still on the right side 15 minutes later. Bounce frequency 60.8% at published levels vs 56.2% at 10,000 sets of arbitrary levels; significant in 13 of 16 firm-currency pairs; weaker in the higher-volatility second half. Predictive power lasted at least five days. Levels given by more than one firm were not better. Firms' strength ratings carried no information. 70% of levels ended in 0 and 96% in 0 or 5. Profitability was not tested [P] ([Osler 2000](https://www.newyorkfed.org/medialibrary/media/research/epr/00v06n2/0007osle.html)).
- Mechanism: at a large dealing bank, take-profit orders cluster at round numbers (trend reverses there) and stop-loss orders cluster just beyond them (trend accelerates once crossed) [A] ([Osler 2003](https://ideas.repec.org/a/bla/jfinan/v58y2003i5p1791-1819.html)).
- Technical levels coincide with depth already resting on the limit order book [A] ([Kavajecz & Odders-White 2004](https://ideas.repec.org/a/oup/rfinst/v17y2004i4p1043-1071.html)).
- Breakouts: the range-break rule produced the buy/sell asymmetry in §2 (daily DJIA). Curcio et al. (1997), as cited by Osler, found that intraday FX prices do not on average trend after a level is breached.
- Retests: 56% of 10,878 chart patterns with downward breakouts pulled back to the breakout level within 30 days [S] ([Bulkowski 2008](https://tradingmarkets.com/recent/two_patterns_you_never_heard_of_throwbacks_and_pullbacks-676785)).
- Touch count, zone width, role reversal: no rigorous test found.

---

## 5. Candle patterns

Coding conventions: doji = body ≤ 0.1 × range; small body ≤ 0.3 × range; long body ≥ 0.6 × range and above the recent average. "After a decline/advance" = short-term trend into the pattern (any §2 definition).

| Pattern | Shape rule | Context | Reading |
|---|---|---|---|
| Doji (long-legged: both wicks long) | body ≤ 0.1 × range | After an extended move | Indecision; reversal warning, needs confirmation |
| Dragonfly doji | doji with O ≈ C ≈ H, long lower wick | After a decline | Bullish reversal |
| Gravestone doji | doji with O ≈ C ≈ L, long upper wick | After an advance | Bearish reversal |
| Four-price doji | O = H = L = C | Illiquid bar | No information |
| Spinning top | small body, both wicks longer than body | Any | Indecision |
| Marubozu | wicks absent (≤ 5% of range); white: O = L, C = H | Any | Momentum, continuation |
| Hammer | lower wick ≥ 2 × body; upper wick ≤ 10% of range; body in top third; colour free | After a decline | Bullish reversal |
| Hanging man | hammer shape | After an advance | Bearish reversal; Nison requires a lower close next bar |
| Inverted hammer | upper wick ≥ 2 × body; lower wick small; body in bottom third | After a decline | Bullish reversal, needs confirmation |
| Shooting star | inverted-hammer shape | After an advance | Bearish reversal |
| Pin bar | one wick ≥ 2/3 of range, body in the opposite third, wick protrudes beyond adjacent bars | At a level or trend extreme | Reversal against the wick (hammer/shooting-star family, colour ignored) |
| Bullish engulfing | 1 black, 2 white; `O2 ≤ C1` and `C2 ≥ O1`, not both equal | After a decline | Bullish reversal |
| Bearish engulfing | 1 white, 2 black; `O2 ≥ C1` and `C2 ≤ O1`, not both equal | After an advance | Bearish reversal |
| Bullish harami | 1 long black; body 2 inside body 1 | After a decline | Bullish reversal (weak) |
| Bearish harami | 1 long white; body 2 inside body 1 | After an advance | Bearish reversal (weak) |
| Harami cross | harami whose second candle is a doji | As harami | Stronger harami |
| Piercing line | 1 long black; `O2 < L1`; `C2 >` midpoint of body 1 and `< O1` | After a decline | Bullish reversal |
| Dark cloud cover | 1 long white; `O2 > H1`; `C2 <` midpoint of body 1 and `> O1` | After an advance | Bearish reversal |
| Tweezer top / bottom | adjacent bars with equal highs / equal lows (within a tolerance) | After an advance / decline | Reversal |
| Inside bar | `H2 ≤ H1` and `L2 ≥ L1` (ranges, not bodies) | Any | Contraction; traded as a breakout, usually with the trend |
| Outside bar | `H2 > H1` and `L2 < L1` | Any | Expansion; direction from the close |
| Morning star | 1 long black; 2 small body gapping below body 1; 3 white closing above midpoint of body 1 | After a decline | Bullish reversal |
| Evening star | mirror of morning star | After an advance | Bearish reversal |
| Doji star / abandoned baby | star with a doji middle; abandoned baby if the doji's wicks also gap from both neighbours | As stars | Stronger star; rare |
| Three white soldiers | three long white candles, each closing higher near its high, each opening inside the prior body | After a decline or base | Bullish reversal |
| Three black crows | mirror | After an advance | Bearish reversal |
| Three inside / outside up, down | harami / engulfing + third candle closing further in the new direction | As harami / engulfing | Confirmed version |

In 24-hour markets opens rarely gap, so gap conditions (piercing, dark cloud, stars) are relaxed to `O2 ≈ C1`.

**How traders use them**: at a pre-defined level or trend extreme. Entry at the pattern's close or on a break of its extreme; stop beyond its opposite extreme; target from structure (Nison: candles give no price targets).

**Common mistakes**: no prior trend (a hammer in a range is only a shape); patterns named on forming bars; size not judged against ATR; a "reversal rate" read as a win rate.

**Evidence**
- Bulkowski, 103 patterns, daily US stocks, 4.7 million candle lines; frequency ranked on S&P 500 stocks Aug 1996–Aug 2006; bull-market figures; a pattern "works" if price closes beyond its extreme in the stated direction, which says nothing about the size of the move [P] ([May 2011](https://www.fidelity.com/bin-public/060_www_fidelity_com/documents/InvestmentCandles2.pdf), [June 2011](https://www.fidelity.com/bin-public/060_www_fidelity_com/documents/Top10CandlesWork_620095.pdf)). Among frequent patterns, 13 worked at least 66% of the time. Read directly: bearish engulfing 79% reversal; three outside up 75%, down 69%; three black crows break downward 78% of the time; three white soldiers break downward one-fourth as often as upward; bearish doji star continues upward 69% (opposite of theory); the best 10-day performers are too rare to trust (16, 36, 4 and 85 samples).
- Quoted from Bulkowski by others [S] ([StockCharts](https://articles.stockcharts.com/article/stockcharts-insider-every-candlestick-scan-in-the-library-ranked-and-why-the-popular-ones-may-fall-short/)): three white soldiers 82%, morning star 78%, evening star 72%, bullish engulfing 63%, hammer 60%, shooting star 59%, bullish harami 53%, gravestone doji 51%, dragonfly doji 50%, bearish harami 47%, hanging man 41%. Doji and harami are coin flips; hanging man and bearish harami more often continue.
- DJIA component stocks 1992–2002, bootstrap: candlestick rules have no value [A/S] ([Marshall, Young & Rose 2006](https://econpapers.repec.org/RePEc:eee:jbfina:v:30:y:2006:i:8:p:2303-2323); [thesis](https://mro.massey.ac.nz/handle/10179/1604)).
- S&P 500 stocks 1992–1996, eight three-day reversal patterns: reported as highly significant, close to 1% over a two-day hold [S] ([Caginalp & Laurent 1998](https://ideas.repec.org/a/taf/apmtfi/v5y1998i3-4p181-205.html)); Marshall et al. conclude the opposite.
- 83 rules, 30 DJIA stocks, 5-minute bars, Apr 2010–Apr 2011: not exploitable after costs and data-snooping control [S] ([Duvinage, Mazza & Petitjean 2013](https://ideas.repec.org/a/taf/quantf/v13y2013i7p1059-1070.html)).
- Taiwan Top 50 component stocks 2002–2008: three bullish two-day reversal patterns profitable [A] ([Lu, Shiu & Liu 2012](https://ideas.repec.org/a/wly/revfec/v21y2012i2p63-68.html)).
- DAX and Bund futures intraday 2002–2003 ([Fock, Klein & Zwergel 2005](https://opus.bibliothek.uni-augsburg.de/opus4/frontdoor/index/index/year/2017/docId/35176)): result not retrieved.
- Inside bar, outside bar, pin bar: no peer-reviewed test found; blog-level tests report no stand-alone edge (e.g. [hourly gold inside bars](https://www.mql5.com/en/blogs/post/786017)).

---

## 6. Engulfing in depth

**Definition variants** (bullish; bearish mirrored)
1. **Body engulfs body (Nison, Bulkowski; the standard).** Candle 1 black, candle 2 white; `O2 ≤ C1` and `C2 ≥ O1`; tops or bottoms of the bodies may be equal, not both; wicks need not be covered; must follow a decline. Nison waives the opposite-colour rule when body 1 is doji-small.
2. **Gap form (session markets).** Strict `O2 < C1` and `C2 > O1`.
3. **24-hour form (FX, crypto).** `O2 ≈ C1` within a tick or spread, and `C2 > O1`.
4. **Range engulfing.** `H2 > H1` and `L2 < L1` with a white close: an outside bar with a directional close; stricter and rarer.
5. **Close-beyond form (retail price action).** `C2 > H1`: the close clears the whole prior candle.

Size filter (convention): body 2 ≥ 1–1.5 × body 1 and range 2 ≥ a fraction of ATR.

**How traders use it**
- Entry: (a) market at the close of candle 2; (b) stop order above H2 on the next bar; (c) limit at 50% of body 2 on a retrace.
- Stop: below the lowest low of the two candles plus a buffer (spread or a fraction of ATR).
- Target: next opposing S/R zone, or a fixed multiple of risk (2R is commonly taught); the pattern implies no target.
- **At a level.** Read as stronger when the pair pierces a support zone and candle 2 closes back above it (sweep and reclaim), with the higher-timeframe trend.
- **As order-block origin.** In "smart money" usage (not classical TA) a bullish order block is the last down-close candle before an impulsive rise that breaks structure: candle 1 of the pair. Its range is marked as a zone; a later return to it is the entry.

**Common mistakes**
- No prior trend. Bulkowski's "last engulfing" patterns show context decides: a black candle engulfing a white one in a downtrend (theory: bullish reversal) is a bearish continuation 65% of the time; a white engulfing a black in an uptrend continues upward 68% [P].
- Any larger opposite candle counted as engulfing; body and range definitions mixed in one test.
- Entering before candle 2 closes.
- Stop inside the pattern; a tall candle 2 makes the stop wide and reward-to-risk poor.
- Reading 79% / 63% as win rates.

**Evidence**
- Bearish engulfing: reversal 79% in a bull market [P]; overall performance rank 91 of 103 [S]. Bullish engulfing: reversal 63%, rank 84 of 103 [S] ([Bulkowski](https://thepatternsite.com/BullEngulfing.html)). High breakout rate, poor follow-through.
- Three outside up (bullish engulfing plus a higher close) 75%; three outside down 69% [P].
- Engulfing at a level, and the order-block reading: no independent test found.

---

## 7. Price action

**Definition**
- Trading from price alone: structure (swing sequence), horizontal levels and candle shapes, without derived indicators.
- **Break of structure (BOS).** A close beyond the most recent confirmed swing in the trend's direction (uptrend: above the last swing high). The first break against the trend (close below the last higher low) is the change of character; with a lower high it equals a Dow reversal.
- **Pullback entry.** After a BOS, wait for a retrace to the broken level, a prior swing, or 38–62% of the impulse leg; enter on a rejection candle.
- **Breakout-retest.** Close beyond a zone, return to it, hold (candle closes on the breakout side), entry.
- **Pin bar setup.** Pin bar (§5) whose wick pierces a level, in the direction of the higher-timeframe trend. Entry on a break of the pin's body-side extreme or at 50% of the bar; stop beyond the wick.
- **Inside bar setup.** Inside bar (§5) after a strong "mother" bar in a trend. Stop orders at the mother bar's high and low; stop at the other side, or at its midpoint.
- **Confluence.** Two or more reasons at one price (level, trend, candle, round number).
- **Momentum from candles.** Large bodies closing near the extreme, little overlap between consecutive bars, shallow pullbacks = strong; shrinking bodies, growing wicks against the move, overlapping bars = weakening.

**How traders use it**: bias from higher-timeframe structure; trigger on a closed candle at a level; stop beyond the invalidating structure; target the next level; reward-to-risk of 2:1 commonly required.

**Common mistakes**
- Structure labelled with hindsight; unconfirmed swings.
- "Confluence" counted from correlated inputs (a Fibonacci level, a pivot and an MA all derive from the same recent prices).
- Every wick called a pin bar; inside bars traded in ranges; stops at obvious swings and round numbers, where stop-loss orders concentrate (Osler 2003).

**Evidence**
- Discretionary price-action trading: no academic study found; untestable unless written as rules.
- Published levels raise the bounce rate about 4.6 points over arbitrary levels; agreement between sources adds nothing (Osler 2000) [P]: the only test found bearing on confluence, and negative.
- Algorithmically detected chart patterns: US stocks 1962–1996, kernel regression; several of ten patterns (head-and-shoulders, double tops/bottoms, triangles, rectangles, broadening) change the conditional return distribution, more so for Nasdaq stocks; profitability not tested [A/S] ([Lo, Mamaysky & Wang 2000](https://www.nber.org/papers/w7613)).
- Breakouts, retests: §4. Pin bar, inside bar: §5 (no stand-alone edge shown).
- Published rules decay (Neely et al. 2009; Sullivan et al. 1999); any tested setup needs data-snooping control and costs (Park & Irwin 2007).
