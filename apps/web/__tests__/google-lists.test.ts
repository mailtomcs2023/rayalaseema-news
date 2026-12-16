// Which pages carry the "not for Google" header. The dangerous mistake is a
// pattern that also catches a real story or a district page.
//   bun test apps/web/__tests__/google-lists.test.ts

import { describe, expect, test } from "bun:test";
import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";
import nextConfig from "../next.config.js";

type HeaderRule = { source: string; headers: { key: string; value: string }[] };

async function googleHeader(path: string): Promise<string | undefined> {
  const rules = (await nextConfig.headers()) as HeaderRule[];
  return rules
    .filter((rule) => getPathMatch(rule.source)(path))
    .flatMap((rule) => rule.headers)
    .find((h) => h.key === "X-Robots-Tag")?.value;
}

describe("listing pages closed to Google", () => {
  test.each([
    "/tag/kurnool",
    "/tag/kurnool/page/2",
    "/archive",
    "/archive/2026-06",
    "/archive/2026-06/page/3",
    "/nandyal/page/2",
    "/politics/page/7",
    "/nandyal/dhone/page/2",
    "/nandyal/dhone/mandal/bethamcherla",
    "/breaking-news/abc123",
  ])("%s", async (path) => {
    expect(await googleHeader(path)).toBe("googlebot: noindex, nofollow");
  });

  test.each([
    "/",
    "/nandyal",
    "/nandyal/dhone",
    "/politics",
    "/breaking-news",
    "/latest-news-list",
    "/telugu-news/nandyal/dhone/some-story-slug",
    "/telugu-news/politics/some-story-slug",
    "/telugu-news/archive/page/some-story-slug",
    "/videos",
    "/videos/some-video",
    "/gold-rate",
    "/about",
    "/page/some-static-page",
    "/sitemap-stories.xml",
  ])("%s stays open", async (path) => {
    expect(await googleHeader(path)).toBeUndefined();
  });
});
