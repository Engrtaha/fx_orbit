import { useEffect, useState } from 'react';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { ccyGradient } from '../data/marketEngine';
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
