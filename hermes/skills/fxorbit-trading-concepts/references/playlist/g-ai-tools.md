## MASTER AI Trading Bots in 61 Minutes (Claude + TradingView) (Mind Math Money, 61 minutes)

Youtube `Ec1TVzF0S4I`. Connects Claude Desktop to TradingView Desktop through an MCP bridge, has Claude write a Turtle breakout strategy in Pine Script, checks it by hand, backtests it and sets alerts.

**Concepts**:

- Trading bot: a program that follows exact rules on its own. Same signal gives same action. An AI trading bot is one whose rules, Pine Script and backtests are built and managed with Claude.
- Fully automated: sends orders to a broker by API with no confirmation. Semi automated: raises alerts and the human approves and places the order.
- Five things every bot needs (0:19 to 0:20): market and timeframe, entry, exit, stop loss, position size. A rule that works on daily may fail on 1 minute because of noise, spread and slippage.
- Loss asymmetry (0:21): a 50% loss needs a 100% gain to recover.
- Profit factor: total wins divided by total losses. Above 1 is profitable.
- Simulated execution (0:45): TradingView creates the order on the bar close and fills it at the next bar open.

**The rules**:

1. Turtle Breakout 55/20. `INDEX:BTCUSD`, daily. Long only, one trade at a time, no adding. Entry: daily close above the highest high of the previous 55 days, today excluded; filled at the next bar open. Stop: signal day close minus 2 x ATR(20) (Wilder), set once, never moved. Exit: daily close below the lowest low of the previous 20 days, today excluded; filled at the next open. Size: risk 1% of current equity, units = equity x 0.01 / (entry minus stop). Settings: enter_length 55, exit_length 20, atr_length 20, stop_atr_mult 2.0. No target. (0:26 to 0:29, 0:39, 0:47)

**Shown as proof**: TradingView Strategy Tester, BTCUSD daily, Oct 5, 2009 to Nov 2, 2024, initial capital $10,000 (0:37, 0:47 to 0:49). Net profit $72,927.17 (+729.27%). Max drawdown $2,746.14 (3.29%, on closed trades). Win rate 45.00% (18 of 40). Profit factor 7.605. Most profit came from a few large trends. Buy and hold over the same sample: over $33,618,521 (+336,185%). No commission or slippage value given, although the video says to include both.

**Tips and mistakes**:

- Before any code, have Claude repeat every rule in plain English and list every assumption (0:31, 0:34).
- Tell it to create a new script and not to save over other scripts.
- AI code can have bugs or invented parameters. Check 2 to 3 trades by hand: entry bar above the 55 day line, stop fixed at 2 ATR, exit only on a close below the 20 day line, size matches 1% over stop distance (0:38 to 0:42).
- Make sure the entry stop is not recalculated on each new ATR value (0:39).
- Oversight rules (0:55 to 0:58): you are responsible for every trade. Never give the AI broker keys, logins or the live order button. Pause the bot if live drawdown passes the worst backtest drawdown. Alerts expire after about 2 months on standard plans, so renew them. Any change to code or settings means deleting and recreating the alert.
- Start semi automated (0:09). AI cannot predict price or rescue a losing strategy (0:10). Audit GitHub code before using it (0:14).

**Tools and workflow**:

- Stack (0:10 to 0:16): TradingView Desktop (browser and mobile do not work; Essential plan minimum, 20 technical alerts), Claude Desktop (paid plan advised), Node.js, open source `tradingview-mcp` bridge (noted as `tradeinconsole/tradingview-mcp`).
- Setup prompt: Claude gives one step at a time, waits, never assumes a step worked, asks for the exact error text.
- Connection test (0:18): ask which chart and price are on screen.
- Alerts (0:53): ask Claude to alert on every bot buy and sell, using the bot's own alert messages (`{{strategy.order.alert_message}}`), to email and app, lasting as long as possible, without touching other alerts, then to report the settings used.
- Model advice: strongest model with high reasoning effort (Opus 5.5, Fable 5.1) (0:17, 0:31).

**Left to the eye**: nothing in the strategy rules. Model and effort choice.

## MASTER Claude Skills for AI Trading in 76 Minutes (Full TradingView Workflow) (Mind Math Money, 77 minutes)

Youtube `eSvAdQyX72E`. Seven Claude skills that drive TradingView through MCP: build watchlists, screen, set up charts, brief, scan candles and volume, set alerts.

**Concepts**:

- Claude skill: saved instructions with fixed numbers and steps, run by name. A text file with name, description (when to use it), step by step instructions with report format, and boundaries such as no buy or sell recommendations (0:06, 1:05).
- Workflow: Find (Watchlist Builder, Stock Picker), Prepare (Chart Setup, Morning Brief), Scan (Candlestick Scanner, Volume Spike Scanner), Act (Alert Setter) (0:17 to 0:19).
- Stock Picker defaults (0:23): growing revenue means up more than 10% in the last year; profitable means positive net income; uptrend means price more than 10% above its 10 month low; cheap means P/E below 15.
- Trend: price against the 50 and 200 day moving averages. Day trading is 5 minute, swing is daily with 50 and 200 MA, investing is weekly (0:29).
- Morning Brief: per symbol price, 1 day, 1 week and 1 month change, trend, RSI, volume against normal, key level flags, news for the biggest movers (0:38 to 0:41).

**The rules**:

1. Candlestick Scanner. S&P 500, a watchlist or the whole US market, newest daily or weekly candle. 16 patterns including hammer, shooting star, engulfing, spinning top. Good location filter: bullish only near a 1 month low, bearish only near a 1 month high. Stop at a set number of hits, largest companies first. Each hit shows its OHLC for a hand check. No entry, stop or target. (0:44 to 0:50)
2. Volume Spike Scanner. Volume at least 2.0 times the average of the previous 10 days. While a candle is open, compare volume so far with volume at the same time yesterday, at least 2 times. Output: symbol, price, 1 day change, volume, normal volume, multiple. A find, not a signal. (0:52 to 0:58)
3. Alert Setter. Draw a long or short position tool. Claude reads entry, stop and target, computes reward to risk, creates three price alerts set to fire once. If already in the trade, create only stop and target alerts. (0:59 to 1:03)
4. Example trade. BSX daily, bullish engulfing. Entry 43.66 near the engulfing close, stop 42.37 just under the pattern low, target 46.24 at 2:1, just under overhead resistance. (1:01 to 1:02)

**Shown as proof**: scanner hits and one example trade (AES 11.9 times normal volume, explained by a $15 a share buyout nearing final approval). No win rate or backtest.

**Tips and mistakes**:

- Install: paste the skill text and say "Save this as a skill, exactly as written", click save, then ask Claude to confirm the skill is loaded (0:14 to 0:16).
- MCP setup prompt: one step at a time, one command per code block, never guess, paste exact errors (0:11).
- Never run commands or install code you do not understand (0:11, 0:13).
- Skills confirm before creating a watchlist, never edit existing ones, and cap a list at 20 symbols to save tokens (0:19 to 0:21).
- AI can invent patterns; check by hand (0:51).
- Treat output as facts, not signals. The human clicks buy or sell (1:07 to 1:09).
- The MCP link is unofficial and may break when TradingView changes (1:06).
- Free TradingView limits: 1 watchlist, 2 indicators per chart, 3 price alerts, 1 chart tab (1:07).
- Promotion for a Black Friday sale (Nov 23 to Dec 1, 2026), up to 80% off annual plans plus a $15 bonus (1:07). Skills are on mindmathmoney.com; a custom volume candle indicator is for channel members.
- Bridge repository noted as `github.com/tradesdontlie/tradingview-mcp`, which differs from the name in `Ec1TVzF0S4I`.

**Left to the eye**: whether a pattern is well placed or "beautiful", whether a 1.4 times volume rise matters, whether news makes a spike tradable, where resistance is.

## The BEST AI for Trading (TradingView Copilot vs Claude) (Mind Math Money, 19 minutes)

Youtube `AFCs9FDKpwQ`. Gives TradingView Remix (an AI Copilot Chrome extension) and Claude the same three tasks: change indicator settings, draw levels, build and backtest a strategy.

**Concepts**:

- Linda Raschke MACD: fast 3, slow 10, signal 16.
- Pivot high or low: highest high (lowest low) with at least 2 lower highs (higher lows) on each side, confirmed only after the right side candles close (0:13).
- Support and resistance flip: broken resistance holding as support on retest.

**The rules**:

1. 50 day SMA trend. BTCUSD daily. Buy on close crossing above SMA 50, sell on close crossing below. 100% of equity, $10,000 start. No stop, no target. (0:11 to 0:15)

**Shown as proof**: Strategy Tester (0:14 to 0:15): net profit $1,718,041.28 (+17,180.41%), max drawdown $545,541.60 (41.13%), win rate 38.14% (a 23.73% figure also appears in the report), profit factor 2.305, 73 closed trades. The video asked for 100 trades. Period and commission not given. The trade count and win rate do not fit each other (38.14% of 73 is not a whole number).

**Tips and mistakes**:

- Copilot said it had changed the MACD settings but the chart kept 12, 26, 9 (0:05). Verify the chart, not the reply.
- Copilot failed to write a new strategy while another script was open in the Pine Editor (0:12, 0:15).
- Claude drew all lines black while claiming colors, and fixed it when asked (0:08 to 0:09).
- Level prompt: fixed date window, at most 5 levels, a reason for each (0:06 to 0:07).

**Left to the eye**: which levels are significant, and which tool's levels are better.

## AI Trading Strategy Made 1973% Profit (FULL TUTORIAL) (Mind Math Money, 20 minutes)

Youtube `JdO5vzGRT54`. A walkthrough of InvestingPro: watchlists, 13F holdings of large investors and the ProPicks AI stock lists, led by "Tech Titans".

**Concepts**:

- Beta: volatility against the S&P 500; above 1 swings more (Tesla 2.30, Investor AB 0.75).
- Sharpe ratio: excess return for the risk taken. Higher is better.
- Smart money: institutions, hedge funds, banks, billionaires, followed through SEC Form 13F filings.
- ProPicks AI: machine models plus human analysts over 25 years of data and 50+ metrics.

**The rules**:

1. The "1973%" strategy, Tech Titans (IT15). US technology stocks, mid to large cap. Rebalanced on the 1st of each month. At most 15 holdings. Buy every stock newly added to the list; sell every stock removed. No intra month stop and no take profit. Stock selection is a closed vendor model, so the rule cannot be rebuilt. (0:13 to 0:18)
2. Copy smart money. Pick an investor type, import the holdings to a watchlist, update on each quarterly 13F. No stop or target. (0:11 to 0:13)

**Shown as proof** (vendor backtest, Jan 1, 2013 to the recording date; the number in the notes is 1,979.7%, the title says 1973%):

| Statistic | Tech Titans | S&P 500 |
|---|---|---|
| Total return | +1,979.7% | +311.2% |
| Outperformance | +1,668.5% | |
| Annualized | +29.3% | +12.7% |
| Sharpe | 0.99 | 0.71 (NYSE Composite 0.44, Dow 0.60) |
| Sortino | 1.43 | not given |
| Beta | 1.38 | |
| Max drawdown | 36.8% | 33.9% |

Trades, win rate, profit factor and commission: not shown.

- Other ProPicks lists (total, outperformance, annualized) (0:18): Beat the S&P 500 +1,075.8%, +764.6%, +23.2%. Dominate the Dow +687.3%, +457.0%, +19.1%. Top Value Stocks +1,060.8%, +896.9%, +23.1%. Mid-Cap Movers +580.5%, +377.0%, +17.8%. Best of Buffett +426.2%, +312.6%, +16.1%.
- 3 year returns of copied portfolios (0:11 to 0:12): Buffett +47.8%, Dalio +57.9%, Founder Led +54.9%.

**Tips and mistakes**:

- A backtest is how the model would have done, not a promise (0:14 to 0:19).
- One month of subscription proves nothing; it is a long term monthly rotation (0:17).

**Left to the eye**: which list to follow and which stocks to watch.

## The Only Smart Money + AI Trading & Investing Video You'll Ever Need... (InvestingPro) (Mind Math Money, 32 minutes)

Youtube `4K3ZXOofKsA`. A longer InvestingPro tour: ProPicks AI, 13F tracking, fundamental screeners and the WarrenAI chatbot.

**Concepts**:

- Fair value label against analyst target label: model estimate against Wall Street consensus.
- Benjamin Graham formula: finds stocks below intrinsic value from earnings and growth.
- P/E, EBIT CAGR over 5 years, Bitcoin dominance (about 65% is strong).

**The rules**:

1. Tech Titans, as in `JdO5vzGRT54`. Differs: entry and exit at the close of the first trading day of the month. Selection inputs named: financial statements, trading multiples, price momentum, asset efficiency, profitability trends, debt and liquidity, industry and corporate actions. (0:06 to 0:12)
2. Bharat Small Cap Gems (INSG20). Indian small caps, up to 20 stocks, same monthly schedule. (0:12)
3. Dual confirmation: keep stocks where fair value label and analyst label both say undervalued. (0:18)
4. Graham screen: Graham upside above 0%, analyst upside 20% to 75%, ROIC above 0%, market cap above $250 million. No entry, stop or exit given. (0:19)
5. Cash is King defensive screen for expected downturns: high cash to capital, low debt to capital, healthy current ratio, strong return on assets, positive free cash flow margin. No thresholds. (0:21)

**Shown as proof** (vendor backtests and hand picked winners):

- Tech Titans, Jan 1, 2013 to 2025 (0:06 to 0:09): total +2,269.6% against +330.6%, outperformance +1,939.0%, annualized +28.9% against +13.0%, beta 1.40, Sharpe 0.97 against 0.68, Sortino 1.41 against 0.95, max drawdown 36.8% (S&P 500 33.9%, Dow 37.1%, MidCap 400 42.1%), $10,000 to $236,958.
- INSG20, 2019 to 2025 (0:12 to 0:13): +2,167.3% against +190.4% for NIFTY Smallcap 100, outperformance +1,977.0%, annualized +61.8%, Sharpe 1.85, beta 0.39, Sortino 2.58, max drawdown 58.0%.
- Picks (0:02): APP +157.75% (Oct 1 to Dec 1, 2024), MSTR +94.9% (Dec 1, 2023 to Mar 1, 2024), VST +82.0% (Nov 1, 2023 to Mar 1, 2024).
- Model outputs, not results: FIVN fair value upside +1,726.71% (0:26); Bitcoin targets up to $200,000 (0:30).

**Tips and mistakes**:

- Check drawdown before return, such as the 58% on the small cap list (0:13).
- Ask a finance AI for a ranked top 10, the reason for each rank and a 1 to 10 score (0:25).
- Read the reasons and the debt risk behind a high upside (0:26).
- Old formulas need adjusting for interest rate conditions (0:20).
- Plans: 6 ProPicks lists on Pro, 38 on Pro+ (0:06).

**Left to the eye**: which list, which 13F stock, how to weigh upside against debt and macro risk.

## MASTER TradingView in 124 Minutes (TradingView Tutorial 2026) (Mind Math Money, 124 minutes)

Youtube `Pq3hoIAd2fc`. A beginner tour of TradingView: charts, drawing tools, indicators, screeners, replay, paper trading, alerts and an indicator tier list.

**Concepts**:

- Candle: open, high, low, close per period. Line chart shows close only. Heikin Ashi smooths noise but does not show true prices. Volume Footprint is Premium.
- Log scale gives equal height to equal percent moves (long histories); linear to equal dollar moves (short term).
- Uptrend: higher highs and higher lows. A broken trendline may mean a range, not a reversal. Ascending triangle: flat resistance, rising lows.
- Support and resistance are zones, not single lines.
- Fibonacci levels 0, 0.236, 0.382, 0.5, 0.618, 0.786, 1.0; reversal area 0.382 to 0.618. Extensions give targets at all time highs.
- MACD 12, 26, 9. Raschke MACD 3, 10, 16 for momentum before pullbacks. RSI 14, overbought 70, oversold 30.
- Impulse pullbacks usually retrace 40% to 60% (1:51).
- Indicator tiers (1:39 to 2:03): S: pivot points, price action, market structure. A: ATR, volume, MACD, Raschke MACD, RSI, auto chart patterns, support and resistance. B: volume profile, auto candle patterns, Fibonacci retracement and extension, SMC (called a relabelling of older ideas). C: SMA, EMA, HMA alone, trend channels. D: Fibonacci circles and channels.

**The rules**:

1. Fibonacci pullback long. Shown on Coinbase BTCUSD daily. Uptrend; pullback into 0.382 to 0.618 of the last impulse; bullish engulfing closes there. Entry at that close. Stop just under the pullback low. Target 3R. The short mirrors it with the stop above the swing high. (0:45 to 0:47)
2. Resistance breakout with volume. Daily. Zone with at least 4 to 5 rejections; close above it on a tall volume bar. No stop or target. (0:54 to 0:56)
3. Bearish divergence. Daily. Higher price peak with lower MACD or RSI peak; stronger when both show it. No stop or target. (0:51, 0:58)
4. Screen: Nasdaq 100 or S&P 500 with daily RSI at or below 30. No entry, stop or target. (1:05 to 1:08)

**Shown as proof**: single hand picked BTC charts. No win rate or backtest.

**Tips and mistakes**:

- Create an account first or lose drawings. Start on Basic or Essential.
- Pick a liquid exchange. Match the timeframe to your life: daily needs about 30 minutes a day (1:00).
- Screener and chart timeframes must match.
- Use Bar Replay (0.1x to 10x, try 3x) so future candles are hidden (1:11 to 1:15).
- Paper trade with leverage set to 1:1 on every asset class (1:19).
- Set breakout alerts a little past the level (108,500 for a high of 108,449) (1:31).
- Too many levels and drawings cause paralysis (2:03). Trendlines are subjective (1:54).

**Tools**: plans: Essential 5 indicators and 2 charts, Plus 10 and 4, Premium 25 and 8. Screeners for stocks and crypto, Bar Replay, broker panel and paper simulator with market, limit and stop orders plus take profit and stop loss, price and indicator alerts including RSI divergence, webhooks. Basic allows one technical alert.

**Left to the eye**: trendline anchors, zone edges, the Fibonacci swing, what counts as tall volume, which peaks form a divergence.

## MASTER TradingView in 86 Minutes (TradingView Tutorial 2026) (Mind Math Money, 86 minutes)

Youtube `U9btlyBNG_c`. As in `Pq3hoIAd2fc`: the same platform tour, shorter. Only differences below.

**Concepts**:

- Liquidity grab: brief break above resistance, then heavy selling pushes price back (0:29).
- Failure test: punch above resistance, strong red close back below (0:58).
- RSI and ATR set to 21 here; keep lookback lengths equal across indicators (0:50).
- Wider stops when ATR is high, tighter when low (0:52). No multiple given.

**The rules**:

1. Hammer with volume. BTC daily. Hammer at a swing low on a clearly larger volume bar. Bias only; no entry, stop or target. (0:39 to 0:42)
2. Fibonacci: pullbacks often end near 0.382 (0:34).
3. Flag and engulfing long. BTC daily. Bullish engulfing at the flag breakout; entry at its close; stop just below the pattern low; target 2R. The 3R target was missed in the example. (0:55 to 0:57)
4. Failure test short. BTC daily. Entry at the close of the red candle; stop just above the failed peak; target 1.5R. (0:58 to 0:59)
5. Alert: price crossing up the 50 SMA, once or once per bar close. (1:07)

**Shown as proof**: replay demo with 2 trades, 50.00% win rate, +$53.94 (1:16 to 1:17). The teacher says the demo levels were arbitrary.

**Tips and mistakes**:

- Moving averages give false signals in ranges (0:44).
- Exchange volume covers only that exchange (0:40).
- Click Confirm after moving stop or target on the chart, or the order is not placed or protected (1:15).
- Paper trade before real money (1:17). Replay does not reproduce fear and greed (1:11).

**Tools**: Ultimate plan 16 charts and 49 indicators; Premium listed as 24 indicators (25 in `Pq3hoIAd2fc`). Basic alerts expire after 1 month. Indicator alerts described as paid only. Paper account default $100,000.

**Left to the eye**: range or trend, swing choice, zone edges, the stop buffer, volume spike size.
