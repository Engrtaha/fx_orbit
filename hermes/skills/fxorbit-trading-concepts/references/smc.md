# ICT / SMC concepts: mechanical reference with evidence

Researched 2026-12-26. Notation: candle `i` has `O,H,L,C`; "NY" = New York local time (follows US daylight saving). Source quality: ICT's own teaching is video lectures with no written canon, so definitions below come from secondary glossaries (mainly the LuxAlgo concept library, TradingView open-source scripts, broker academies) and they disagree at the margins. Evidence items are named with sample, market, finding; "not verified" marks anything not confirmed in a page read during this pass.

## 1. ICT (Inner Circle Trader)

**Definition.** A discretionary price-action methodology taught by Michael J. Huddleston (YouTube mentorships, 2016 onward; free "2022 Mentorship"). Premise: an "interbank price delivery algorithm" moves price between pools of resting orders (liquidity) and price inefficiencies. Vocabulary:

- **Swing high/low:** pivot with N lower highs (higher lows) each side; ICT's minimum is the 3-candle fractal (N=1).
- **BOS (break of structure):** close beyond the last confirmed swing in the trend direction. **MSS / CHoCH:** close beyond the last confirmed swing *against* the trend (uptrend: close below the most recent higher low). ICT counts an MSS only after a liquidity raid and with displacement.
- **Dealing range, equilibrium, premium/discount:** range = [swing low `L`, swing high `H`]; `EQ = (H+L)/2`; price > EQ is premium (look to sell), < EQ is discount (look to buy).
- **OTE (optimal trade entry):** retracement of 62%–79% of an impulse leg, 70.5% the preferred price. Long: `level(p) = H − p·(H−L)`. Classical fib uses 61.8/78.6.
- **PD arrays:** ordered reference points inside the range: old high/low, rejection block, order block, FVG, liquidity void, breaker, mitigation block, equilibrium. Ordering changed across teaching eras.
- **Killzones (NY time):** Asia 20:00–00:00 (some sources 20:00–22:00); London 02:00–05:00; New York AM 07:00–10:00 for FX, 08:30–11:00 for index futures; London close 10:00–12:00; New York PM 13:30–16:00.
- **Power of Three / AMD:** around a period's open: accumulation (range near the open), manipulation (false move beyond one side = **Judas swing**), distribution (displacement back through the open, close near the opposite extreme). Daily anchor: 00:00 NY open. Common mapping: Asia = accumulation, London open = manipulation, London/NY = distribution. Bullish day: low forms early *below* the open.
- **Silver bullet:** FVG entry formed by displacement inside 03:00–04:00, 10:00–11:00 or 14:00–15:00 NY, after a sweep; target the opposing pool; no FVG in the window = no trade.
- **Daily bias:** the expected draw (toward previous-day high or low / a higher-timeframe array). ICT gives no formula; community proxies exist (e.g. close above previous day's high = bias up) and are not ICT canon.
- **Breaker / mitigation block:** see §2. **FVG, BPR, NWOG/NDOG:** see §3.
- **SMT divergence:** two correlated instruments A, B at time-matched swings. Bearish: `HA2 > HA1` and `HB2 < HB1`. Bullish: `LA2 < LA1` and `LB2 > LB1`. Pairs: ES/NQ/YM, EURUSD/GBPUSD, gold/silver; inverse logic versus DXY.
- **2022 model:** (1) mark pools on 15m–1h (previous-day high/low, session extremes, equal highs/lows); (2) raid of one pool in a killzone; (3) 1–5m displacement that closes through the last opposing swing (MSS) and leaves an FVG; (4) limit entry in that FVG; (5) stop beyond the raided extreme; (6) target the opposite pool.
- **Market maker buy model (MMBM) / sell model (MMSM), together MMXM:** original consolidation → price steps down through 2–3 smaller consolidations (engineering sell-side liquidity) → sweep of a higher-timeframe objective + displacement up (smart money reversal) → re-accumulation back up through the same consolidations, nearest first → original consolidation or beyond. Sell model is the mirror.

**How traders use it.** Higher-timeframe draw → wait for a killzone → raid → MSS with displacement → enter on FVG/OB/OTE retrace → stop behind the raid → target opposing liquidity.

**Disagreements.** Killzone boundaries differ by 30–90 minutes between sources; Asia window differs (20:00–22:00 vs 20:00–00:00); BOS by close vs by wick; CHoCH (SMC) vs MSS (ICT) used interchangeably or not; PD-array ordering.

**Evidence and criticism.**
- No audited track record for the author or any named model (LuxAlgo, Silver Bullet and Model 2022 pages: "no audited public statistics", "no independently verified track record": https://www.luxalgo.com/library/concept/silver-bullet/). Claims of failed public account challenges exist but only in a prop firm's blog and user reviews (https://phidiaspropfirm.com/education/is-ict-legit, https://www.forexpeacearmy.com/forex-reviews/13001/theinnercircletrader-forex-training): weak sources.
- Mahadzva (2026), "Smart Money or Costly Folklore?", SSRN preprint, unreviewed (https://papers.ssrn.com/sol3/papers.cfm?abstract_id=7430998; details as reported at https://thortradecopier.com/blog/does-ict-smart-money-concepts-work): six mechanically coded ICT/SMC rules, intraday EURUSD, GBPUSD, AUDUSD, USDJPY, walk-forward/bootstrap/permutation/holdout. "We find no evidence that ICT/SMC concepts work as literally taught." Best result (EURUSD 1h, faded CHoCH with FVG retrace: p = 0.0192, 60 holdout trades, profit factor 1.50) fails a deflated-Sharpe check.
- StatOasis (Ali Casey, 2026; https://statoasis.com/overfit/research/ict-backtest-what-survives): OB, FVG, sweep, OTE as long-only daily rules on SPY/QQQ/DIA/IWM, 648 backtests, no costs. Of 32 t-statistics one exceeded 2 (OTE on DIA, 10-day, t = +2.07). None beat buy-and-hold on net profit.
- FibAlgo open-source test (https://github.com/FibAlgo/smart-money-concepts-backtest): Fed H.10 daily FX from 1974, weekly candles, each rule compared with 1,000 direction-randomised series, no costs. OTE 32.6% (luck 29.9–33.9%); SMT 50.9% (47.7–52.4%); only BOS follow-through was above luck (57.5% of 854; luck 45.2–54.7%).
- Criticism: hard to falsify (any reversal is a "raid", any failure a "wrong draw"); labels are easiest in hindsight; vocabulary overlaps Wyckoff and supply/demand (§8). Killzones, silver bullet, MMXM: no independent test found.

## 2. Order block (OB)

**Definition.**
- **Bullish OB:** the last down-close candle (`C<O`), or run of consecutive down-close candles, before an impulsive up-move that closes above a prior swing high (BOS/MSS). **Bearish OB:** last up-close candle before an impulsive down-move that closes below a prior swing low.
- **Zone bounds:** full range `[L,H]` (most common), body `[min(O,C), max(O,C)]`, or open-to-extreme. **Mean threshold** = 50% of the zone.
- **Valid** requires displacement (§10). Grading extras, not universal: prior liquidity sweep, FVG in the leg away, bullish OB in discount / bearish in premium, higher-timeframe agreement.
- **Mitigated:** price trades back into the zone (variants: first touch, 50%, full). **Invalid:** a close through the far edge (bullish: close below `L`); a commonly taught ICT rule is no close beyond the mean threshold.
- **Breaker:** a failed OB with a liquidity run. Bullish breaker: swing low → swing high → sell-off *below the swing low* (raid) → displacement back above the swing high; the down-close candles of the failed leg become support. **Mitigation block:** the same flip where the failing swing did *not* take the prior extreme. Looser usage calls any violated OB a breaker.

**How traders use it.** Limit at the near edge (bullish: OB high / open) or at the mean threshold; or wait for a lower-timeframe CHoCH inside the zone. Stop beyond the far edge. Target: next opposing liquidity pool or opposing OB/FVG.

**Disagreements.** Body vs wick bounds; whether a structure break, sweep or FVG is mandatory; mitigation = touch vs 50% vs full; whether a mitigated OB can be reused; some indicators define OBs by volume pivots, not by candle colour.

**Evidence and criticism.**
- algolego, "Order Block Statistics: Real Win Rate vs Random Levels" (https://www.tradingview.com/script/yFmy3VBi-Order-Block-OB-Statistics-Real-Win-Rate-vs-Random-Levels/): OB = last opposite candle before a close-based BOS; entry on return to near edge; symmetric target/stop in ATR or zone-height units; matched placebo zones. EURUSD, BTCUSDT, ES1!; 31 runs, 23 distinct estimates. Mean real-minus-placebo −0.87 percentage points; 15 negative, 7 positive, 1 zero; "No tested configuration met the full decision rule." Controls do not match momentum; single author, not peer reviewed.
- FibAlgo: OB "holds" 30.4% of 2,461 cases (luck 27.9–31.3%); breaker 34.3% (30.1–36.2%); mitigation block 35.9% (31.3–37.5%).
- StatOasis: SPY 5-day edge after OB signal +0.121%, t = +1.22 (736 events); OB was the only family where a majority of variants beat random entry on all four ETFs (SPY 81.5%, DIA 66.7%, QQQ 59.3%, IWM 55.6%), best-variant figures chosen after the fact.
- No peer-reviewed study found. The claim that an OB marks institutional orders cannot be checked from OHLC data.

## 3. Fair value gap (FVG) / imbalance

**Definition.** Three consecutive candles 1,2,3.
- **Bullish FVG:** `L3 > H1`; zone = `[H1, L3]`. **Bearish FVG:** `H3 < L1`; zone = `[H3, L1]`. Candle 2 is the displacement candle.
- **Consequent encroachment (CE):** `(top + bottom)/2`.
- **Filled:** price reaches the far edge (bullish: `L ≤ H1`); "touched" = enters the zone; many models treat CE as filled enough.
- **Inversion FVG (IFVG):** an FVG that price *closes* through; polarity flips (broken bullish FVG = resistance). Looser sources accept a wick through.
- **Balanced price range (BPR):** the overlap of a bullish and a bearish FVG; no overlap = no BPR.
- **NWOG:** span between Friday's close and the week's reopening price (CME: Friday 17:00 NY → Sunday 18:00 NY). **NDOG:** same across the daily halt (17:00 → 18:00 NY). Levels: high, low, midpoint.
- **Not the same as:** an opening gap (needs a session boundary); a volume imbalance (bodies gap, wicks overlap).

**How traders use it.** Limit at the near edge or CE after displacement, in the direction of the displacement; stop beyond the far edge or beyond candle 1's extreme / the swing that started the leg; target opposing liquidity. Usually filtered by minimum size (ATR fraction) and location (discount for longs).

**Disagreements.** Fill = touch vs CE vs far edge; close vs wick for inversion; whether a filled gap is dead or reusable; minimum size.

**Evidence and criticism.** The common "FVGs usually fill" claim is close to a base-rate effect.
- deltaterminal, "Gold FVG Fill Stats" (https://www.tradingview.com/script/Vaf4hCvt-Gold-FVG-Fill-Stats/): XAU/USD spot, 5-minute, Jan 2023–Aug 2026, 55,739 gaps. 85% fully filled by day close; a same-width zone with no gap filled 84.7%. By birth window: Asia 93%, New York afternoon 71% (less day left).
- Random-walk simulation (https://thortradecopier.com/blog/does-ict-smart-money-concepts-work): 1,000,000 simulated bars, 148,789 bullish gaps. Revisited within 20 bars: gap 83.4% vs random level at the same distance 83.5%; fully filled 73.1% vs 73.1%. Buying the first touch with symmetric stop/target won 50.2% of 123,750 trades vs 50.1% for random levels.
- FibAlgo: weekly FX, filled within 52 weeks 79.2% of 7,998 (luck 80.5–84.5%; ECB data 83.0%, inside luck); "holds" 24.3% (luck 23.3–25.4%).
- Forex Tester blog (https://forextester.com/blog/fair-value-gap-backtest/, page blocked, figures from search snippet only): EURUSD 1h, 3,703 gaps, 94.9% filled within a month; control level touched 86.4% vs gap 81.9%.
- StatOasis: SPY 5-day edge after FVG entry −0.005%, t = −0.08 (1,122 events).
- A second SSRN preprint (Bindra, 2026; 473 FVG trades, 78.0% win rate) is reported second-hand with no baseline or costs; not located, unverified.
- No peer-reviewed study found. Evidence absent for BPR, NWOG/NDOG, IFVG.

## 4. Liquidity

**Definition.** "Liquidity" here = resting stop and breakout orders, not market depth.
- **Buy-side liquidity (BSL):** buy stops above highs. **Sell-side (SSL):** sell stops below lows. Named for the orders filled, not the trade taken after.
- **Pools:** previous day/week/month high and low, session highs/lows (Asia, London, NY), swing highs/lows, **equal highs/lows** (two or more swings within a tolerance, e.g. a fraction of ATR), trendline touches, round numbers.
- **Sweep / grab / raid / stop run:** `H > level` and `C < level` on the same candle or within a few bars (close back inside). A close beyond the level with follow-through is a breakout. "Run" also names a move that takes the level and continues.
- **External range liquidity (ERL):** beyond the dealing-range high/low. **Internal (IRL):** FVGs, OBs, minor equal highs/lows inside the range. Heuristic: after ERL is taken the next draw is IRL, then the opposite ERL.
- **Turtle soup:** Raschke & Connors, *Street Smarts* (1995), daily bars. Buy: today makes a new 20-day low; the previous 20-day low is at least 4 sessions old; buy stop 5–10 ticks above the previous 20-day low. "Plus One": enter next day (prior low ≥ 3 sessions old). ICT reuses the name for any failed break of an old high/low.

**How traders use it.** Target = a pool. Entry = after a sweep plus structure shift, on a retrace into the FVG/OB of the reversal leg. Stop = beyond the sweep wick.

**Disagreements.** Sweep = wick only vs must close back on the same candle vs within N bars; equal-high tolerance; which pools count.

**Evidence and criticism.**
- Osler (2003, *Journal of Finance* 58(5); FRBNY Staff Report 125, https://www.newyorkfed.org/medialibrary/media/research/staff_reports/sr125.pdf): 9,667 stop-loss and take-profit orders at one large dealing bank, Sep 1999–Apr 2000, FX. Stop-loss buys cluster just above round numbers, stop-loss sells just below; take-profits cluster on round numbers. Executed stop-loss buys: 14.4% at prices ending 01–10 vs 7.4% at 90–99 (figures as quoted by the review above).
- Osler (2005; FRBNY SR 150, https://www.newyorkfed.org/medialibrary/media/research/staff_reports/sr150.pdf): FX trends accelerate when rates reach stop-loss cluster levels ("price cascades"), significant for hours, not days. This supports *continuation* through stop clusters, not reversal.
- Osler (2000, https://www.newyorkfed.org/medialibrary/media/research/epr/00v06n2/0007osle.pdf): published support/resistance levels from six firms, 1996–98, 1-minute FX: bounce rate 60.8% vs 56.2% for arbitrary levels.
- Mahadzva (2026): three liquidity-sweep rules agreed in 65 of 66 fold-selections that a swept level predicts continuation, the opposite of the textbook reversal.
- FibAlgo: sweep-then-lower 47.1% of 502 (luck 45.1–54.8%). StatOasis: sweep entry on SPY t = +0.94.
- Microstructure criticism: stops do cluster, but the data are institutional customer orders at a dealer; nothing shows that retail CFD stops, which sit on brokers' own books and are small against ~$9.6 trillion/day of OTC FX turnover (BIS 2025, https://www.bis.org/statistics/rpfx25_fx.pdf), are a target. No large-sample test of previous-day or session high/low sweeps found.

## 5. Market sessions

**Definition.** FX "sessions" are conventions (local business hours of each centre), not exchange hours. Common convention (BabyPips, https://www.babypips.com/learn/forex/forex-market-sessions; UTC/NY columns derived from local time):

| Session | Local | UTC, northern summer | UTC, northern winter | New York time |
|---|---|---|---|---|
| Sydney | 07:00–16:00 | 21:00–06:00 | 20:00–05:00 | 17:00–02:00 EDT / 15:00–00:00 EST |
| Tokyo | 09:00–18:00 | 00:00–09:00 | 00:00–09:00 | 20:00–05:00 EDT / 19:00–04:00 EST |
| London | 08:00–17:00 | 07:00–16:00 | 08:00–17:00 | 03:00–12:00 |
| New York | 08:00–17:00 | 12:00–21:00 | 13:00–22:00 | 08:00–17:00 |

- **Overlaps:** Tokyo–London 07:00–09:00 UTC summer (08:00–09:00 winter); London–New York 12:00–16:00 UTC summer, 13:00–17:00 winter = 08:00–12:00 NY.
- **DST mismatch:** US clocks change on the second Sunday of March and first Sunday of November, UK on the last Sundays of March and October; in between London is 4 hours ahead of NY, not 5 (London open = 04:00 NY). Australia changes on different dates again.
- **FX week:** Sunday 17:00 NY to Friday 17:00 NY; daily rollover 17:00 NY.
- **Index and gold futures (CME Globex, https://www.cmegroup.com/trading-hours.html):** Sunday 18:00 – Friday 17:00 NY with a daily halt 17:00–18:00. US cash equities 09:30–16:00 NY. Main US data releases 08:30 NY.
- **Levels:** Asian range = high/low of the Asia window (ICT: 20:00–00:00 NY; others use Tokyo hours); London open 03:00 NY; 00:00 NY "midnight open"; 08:30 and 09:30 NY opens; previous session high/low; previous day high/low on the 17:00 NY day.

**How traders use it.** Session high/low as liquidity pools (§4); Asian range as the accumulation box; breakouts or fades at London and New York opens; opening-range rules at 09:30.

**Disagreements.** Session boundaries vary by broker (Sydney often quoted from 17:00 NY; London to 16:00 or 17:00 local); the Asian range window; whether the day starts at 17:00, 18:00 or 00:00 NY.

**Evidence and criticism.** Session effects on *volatility and volume* are well documented; effects on *direction* are small.
- Andersen & Bollerslev (1998, *Journal of Finance* 53(1); https://www.nber.org/papers/w5783): one year of 5-minute DM/USD returns; pronounced intraday activity pattern plus macro-announcement effects explain a large share of intraday volatility.
- Ito & Hashimoto (2006, https://www.nber.org/papers/w12413): interbank electronic broking data; U-shape of deals, price changes and volatility confirmed for Tokyo and London participants, not New York.
- Breedon & Ranaldo (SNB WP 2011-04, https://www.snb.ch/en/publications/research/working-papers/2011/working_paper_2011_04): high-frequency FX; currencies tend to depreciate during their own local trading hours, mirrored in order flow.
- Equity index futures: U-shaped volume with peaks at the 09:30 open and 16:00 close (CME Group, https://www.cmegroup.com/articles/2025/reassessing-liquidity-beyond-order-book-depth.html); S&P 500 futures volatility pattern around the NYSE close (*Journal of Business* 68(1), 1995, https://ideas.repec.org/a/ucp/jnlbus/v68y1995i1p61-84.html).
- Opening range: Zarattini & Aziz (2023, SSRN 4416622, https://papers.ssrn.com/abstract=4416622): 5-minute opening-range breakout on QQQ, 2016–2023, commission only, no spread or slippage. Replication on five index CFDs, Jan 2015–Jun 2026, ~2,900 sessions each (https://www.mql5.com/en/blogs/post/776235): gross +0.131R per trade on NQ (t 2.9) reproduced; net of spread and slippage +0.002R, four of five markets negative.
- Gold: no rigorous session-volatility study found; broker commentary says the London–New York overlap is most active. The gold FVG study above shows outcome rates depend on time of day.
- ICT killzones as an edge: no independent test found.

## 6. MMC

"MMC" has no standard meaning. Three candidates:

**(a) Market Maker Cycle / Market Maker Concept.** Retail-education label for accumulation → manipulation → distribution (https://www.scribd.com/document/913312692/Mmc-Msb-Forex defines MMC as "Market Maker Cycle" beside MSB; a YouTube short titled "MMC Concept Explained" teaches the "Market Maker Concept": https://www.youtube.com/shorts/S2sffJZwwRs). The fuller form is the Market Maker Method / "Beat the Market Maker" (Steve Mauro): Asian-session accumulation range; stop hunt out of the range that sets the high or low of the day; a three-level cycle (Level I market-maker push, Level II retail-driven continuation, Level III profit-taking) over about three days; M (top) and W (bottom) formations at the weekly peak high/low, often midweek; tools: 5/13/50/200 EMAs, ADR, pivots, TDI. Sources: https://howtotrade.com/trading-strategies/beat-the-market-maker/, circulated seminar notes (https://www.studocu.com/row/document/university-of-namibia/computer-science/steve-mauro-notes/101534871). "Peak formation" wording was not verified in a page read here.

**(b) Mirror Market Concepts.** A branded course by the Indian educator "Candle King" (https://candleking.in/mmc-product_2.html; TradingView profile calls them creator of "MMC - Mirror Market Concept"), taught in Hindi; there is a YouTube "MMC Trading Series – Mirror Market Concepts". From community posts (https://www.tradingview.com/ideas/mirrormarketconcepts): price on the right of a chart is expected to mirror the left; old resistance becomes support; "QFL" (expanded inconsistently as Quick Flip Liquidity/Levels) marks a base broken by a sharp move; "central zone" = compression midpoint; "reversal zone" = reaction area. No canonical written definition retrieved. Note: the trader Arjo teaches simplified ICT under a membership abbreviated MMT (https://ca.trustpilot.com/review/arjo.io); no link between Arjo and "Mirror Market Concepts" was found.

**(c) ICT market maker models (MMXM).** See §1.

**Most likely meaning** when listed between "market sessions" and "demand and supply" in a beginner outline with ICT and SMC: **(a) Market Maker Cycle/Concept**, the session-mapped accumulation–manipulation–distribution model. Reasons: it follows directly from sessions (Asia range, London stop hunt, New York move), shares vocabulary with the outline's later items (manipulation, displacement, inducement), and ICT's MMXM would sit under ICT. (b) is the main alternative, since it is a Hindi-language school sold as a peer of ICT and SMC. Test: "mirror", "QFL", "central zone" in the lesson = (b); "accumulation, stop hunt, M/W, levels" = (a). Confidence moderate; the abbreviation alone does not settle it.

**How traders use (a).** Mark the Asian range; wait for a false break in London; enter back inside on the reversal pattern (M/W or structure shift); stop beyond the stop-hunt extreme; target the opposite side of the range or the average daily range.

**Evidence and criticism.** No independent test of any of the three found. The narrative treats dealers who quote two-sided prices as one intentional actor; see §11.

## 7. Demand and supply zones

**Definition.** A zone is a **base** (1 to about 6 small, overlapping candles) that price left with an impulsive **leg-out**.
- **Demand:** drop-base-rally (DBR, reversal) and rally-base-rally (RBR, continuation). **Supply:** rally-base-drop (RBD, reversal) and drop-base-drop (DBD, continuation).
- **Coding convention (common in indicators, not canonical):** base candle = body ≤ 50% of its range; leg candle = body > 50% and range above an ATR multiple; leg-out should break a prior swing.
- **Lines:** **distal** = far extreme of the base (demand: lowest low, including the leg-in wick for DBR); **proximal** = near edge (demand: highest body of the base; some use the highest high).
- **Fresh:** never revisited since the leg-out. **Tested:** price has touched the proximal line. **Consumed:** price closed through the distal line.
- **Strength grading:** departure strength (wide candles, gaps, structure break), time at base (fewer candles = better), freshness, position on the higher-timeframe curve (demand low in the range), room to the opposing zone. Online Trading Academy material lists six "odds enhancers" (Strength, Time, Freshness, Trend, Curve, Profit Zone); point values not verified.

**How traders use it.** Limit at the proximal line, stop a buffer beyond the distal line, target the nearest opposing zone (minimum reward:risk commonly 2–3); or wait for a rejection candle / lower-timeframe shift on first retest.

**Disagreements.** Body vs wick for the proximal line; whether tested zones remain tradable; base length limits; whether continuation zones (RBR/DBD) are weaker.

**Versus other concepts.** Support/resistance gains weight with repeated touches; a zone is valued when untouched and weakened by each test. An order block is one candle (last opposite candle before displacement) with stricter structure rules; a zone is the whole base. The two often overlap on a chart.

**Evidence and criticism.** No controlled study of supply/demand zones found; the LuxAlgo page cites none (https://www.luxalgo.com/library/concept/supply-and-demand-zones/). Nearest evidence is the order-block placebo study (§2) and Osler (2000) on support/resistance (60.8% vs 56.2%). "Unfilled institutional orders remain at the base" is an inference; nothing in price data shows resting orders persist.

## 8. SMC (smart money concepts)

**Definition.** The community repackaging of ICT's vocabulary ("popularized by the ICT methodology"; the two "overlap almost completely": https://www.luxalgo.com/library/concept/smart-money-concepts/). Roots: Wyckoff's early-1900s "composite operator" accumulating and distributing in ranges (spring/upthrust = false break of a range), and supply/demand zone trading. SMC drops Wyckoff's volume analysis.

- **Structure:** uptrend = higher highs and higher lows from confirmed pivots. **BOS:** close beyond the last swing in trend direction. **CHoCH:** first close beyond the last swing against the trend (uptrend: below the higher low that preceded the latest higher high).
- **Swing vs internal structure:** swing (external) = pivots from a long lookback that define the trend; internal = pivots from a short lookback inside the current swing leg (one widely used open-source indicator defaults to 50 and 5 bars). Internal CHoCH is an early warning; only a swing break changes the trend.
- **Strong/weak:** in an uptrend the low that produced the latest BOS is the **strong low** (invalidation); the current high is the **weak high** (expected to be taken). Downtrend: strong high, weak low.
- **Premium/discount, OB, FVG, liquidity:** as §1–§4.

**Standard entry model.** (1) Higher-timeframe bias from swing structure. (2) Mark liquidity: equal highs/lows, previous day/week extremes, session ranges. (3) Wait for a sweep, often in London or New York. (4) Displacement in the opposite direction producing a CHoCH/BOS and an FVG. (5) Entry zone = OB or FVG at the origin of that leg, in discount (longs) / premium (shorts), often after inducement (§9) is taken. (6) Stop beyond the sweep extreme; target the opposing pool.

**Disagreements.** Close vs wick breaks (wick rules give more breaks); pivot lengths; whether CHoCH needs displacement; whether inducement is mandatory.

**Evidence and criticism.** As §1. LuxAlgo's own page: "no rigorous public evidence that the full SMC framework carries an edge by itself", and critics call it older supply/demand material "wrapped in a stop-hunting narrative that is hard to falsify". FibAlgo found BOS follow-through above luck (57.5% vs 45.2–54.7%) with no costs, consistent with ordinary trend persistence, not smart-money mechanics.
## 9. Inducement (IDM)

**Definition.** The minor pullback swing that sits between current price and a point of interest (POI: OB/FVG at the origin of a leg). Traders who enter on that shallow pullback place stops just beyond it; the model expects price to take that swing before the POI is traded. Mechanical marking (strict school): after a BOS, the **first valid pullback** inside the leg that made the BOS (uptrend: the first internal swing low below the new high); it is "taken" when price trades below that low. Valid pullback = a candle that takes the prior candle's low (uptrend), under the common rule.

**How traders use it.** A POI is live only after the IDM is swept; entry at the POI after the sweep, stop beyond the POI, target the swing high/low. An untouched IDM between price and POI means "wait".

**Why "no inducement" = weak zone.** The framework reasons that with no early entrants trapped in front of the zone there is no pool of stops to fuel the reaction, and the zone itself may *be* the inducement for a deeper POI.

**Disagreements.** Strict (first valid pullback after BOS) vs loose (any minor liquidity in front of a zone); whether the IDM sweep also confirms the swing high/low; inducement is central in some SMC schools and absent from ICT's core lectures.

**Evidence and criticism.** No test found. LuxAlgo: no statistics; "cannot be proven from a chart"; zones on news impulses or higher timeframes often trade without it (https://www.luxalgo.com/library/concept/inducement/). The rule also adds a degree of freedom after the fact: a failed zone "lacked inducement".

## 10. Displacement

**Definition.** A fast one-directional leg: one or more large-bodied candles with small wicks, closing in sequence, that closes beyond a prior swing point and usually leaves at least one FVG. No canonical threshold. Measures used in code: body ≥ 1.5 × the 20-bar average body (one TradingView 2022-model script); range or leg ≥ k × ATR (the algolego study used a 2-ATR filter variant); body/range ratio above a cutoff; presence of an FVG; a close beyond the swing rather than a wick.

**How traders use it.** It is the confirmation step: sweep without displacement = no trade. The entry zone (FVG/OB) is drawn from the displacement leg; stop beyond the leg's origin.

**Why it validates an order block.** By definition an OB is the last opposite candle *before* displacement; "an order block without displacement behind it is just a candle" (https://www.luxalgo.com/library/concept/displacement/). The inference is that only a large one-sided order flow produces such a leg, so its origin is where that flow began.

**Disagreements.** FVG required or supporting; one candle or a sequence; relative size threshold; whether a structure break is required.

**Evidence and criticism.** No test isolates displacement. In the algolego study, 2-ATR-filtered order blocks scored −0.6 percentage points versus matched controls (z −0.29): the filter did not create an edge. Volatility clusters (Andersen & Bollerslev), which explains bursts of large candles and FVGs without implying intent.

## 11. Manipulation

**Definition (retail-education sense).** A price move read as engineered to trigger stops or trap breakout traders before the "real" move: stop hunt / liquidity sweep (§4), Judas swing and the manipulation phase of AMD (§1), fake breakout, Wyckoff **spring** (dip below a trading range's support that quickly returns inside) and **upthrust** (push above resistance that quickly returns). Mechanical proxy: break of a range extreme with a close back inside within N bars, followed by a structure shift.

**Definition (legal sense, United States).**
- **Spoofing:** "bidding or offering with the intent to cancel the bid or offer before execution", Commodity Exchange Act §4c(a)(5)(C), added by Dodd-Frank; CFTC guidance: intent is required, recklessness is not enough (https://www.cftc.gov/LawRegulation/FederalRegister/finalrules/2013-12365.html).
- **Wash trading:** trades with no change in beneficial ownership or no market risk, giving the appearance of activity; prohibited by CEA §4c(a) (https://www.cmegroup.com/education/courses/market-regulation/wash-trades/definition-of-a-wash-trade).
- Also: price manipulation under CEA §§6(c), 9(a)(2) and Securities Exchange Act §9(a)(2) (statute text not re-read in this pass). The 2014–15 FX-fixing cases included dealers triggering *known client* stop orders: inside knowledge of specific orders, not inference from charts (enforcement record, not re-read here).

The retail term describes a chart shape and assigns intent; the legal term requires proof of intent and specific order conduct.

**How traders use it.** Wait for the break of an obvious level to fail, then trade the reversal with the stop beyond the false-break extreme; or use the false break of the Asian range as the day's bias.

**Disagreements.** Deliberate (ICT, market-maker schools) vs ordinary order-driven mechanics; how many bars qualify as "back inside".

**Evidence and criticism.** Stop clustering and stop-driven acceleration are documented (Osler 2003, 2005), which is the mechanical part of the story. The reversal part is not supported: Mahadzva (2026) finds swept levels predict continuation; FibAlgo's sweep reversal rate is inside luck. No study found testing the Judas swing, AMD day template or Wyckoff springs on a large intraday sample. The intent claim is unfalsifiable from price data, and "manipulation" is routinely applied after the outcome is known.
