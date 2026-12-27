import { describe, it, expect } from 'vitest';
import { nestMap } from '../server/nestMap.js';

describe('nestMap', () => {
  const md = nestMap([
    { id: 'nodes/decisions/2026-12-23/td-a', title: 'XAU/USD 1H WAIT', tags: ['#decision', 'xauusd'] },
    { id: 'nodes/decisions/2026-12-24/td-b', title: 'US100 1H BUY', tags: [] },
    { id: 'nodes/research/2026-12-26-b', title: 'Later [x] | y', tags: ['#research'] },
    { id: 'nodes/research/2026-12-23-a', title: 'Earlier', tags: [] },
    { id: 'nodes/research/INDEX', title: 'Research Index', tags: [] },
    { id: 'nodes/skills/zeta', title: 'Alpha skill', tags: [] },
  ]);
  it('links each document by title, with its tags, and leaves the indexes out', () => {
    expect(md).toContain('- [[nodes/decisions/2026-12-23/td-a|XAU/USD 1H WAIT]] #decision #xauusd');
    expect(md).not.toContain('INDEX');
    expect(md).toContain('[[nodes/research/2026-12-26-b|Later  x    y]]'); // nothing in a title may end the link early
  });
  it('orders folders as the desk reads them, days and dated notes newest first', () => {
    const at = (s) => md.indexOf(s);
    expect(at('## Skills (1)')).toBeLessThan(at('## Research (2)'));
    expect(at('## Research (2)')).toBeLessThan(at('## Decisions (2)'));
    expect(at('### 2026-12-24')).toBeLessThan(at('### 2026-12-23'));
    expect(at('2026-12-26-b')).toBeLessThan(at('2026-12-23-a'));
  });
});
