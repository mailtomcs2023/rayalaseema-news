// Applies the index-tier rule (src/index-tier.ts) to the whole archive.
//
//   bun packages/db/scripts/retier-index.ts                report only
//   bun packages/db/scripts/retier-index.ts --apply        write the changes
//   bun packages/db/scripts/retier-index.ts --keep=FILE    stories to pin to
//        STANDARD, one slug per line (old-domain redirect targets: noindexing
//        one throws away the links that still point at it)
//   bun packages/db/scripts/retier-index.ts --undo=FILE    put back a run
//
// --apply first saves every row it is about to touch to --undo-dir (default:
// the current folder), so a run can be reversed exactly. Needs DATABASE_URL.

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { prisma, loadTierRows, planTierChanges, applyTierPlan, deriveIndexTier } from "../src/index";
import type { TierRow } from "../src/index";

interface SavedRow { id: string; slug: string | null; indexTier: string; indexTierManual: boolean }

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const apply = process.argv.includes("--apply");

/** Why the rule keeps a story out of Google, for the report. */
function reason(r: TierRow): string {
  if (deriveIndexTier(r.title, null) === "STANDARD") return "not about our region";
  return "programme / ceremony headline";
}

function countBy<T>(rows: T[], key: (r: T) => string): [string, number][] {
  const n = new Map<string, number>();
  for (const r of rows) n.set(key(r), (n.get(key(r)) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]);
}

async function undo(file: string) {
  const saved: SavedRow[] = JSON.parse(readFileSync(file, "utf8"));
  console.log(`${saved.length} rows in ${file}`);
  if (!apply) return console.log("Report only. Add --apply to put them back.");
  let n = 0;
  for (const tier of ["FLAGSHIP", "STANDARD", "BRIEF"]) {
    for (const manual of [true, false]) {
      const ids = saved.filter((r) => r.indexTier === tier && r.indexTierManual === manual).map((r) => r.id);
      if (!ids.length) continue;
      n += await prisma.$executeRawUnsafe(
        `UPDATE contents SET "indexTier" = $1::text::"IndexTier", "indexTierManual" = $2 WHERE id = ANY($3::text[])`,
        tier, manual, ids,
      );
    }
  }
  console.log(`put back ${n}`);
}

async function main() {
  const undoFile = arg("undo");
  if (undoFile) return undo(undoFile);

  const keepFile = arg("keep");
  const keepSlugs = keepFile ? readFileSync(keepFile, "utf8").split(/\r?\n/).map((s) => s.trim()).filter(Boolean) : [];
  const keep = keepSlugs.length
    ? await prisma.$queryRawUnsafe<SavedRow[]>(
        `SELECT id, slug, "indexTier"::text AS "indexTier", "indexTierManual" FROM contents
          WHERE slug = ANY($1::text[]) AND type::text = 'ARTICLE' AND status::text = 'PUBLISHED' AND "deletedAt" IS NULL`,
        keepSlugs,
      )
    : [];
  const pinned = new Set(keep.map((k) => k.id));

  const rows = (await loadTierRows(prisma)).filter((r) => !pinned.has(r.id));
  const plan = planTierChanges(rows);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const toBrief = plan.toBrief.map((id) => byId.get(id)!);
  const toStandard = plan.toStandard.map((id) => byId.get(id)!);
  const before = rows.filter((r) => r.indexTier !== "BRIEF").length + keep.filter((k) => k.indexTier !== "BRIEF").length;

  console.log(`published stories the rule covers: ${rows.length + keep.length}`);
  console.log(`offered to Google now:   ${before}`);
  console.log(`offered to Google after: ${before - toBrief.length + toStandard.length + keep.filter((k) => k.indexTier === "BRIEF").length}`);
  console.log(`pinned by --keep: ${keep.length} of ${keepSlugs.length} slugs found, ${keep.filter((k) => k.indexTier === "BRIEF").length} of them hidden today`);

  console.log(`\nLEAVING Google: ${toBrief.length}`);
  for (const [why, n] of countBy(toBrief, reason)) console.log(`  ${String(n).padStart(5)}  ${why}`);
  for (const [section, n] of countBy(toBrief, (r) => r.categorySlug ?? "(none)")) console.log(`  ${String(n).padStart(5)}  ${section}`);
  for (const [why] of countBy(toBrief, reason)) {
    console.log(`  -- ${why}`);
    const group = toBrief.filter((r) => reason(r) === why);
    const step = Math.max(1, Math.floor(group.length / 12));
    for (let i = 0; i < group.length && i / step < 12; i += step) {
      console.log(`     [${group[i].categorySlug}] local=${group[i].isLocal}  ${group[i].title.slice(0, 90)}`);
    }
  }
  console.log(`\nJOINING Google: ${toStandard.length}`);
  for (const [section, n] of countBy(toStandard, (r) => r.categorySlug ?? "(none)")) console.log(`  ${String(n).padStart(5)}  ${section}`);
  const step = Math.max(1, Math.floor(toStandard.length / 12));
  for (let i = 0; i < toStandard.length && i / step < 12; i += step) {
    console.log(`     [${toStandard[i].categorySlug}] local=${toStandard[i].isLocal}  ${toStandard[i].title.slice(0, 90)}`);
  }

  if (!apply) return console.log("\nReport only. Add --apply to write.");

  const touched = [...plan.toBrief, ...plan.toStandard];
  const saved = [
    ...keep,
    ...(await prisma.$queryRawUnsafe<SavedRow[]>(
      `SELECT id, slug, "indexTier"::text AS "indexTier", "indexTierManual" FROM contents WHERE id = ANY($1::text[])`,
      touched,
    )),
  ];
  const file = join(arg("undo-dir") ?? ".", `retier-undo-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  writeFileSync(file, JSON.stringify(saved));
  console.log(`\nundo file: ${file} (${saved.length} rows)`);

  if (pinned.size) {
    const n = await prisma.$executeRawUnsafe(
      `UPDATE contents SET "indexTier" = 'STANDARD', "indexTierManual" = true WHERE id = ANY($1::text[])`,
      [...pinned],
    );
    console.log(`pinned ${n}`);
  }
  console.log(`changed ${await applyTierPlan(prisma, plan)}`);
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
