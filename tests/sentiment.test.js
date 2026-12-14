import { describe, expect, it } from 'vitest';
import { scoreHeadlines, setClassifier, MIN_SCORE } from '../server/sentiment.js';

describe('optional headline sentiment model', () => {
  it('passes items through untouched while no model is loaded', async () => {
    const items = [{ kind: 'headline', title: 'Dollar firms' }];
    expect(await scoreHeadlines(items)).toBe(items);
  });

  it('labels confident headline reads only, never calendar events', async () => {
    const seen = [];
    setClassifier(async (texts) => {
      seen.push(...texts);
      return texts.map((t) => (t.includes('beats') ? { label: 'positive', score: 0.95 }
        : t.includes('slump') ? { label: 'negative', score: MIN_SCORE - 0.1 } : { label: 'neutral', score: 0.99 }));
    });
    const out = await scoreHeadlines([
      { kind: 'headline', title: 'Euro area GDP beats forecasts' },
      { kind: 'headline', title: 'Sterling slump deepens' },
      { kind: 'event', title: 'Euro area GDP beats forecasts' },
    ]);
    expect(out.map((i) => i.modelSentiment)).toEqual(['bullish', undefined, undefined]);
    await scoreHeadlines([{ kind: 'headline', title: 'Euro area GDP beats forecasts' }]);
    expect(seen.filter((t) => t === 'Euro area GDP beats forecasts')).toHaveLength(1); // read once
  });

  it('keeps every label of a response when the full cache is cleared', async () => {
    setClassifier(async (texts) => texts.map(() => ({ label: 'positive', score: 0.99 })));
    // Fill the cache to its 5000-title cap, then send 180 cached + 20 new.
    const old = Array.from({ length: 4990 }, (_, k) => ({ kind: 'headline', title: `old ${k}` }));
    await scoreHeadlines(old);
    const batch = [...old.slice(0, 180), ...Array.from({ length: 20 }, (_, k) => ({ kind: 'headline', title: `new ${k}` }))];
    const out = await scoreHeadlines(batch);
    expect(out.filter((i) => i.modelSentiment === 'bullish')).toHaveLength(200);
  });
});
