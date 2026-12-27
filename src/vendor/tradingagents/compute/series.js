// Vendored from TauricResearch/TradingAgents@d25ed9596a62 src/compute/series.ts: types removed, otherwise unchanged.
export function align(series) {
    for (const one of series){
        if (one.dates && one.dates.length !== one.values.length) {
            return {
                error: `${one.label} has ${one.dates.length} dates and ${one.values.length} values; give one date per value`
            };
        }
    }
    const undated = series.find((one)=>!one.dates);
    if (undated && series.some((one)=>one.dates)) {
        return {
            error: `give dates for every series or for none: ${undated.label} has none`
        };
    }
    return undated ? byPosition(series) : byDate(series);
}
export function simpleReturns(values) {
    return values.slice(1).map((value, i)=>value / values[i] - 1);
}
function byDate(series) {
    const maps = series.map((one)=>{
        const map = new Map();
        one.values.forEach((value, i)=>{
            if (value !== null && Number.isFinite(value)) map.set(one.dates[i], value);
        });
        return map;
    });
    const [first, ...rest] = maps;
    const dates = [
        ...first?.keys() ?? []
    ].filter((date)=>rest.every((map)=>map.has(date))).sort();
    return {
        columns: maps.map((map)=>dates.map((date)=>map.get(date))),
        dates
    };
}
function byPosition(series) {
    const lengths = new Set(series.map((one)=>one.values.length));
    if (lengths.size > 1) {
        const counts = series.map((one)=>`${one.label} has ${one.values.length}`).join(", ");
        return {
            error: `series without dates must have as many values each: ${counts}`
        };
    }
    const gap = series.find((one)=>one.values.some((value)=>value === null || !Number.isFinite(value)));
    if (gap) return {
        error: `${gap.label} has missing values; give dates so they can be left out`
    };
    return {
        columns: series.map((one)=>one.values)
    };
}
export function round(value, digits = 2) {
    return Number(value.toFixed(digits));
}
