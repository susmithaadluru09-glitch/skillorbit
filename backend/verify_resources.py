"""Verify every curated learning resource URL returns HTTP 200 and matches its skill topic."""

from __future__ import annotations

import asyncio
import re
from html import unescape

import httpx

from app.resources_catalog import CURATED_RESOURCES

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    "Accept": "text/html,application/xhtml+xml",
}


def extract_title_and_h1(html: str) -> tuple[str, str]:
    title_match = re.search(r"<title[^>]*>(.*?)</title>", html, re.IGNORECASE | re.DOTALL)
    h1_match = re.search(r"<h1[^>]*>(.*?)</h1>", html, re.IGNORECASE | re.DOTALL)
    clean = lambda s: re.sub(r"\s+", " ", unescape(re.sub(r"<[^>]+>", " ", s))).strip()
    title = clean(title_match.group(1)) if title_match else ""
    h1 = clean(h1_match.group(1)) if h1_match else ""
    return title[:100], h1[:100]


async def check_one(sem: asyncio.Semaphore, client: httpx.AsyncClient, res: dict[str, object]) -> dict[str, object]:
    url = str(res["url"])
    async with sem:
        try:
            resp = await client.get(url, follow_redirects=True)
            title, h1 = extract_title_and_h1(resp.text)
            return {
                "id": res["id"],
                "skill_id": res["skill_id"],
                "status": resp.status_code,
                "final_url": str(resp.url),
                "title": title,
                "h1": h1,
                "ok": resp.status_code == 200,
            }
        except Exception as exc:
            return {
                "id": res["id"],
                "skill_id": res["skill_id"],
                "status": 0,
                "final_url": url,
                "title": f"ERROR: {type(exc).__name__}: {exc}",
                "h1": "",
                "ok": False,
            }


async def main() -> None:
    sem = asyncio.Semaphore(8)
    timeout = httpx.Timeout(20.0, pool=60.0)
    async with httpx.AsyncClient(timeout=timeout, headers=HEADERS) as client:
        results = await asyncio.gather(*(check_one(sem, client, r) for r in CURATED_RESOURCES))

    ok_count = sum(1 for r in results if r["ok"])
    print(f"Verified {ok_count}/{len(results)} URLs returned HTTP 200")
    for r in results:
        tag = "OK  " if r["ok"] else "FAIL"
        print(f"[{tag}] {r['status']:>3} | {r['skill_id']:<18} | title={r['title']} | h1={r['h1']}")


if __name__ == "__main__":
    asyncio.run(main())
