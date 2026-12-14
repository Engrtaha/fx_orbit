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
});
