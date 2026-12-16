// Which sitemap files robots.txt and the index advertise.
//   bun test apps/web/__tests__/sitemap-children.test.ts
import { describe, test, expect } from "bun:test";
import { calendarMonths, sitemapFiles } from "../src/lib/sitemap-children";

describe("calendarMonths", () => {
  test("lists every month from launch to now, newest first", () => {
    expect(calendarMonths(new Date("2026-08-15T06:00:00Z"))).toEqual(["2026-08", "2026-07", "2026-06", "2026-05"]);
  });

  test("crosses a year boundary", () => {
    const months = calendarMonths(new Date("2027-02-10T06:00:00Z"));
    expect(months.slice(0, 3)).toEqual(["2027-02", "2027-01", "2026-12"]);
    expect(months).toHaveLength(10);
  });

  test("a new month is listed from its second day in India, never as an empty file", () => {
    // 1 Jan 2027, 09:00 IST - the January file may still be empty.
    expect(calendarMonths(new Date("2027-01-01T03:30:00Z"))[0]).toBe("2026-12");
    // 2 Jan 2027, 00:30 IST.
    expect(calendarMonths(new Date("2027-01-01T19:00:00Z"))[0]).toBe("2027-01");
  });
});

describe("sitemapFiles", () => {
  test("every month is named directly, not only through the index", () => {
    const files = sitemapFiles("https://example.test", ["2026-12", "2026-11"]);
    expect(files).toEqual([
      "https://example.test/sitemap-sections.xml",
      "https://example.test/sitemap-2026-12.xml",
      "https://example.test/sitemap-2026-11.xml",
      "https://example.test/news-sitemap.xml",
      "https://example.test/video-sitemap.xml",
    ]);
  });

  test("the retired web-story duplicates are not advertised", () => {
    expect(sitemapFiles("https://example.test", []).join(" ")).not.toContain("story");
  });
});
