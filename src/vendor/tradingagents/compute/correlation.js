// Vendored from TauricResearch/TradingAgents@d25ed9596a62 src/compute/correlation.ts: types removed, otherwise unchanged.
import { align, simpleReturns } from "./series.js";
const LEAST = 3;
export function correlate(series, of) {
    const aligned = align(series);
    if ("error" in aligned) return aligned;
    const { columns, dates } = aligned;
    const observations = columns[0]?.length ?? 0;
    const points = of === "returns" ? Math.max(0, observations - 1) : observations;
    if (points < LEAST) {
        const who = series.length === 2 ? `${series[0]?.label} and ${series[1]?.label}` : "the series";
        const shared = `${observations} ${dates ? "dates" : "values"}${of === "returns" ? `, so ${points} returns` : ""}`;
        return {
            error: `${who} share ${shared}; a correlation needs at least ${LEAST}`
        };
    }
    if (of === "returns") {
        const index = columns.findIndex((column)=>column.some((value)=>value <= 0));
        if (index >= 0) {
            return {
                error: `${series[index]?.label} has a value at or below zero, so its returns are not defined; correlate its levels instead`
            };
        }
    }
    const prepared = of === "returns" ? columns.map(simpleReturns) : columns;
    return {
        of,
        observations,
        ...dates ? {
            from: dates[0],
            to: dates.at(-1)
        } : {},
        labels: series.map((one)=>one.label),
        matrix: prepared.map((row)=>prepared.map((column)=>pearson(row, column)))
    };
}
const flat = (values)=>values.every((value)=>value === values[0]);
function pearson(xs, ys) {
    if (flat(xs) || flat(ys)) return null;
    const mean = (values)=>values.reduce((a, b)=>a + b, 0) / values.length;
    const mx = mean(xs);
    const my = mean(ys);
    let cov = 0;
    let vx = 0;
    let vy = 0;
    xs.forEach((x, i)=>{
        const dx = x - mx;
        const dy = ys[i] - my;
        cov += dx * dy;
        vx += dx * dx;
        vy += dy * dy;
    });
    return Math.max(-1, Math.min(1, cov / Math.sqrt(vx * vy)));
}
