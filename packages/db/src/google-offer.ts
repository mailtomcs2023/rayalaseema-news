// Which stories Google is offered (2026-12-16).
//
// In the 14 days before this, Googlebot opened 70 story pages here: 66 were
// June stories it reached through old-domain redirects, and one was recent. The
// sitemaps meanwhile listed 5,106 stories, so today's reporting sat at the back
// of a queue that would have taken Google more than a year to read.
//
// Until Google reads more, it is offered only what it can get through: the last
// GOOGLE_WINDOW_DAYS days, plus any story an editor picked by hand. Readers and
// every other search engine still get everything that is not BRIEF.
//
// To open the archive to Google again, raise GOOGLE_WINDOW_DAYS and delete
// NOT_FOR_GOOGLE in apps/web/next.config.js (the same rule for listing pages).

import type { Prisma } from "@prisma/client";

export const GOOGLE_WINDOW_DAYS = 14;

const windowStart = (now: Date) => new Date(now.getTime() - GOOGLE_WINDOW_DAYS * 24 * 60 * 60 * 1000);

/** For one story already in hand, e.g. to write its robots tag. */
export function isOfferedToGoogle(
  story: { indexTier?: string | null; indexTierManual?: boolean | null; publishedAt: Date | null },
  now = new Date(),
): boolean {
  if (story.indexTier === "BRIEF") return false;
  if (story.indexTier === "FLAGSHIP" || story.indexTierManual) return true;
  return story.publishedAt !== null && story.publishedAt >= windowStart(now);
}

/** The same rule as a database filter. */
export function offeredToGoogle(now = new Date()) {
  return {
    type: "ARTICLE",
    status: "PUBLISHED",
    deletedAt: null,
    indexTier: { not: "BRIEF" },
    OR: [{ indexTier: "FLAGSHIP" }, { indexTierManual: true }, { publishedAt: { gte: windowStart(now) } }],
  } satisfies Prisma.ContentWhereInput;
}
