// Builds a sitemap file from a set of stories. Used by /sitemap-stories.xml
// (what Google is offered) and by the per-month archive files.

import { prisma } from "@rayalaseema/db";
import type { Prisma } from "@prisma/client";
import { articleHref } from "@/lib/article-href";
import { escXml } from "@/lib/sitemap-months";

export async function storySitemap(where: Prisma.ContentWhereInput): Promise<{ xml: string; count: number }> {
  const siteUrl = process.env.SITE_URL || "https://rayalaseemanews.com";
  const articles = await prisma.content.findMany({
    where,
    select: {
      slug: true,
      title: true,
      featuredImage: true,
      updatedAt: true,
      // Required: articleHref() without a category emits the /telugu-news/<slug>
      // fallback, which 301s to the real URL. A sitemap of redirecting URLs is
      // what produced the "Crawled - currently not indexed" pile.
      category: { select: { slug: true } },
      constituency: { select: { slug: true, district: { select: { slug: true } } } },
    },
    orderBy: { publishedAt: "desc" },
  });

  const urls = articles
    // An article with neither category nor constituency has no canonical home -
    // its fallback URL 404s. Skip rather than ship a dead URL.
    .filter((a) => a.slug && (a.category?.slug || a.constituency?.slug))
    .map((a) => {
      // Image extension: explicit image->article mapping. Without it Google
      // Images attributed every hero to the homepage - the only indexed URL
      // where it saw them (owner report 2026-08-25).
      const img = a.featuredImage
        ? `<image:image><image:loc>${escXml(a.featuredImage)}</image:loc><image:title>${escXml(a.title)}</image:title></image:image>`
        : "";
      return `  <url><loc>${escXml(siteUrl + articleHref(a))}</loc><lastmod>${a.updatedAt.toISOString()}</lastmod>${img}</url>`;
    });

  return {
    count: urls.length,
    xml: `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${urls.join("\n")}
</urlset>`,
  };
}
