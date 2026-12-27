// Vendored from TauricResearch/TradingAgents@d25ed9596a62 src/compute/risk.ts: types removed, otherwise unchanged.
import { align, round, simpleReturns } from "./series.js";
export const LEAST = {
    volatility: 20,
    var: 100,
    shortfall: 250,
    beta: 60
};
const ANNUALIZED_DAYS = 90;
const SPLIT_LIKE = -0.45;
function windowStarts(to) {
    const [year, month, day] = to.split("-").map(Number);
    const back = (months)=>{
        const lastDay = new Date(Date.UTC(year, month - 1 - months + 1, 0)).getUTCDate();
        return iso(new Date(Date.UTC(year, month - 1 - months, Math.min(day, lastDay))));
    };
    return [
        [
            "1 week",
            iso(new Date(Date.UTC(year, month - 1, day - 7)))
        ],
        [
            "1 month",
            back(1)
        ],
        [
            "3 months",
            back(3)
        ],
        [
            "6 months",
            back(6)
        ],
        [
            "year to date",
            iso(new Date(Date.UTC(year - 1, 11, 31)))
        ],
        [
            "1 year",
            back(12)
        ]
    ];
}
export function riskOf(series, riskFreePct = 0) {
    const aligned = align([
        series
    ]);
    if ("error" in aligned) return aligned;
    const closes = aligned.columns[0];
    const dates = aligned.dates;
    if (closes.length < 2) return {
        error: `${series.label} has ${closes.length} closes; returns need at least 2`
    };
    if (closes.some((close)=>close <= 0)) {
        return {
            error: `${series.label} has a close at or below zero, so its returns are not defined`
        };
    }
    const notes = [];
    const daily = simpleReturns(closes);
    const n = daily.length;
    const first = closes[0];
    const last = closes.at(-1);
    const from = dates[0];
    const to = dates.at(-1);
    const span = days(from, to);
    const total = last / first - 1;
    const windows = windowReturns(dates, closes);
    const volatility = n >= LEAST.volatility ? deviation(daily) * Math.sqrt(series.perYear) : null;
    const recent = daily.slice(-20);
    const volatility20 = recent.length >= LEAST.volatility ? deviation(recent) * Math.sqrt(series.perYear) : null;
    if (volatility === null) notes.push(`volatility, Sharpe and Sortino need at least ${LEAST.volatility} daily returns; there are ${n}`);
    const sorted = [
        ...daily
    ].sort((a, b)=>a - b);
    const k = Math.ceil(0.05 * n);
    const tail = sorted.slice(0, k);
    const valueAtRisk = n >= LEAST.var ? -sorted[k - 1] : null;
    const shortfall = n >= LEAST.var ? -mean(tail) : null;
    if (n < LEAST.var) notes.push(`VaR and expected shortfall need at least ${LEAST.var} daily returns; there are ${n}`);
    else if (n < LEAST.shortfall) notes.push(`expected shortfall rests on ${k} worst days only`);
    const rfDaily = riskFreePct / 100 / series.perYear;
    const sharpe = volatility !== null && volatility > 0 ? mean(daily.map((r)=>r - rfDaily)) * series.perYear / volatility : null;
    const shortfalls = daily.map((r)=>Math.min(0, r - rfDaily) ** 2);
    const downside = Math.sqrt(mean(shortfalls) * series.perYear);
    const sortino = volatility !== null && downside > 0 ? mean(daily.map((r)=>r - rfDaily)) * series.perYear / downside : null;
    const annualized = span >= ANNUALIZED_DAYS ? (1 + total) ** (365 / span) - 1 : null;
    const deepest = drawdown(dates, closes);
    const calmar = annualized !== null && deepest ? annualized / -deepest.depth : null;
    let best = 0;
    let worst = 0;
    daily.forEach((r, i)=>{
        if (r > daily[best]) best = i;
        if (r < daily[worst]) worst = i;
        if (r <= SPLIT_LIKE) {
            notes.push(`the ${pct(r)} move on ${dates[i + 1]} looks like an unadjusted split or a data error; check it before relying on these figures`);
        }
    });
    return {
        label: series.label,
        from,
        to,
        last_close: last,
        returns: n,
        windows,
        total_return_pct: round(total * 100),
        annualized_return_pct: annualized === null ? null : round(annualized * 100),
        volatility_pct: volatility === null ? null : round(volatility * 100),
        volatility_20d_pct: volatility20 === null ? null : round(volatility20 * 100),
        max_drawdown: deepest && {
            depth_pct: round(deepest.depth * 100),
            peak: deepest.peak,
            trough: deepest.trough,
            recovered: deepest.recovered
        },
        var_95_1d_pct: valueAtRisk === null ? null : round(valueAtRisk * 100),
        shortfall_95_1d_pct: shortfall === null ? null : round(shortfall * 100),
        best_day: daily[best] > 0 ? {
            date: dates[best + 1],
            return_pct: round(daily[best] * 100)
        } : null,
        worst_day: daily[worst] < 0 ? {
            date: dates[worst + 1],
            return_pct: round(daily[worst] * 100)
        } : null,
        sharpe: sharpe === null ? null : round(sharpe, 3),
        sortino: sortino === null ? null : round(sortino, 3),
        calmar: calmar === null ? null : round(calmar, 3),
        notes
    };
}
export function relativeOf(asset, benchmark, riskFreePct = 0) {
    const aligned = align([
        asset,
        benchmark
    ]);
    if ("error" in aligned) return aligned;
    const [a, b] = aligned.columns;
    const dates = aligned.dates;
    if ([
        ...a,
        ...b
    ].some((close)=>close <= 0)) {
        return {
            error: "a close at or below zero leaves returns undefined"
        };
    }
    const ra = simpleReturns(a);
    const rb = simpleReturns(b);
    const n = ra.length;
    if (n < LEAST.beta) {
        return {
            error: `${asset.label} and ${benchmark.label} share ${n} daily returns; beta needs at least ${LEAST.beta} (a longer period)`
        };
    }
    const perYear = Math.min(asset.perYear, benchmark.perYear);
    const notes = [];
    if (asset.perYear !== benchmark.perYear) {
        notes.push(`aligned on the ${perYear}-session calendar both trade on; a return across a gap spans several days`);
    }
    const ma = mean(ra);
    const mb = mean(rb);
    let cov = 0;
    let vb = 0;
    let va = 0;
    ra.forEach((x, i)=>{
        const y = rb[i];
        cov += (x - ma) * (y - mb);
        vb += (y - mb) ** 2;
        va += (x - ma) ** 2;
    });
    if (vb === 0) return {
        error: `${benchmark.label} does not move over these dates`
    };
    const beta = cov / vb;
    const residuals = ra.map((x, i)=>x - ma - beta * (rb[i] - mb));
    const se = Math.sqrt(residuals.reduce((sum, e)=>sum + e * e, 0) / (n - 2) / vb);
    const correlation = va === 0 ? 0 : cov / Math.sqrt(va * vb);
    const rf = riskFreePct / 100 / perYear;
    const alpha = (ma - rf - beta * (mb - rf)) * perYear;
    const active = ra.map((x, i)=>x - rb[i]);
    const trackingError = deviation(active) * Math.sqrt(perYear);
    const excess = windowStarts(dates.at(-1)).flatMap(([window, start])=>{
        const at = baseIndex(dates, start);
        if (at === undefined) return [];
        const assetReturn = a.at(-1) / a[at] - 1;
        const benchmarkReturn = b.at(-1) / b[at] - 1;
        return [
            {
                window,
                from: dates[at],
                asset_pct: round(assetReturn * 100),
                benchmark_pct: round(benchmarkReturn * 100),
                excess_pct: round((assetReturn - benchmarkReturn) * 100)
            }
        ];
    });
    if (riskFreePct === 0) notes.push("with a risk-free rate of 0, alpha is the return in excess of what beta explains, not Jensen's alpha against cash");
    return {
        asset: asset.label,
        benchmark: benchmark.label,
        from: dates[0],
        to: dates.at(-1),
        returns: n,
        beta: round(beta, 4),
        beta_se: round(se, 4),
        correlation: round(correlation, 4),
        r_squared: round(correlation ** 2, 4),
        alpha_pct: round(alpha * 100),
        tracking_error_pct: round(trackingError * 100),
        information_ratio: trackingError > 0 ? round(mean(active) * perYear / trackingError, 3) : null,
        excess,
        notes
    };
}
function windowReturns(dates, closes) {
    const last = closes.at(-1);
    return windowStarts(dates.at(-1)).flatMap(([window, start])=>{
        const at = baseIndex(dates, start);
        return at === undefined ? [] : [
            {
                window,
                from: dates[at],
                return_pct: round((last / closes[at] - 1) * 100)
            }
        ];
    });
}
function baseIndex(dates, start) {
    for(let i = dates.length - 1; i >= 0; i--)if (dates[i] <= start) return i;
    return undefined;
}
function drawdown(dates, closes) {
    let peak = 0;
    let worst = {
        depth: 0,
        peak: 0,
        trough: 0
    };
    closes.forEach((close, i)=>{
        if (close > closes[peak]) peak = i;
        const depth = close / closes[peak] - 1;
        if (depth < worst.depth) worst = {
            depth,
            peak,
            trough: i
        };
    });
    if (worst.depth >= 0) return null;
    const level = closes[worst.peak];
    const back = closes.findIndex((close, i)=>i > worst.trough && close >= level);
    return {
        depth: worst.depth,
        peak: dates[worst.peak],
        trough: dates[worst.trough],
        recovered: back < 0 ? null : dates[back]
    };
}
function mean(values) {
    return values.reduce((a, b)=>a + b, 0) / values.length;
}
function deviation(values) {
    const m = mean(values);
    return Math.sqrt(values.reduce((a, b)=>a + (b - m) ** 2, 0) / (values.length - 1));
}
function days(from, to) {
    return (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;
}
function iso(date) {
    return date.toISOString().slice(0, 10);
}
function pct(value) {
    return `${(value * 100).toFixed(1)}%`;
}
