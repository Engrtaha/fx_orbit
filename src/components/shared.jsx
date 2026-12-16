import { useEffect, useState } from 'react';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { ccyGradient, engine } from '../data/marketEngine';
import { money } from '../utils/format';
import { confirmFreshStart } from '../data/settings';
import { isArchiveLoaded } from '../data/persistence';

export function Badges({ base, quote, size = 24 }) {
  return (
    <span className="badges">
      {[base, quote].map((code) => {
        const [c1, c2] = ccyGradient(code);
        return (
          <span
            key={code}
            className="badge"
            style={{ width: size, height: size, background: `linear-gradient(135deg, ${c1}, ${c2})` }}
          >
            {code.slice(0, 2)}
          </span>
        );
      })}
    </span>
  );
}

export function Delta({ value, suffix = '%', arrow = true }) {
  const up = value >= 0;
  return (
    <span className={`delta ${up ? 'up' : 'down'}`}>
      {arrow && (up ? <ArrowUpRight size={11} /> : <ArrowDownRight size={11} />)}
      {up ? '+' : ''}
      {value.toFixed(2)}
      {suffix}
    </span>
  );
}

// The balance is gone: every new trade is then sized at almost nothing, which
// read as "0.000 lots, $0.00 risk" with no reason given.
export function AccountNotice() {
  const [equity, setEquity] = useState(() => engine.accountEquity());
  useEffect(() => engine.subscribe(() => setEquity(engine.accountEquity())), []);
  if (equity > 0) return null;
  return (
    <p className="archive-notice" role="status">
      The paper account is used up (balance {money(equity)}), so new trades are sized at almost nothing.
      It counts every trade since the account started, including ones pulled from the shared database.{' '}
      <button type="button" className="btn ghost sm" onClick={() => { if (confirmFreshStart()) setEquity(engine.accountEquity()); }}>Start fresh from now</button>
    </p>
  );
}

// Shown until the saved trade book has been read back from the bridge, so a
// bridge that is down never looks like an empty account.
export function ArchiveNotice() {
  const [loaded, setLoaded] = useState(isArchiveLoaded);
  useEffect(() => {
    const on = () => setLoaded(true);
    window.addEventListener('fxorbit-archive', on);
    return () => window.removeEventListener('fxorbit-archive', on);
  }, []);
  if (loaded) return null;
  return (
    <p className="archive-notice" role="status">
      Saved trades are not loaded yet — the bridge is not reachable. Totals below count this session only.
    </p>
  );
}
