// Spec #4 G2 (#232) - which places a story names (ContentLocation rows) and
// which constituency it is filed under (Content.constituencyId, which decides
// its address: /telugu-news/<district>/<constituency>/<slug>).
//
// Runs for every story once it is live (see ./after-publish), and over the
// archive from apps/admin/scripts/fix-place-tags.ts. Idempotent.
//
// The gazetteer is small (~315 rows = 8 districts + ~55 constituencies +
// ~250 mandals) so we load it whole, cached for 10 minutes.

import { prisma } from "@rayalaseema/db";
import { detectLocations, type LocationEntry, type NerResult } from "@rayalaseema/nlp";

let gazetteerCache: LocationEntry[] | null = null;
let gazetteerExpires = 0;
const GAZ_TTL_MS = 10 * 60 * 1000;

export async function loadGazetteer(): Promise<LocationEntry[]> {
  const now = Date.now();
  if (gazetteerCache && gazetteerExpires > now) return gazetteerCache;
  const [districts, constituencies, mandals] = await Promise.all([
    prisma.district.findMany({
      where: { active: true },
      select: { id: true, name: true, nameEn: true, slug: true },
    }),
    prisma.constituency.findMany({
      where: { active: true },
      select: { id: true, name: true, nameEn: true, slug: true, district: { select: { slug: true } } },
    }),
    prisma.mandal.findMany({
      where: { active: true },
      select: {
        id: true, name: true, nameEn: true, slug: true, constituencyId: true,
        constituency: { select: { slug: true, district: { select: { slug: true } } } },
      },
    }),
  ]);
  const entries: LocationEntry[] = [
    ...districts.map((d) => ({
      id: d.id,
      kind: "DISTRICT" as const,
      name: d.name,
      nameEn: d.nameEn,
      // "కడప జిల్లా" stories go under Kadapa town, as they always have. Matched on
      // the slug (ysr-kadapa -> kadapa), or on the name through the town's mandal
      // (అనంతపురం -> anantapur-urban).
      constituencyId:
        constituencies.find((c) => c.district.slug === d.slug && d.slug.endsWith(c.slug))?.id ??
        mandals.find((m) => m.constituency.district.slug === d.slug && m.name === d.name)?.constituencyId,
    })),
    ...constituencies.map((c) => ({
      id: c.id,
      kind: "CONSTITUENCY" as const,
      name: c.name,
      // Strip reservation suffix Eenadu-style ("(SC)" etc) - matches the same
      // cleaning the OSM backfill script does.
      nameEn: c.nameEn.replace(/\s*\(.+\)\s*$/, "").trim(),
      parentDistrictSlug: c.district.slug,
      constituencyId: c.id,
    })),
    ...mandals.map((m) => ({
      id: m.id,
      kind: "MANDAL" as const,
      name: m.name,
      nameEn: m.nameEn,
      parentConstituencySlug: m.constituency.slug,
      parentDistrictSlug: m.constituency.district.slug,
      constituencyId: m.constituencyId,
    })),
  ];
  gazetteerCache = entries;
  gazetteerExpires = now + GAZ_TTL_MS;
  return entries;
}

export interface StoryForPlacing {
  title: string;
  body: string | null;
  constituencyId: string | null;
  /** The main place this code picked last time, if it has run before. */
  previousPlaceId?: string;
}

/**
 * Work out a story's places and constituency without writing anything.
 *
 * A person's choice stands: where an editor and this code disagree the editor is
 * right (an MLA named Nandyala is not a Nandyal story). So the constituency
 * changes only when the story has none, or when the one it has came from an
 * earlier run of this code.
 */
export function planPlaceTags(
  story: StoryForPlacing,
  gazetteer: LocationEntry[],
): NerResult & { constituencyId: string | null } {
  const { mentions, primary } = detectLocations({ title: story.title, body: story.body ?? "", gazetteer });
  const filedUnder = (locationId?: string) => gazetteer.find((g) => g.id === locationId)?.constituencyId ?? null;
  const current = story.constituencyId;
  const plan = (constituencyId: string | null) => ({ mentions, primary, constituencyId });

  if (current && current !== filedUnder(story.previousPlaceId)) return plan(current);
  // A passing mention far down the text (LOW) does not make it a local story.
  const pick = primary && primary.confidence !== "LOW" ? filedUnder(primary.locationId) : null;
  if (pick) return plan(pick);
  return plan(mentions.some((m) => filedUnder(m.locationId) === current) ? current : null);
}

/**
 * Store a plan. Raw SQL for the constituency because prisma.content.update()
 * bumps updatedAt, which feeds <lastmod> and dateModified, and filing a story
 * under a town is not an edit to it.
 */
export async function applyPlaceTags(contentId: string, plan: ReturnType<typeof planPlaceTags>): Promise<void> {
  await prisma.$transaction([
    prisma.contentLocation.deleteMany({ where: { contentId } }),
    prisma.contentLocation.createMany({
      data: plan.mentions.map((m) => ({
        contentId,
        locationId: m.locationId,
        locationType: m.kind,
        confidence: m.confidence,
        primary: m.locationId === plan.primary?.locationId && m.kind === plan.primary.kind,
      })),
    }),
    prisma.$executeRaw`UPDATE contents SET "constituencyId" = ${plan.constituencyId}
      WHERE id = ${contentId} AND "constituencyId" IS DISTINCT FROM ${plan.constituencyId}`,
  ]);
}

export async function tagContentLocations(contentId: string): Promise<void> {
  const story = await prisma.content.findUnique({
    where: { id: contentId },
    select: {
      title: true,
      body: true,
      constituencyId: true,
      locations: { where: { primary: true }, select: { locationId: true } },
    },
  });
  if (!story) return;
  const plan = planPlaceTags({ ...story, previousPlaceId: story.locations[0]?.locationId }, await loadGazetteer());
  await applyPlaceTags(contentId, plan);
}
