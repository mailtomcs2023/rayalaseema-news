// /sitemap-index.xml - one entry per sitemap file.
//
//   /sitemap-sections.xml   hubs, videos and trust pages
//   /sitemap-YYYY-MM.xml    one file per article publish month (IST)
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
import { listArticleMonths } from "@/lib/sitemap-months";
import { sitemapFiles } from "@/lib/sitemap-children";

// The index must reflect a new month, and a bumped current-month lastmod,
// without an hour's delay.
export const revalidate = 300;

export async function GET() {
  const siteUrl = process.env.SITE_URL || "https://rayalaseemanews.com";

  const [months, newestVideo] = await Promise.all([
    listArticleMonths(),
    prisma.content.aggregate({
      where: { type: { in: ["VIDEO", "REEL"] }, status: "PUBLISHED", deletedAt: null },
      _max: { publishedAt: true },
    }),
  ]);

  const lastmodByMonth = new Map(months.map((m) => [m.month, m.lastmod]));
  const newestArticle = months[0]?.lastmod;
  const lastmodFor = (file: string): string | undefined => {
    const month = file.match(/\/sitemap-(\d{4}-\d{2})\.xml$/)?.[1];
    if (month) return lastmodByMonth.get(month);
    if (file.endsWith("/video-sitemap.xml")) return newestVideo._max.publishedAt?.toISOString();
    return newestArticle;
  };

  const entries = sitemapFiles(siteUrl, months.map((m) => m.month)).map((file) => {
    const lastmod = lastmodFor(file);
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
      "X-Sitemap-Shards": String(months.length),
    },
  });
}
