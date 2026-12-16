// What a story page tells search engines about itself.
//   bun test apps/web/__tests__/article-metadata.test.ts
import { describe, test, expect } from "bun:test";
import { buildArticleMetadata } from "../src/lib/article-metadata";

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);
const robots = (over = {}) =>
  buildArticleMetadata(
    {
      id: "1", slug: "some-story", status: "PUBLISHED", title: "కడపలో కొత్త రోడ్డు", summary: "వివరాలు", featuredImage: null,
      publishedAt: daysAgo(1), updatedAt: daysAgo(1), author: { name: "Desk" }, indexTier: "STANDARD", indexTierManual: false, ...over,
    },
    "https://example.test",
  ).robots;

describe("buildArticleMetadata robots", () => {
  test("a recent story is open to every search engine", () => {
    expect(robots()).toMatchObject({ index: true, googleBot: { index: true } });
  });

  test("an old story is held back from Google only", () => {
    expect(robots({ publishedAt: daysAgo(60) })).toMatchObject({ index: true, googleBot: { index: false, follow: true } });
  });

  test("readers-only and unpublished stories stay out of every search engine", () => {
    expect(robots({ indexTier: "BRIEF" })).toEqual({ index: false, follow: true });
    expect(robots({ status: "DRAFT" })).toEqual({ index: false, follow: false });
  });
});
