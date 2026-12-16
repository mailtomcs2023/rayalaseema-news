// The sitemap files we advertise. Shared by robots.txt and the sitemap index.
//
// Why every file is named directly: from 2026-08-21 the index was the only
// sitemap Google was given. It kept re-reading the May-August files it already
// knew and never fetched a later one, so every story published from September
// to mid-December was missing from its queue. Server logs and Search Console
// agree: the index showed 0 child sitemaps. Within eight hours of naming the
// files directly on 2026-12-15, October and December stories moved from
// "URL is unknown to Google" to "Discovered". robots.txt is read several times
// a day, so a new month reaches Google without anyone submitting it.
//
// No database access here: robots.txt has to answer even when the database
// does not.

/** First month with published articles. */
const FIRST_MONTH = "2026-05";
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Every `YYYY-MM` from launch to now in IST, newest first. A month appears from
 * its second day, so the file is never advertised while it is still empty.
 */
export function calendarMonths(now = new Date()): string[] {
  const ist = new Date(now.getTime() + IST_OFFSET_MS - DAY_MS);
  const [firstYear, firstMonth] = FIRST_MONTH.split("-").map(Number);
  const first = firstYear * 12 + (firstMonth - 1);
  const last = ist.getUTCFullYear() * 12 + ist.getUTCMonth();
  const months: string[] = [];
  for (let m = last; m >= first; m--) {
    months.push(`${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, "0")}`);
  }
  return months;
}

/** Absolute URLs of every sitemap file except the index itself. */
export function sitemapFiles(siteUrl: string, months: string[]): string[] {
  return [
    `${siteUrl}/sitemap-sections.xml`,
    ...months.map((m) => `${siteUrl}/sitemap-${m}.xml`),
    `${siteUrl}/news-sitemap.xml`,
    `${siteUrl}/video-sitemap.xml`,
  ];
}
