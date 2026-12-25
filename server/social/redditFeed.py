"""Prints the newest posts of the given subreddits, one JSON object per line.

Run by server/social.js as its own process. Reddit refuses plain HTTP clients,
so this uses reddrix, which drives a real browser; it must be installed in the
Python that FXORBIT_SOCIAL_PYTHON names (pip install reddrix; reddrix install).

    python redditFeed.py <posts per subreddit> <subreddit...>
"""
import asyncio
import json
import sys
import warnings

warnings.filterwarnings("ignore")
from reddrix import Reddrix  # noqa: E402

FIELDS = ("submissionId", "submittedAt", "subreddit", "title", "bodyText", "submissionUrl", "score", "numComments", "postFlair")


async def main() -> None:
    limit, subs = int(sys.argv[1]), sys.argv[2:]
    async with Reddrix(
        mode="standard",
        subreddit_urls=[f"https://www.reddit.com/r/{s}" for s in subs],
        sort="new",
        max_posts_per_collection=limit,
        stealth=False,
    ) as reddrix:
        async for p in reddrix.get_items():
            if p.get("submissionType") == "post":
                print(json.dumps({k: p.get(k) for k in FIELDS}, default=str), flush=True)


asyncio.run(main())
