#!/usr/bin/env node
// Saved price history (server/candleStore.js), through the running bridge.
//   npm run history            download or update the standard set, then list it
//   npm run history -- status  list what is saved
//   npm run history -- XAU/USD BTC/USD   download or update only these

const BASE = process.env.FXORBIT_BRIDGE || 'http://localhost:5178';
const args = process.argv.slice(2);

const call = async (init) => {
  const res = await fetch(`${BASE}/api/history`, init).catch(() => null);
  if (!res) throw new Error(`The bridge is not running at ${BASE}. Start it with: npm run dev`);
  const body = await res.json();
  if (!body.ok) throw new Error(body.error || `bridge answered ${res.status}`);
  return body;
};
const day = (sec) => new Date(sec * 1000).toISOString().slice(0, 10);

try {
  if (args[0] !== 'status') {
    await call({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args.length ? { symbols: args } : {}) });
    for (;;) {
      const { progress } = await call();
      if (!progress || progress.finished) {
        for (const f of progress?.failed ?? []) console.log(`failed  ${f}`);
        break;
      }
      process.stdout.write(`\rdownloading ${progress.done}/${progress.total}   `);
      await new Promise((r) => { setTimeout(r, 2000); });
    }
    process.stdout.write('\r');
  }
  const { series, file } = await call();
  console.log(file);
  for (const r of series) {
    console.log(`${r.symbol.padEnd(8)} ${r.tf.padEnd(3)} ${r.source.padEnd(11)} ${String(r.bars).padStart(6)} bars  ${day(r.first)} to ${day(r.last)}${r.gaps ? `  ${r.gaps} gaps` : ''}`);
  }
  if (!series.length) console.log('Nothing saved yet.');
} catch (err) {
  console.error(err.message);
  process.exitCode = 1; // not exit(): on Windows that can drop the message above
}
