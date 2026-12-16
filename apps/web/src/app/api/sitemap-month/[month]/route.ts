// Per-month article sitemap shard, served publicly at /sitemap-YYYY-MM.xml.
//
// The public path is a literal file name, not this route's path - next.config
// rewrites /sitemap-YYYY-MM.xml here, because the App Router cannot express a
// dynamic segment inside a partial file name like `sitemap-[month].xml`.
//
// These files are no longer advertised (see lib/sitemap-children.ts). They stay
// for the search engines that already read them.

import { storySitemap } from "@/lib/story-sitemap";
import { MONTH_PATTERN, currentMonth, monthRangeUtc } from "@/lib/sitemap-months";

export const revalidate = 300;

export async function GET(_req: Request, { params }: { params: Promise<{ month: string }> }) {
  const { month } = await params;

  // The rewrite already constrains the shape, but this route is reachable
  // directly too - reject anything that is not a real YYYY-MM before it
  // reaches monthRangeUtc(), which would otherwise build an Invalid Date range
  // and quietly return an empty sitemap.
  if (!MONTH_PATTERN.test(month)) {
    return new Response("Not found", { status: 404 });
  }

  const { start, end } = monthRangeUtc(month);
  const { xml, count } = await storySitemap({
    type: "ARTICLE",
    status: "PUBLISHED",
    deletedAt: null,
    // BRIEF-tier items are noindex - listing them in the sitemap would
    // contradict the robots meta and re-bloat the submitted inventory.
    indexTier: { not: "BRIEF" },
    // A published row with no publishedAt is filed by createdAt, so it lands in
    // exactly one shard rather than none.
    OR: [
      { publishedAt: { gte: start, lt: end } },
      { publishedAt: null, createdAt: { gte: start, lt: end } },
    ],
  });

  // A closed month is immutable, so it can be cached hard. Serving a stale
  // archive shard for a day costs nothing; re-querying it on every crawl costs
  // real database time.
  const maxAge = month < currentMonth() ? 86400 : 300;

  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml",
      "Cache-Control": `public, max-age=${maxAge}, s-maxage=${maxAge}`,
      "X-Sitemap-Shard": month,
      "X-Sitemap-Urls": String(count),
    },
  });
}
