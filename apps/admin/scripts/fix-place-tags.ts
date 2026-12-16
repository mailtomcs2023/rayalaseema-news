// Re-runs the place tagger (src/lib/location-ner-hook.ts) over every published
// story, so the archive follows the same rule as new stories.
//
// Written for two faults found on 2026-12-16. Telugu names were matched inside
// other words, which filed 115 stories under Gudur because "crore" contains the
// mandal Kota; and stories published from the review desk were never tagged.
//
//   bun apps/admin/scripts/fix-place-tags.ts                 report only
//   bun apps/admin/scripts/fix-place-tags.ts --apply         write the changes
//   bun apps/admin/scripts/fix-place-tags.ts --undo=FILE     put back a run
//
// --apply first saves every row it is about to touch to --undo-dir (default:
// the current folder). A story whose constituency changes gets a new address;
// the old one redirects to it. Needs DATABASE_URL.

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { prisma } from "@rayalaseema/db";
import { applyPlaceTags, loadGazetteer, planPlaceTags } from "../src/lib/location-ner-hook";

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const apply = process.argv.includes("--apply");

const loadStories = () =>
  prisma.content.findMany({
    where: { type: "ARTICLE", status: "PUBLISHED" },
    select: { id: true, title: true, body: true, constituencyId: true, locations: true },
    orderBy: { publishedAt: "desc" },
  });
type Story = Awaited<ReturnType<typeof loadStories>>[number];
type Saved = Pick<Story, "id" | "constituencyId" | "locations">;

async function undo(file: string) {
  const saved: Saved[] = JSON.parse(readFileSync(file, "utf8"));
  console.log(`${saved.length} stories in ${file}`);
  if (!apply) return console.log("Report only. Add --apply to put them back.");
  for (const s of saved) {
    await prisma.$transaction([
      prisma.contentLocation.deleteMany({ where: { contentId: s.id } }),
      prisma.contentLocation.createMany({ data: s.locations }),
      prisma.$executeRaw`UPDATE contents SET "constituencyId" = ${s.constituencyId} WHERE id = ${s.id}`,
    ]);
  }
  console.log("done");
}

/** The stored rows and the planned ones as comparable text. */
const key = (rows: { locationId: string; locationType: string; confidence: string; primary: boolean }[]) =>
  rows.map((r) => `${r.locationType}:${r.locationId}:${r.confidence}:${r.primary}`).sort().join("|");

async function main() {
  const undoFile = arg("undo");
  if (undoFile) return undo(undoFile);

  const gazetteer = await loadGazetteer();
  const towns = new Map(gazetteer.filter((g) => g.kind === "CONSTITUENCY").map((g) => [g.id, g.nameEn]));
  const town = (id: string | null) => (id ? (towns.get(id) ?? id) : "(none)");
  const stories = await loadStories();

  const changes = stories.flatMap((story) => {
    const plan = planPlaceTags(
      { ...story, previousPlaceId: story.locations.find((l) => l.primary)?.locationId },
      gazetteer,
    );
    const rows = plan.mentions.map((m) => ({
      locationId: m.locationId,
      locationType: m.kind,
      confidence: m.confidence,
      primary: m.locationId === plan.primary?.locationId && m.kind === plan.primary.kind,
    }));
    return plan.constituencyId === story.constituencyId && key(rows) === key(story.locations) ? [] : [{ story, plan }];
  });
  const moved = changes.filter((c) => c.plan.constituencyId !== c.story.constituencyId);

  console.log(`published stories:            ${stories.length}`);
  console.log(`with no place rows today:     ${stories.filter((s) => !s.locations.length).length}`);
  console.log(`place rows to rewrite:        ${changes.length}`);
  console.log(`filed under a different town: ${moved.length}`);
  const moves = new Map<string, Story[]>();
  for (const { story, plan } of moved) {
    const move = `${town(story.constituencyId)} -> ${town(plan.constituencyId)}`;
    moves.set(move, [...(moves.get(move) ?? []), story]);
  }
  for (const [move, group] of [...moves].sort((a, b) => b[1].length - a[1].length)) {
    console.log(`  ${String(group.length).padStart(4)}  ${move}`);
    for (const s of group.slice(0, 3)) console.log(`          ${s.title.slice(0, 90)}`);
  }

  if (!apply) return console.log("\nReport only. Add --apply to write.");

  const saved: Saved[] = changes.map(({ story: { id, constituencyId, locations } }) => ({ id, constituencyId, locations }));
  const file = join(arg("undo-dir") ?? ".", `place-tags-undo-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  writeFileSync(file, JSON.stringify(saved));
  console.log(`\nundo file: ${file} (${saved.length} stories)`);
  for (const { story, plan } of changes) await applyPlaceTags(story.id, plan);
  console.log(`rewrote ${changes.length}`);
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
