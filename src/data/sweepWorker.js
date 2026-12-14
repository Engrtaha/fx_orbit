// Runs a parameter sweep off the main thread: 30 backtests over years of bars
// would freeze the page for seconds. Functions cannot cross postMessage, so the
// swap model is rebuilt here from its plain inputs.
import { sweepStrategy } from './backtest';
import { swapCost } from './costs';

self.onmessage = (e) => {
  const { id, book, candles, opts, swapDef, swapOpts } = e.data;
  try {
    const swap = swapDef ? (side, price, from, to) => swapCost(swapDef, side, price, from, to, swapOpts) : null;
    self.postMessage({ id, result: sweepStrategy(book, candles, { ...opts, swap }) });
  } catch (err) {
    self.postMessage({ id, error: String(err?.message ?? err) });
  }
};
