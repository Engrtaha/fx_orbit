# Craig Percoco's channel: what it teaches, what it shows, what it measured

The owner asked for this channel twice: on 2026-12-23 (16 strategy videos read from audio
transcripts, then 60 watched by a video model) and on 2026-12-27 ("complete the remaining
videos": 98 left, all watched and in this file). A video model watched each video and wrote its rules as a backtest spec with the
claims and the trades shown; the notes were classified against the first write-up.
Everything under "Measured" is ours: 1-minute bars with each bar's own spread, two years.

Source files: `D:\social-lab\data\specs\youtube_watch_1.md` (the first 60) and
`percoco_batch2_1.md` to `percoco_batch2_5.md` (the 98), with the part notes in
`D:\social-lab\data\youtube\percoco\`.

## The channel in one paragraph

Two rule sets carry the whole channel. **Model A**, from 2025 called by its indicator
name "SMOG": on 1-minute bars a break of structure whose candle leaves a fair value gap,
a limit order in the gap, the stop beyond the displacement candle, the stop to break-even
after the next structure break, target 1:4 or a half at 1:2 and the rest trailed.
**Model B**, the "TCL" scale-in: three limit orders at Fibonacci levels of a push, each
larger than the last, the target pulled in after each add so that a win is a fraction of
the full loss. The older videos (2023 and 2024) trade crypto with Fibonacci extensions,
Elliott counts and trend lines; the newest trade crypto and the US100 in the New York
evening.

## The 98 videos by class

| Class | Videos | What they are |
|---|---|---|
| Model A with a new filter, session or exit | 40 | live sessions, "day in the life" |
| Model B as coded | 1 | |
| Model B with another grid or hour | 12 | 2024 and early 2025 crypto sessions |
| Another rule set | 15 | 2021 to 2024 crypto: Dogecoin plans drawn by eye (a limit at 0.5 to 0.618, target 6R to 12R); EMA 20/50/200 continuation with a 0.382 entry; extension reversals; break and three-limit retest; cycle investing |
| No rules | 30 | TradingView and TC2000 tutorials, beginner guides, altcoin lists, plans, life story |

What the 40 Model A videos add to the model as first coded: the limit at the gap's near
edge, not its midpoint; trading 19:00 to 23:00 New York (the Asian session) and on
crypto through the night; the gap must sit at a 15-minute or 1-hour gap's midpoint;
Bitcoin's trend as a gate for altcoin trades; the previous daily candle as bias (two
videos state it opposite ways); an "inverse" gap entry; RSI divergence as a trigger;
break-even anywhere from the first 1-minute swing to 2R or 3R, and before news; a stop
cut in half "at the first hurdle"; exits after about 2 or 5 hours; a daily goal of +5R
and a stop after three losses.

## What the videos show

Counted from the video model's notes; nothing here is audited.

| | Trades | Wins | Losses | Break-even |
|---|---|---|---|---|
| Model A sessions (about 40 videos) | about 250 | 111 (44%) | 77 | 61 |
| Model B sessions, 2024 to 2025 (9 videos) | 27 | 26 | 0 | 1 |
| Older crypto videos (14 videos) | 39 | 32 | 4 | 1 |

- Two session videos end the day with a loss: -$2,426 on 7 trades (`1zmixRfB8co`) and
  -$189 on 7 trades under a title that says "$2,098" (`bDgZhBFm1mU`).
- His own long-run figures for Model A are lower than the videos: 36% wins over 303
  hand-tested trades, "37%" in a 2025 video, and one posted week of 13 trades with 15%
  wins and a profit factor of 6.5 (`ofp1ntgx8kk`): the wins shown are the large ones.
- Model B is claimed at 91% to 93% wins and 27 to 35 wins in a row; no session on camera
  shows its full loss. It risks 10% to 25% of the account a setup at up to 50x.
- Titles overstate the journal: $9,680 against $6,867, $9,691 against $6,004, $4,759
  against $1,664. Fees are 15% to 33% of gross profit where a journal shows them
  ($3,197 on $21,941 in `em4orTTs8nY`).
- The three-loss daily stop is broken on camera in three videos.
- The older videos teach 10% a trade, and 25% to 50% on small accounts, at up to 100x.
  A 2021 Dogecoin video offers trading with no stop at all, "risking off liquidation".
- The 2020 stock video (`YjPCA8ZMpXk`) shows three trades (two wins, +$719.70 at $200
  risk) and withholds the reasons: "not fair to people who pay to learn the strategy".

## Measured

The first study (the seventh, 2026-12-23) is in `rules.js` and under topic 6 of the
handbook: Model A made -0.13R a trade on the US100 to -0.67R on Bitcoin with 14% to 18%
wins; no filter, exit or timeframe of his turned it; Model B needs 83% winners and got
64% to 82%.

Added on 2026-12-27, the two changes his 2025 sessions make (`percoco.mjs --batch2`,
average R a trade after costs, trades in brackets):

| | Bitcoin | Ether | US100 | Gold |
|---|---|---|---|---|
| 09:30, limit at the midpoint (as first coded) | -0.67R (1,416) | -0.67R (1,249) | -0.13R (975) | -0.36R (1,026) |
| 09:30, limit at the near edge | -0.59R (1,556) | -0.65R (1,388) | -0.13R (1,033) | -0.30R (1,111) |
| Evening, 19:00 to 23:00 New York, midpoint | -0.73R (2,452) | -0.73R (1,964) | -0.43R (2,044) | -0.52R (2,090) |
| Evening, near edge | -0.71R (2,718) | -0.68R (2,205) | -0.36R (2,250) | -0.47R (2,299) |
| Evening, near edge, half off at 1:2 and trailed | -0.73R (2,899) | -0.74R (2,360) | -0.38R (2,357) | -0.52R (2,398) |
| Evening, near edge, at a 15-minute gap | -0.72R (1,376) | -0.66R (1,182) | -0.37R (1,446) | -0.44R (1,356) |

Wins 12% to 16% (17% to 26% with the half-off exit), a fifth to a half of trades at
break-even. Before costs every cell is between -0.10R and +0.03R: the entry is a coin
toss, and a stop one 1-minute candle wide makes the spread cost 0.1R on the US100 at
09:30 and 0.6R to 0.7R on coins. The evening is worse than the open on every market:
the spread is the same or wider and the bars are smaller.

Forward test: `percoco-open`, `percoco-trail`, `percoco-scalp`, `percoco-grid`,
`percoco-firstgap`, and from 2026-12-27 `percoco-evening` (five markets; 54 trades in
its first three days, 20% wins, -0.29R).

### The one claim that held: Bitcoin's cycle high about 530 days after a halving

`aaMFEk5Zuq4`, `CpnftkwjFF4` and `zJBef4i57zU` (2024 and 2025) say the 2016 and 2020
halvings were each followed by the cycle's high about 532 days later and project the
next for 13 to 20 October 2025. On the saved daily bars:

| Halving | High within 900 days | Day |
|---|---|---|
| 2016-07-09 | 19,892 on 2017-12-17 | 526 |
| 2020-05-11 | 69,000 on 2021-11-10 | 548 |
| 2024-04-20 | 126,296 on 2025-10-06 | 534 |

The projection missed by one to two weeks, made a year ahead. It is three cases, each
gain smaller than the last (30 times, 8 times, 1.9 times the halving-day price), so it is
a date to know, not a rule with a sample: by the same count the next falls in the
autumn of 2029. It says nothing for a day trade.

### Not measured, and why

- The proprietary indicators his exits and gates read (the "strip", "SMOG" marks, the
  "TCL Ultra" lines): closed code.
- The 2023 and 2024 extension and Elliott rules: the wave and the anchor are picked by
  eye; the mechanical parts (0.382 and 0.618 entries, 1.272 and 1.618 targets) lose in
  the Fibonacci studies (topic 3).
- The 2020 stock day trades (VWAP pullbacks with Bollinger 20/3): the rules are withheld.
- The cycle investing rules that need outside series (power law corridor, terminal
  value, dominance).

## What the desk takes

1. Nothing to trade. Model A is zero before costs and negative after on every market,
   session and exit tried; Model B hides a full loss behind a high win rate.
2. A stop one 1-minute candle wide is a cost problem before it is a strategy: check the
   spread in R (`time_machine` gives R before and after the spread) before any plan on a 1-minute trigger.
3. A session video is a sample of the winning days. Ask for the long-run figure; his own
   is 36% to 37% wins at 1:4 by hand, and 14% to 18% by machine.
4. Never size as the older videos teach (10% to 50% a trade, 25x to 100x).
