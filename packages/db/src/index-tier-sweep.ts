// Applies the index-tier rule to published stories, whatever route published
// them. Stories reach PUBLISHED through the editor, the review desk, the
// scheduler and the wire importer; checking them in one place means a route
// that forgets to classify can no longer switch the rule off unnoticed.
//
// Used by the cron route (last few days, every two minutes) and by
// packages/db/scripts/retier-index.ts (the whole archive, on demand).

import { deriveIndexTier } from "./index-tier";

export interface TierRow {
  id: string;
  title: string;
  indexTier: string;
  categorySlug: string | null;
  isLocal: boolean;
}

export interface TierPlan {
  toBrief: string[];
  toStandard: string[];
}

/** Only the two raw-query methods are needed, so the admin client, a script's
 *  own client and a transaction all fit. */
type RawClient = {
  $queryRawUnsafe<T = unknown>(query: string, ...values: unknown[]): Promise<T>;
  $executeRawUnsafe(query: string, ...values: unknown[]): Promise<number>;
};

/** Which rows carry the wrong tier. Pure, so a dry run and a real run agree. */
export function planTierChanges(rows: TierRow[]): TierPlan {
  const plan: TierPlan = { toBrief: [], toStandard: [] };
  for (const r of rows) {
    const want = deriveIndexTier(r.title, r.categorySlug, { isLocal: r.isLocal });
    if (want === r.indexTier) continue;
    (want === "BRIEF" ? plan.toBrief : plan.toStandard).push(r.id);
  }
  return plan;
}

/** Published stories the rule is allowed to touch: not FLAGSHIP, not chosen by
 *  an editor. Limit it to recent publishes with `since`, or to one story. */
export async function loadTierRows(db: RawClient, only: { since?: Date; id?: string } = {}): Promise<TierRow[]> {
  return db.$queryRawUnsafe<TierRow[]>(
    `SELECT c.id,
            c.title,
            c."indexTier"::text AS "indexTier",
            cat.slug AS "categorySlug",
            (c."constituencyId" IS NOT NULL
              OR EXISTS (SELECT 1 FROM content_locations l
                          WHERE l."contentId" = c.id AND l.confidence::text <> 'LOW')) AS "isLocal"
       FROM contents c
       LEFT JOIN categories cat ON cat.id = c."categoryId"
      WHERE c.type::text = 'ARTICLE'
        AND c.status::text = 'PUBLISHED'
        AND c."deletedAt" IS NULL
        AND c."indexTierManual" = false
        AND c."indexTier"::text <> 'FLAGSHIP'
        AND coalesce(c."publishedAt", c."createdAt") >= $1
        AND ($2::text IS NULL OR c.id = $2)`,
    only.since ?? new Date(0),
    only.id ?? null,
  );
}

/**
 * Write a plan. Raw SQL on purpose: prisma.content.update() bumps updatedAt,
 * which feeds <lastmod> and dateModified - reclassifying a story must not tell
 * Google it was edited. Re-checks indexTierManual so an editor's choice made
 * between read and write survives.
 */
export async function applyTierPlan(db: RawClient, plan: TierPlan): Promise<number> {
  let changed = 0;
  for (const [tier, ids] of [["BRIEF", plan.toBrief], ["STANDARD", plan.toStandard]] as const) {
    for (let i = 0; i < ids.length; i += 500) {
      changed += await db.$executeRawUnsafe(
        `UPDATE contents SET "indexTier" = $1::text::"IndexTier"
          WHERE id = ANY($2::text[]) AND "indexTierManual" = false AND "indexTier"::text <> 'FLAGSHIP'`,
        tier,
        ids.slice(i, i + 500),
      );
    }
  }
  return changed;
}
