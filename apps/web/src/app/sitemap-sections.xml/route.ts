// Section sitemap - the hub pages, the videos and the trust pages.
//
// It used to list 1,176 URLs, 844 of them pagination and tag listings. Google
// opens only a handful of new pages here a day, so a list like that spends its
// visits on pages nobody searches for. This file now names only pages we want
// to see in results. Pagination, tag and near-empty hub pages still exist and
// are still linked; they are just not put forward.
//
// Article URLs live in the /sitemap-YYYY-MM.xml files.
//
// Every <lastmod> is the newest story on that page. No changefreq or priority:
// Google ignores both.

import { prisma } from "@rayalaseema/db";
import { escXml, listArticleMonths } from "@/lib/sitemap-months";
import { INDEXABLE_ARTICLE, MIN_HUB_ARTICLES, districtWhere, getHubIndexStats } from "@/lib/hub-pagination";
import { videoSource } from "@/lib/video-source";

export const revalidate = 3600;

// Refreshed daily, with data of our own (district mandi prices, local gold
// rate, horoscope).
const UTILITY_PAGES = ["gold-rate", "mandi-prices", "horoscope"];

const TRUST_PAGES = [
  "about", "mission", "masthead", "ownership",
  "ethics-policy", "editorial-standards", "corrections-policy",
  "diversity-policy", "feedback-policy", "contact",
  "privacy", "terms",
];

export async function GET() {
  const siteUrl = process.env.SITE_URL || "https://rayalaseemanews.com";

  const [categories, districts, constituencies, categoryStats, constituencyStats, videos, months] = await Promise.all([
    prisma.category.findMany({ where: { active: true }, select: { id: true, slug: true } }),
    prisma.district.findMany({
      select: {
        id: true, slug: true, name: true, nameEn: true,
        constituencies: { where: { acNumber: { not: null } }, select: { id: true } },
      },
      orderBy: { sortOrder: "asc" },
    }),
    prisma.constituency.findMany({
      where: { active: true },
      select: { id: true, slug: true, district: { select: { slug: true } } },
      orderBy: { acNumber: "asc" },
    }),
    prisma.content.groupBy({
      by: ["categoryId"],
      where: INDEXABLE_ARTICLE,
      _count: { _all: true },
      _max: { publishedAt: true },
    }),
    prisma.content.groupBy({
      by: ["constituencyId"],
      where: INDEXABLE_ARTICLE,
      _count: { _all: true },
      _max: { publishedAt: true },
    }),
    // Every VIDEO and REEL is served at /videos/<slug>. The player metadata is
    // carried separately by /video-sitemap.xml.
    prisma.content.findMany({
      where: { type: { in: ["VIDEO", "REEL"] }, status: "PUBLISHED", deletedAt: null, slug: { not: null } },
      select: { slug: true, type: true, publishedAt: true, updatedAt: true, body: true, summary: true, payload: true },
      orderBy: { publishedAt: "desc" },
    }),
    listArticleMonths(),
  ]);
  const districtStats = await Promise.all(
    districts.map((d) => getHubIndexStats(districtWhere(d, d.constituencies.map((c) => c.id)))),
  );

  const byCategory = new Map(categoryStats.map((s) => [s.categoryId, s]));
  const byConstituency = new Map(constituencyStats.map((s) => [s.constituencyId, s]));

  const urls: string[] = [];
  const add = (path: string, lastmod?: Date | string | null) => {
    const stamp = lastmod ? `<lastmod>${new Date(lastmod).toISOString()}</lastmod>` : "";
    urls.push(`  <url><loc>${escXml(`${siteUrl}${path}`)}</loc>${stamp}</url>`);
  };

  add("", months[0]?.lastmod);
  districts.forEach((d, i) => {
    if (districtStats[i].indexable) add(`/${d.slug}`, districtStats[i].newest);
  });
  for (const c of constituencies) {
    const s = byConstituency.get(c.id);
    if (s && s._count._all >= MIN_HUB_ARTICLES) add(`/${c.district.slug}/${c.slug}`, s._max.publishedAt);
  }
  for (const c of categories) {
    const s = byCategory.get(c.id);
    if (s && s._count._all >= MIN_HUB_ARTICLES) add(`/${c.slug}`, s._max.publishedAt);
  }
  for (const slug of UTILITY_PAGES) add(`/${slug}`);

  const newest = (type?: "VIDEO" | "REEL") => videos.find((v) => !type || v.type === type)?.publishedAt;
  if (newest()) add("/videos", newest());
  if (newest("VIDEO")) add("/videos/bulletins", newest("VIDEO"));
  if (newest("REEL")) add("/videos/shorts", newest("REEL"));
  // A player with no story text under it is noindex, so it is not listed.
  for (const v of videos) if (videoSource(v).indexable) add(`/videos/${v.slug}`, v.updatedAt);

  // The archive links to every story ever published, 200 a page. Its first
  // pages are enough: each one links to the rest.
  add("/archive", months[0]?.lastmod);
  for (const m of months) add(`/archive/${m.month}`, m.lastmod);

  for (const slug of TRUST_PAGES) add(`/${slug}`);

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join("\n")}
</urlset>`;

  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml",
      "Cache-Control": "public, max-age=3600, s-maxage=3600",
      "X-Sitemap-Urls": String(urls.length),
    },
  });
}
