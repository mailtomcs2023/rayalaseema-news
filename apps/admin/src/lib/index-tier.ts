// Looks up what the index-tier rule needs (section, location tags) for a story
// being saved, then applies the rule. Shared by the create and update routes so
// both behave the same.
//
// Places are tagged once a story is live, so a brand-new one can be classified
// here before it has any. after-publish.ts runs the rule again with the place.

import { prisma, resolveIndexTier, type IndexTierChoice } from "@rayalaseema/db";

export async function indexTierFor(
  choice: IndexTierChoice | undefined,
  story: {
    id?: string;
    type: string;
    title: string;
    categoryId?: string | null;
    constituencyId?: string | null;
  },
) {
  // Videos, reels and galleries are not tiered; STANDARD is the column default.
  if (story.type !== "ARTICLE" && (!choice || choice === "AUTO")) {
    return { indexTier: "STANDARD" as const, indexTierManual: false };
  }
  const [category, locations] = await Promise.all([
    story.categoryId
      ? prisma.category.findUnique({ where: { id: story.categoryId }, select: { slug: true } })
      : null,
    story.id && !story.constituencyId
      ? prisma.contentLocation.count({ where: { contentId: story.id, confidence: { not: "LOW" } } })
      : 0,
  ]);
  return resolveIndexTier(choice, {
    title: story.title,
    categorySlug: category?.slug,
    isLocal: Boolean(story.constituencyId) || locations > 0,
  });
}
