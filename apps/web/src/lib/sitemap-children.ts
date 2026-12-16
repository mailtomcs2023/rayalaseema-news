// The sitemap files we advertise. Shared by robots.txt and the sitemap index.
//
// Why every file is named directly: from 2026-08-21 the index was the only
// sitemap Google was given. It kept re-reading the May-August files it already
// knew and never fetched a later one, so every story published from September
// to mid-December was missing from its queue. Within eight hours of naming the
// files directly on 2026-12-15, new stories moved from "URL is unknown to
// Google" to "Discovered". robots.txt is read several times a day.
//
// The per-month archive files (/sitemap-YYYY-MM.xml) still answer, but are not
// named here: they list thousands of old stories and Google opens a handful of
// pages a day. See packages/db/src/google-offer.ts.
//
// No database access here: robots.txt has to answer even when the database
// does not.

/** Absolute URLs of every sitemap file except the index itself. */
export function sitemapFiles(siteUrl: string): string[] {
  return ["sitemap-sections", "sitemap-stories", "news-sitemap", "video-sitemap"].map((name) => `${siteUrl}/${name}.xml`);
}
