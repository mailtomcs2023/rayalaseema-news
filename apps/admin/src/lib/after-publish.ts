// What has to happen once a story is live, whichever door it came through: the
// editor, the review desk, the scheduler or an importer.
//
// Until 2026-12-16 only the editor's Publish button did this. Stories published
// from the review desk - about half of them since August - got no place, no
// topics and no internal links, and no search engine was told they existed.
//
// Call it without awaiting (`void afterPublish(id)`): it never throws, and a
// publish must not fail or wait because tagging did.

import { prisma, loadTierRows, planTierChanges, applyTierPlan } from "@rayalaseema/db";
import { pingIndexNow, pingWebSub } from "@/lib/indexnow";
import { pingWebRevalidate } from "@/lib/revalidate-web";
import { tagContentLocations } from "@/lib/location-ner-hook";
import { tagContentEntities } from "@/lib/tag-ner-hook";
import { injectInternalLinks } from "@/lib/internal-linker";

export async function afterPublish(contentId: string): Promise<void> {
  const story = await prisma.content
    .findUnique({ where: { id: contentId }, select: { type: true, status: true, body: true } })
    .catch(() => null);
  if (story?.status !== "PUBLISHED") return;
  if (story.type !== "ARTICLE") return pingWebRevalidate();

  // Order matters: the place decides the story's address and its index tier,
  // places and topics decide its links, and only then is the address announced.
  const steps = {
    places: () => tagContentLocations(contentId),
    topics: () => tagContentEntities(contentId),
    links: async () => {
      const body = await injectInternalLinks(contentId, story.body ?? "");
      if (body === (story.body ?? "")) return;
      // Matching on the old text keeps a save the desk made in the meantime.
      await prisma.content.updateMany({ where: { id: contentId, body: story.body }, data: { body } });
    },
    tier: async () => applyTierPlan(prisma, planTierChanges(await loadTierRows(prisma, { id: contentId }))),
    announce: () => announce(contentId),
  };
  for (const [name, step] of Object.entries(steps)) {
    try {
      await step();
    } catch (err) {
      console.warn(`[after-publish] ${name} failed for ${contentId} (non-fatal):`, (err as Error).message);
    }
  }
}

/** The story's address, the same way articleHref() builds it in apps/web. */
function articlePath(slug: string, district?: string, constituency?: string, category?: string): string {
  if (district && constituency) {
    // A constituency with its district's name collapses to one segment.
    return district === constituency
      ? `/telugu-news/${district}/${slug}`
      : `/telugu-news/${district}/${constituency}/${slug}`;
  }
  return category ? `/telugu-news/${category}/${slug}` : `/telugu-news/${slug}`;
}

/** Tell search engines about the story and refresh the pages that list it. */
async function announce(contentId: string): Promise<void> {
  const row = await prisma.content.findUnique({
    where: { id: contentId },
    select: {
      slug: true,
      publishedAt: true,
      indexTier: true,
      category: { select: { slug: true } },
      constituency: { select: { slug: true, district: { select: { slug: true } } } },
    },
  });
  if (!row?.slug) return pingWebRevalidate();

  const district = row.constituency?.district.slug;
  const constituency = row.constituency?.slug;
  const category = row.category?.slug;
  const month = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit" })
    .format(row.publishedAt ?? new Date())
    .slice(0, 7);
  const paths = [
    articlePath(row.slug, district, constituency, category),
    "/",
    ...(district ? [`/${district}`, `/${district}/${constituency}`] : []),
    ...(category ? [`/${category}`] : []),
    `/archive/${month}`,
  ];
  pingWebRevalidate(paths);

  // BRIEF stories carry noindex, so there is nothing to announce.
  if (row.indexTier === "BRIEF") return;
  const siteUrl = process.env.SITE_URL || "https://rayalaseemanews.com";
  await Promise.all([
    pingIndexNow([...paths.map((p) => `${siteUrl}${p === "/" ? "" : p}`), `${siteUrl}/news-sitemap.xml`]),
    pingWebSub(),
  ]);
}
