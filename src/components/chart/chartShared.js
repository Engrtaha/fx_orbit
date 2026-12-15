import { engine } from '../../data/marketEngine';

// The bars for (symbol, tf) are the feed's, not the simulated walk.
export const isLiveTf = (symbol, tf) => {
  const s = engine.getState(symbol);
  return !!s?.tv && !!s.liveTfs?.has(tf);
};
