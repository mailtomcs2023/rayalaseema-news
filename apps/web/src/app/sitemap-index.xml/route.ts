// /sitemap-index.xml - one entry per sitemap file.
//
//   /sitemap-sections.xml   hubs, videos and trust pages
//   /sitemap-stories.xml    the stories Google is offered right now
//   /news-sitemap.xml       Google News spec, last 48h only
//   /video-sitemap.xml      Google video extension
//
// The same files are also named one by one in robots.txt; see
// lib/sitemap-children.ts for why the index alone was not enough.
//
// Not listed here: the RSS feed (a feed, not a sitemap file - Google gets it
// through its own submission and WebSub) and the auto-generated web stories
// (copies of articles that already have their own URL).
//
// Every <lastmod> is the time something in that file really changed. Stamping
// "now" on each request told Google everything had changed on every read, which
// teaches it to ignore the field.

import { prisma } from "@rayalaseema/db";
import { INDEXABLE_ARTICLE } from "@/lib/hub-pagination";
import { sitemapFiles } from "@/lib/sitemap-children";

export const revalidate = 300;

export async function GET() {
  const siteUrl = process.env.SITE_URL || "https://rayalaseemanews.com";

  const [newestStory, newestVideo] = await Promise.all([
    prisma.content.aggregate({ where: INDEXABLE_ARTICLE, _max: { publishedAt: true } }),
    prisma.content.aggregate({
      where: { type: { in: ["VIDEO", "REEL"] }, status: "PUBLISHED", deletedAt: null },
      _max: { publishedAt: true },
    }),
  ]);

  const entries = sitemapFiles(siteUrl).map((file) => {
    const newest = file.endsWith("/video-sitemap.xml") ? newestVideo : newestStory;
    const lastmod = newest._max.publishedAt?.toISOString();
    return `  <sitemap><loc>${file}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ""}</sitemap>`;
  });

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.join("\n")}
</sitemapindex>`;

  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml",
      "Cache-Control": "public, max-age=300, s-maxage=300",
    },
  });
}
