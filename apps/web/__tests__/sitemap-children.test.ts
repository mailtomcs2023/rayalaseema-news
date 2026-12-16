// Which sitemap files robots.txt and the index advertise.
//   bun test apps/web/__tests__/sitemap-children.test.ts
import { describe, test, expect } from "bun:test";
import { sitemapFiles } from "../src/lib/sitemap-children";

describe("sitemapFiles", () => {
  const files = sitemapFiles("https://example.test");

  test("every file is named directly, not only through the index", () => {
    expect(files).toEqual([
      "https://example.test/sitemap-sections.xml",
      "https://example.test/sitemap-stories.xml",
      "https://example.test/news-sitemap.xml",
      "https://example.test/video-sitemap.xml",
    ]);
  });

  test("neither the full archive nor the web-story copies are advertised", () => {
    expect(files.join(" ")).not.toMatch(/sitemap-\d{4}|web-stor|story-sitemap/);
  });
});
