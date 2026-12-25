// Prints the newest posts of the given X accounts, one JSON object per line.
// Run by server/social.js as its own process: the scraper library (XActions)
// is third-party code and never shares the bridge's memory or keys. It is not a
// dependency of this app; the first argument says where it is installed.
//
//   node xFeed.mjs <path to the xactions package> <posts per account> <handle...>
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [pkg, limit, ...handles] = process.argv.slice(2);
const { Scraper } = await import(pathToFileURL(path.join(pkg, 'src/client/index.js')).href);
const scraper = new Scraper(); // no cookies: X's logged-out tier

for (const handle of handles) {
  try {
    for await (const t of scraper.getTweets(handle, Number(limit) || 20)) {
      if (t.isRetweet) continue;
      console.log(JSON.stringify({
        id: t.id, username: t.username ?? handle, text: t.fullText ?? t.text, timestamp: t.timestamp, url: t.permanentUrl,
        likes: t.likes, replies: t.replies, reposts: t.retweets, views: t.views,
      }));
    }
  } catch (err) {
    console.error(`@${handle}: ${err?.message ?? err}`);
  }
}
// The library keeps sockets open; the posts are out, so leave.
process.exit(0);
