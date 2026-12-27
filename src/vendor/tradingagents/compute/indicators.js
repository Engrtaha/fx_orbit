// Vendored from TauricResearch/TradingAgents@d25ed9596a62 src/compute/indicators.ts: types removed, otherwise unchanged.
export const INDICATOR_NAMES = [
    "sma",
    "ema",
    "rsi",
    "macd",
    "bollinger",
    "atr",
    "adx",
    "stochastic",
    "roc"
];
export const PERIODS = {
    sma: {
        names: "1 or 2 lengths (a fast and a slow line)",
        defaults: [
            50,
            200
        ]
    },
    ema: {
        names: "1 or 2 lengths (a fast and a slow line)",
        defaults: [
            20
        ]
    },
    rsi: {
        names: "length",
        defaults: [
            14
        ]
    },
    macd: {
        names: "fast, slow and signal lengths",
        defaults: [
            12,
            26,
            9
        ]
    },
    bollinger: {
        names: "length (bands 2 standard deviations wide)",
        defaults: [
            20
        ]
    },
    atr: {
        names: "length",
        defaults: [
            14
        ]
    },
    adx: {
        names: "length",
        defaults: [
            14
        ]
    },
    stochastic: {
        names: "%K length and smoothing",
        defaults: [
            14,
            3
        ]
    },
    roc: {
        names: "sessions",
        defaults: [
            20
        ]
    }
};
function sma(values, n) {
    const out = values.map(()=>null);
    let total = 0;
    values.forEach((value, i)=>{
        total += value;
        if (i >= n) total -= values[i - n];
        if (i >= n - 1) out[i] = total / n;
    });
    return out;
}
function ema(values, n, seedEnd = n - 1) {
    return smoothed(values, n, 2 / (n + 1), seedEnd);
}
function smoothed(values, n, alpha, seedEnd) {
    const out = values.map(()=>null);
    if (seedEnd >= values.length || seedEnd < n - 1) return out;
    let level = 0;
    for(let i = seedEnd - n + 1; i <= seedEnd; i++)level += values[i];
    level /= n;
    out[seedEnd] = level;
    for(let i = seedEnd + 1; i < values.length; i++){
        level = (values[i] - level) * alpha + level;
        out[i] = level;
    }
    return out;
}
function rsi(closes, n) {
    const out = closes.map(()=>null);
    if (closes.length <= n) return out;
    let gain = 0;
    let loss = 0;
    for(let i = 1; i <= n; i++){
        const change = closes[i] - closes[i - 1];
        if (change < 0) loss -= change;
        else gain += change;
    }
    gain /= n;
    loss /= n;
    out[n] = strength(gain, loss);
    for(let i = n + 1; i < closes.length; i++){
        const change = closes[i] - closes[i - 1];
        gain *= n - 1;
        loss *= n - 1;
        if (change < 0) loss -= change;
        else gain += change;
        gain /= n;
        loss /= n;
        out[i] = strength(gain, loss);
    }
    return out;
}
const strength = (gain, loss)=>gain + loss === 0 ? null : 100 * gain / (gain + loss);
function macd(closes, fast, slow, signal) {
    const first = slow - 1;
    const slowLine = ema(closes, slow);
    const fastLine = ema(closes, fast, first);
    const line = closes.map((_, i)=>i >= first ? fastLine[i] - slowLine[i] : null);
    const signalLine = [
        ...line.slice(0, first).map(()=>null),
        ...ema(line.slice(first), signal)
    ];
    const histogram = line.map((value, i)=>{
        const level = signalLine[i];
        return value === null || level === null || level === undefined ? null : value - level;
    });
    return {
        line,
        signal: signalLine,
        histogram
    };
}
function roc(closes, n) {
    return closes.map((close, i)=>{
        const before = closes[i - n];
        return i >= n && before !== undefined && before > 0 ? (close / before - 1) * 100 : null;
    });
}
function stochastic(bars, n, smooth) {
    const { highs, lows, closes } = bars;
    const raw = closes.map((close, i)=>{
        if (i < n - 1) return null;
        const high = Math.max(...highs.slice(i - n + 1, i + 1));
        const low = Math.min(...lows.slice(i - n + 1, i + 1));
        return high === low ? null : (close - low) / (high - low) * 100;
    });
    const k = meanOfDefined(raw, smooth);
    return {
        k,
        d: meanOfDefined(k, smooth)
    };
}
function meanOfDefined(values, n) {
    return values.map((_, i)=>{
        if (i < n - 1) return null;
        const window = values.slice(i - n + 1, i + 1);
        return window.some((value)=>value === null) ? null : window.reduce((sum, value)=>sum + value, 0) / n;
    });
}
function bollinger(closes, n, k) {
    const middle = sma(closes, n);
    const width = middle.map((mean, i)=>{
        if (mean === null) return null;
        const window = closes.slice(i - n + 1, i + 1);
        return k * Math.sqrt(window.reduce((sum, close)=>sum + (close - mean) ** 2, 0) / n);
    });
    const upper = middle.map((mean, i)=>mean === null ? null : mean + width[i]);
    const lower = middle.map((mean, i)=>mean === null ? null : mean - width[i]);
    const percentB = closes.map((close, i)=>{
        const spread = width[i];
        return spread === null || spread === undefined || spread === 0 ? null : (close - lower[i]) / (2 * spread);
    });
    const bandwidth = middle.map((mean, i)=>mean === null || mean === 0 ? null : 2 * width[i] / mean * 100);
    return {
        upper,
        middle,
        lower,
        percentB,
        bandwidth
    };
}
function trueRange(bars, i) {
    const { highs, lows, closes } = bars;
    const high = highs[i];
    const low = lows[i];
    const prior = closes[i - 1];
    return Math.max(high - low, Math.abs(high - prior), Math.abs(low - prior));
}
function atr(bars, n) {
    const out = bars.closes.map(()=>null);
    if (bars.closes.length <= n) return out;
    let level = 0;
    for(let i = 1; i <= n; i++)level += trueRange(bars, i);
    level /= n;
    out[n] = level;
    for(let i = n + 1; i < bars.closes.length; i++){
        level = (level * (n - 1) + trueRange(bars, i)) / n;
        out[i] = level;
    }
    return out;
}
function adx(bars, n) {
    const { highs, lows, closes } = bars;
    const plus = closes.map(()=>null);
    const minus = closes.map(()=>null);
    const index = closes.map(()=>null);
    let up = 0;
    let down = 0;
    let range = 0;
    let indexes = 0;
    let level = 0;
    for(let i = 1; i < closes.length; i++){
        const rise = highs[i] - highs[i - 1];
        const fall = lows[i - 1] - lows[i];
        const upMove = rise > 0 && rise > fall ? rise : 0;
        const downMove = fall > 0 && fall > rise ? fall : 0;
        const tr = trueRange(bars, i);
        if (i < n) {
            up += upMove;
            down += downMove;
            range += tr;
            continue;
        }
        up = up - up / n + upMove;
        down = down - down / n + downMove;
        range = range - range / n + tr;
        const plusDI = range === 0 ? 0 : 100 * up / range;
        const minusDI = range === 0 ? 0 : 100 * down / range;
        plus[i] = plusDI;
        minus[i] = minusDI;
        const spread = plusDI + minusDI === 0 ? 0 : 100 * Math.abs(plusDI - minusDI) / (plusDI + minusDI);
        if (i < 2 * n - 1) indexes += spread;
        else if (i === 2 * n - 1) level = (indexes + spread) / n;
        else level = (level * (n - 1) + spread) / n;
        if (i >= 2 * n - 1) index[i] = level;
    }
    return {
        plus,
        minus,
        adx: index
    };
}
export function factsOf(dates, values, from) {
    const points = [];
    for(let i = from; i < values.length; i++){
        const value = values[i];
        if (value !== null && value !== undefined) points.push({
            i,
            value
        });
    }
    const [first] = points;
    const last = points.at(-1);
    if (!first || !last) return null;
    const at = (point)=>({
            date: dates[point.i],
            value: point.value
        });
    let min = first;
    let max = first;
    for (const point of points){
        if (point.value < min.value) min = point;
        if (point.value > max.value) max = point;
    }
    const meanI = points.reduce((sum, point)=>sum + point.i, 0) / points.length;
    const meanV = points.reduce((sum, point)=>sum + point.value, 0) / points.length;
    const spread = points.reduce((sum, point)=>sum + (point.i - meanI) ** 2, 0);
    const slope = spread === 0 ? null : points.reduce((sum, point)=>sum + (point.i - meanI) * (point.value - meanV), 0) / spread;
    return {
        values: points.length,
        start: at(first),
        end: at(last),
        change: last.value - first.value,
        min: at(min),
        max: at(max),
        slope
    };
}
export function crossingsOf(dates, a, b, from) {
    const crossings = [];
    let since = null;
    let side = 0;
    for(let i = 0; i < a.length; i++){
        const x = a[i];
        const y = typeof b === "number" ? b : b[i];
        if (x === null || x === undefined || y === null || y === undefined) continue;
        if (i >= from) since ??= dates[i];
        if (x === y) continue;
        const now = x > y ? 1 : -1;
        if (side !== 0 && now !== side && i >= from) {
            crossings.push({
                date: dates[i],
                direction: now > 0 ? "above" : "below"
            });
        }
        side = now;
    }
    return {
        since,
        side: side > 0 ? "above" : side < 0 ? "below" : null,
        crossings
    };
}
export function indicatorsOf(bars, requests, from) {
    const columns = {};
    const seen = new Set();
    const results = [];
    for (const request of requests){
        const periods = [
            ...request.periods ?? PERIODS[request.name].defaults
        ];
        const label = `${request.name.toUpperCase()}(${periods.join(", ")})`;
        if (seen.has(label)) continue;
        seen.add(label);
        const built = build(bars, request.name, periods);
        if ("error" in built) {
            results.push({
                label,
                error: built.error
            });
            continue;
        }
        if (bars.closes.length < built.needs) {
            results.push({
                label,
                error: `${built.label} needs ${built.needs} sessions for its first value; the series has ${bars.closes.length}`
            });
            continue;
        }
        for (const line of built.lines)columns[line.column] = line.values;
        results.push({
            name: request.name,
            periods,
            label: built.label,
            definition: built.definition,
            needs: built.needs,
            lines: built.lines.map((line)=>({
                    column: line.column,
                    label: line.label,
                    weight: line.weight,
                    latest: latestOf(bars.dates, line.values),
                    facts: line.weight === "latest" ? null : factsOf(bars.dates, line.values, from)
                })),
            crossings: built.kinds.map(({ kind, a, b, above, below })=>{
                const { since, side, crossings } = crossingsOf(bars.dates, a, b, from);
                const events = crossings.reverse();
                return {
                    kind,
                    since,
                    side,
                    total: events.length,
                    events: events.map((one)=>({
                            date: one.date,
                            event: one.direction === "above" ? above : below
                        }))
                };
            })
        });
    }
    return {
        columns,
        results
    };
}
function latestOf(dates, values) {
    for(let i = values.length - 1; i >= 0; i--){
        const value = values[i];
        if (value !== null && value !== undefined) return {
            date: dates[i],
            value
        };
    }
    return null;
}
function build(bars, name, periods) {
    const { closes } = bars;
    const counts = {
        sma: [
            1,
            2
        ],
        ema: [
            1,
            2
        ],
        rsi: [
            1
        ],
        macd: [
            3
        ],
        bollinger: [
            1
        ],
        atr: [
            1
        ],
        adx: [
            1
        ],
        stochastic: [
            2
        ],
        roc: [
            1
        ]
    };
    if (!counts[name].includes(periods.length)) {
        return {
            error: `${name} takes ${PERIODS[name].names}; ${periods.length} given`
        };
    }
    const [n = 0, m = 0, s = 0] = periods;
    const ranged = name === "atr" || name === "adx" || name === "stochastic";
    const unranged = bars.closes.filter((_, i)=>bars.highs[i] === null || bars.lows[i] === null).length;
    if (ranged && unranged) {
        return {
            error: `${name} needs the high and low of every session; the source does not give them for ${unranged} of ${bars.closes.length}`
        };
    }
    const withRange = bars;
    const close = (line, label)=>({
            kind: `close vs ${label}`,
            a: closes,
            b: line,
            above: "above",
            below: "below"
        });
    switch(name){
        case "sma":
        case "ema":
            {
                if (periods.length === 2 && n >= m) {
                    return {
                        error: `${name} takes a fast length below the slow one; ${n} and ${m} given`
                    };
                }
                const word = name.toUpperCase();
                const lines = periods.map((length)=>({
                        column: `${name}_${length}`,
                        label: `${word} ${length}`,
                        weight: "lead",
                        values: name === "sma" ? sma(closes, length) : ema(closes, length)
                    }));
                const [fast, slow] = lines;
                const golden = name === "sma" && n === 50 && m === 200;
                return {
                    label: `${word}(${periods.join(", ")})`,
                    definition: name === "sma" ? "simple moving average: the mean of the last n closes" : "exponential moving average of closes: alpha 2 / (n + 1), seeded with the simple mean of the first n closes (TA-Lib)",
                    needs: Math.max(...periods),
                    lines,
                    kinds: [
                        ...lines.map((line)=>close(line.values, line.label)),
                        ...fast && slow ? [
                            {
                                kind: `${fast.label} vs ${slow.label}${golden ? " (golden and death crosses)" : ""}`,
                                a: fast.values,
                                b: slow.values,
                                above: golden ? "golden cross" : "above",
                                below: golden ? "death cross" : "below"
                            }
                        ] : []
                    ]
                };
            }
        case "rsi":
            {
                const values = rsi(closes, n);
                return {
                    label: `RSI(${n})`,
                    definition: `Wilder's relative strength index: 100 x average gain / (average gain + average loss) of the changes between closes, each average seeded with the plain mean of the first ${n} changes, then smoothed with alpha 1/${n} (TA-Lib); 0 to 100, 70 and 30 the customary thresholds`,
                    needs: n + 1,
                    lines: [
                        {
                            column: `rsi_${n}`,
                            label: `RSI ${n}`,
                            weight: "lead",
                            values
                        }
                    ],
                    kinds: [
                        {
                            kind: "RSI vs 70",
                            a: values,
                            b: 70,
                            above: "into above 70",
                            below: "back below 70"
                        },
                        {
                            kind: "RSI vs 30",
                            a: values,
                            b: 30,
                            above: "back above 30",
                            below: "into below 30"
                        }
                    ]
                };
            }
        case "macd":
            {
                if (n >= m) return {
                    error: `macd takes a fast length below the slow one; ${n} and ${m} given`
                };
                const result = macd(closes, n, m, s);
                const suffix = periods.join("_");
                return {
                    label: `MACD(${periods.join(", ")})`,
                    definition: `Appel's MACD: EMA ${n} of closes minus EMA ${m} (both starting on the slow one's first session, TA-Lib); the signal is the EMA ${s} of the line; the histogram is the line minus the signal; in price units`,
                    needs: m + s - 1,
                    lines: [
                        {
                            column: `macd_${suffix}`,
                            label: "MACD line",
                            weight: "lead",
                            values: result.line
                        },
                        {
                            column: `macd_signal_${suffix}`,
                            label: "signal",
                            weight: "latest",
                            values: result.signal
                        },
                        {
                            column: `macd_histogram_${suffix}`,
                            label: "histogram",
                            weight: "lead",
                            values: result.histogram
                        }
                    ],
                    kinds: [
                        {
                            kind: "MACD vs signal",
                            a: result.line,
                            b: result.signal,
                            above: "above",
                            below: "below"
                        },
                        {
                            kind: "MACD vs zero",
                            a: result.line,
                            b: 0,
                            above: "above",
                            below: "below"
                        }
                    ]
                };
            }
        case "bollinger":
            {
                const bands = bollinger(closes, n, 2);
                return {
                    label: `BOLLINGER(${n})`,
                    definition: `Bollinger bands: the simple mean of the last ${n} closes, 2 population standard deviations above and below (TA-Lib); %B places the close between the bands (0 at the lower, 1 at the upper); bandwidth is the bands' distance apart as a percent of the middle`,
                    needs: n,
                    lines: [
                        {
                            column: `bb_upper_${n}`,
                            label: "upper",
                            weight: "latest",
                            values: bands.upper
                        },
                        {
                            column: `bb_middle_${n}`,
                            label: "middle",
                            weight: "latest",
                            values: bands.middle
                        },
                        {
                            column: `bb_lower_${n}`,
                            label: "lower",
                            weight: "latest",
                            values: bands.lower
                        },
                        {
                            column: `bb_percent_b_${n}`,
                            label: "%B",
                            weight: "lead",
                            values: bands.percentB
                        },
                        {
                            column: `bb_bandwidth_${n}`,
                            label: "bandwidth %",
                            weight: "lead",
                            values: bands.bandwidth
                        }
                    ],
                    kinds: [
                        {
                            kind: "close vs upper band",
                            a: closes,
                            b: bands.upper,
                            above: "outside above",
                            below: "back inside"
                        },
                        {
                            kind: "close vs lower band",
                            a: closes,
                            b: bands.lower,
                            above: "back inside",
                            below: "outside below"
                        }
                    ]
                };
            }
        case "atr":
            return {
                label: `ATR(${n})`,
                definition: `Wilder's average true range: the true range (the largest of high - low, |high - prior close| and |low - prior close|) smoothed with alpha 1/${n}, seeded with the mean of the first ${n} (TA-Lib); in price units`,
                needs: n + 1,
                lines: [
                    {
                        column: `atr_${n}`,
                        label: `ATR ${n}`,
                        weight: "lead",
                        values: atr(withRange, n)
                    }
                ],
                kinds: []
            };
        case "adx":
            {
                const result = adx(withRange, n);
                return {
                    label: `ADX(${n})`,
                    definition: `Wilder's directional movement: +DI and -DI are the smoothed upward and downward moves as a percent of the smoothed true range; ADX is the smoothed 100 |+DI - -DI| / (+DI + -DI); Wilder's smoothing over ${n}, as TA-Lib seeds it; ADX above 25 customarily reads as a trend`,
                    needs: 2 * n,
                    lines: [
                        {
                            column: `adx_${n}`,
                            label: `ADX ${n}`,
                            weight: "lead",
                            values: result.adx
                        },
                        {
                            column: `plus_di_${n}`,
                            label: "+DI",
                            weight: "facts",
                            values: result.plus
                        },
                        {
                            column: `minus_di_${n}`,
                            label: "-DI",
                            weight: "facts",
                            values: result.minus
                        }
                    ],
                    kinds: [
                        {
                            kind: "ADX vs 25",
                            a: result.adx,
                            b: 25,
                            above: "above",
                            below: "below"
                        }
                    ]
                };
            }
        case "stochastic":
            {
                const result = stochastic(withRange, n, m);
                return {
                    label: `STOCHASTIC(${n}, ${m})`,
                    definition: `Lane's slow stochastic: where the close sits in the high-low range of the last ${n} sessions (0 at the low, 100 at the high), %K its simple mean over ${m}, %D the simple mean of %K over ${m} (TA-Lib STOCH); 80 and 20 the customary thresholds`,
                    needs: n + 2 * (m - 1),
                    lines: [
                        {
                            column: `stoch_k_${n}_${m}`,
                            label: "%K",
                            weight: "lead",
                            values: result.k
                        },
                        {
                            column: `stoch_d_${n}_${m}`,
                            label: "%D",
                            weight: "facts",
                            values: result.d
                        }
                    ],
                    kinds: []
                };
            }
        case "roc":
            return {
                label: `ROC(${n})`,
                definition: `rate of change: the percent change of the close over ${n} sessions, 100 (close / close ${n} sessions earlier - 1)`,
                needs: n + 1,
                lines: [
                    {
                        column: `roc_${n}`,
                        label: `ROC ${n}`,
                        weight: "lead",
                        values: roc(closes, n)
                    }
                ],
                kinds: []
            };
    }
}
