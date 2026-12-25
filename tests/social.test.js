import { describe, expect, it, vi } from 'vitest';
import { createSocial, parseLines, redditItem, socialConfig, tweetItem } from '../server/social.js';

const classify = (text) => ({ impact: /fed/i.test(text) ? 'high' : 'low', currencies: /dollar/i.test(text) ? ['USD'] : [] });
const tweet = (over = {}) => ({
  id: '21', username: 'Barchart', text: 'Dollar slides after the Fed\n\nhttps://t.co/abc123', timestamp: Date.now() - 60_000,
  url: 'https://x.com/Barchart/status/21', likes: 484, replies: 65, reposts: 107, views: 40652, ...over,
});

describe('social posts as desk items', () => {
  it('maps a post on X to a social headline, link shortener removed', () => {
    expect(tweetItem(tweet({ timestamp: 1798018075000 }), classify)).toEqual({
      kind: 'headline', feed: 'social', id: 'X:21', time: 1798018075, title: 'Dollar slides after the Fed',
      summary: 'Dollar slides after the Fed', impact: 'high', sentiment: 'neutral', sentimentScore: null, confidence: 40,
      currencies: ['USD'], url: 'https://x.com/Barchart/status/21', source: 'X @Barchart',
      topics: ['484 likes', '65 replies', '107 reposts', '40652 views'],
    });
  });

  it('maps a Reddit post, reading the scraper\'s +0000 time and keeping the body as the summary', () => {
    const it0 = redditItem({
      submissionId: '1yrw9zq', submittedAt: '2026-12-23T15:38:18.151000+0000', subreddit: 'r/Forex', title: 'Is the dollar done?',
      bodyText: 'Long  EURUSD\nsince Monday', submissionUrl: 'https://www.reddit.com/r/Forex/comments/1yrw9zq/x/', score: 2, numComments: 0, postFlair: 'Questions',
    }, classify);
    expect(it0).toMatchObject({
      id: 'RD:1yrw9zq', feed: 'social', time: Date.parse('2026-12-23T15:38:18.151Z') / 1000 | 0, title: 'Is the dollar done?',
      summary: 'Long EURUSD since Monday', source: 'Reddit r/Forex', topics: ['2 points', '0 comments', 'Questions'], currencies: ['USD'],
    });
  });

  it('shortens a long post for the title and drops one with no id, time or text', () => {
    const long = tweetItem(tweet({ text: 'x'.repeat(500) }), classify);
    expect(long.title).toHaveLength(240);
    expect(long.summary).toHaveLength(400);
    expect(tweetItem(tweet({ id: null }), classify)).toBeNull();
    expect(tweetItem(tweet({ timestamp: 'never' }), classify)).toBeNull();
    expect(redditItem({ submissionId: 'a', submittedAt: '2026-12-23T15:38:18+0000', title: '  ' }, classify)).toBeNull();
  });

  it('reads one JSON object per line and skips anything else', () => {
    const out = parseLines('FutureWarning: noise\n{"id":"1"}\n{broken\n\r\n{"id":"2"}\n', (o) => (o.id === '2' ? null : o));
    expect(out).toEqual([{ id: '1' }]);
  });

  it('is off unless .env names a scraper', () => {
    expect(socialConfig({}, null)).toEqual({ xactions: null, python: null });
    expect(socialConfig({ FXORBIT_SOCIAL_PYTHON: 'py' }, null)).toEqual({ xactions: null, python: 'py' });
    const off = createSocial({ config: socialConfig({}, null), classify, save: vi.fn() });
    expect(off.enabled).toBe(false);
    expect(off.status()).toEqual({ x: 'off', reddit: 'off' });
  });
});

describe('social collection', () => {
  const lines = (...posts) => posts.map((p) => JSON.stringify(p)).join('\n');

  it('keeps and saves what a collector printed, newest first, and drops posts older than three days', async () => {
    const save = vi.fn(async () => {});
    const run = vi.fn(async () => lines(tweet({ id: '1' }), tweet({ id: '2', timestamp: Date.now() - 1000 }), tweet({ id: 'old', timestamp: Date.now() - 4 * 86400e3 })));
    const social = createSocial({ config: { xactions: '/pkg', python: null }, classify, save, run });
    expect(await social.collectX()).toBe(3);
    expect(await social.collectReddit()).toBe(0); // no Python named: not run
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0][1].slice(1, 4)).toEqual(['/pkg', '25', 'KobeissiLetter']);
    expect(social.items().map((i) => i.id)).toEqual(['X:2', 'X:1']);
    expect(save.mock.calls[0][0]).toHaveLength(3); // the archive takes the old one too
    expect(social.status()).toMatchObject({ x: { items: 3 }, reddit: 'off' });
  });

  it('keeps the last good posts and reports the error when a collector fails', async () => {
    const run = vi.fn().mockResolvedValueOnce(lines(tweet({ id: '1' }))).mockRejectedValueOnce(new Error('spawn ENOENT\nstack'));
    const log = vi.fn();
    const social = createSocial({ config: { xactions: '/pkg', python: null }, classify, save: async () => {}, run, log });
    await social.collectX();
    expect(await social.collectX()).toBe(0);
    expect(social.items()).toHaveLength(1);
    expect(social.status().x.error).toBe('spawn ENOENT');
    expect(log).toHaveBeenCalledWith('[social] x: spawn ENOENT');
  });
});
