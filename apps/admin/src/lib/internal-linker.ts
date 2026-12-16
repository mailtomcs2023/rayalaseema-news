// Spec #4 G3 (#233) - internal-link automation on publish.
//
// Inserts up to four contextual internal links into the article body HTML:
//   1) First mention of the story's constituency and district → their hubs
//   2) First mention of up to two of its topics → the newest related story
//
// Idempotent: only mutates the HTML if the target name appears unlinked, and
// skips a target the body already links to.
//
// Purpose: builds hub→article internal-link graph so hub pages accumulate
// authority + orphan articles get discovered via the hub crawl path.
// Spec doc Section 6 - internal linking is the cheap, structural way to
// move PageRank from heavy hubs to long-tail articles.

import { prisma, isJunkTagSlug } from "@rayalaseema/db";
import { wholeWord } from "@rayalaseema/nlp";

// 2 geo hub links + up to 2 topic anchor links (2026-08-25 - articles had
// no contextual anchor-text links beyond the geo pair; owner report).
const MAX_INSERTIONS = 4;
const MAX_TAG_LINKS = 2;
const TOPIC_INDEX_THRESHOLD = 10;

interface LinkTarget {
  name: string;
  nameEn: string;
  href: string;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Replace the FIRST plain-text occurrence of `name` or `nameEn` in the HTML
 * body with a link. Skip text inside existing <a> tags + inside attributes.
 * Whole words only, so a link never starts in the middle of a Telugu word.
 * Conservative: returns the original body if no safe insertion point found.
 */
export function insertFirstLink(body: string, target: LinkTarget): { body: string; changed: boolean } {
  // Already linked to this href? Skip.
  if (new RegExp(`href=["']${escapeRegex(target.href)}["']`).test(body)) {
    return { body, changed: false };
  }
  // Walk the body, skipping anchor blocks + tag interiors. Use a simple
  // tokeniser instead of full HTML parsing - body sanitizer already gave
  // us safe HTML.
  const variants = [target.nameEn, target.name].filter(Boolean).filter((v) => v.length >= 3);
  if (variants.length === 0) return { body, changed: false };

  const re = new RegExp(variants.map(wholeWord).join("|"), "i");

  // Split on tags so we don't insert inside tag attributes or anchor blocks.
  const segments = body.split(/(<a\b[\s\S]*?<\/a>|<[^>]+>)/);
  let changed = false;
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    // Skip tags + anchor blocks (anything starting with <).
    if (!seg || seg.startsWith("<")) continue;
    const m = seg.match(re);
    if (!m || m.index === undefined) continue;
    // Inject the link at the match position. Single insertion per call.
    const before = seg.slice(0, m.index);
    const matched = m[0];
    const after = seg.slice(m.index + matched.length);
    segments[i] = `${before}<a href="${target.href}">${matched}</a>${after}`;
    changed = true;
    break;
  }
  return { body: changed ? segments.join("") : body, changed };
}

/**
 * Insert up to MAX_INSERTIONS internal links into the article body.
 *
 * Returns the new body string. If nothing changed, returns the input
 * unchanged (caller can no-op the DB write).
 */
export async function injectInternalLinks(contentId: string, currentBody: string): Promise<string> {
  if (!currentBody) return currentBody;
  const story = await prisma.content.findUnique({
    where: { id: contentId },
    select: {
      constituency: {
        select: { slug: true, name: true, nameEn: true, district: { select: { slug: true, name: true, nameEn: true } } },
      },
      locations: { where: { primary: true, locationType: "DISTRICT" }, select: { locationId: true } },
    },
  });
  if (!story) return currentBody;

  // The constituency the story is filed under, which an editor may have chosen;
  // failing that, the district it names. Canonical hub URLs only: the old
  // /district/<slug> and /constituency/<slug> forms redirect.
  const { constituency } = story;
  const district = constituency?.district ?? (story.locations[0]
    ? await prisma.district.findUnique({
        where: { id: story.locations[0].locationId },
        select: { slug: true, name: true, nameEn: true },
      })
    : null);
  const targets: LinkTarget[] = [];
  if (constituency) {
    targets.push({
      name: constituency.name,
      nameEn: constituency.nameEn.replace(/\s*\(.+\)\s*$/, "").trim(),
      href: `/${constituency.district.slug}/${constituency.slug}`,
    });
  }
  if (district) targets.push({ name: district.name, nameEn: district.nameEn, href: `/${district.slug}` });

  // Topic anchor links: the article's own approved, index-worthy tags,
  // most-covered first. Same gates as isTagIndexable (approved, real kind,
  // clean slug, past threshold) so a body link never points at a noindex hub.
  const tagRows = await prisma.contentTag.findMany({
    where: {
      contentId,
      tag: { status: "APPROVED", kind: { not: "OTHER" }, articleCount: { gte: TOPIC_INDEX_THRESHOLD } },
    },
    select: { tag: { select: { slug: true, name: true, nameEn: true, articleCount: true } } },
    orderBy: { tag: { articleCount: "desc" } },
  });
  // Natural article-to-article links (owner request 2026-08-25): the entity
  // name mentioned in the text becomes the anchor and points at the NEWEST
  // other article on that entity - the "as reported earlier" pattern real
  // newsrooms use, and the strongest internal-link signal Google reads. The
  // tag relation is only the retrieval index; the reader never sees a tag.
  // Falls back to the topic hub when no related article exists yet. Only
  // index-competing (non-BRIEF) targets so link equity never lands on a
  // noindex page.
  const cleanTags = tagRows.map((r) => r.tag).filter((t) => !isJunkTagSlug(t.slug)).slice(0, MAX_TAG_LINKS);
  const tagTargets: LinkTarget[] = [];
  for (const t of cleanTags) {
    const related = await prisma.content.findFirst({
      where: {
        id: { not: contentId },
        type: "ARTICLE",
        status: "PUBLISHED",
        deletedAt: null,
        indexTier: { not: "BRIEF" },
        slug: { not: null },
        tags: { some: { tag: { slug: t.slug } } },
      },
      orderBy: { publishedAt: "desc" },
      select: {
        slug: true,
        category: { select: { slug: true } },
        constituency: { select: { slug: true, district: { select: { slug: true } } } },
      },
    });
    if (related?.slug) {
      // Mirrors apps/web articleHref(), including the eponymous district-HQ
      // collapse (constituency slug === district slug -> one segment).
      const cd = related.constituency;
      const href = cd?.district
        ? cd.slug === cd.district.slug
          ? `/telugu-news/${cd.district.slug}/${related.slug}`
          : `/telugu-news/${cd.district.slug}/${cd.slug}/${related.slug}`
        : related.category
        ? `/telugu-news/${related.category.slug}/${related.slug}`
        : null;
      if (href) {
        tagTargets.push({ name: t.name, nameEn: t.nameEn ?? "", href });
        continue;
      }
    }
    tagTargets.push({ name: t.name, nameEn: t.nameEn ?? "", href: `/tag/${t.slug}` });
  }

  let body = currentBody;
  let inserted = 0;
  for (const t of [...targets, ...tagTargets]) {
    if (inserted >= MAX_INSERTIONS) break;
    const r = insertFirstLink(body, t);
    if (r.changed) {
      body = r.body;
      inserted++;
    }
  }
  return body;
}
