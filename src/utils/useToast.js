import { useCallback, useEffect, useRef, useState } from 'react';

// One toast at a time. A new message replaces the old one and restarts the
// timer: without clearTimeout, the first message's timer hid the second early,
// so closing a trade and then generating a signal showed nothing.
export function useToast(ms = 2400) {
  const [toast, setToast] = useState(null);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const notify = useCallback((msg) => {
    clearTimeout(timer.current);
    setToast(msg);
    timer.current = setTimeout(() => setToast(null), ms);
  }, [ms]);
  return [toast, notify];
}
