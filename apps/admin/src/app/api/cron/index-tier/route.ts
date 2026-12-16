import { NextRequest, NextResponse } from "next/server";
import { prisma, loadTierRows, planTierChanges, applyTierPlan } from "@rayalaseema/db";

// POST /api/cron/index-tier - called every two minutes by scripts/cron-runner.ts.
//
// Applies the index-tier rule to stories published in the last three days. This
// is the one place that covers every publishing route, so the rule keeps
// working even if a route forgets to classify. Stories an editor tiered by hand
// are skipped. Three days is long enough to pick up late place tags and edited
// headlines.
const WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

export async function POST(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "CRON_SECRET not configured on server" }, { status: 503 });
  }
  if ((req.headers.get("authorization") || "") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const rows = await loadTierRows(prisma, { since: new Date(Date.now() - WINDOW_MS) });
    const plan = planTierChanges(rows);
    const changed = await applyTierPlan(prisma, plan);
    return NextResponse.json({
      checked: rows.length,
      changed,
      toBrief: plan.toBrief.length,
      toStandard: plan.toStandard.length,
    });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message || "Internal error" }, { status: 500 });
  }
}
