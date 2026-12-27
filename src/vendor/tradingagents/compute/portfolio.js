// Vendored from TauricResearch/TradingAgents@d25ed9596a62 src/compute/portfolio.ts: types removed, otherwise unchanged.
import { PORTFOLIO } from "../contracts/limits.js";
import { LEAST, relativeOf, riskOf } from "./risk.js";
import { align, round, simpleReturns } from "./series.js";
export function sharedReturns(series) {
    const aligned = align(series);
    if ("error" in aligned) return aligned;
    const dates = aligned.dates;
    const index = aligned.columns.findIndex((column)=>column.some((close)=>close <= 0));
    if (index >= 0) {
        return {
            error: `${series[index]?.label} has a close at or below zero, so its returns are not defined`
        };
    }
    const returns = Math.max(0, dates.length - 1);
    if (returns < LEAST.volatility) {
        return {
            error: `the series share ${returns} daily returns; a covariance needs at least ${LEAST.volatility} (a longer period, or series that trade on the same dates)`
        };
    }
    return {
        labels: series.map((one)=>one.label),
        dates,
        columns: aligned.columns.map(simpleReturns),
        perYear: Math.min(...series.map((one)=>one.perYear))
    };
}
export function covariance(columns) {
    const n = columns[0]?.length ?? 0;
    const centred = columns.map((column)=>{
        const mean = column.reduce((a, b)=>a + b, 0) / n;
        return column.map((x)=>x - mean);
    });
    return centred.map((x)=>centred.map((y)=>x.reduce((sum, value, t)=>sum + value * y[t], 0) / (n - 1)));
}
export function times(matrix, vector) {
    return matrix.map((row)=>row.reduce((sum, value, j)=>sum + value * vector[j], 0));
}
export function varianceShares(sigma, weights) {
    const marginal = times(sigma, weights);
    const variance = weights.reduce((sum, w, i)=>sum + w * marginal[i], 0);
    const apart = weights.reduce((sum, w, i)=>sum + w * w * sigma[i][i], 0);
    return variance > PORTFOLIO.varianceTolerance * apart ? weights.map((w, i)=>w * marginal[i] / variance) : [];
}
export function portfolioRiskOf(holdings, options = {}) {
    const negative = holdings.filter((holding)=>holding.weight < 0);
    if (negative.length) {
        return {
            error: `${negative.map((holding)=>holding.series.label).join(", ")} has a negative weight; short positions are outside this long-only measure`
        };
    }
    const total = holdings.reduce((sum, holding)=>sum + holding.weight, 0);
    if (!(total > 0)) return {
        error: "the weights sum to 0; give each holding's weight"
    };
    const notes = [];
    if (Math.abs(total - 1) > PORTFOLIO.weightSumTolerance) {
        notes.push(`the weights given sum to ${round(total, 6)}; each is divided by that sum`);
    }
    const weights = holdings.map((holding)=>holding.weight / total);
    const returns = sharedReturns(holdings.map((holding)=>holding.series));
    if ("error" in returns) return returns;
    const { dates, columns, perYear } = returns;
    if (holdings.some((holding)=>holding.series.perYear !== perYear)) {
        notes.push(`aligned on the ${perYear}-session calendar all holdings trade on; a return across a gap spans several days`);
    }
    const daily = dates.slice(1).map((_, t)=>weights.reduce((sum, w, i)=>sum + w * columns[i][t], 0));
    const values = [
        100
    ];
    for (const r of daily)values.push(values.at(-1) * (1 + r));
    const series = {
        label: "portfolio",
        dates,
        values,
        perYear
    };
    const risk = riskOf(series, options.riskFreePct ?? 0);
    if ("error" in risk) return risk;
    const sigma = covariance(columns);
    const shares = varianceShares(sigma, weights);
    const deviations = sigma.map((row, i)=>Math.sqrt(row[i]));
    const matrix = sigma.map((row, i)=>row.map((value, j)=>{
            const scale = deviations[i] * deviations[j];
            return scale > 0 ? round(Math.max(-1, Math.min(1, value / scale)), 4) : null;
        }));
    let benchmark = null;
    if (options.benchmark) {
        const relative = relativeOf(series, options.benchmark, options.riskFreePct ?? 0);
        if ("error" in relative) notes.push(`no beta: ${relative.error}`);
        else benchmark = relative;
    }
    return {
        holdings: holdings.map((holding, i)=>({
                label: holding.series.label,
                given: holding.weight,
                weight: round(weights[i], 4),
                variance_share_pct: shares.length ? round(shares[i] * 100) : null
            })),
        risk,
        sessions_per_year: perYear,
        correlation: {
            labels: returns.labels,
            matrix
        },
        effective_holdings: {
            by_weight: round(1 / weights.reduce((sum, w)=>sum + w * w, 0)),
            by_risk: shares.length ? round(1 / shares.reduce((sum, s)=>sum + s * s, 0)) : null
        },
        benchmark,
        notes
    };
}
