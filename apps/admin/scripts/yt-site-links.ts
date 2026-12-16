// Adds a link to our site to public YouTube videos that have none, most
// viewed first. Only the description changes; title, tags, category and
// language are sent back exactly as YouTube returned them.
//
//   bun apps/admin/scripts/yt-site-links.ts --limit=80            report only
//   bun apps/admin/scripts/yt-site-links.ts --limit=80 --apply    write
//   bun apps/admin/scripts/yt-site-links.ts --undo=FILE --apply   put back
//
// --apply saves every old description to --undo-dir before the first write.
// One video costs 50 quota units; the shared daily ledger is respected, and
// --keep (default 3500) units are left for the newsroom's own uploads.
// Needs DATABASE_URL and the YouTube credentials of the admin app.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { prisma } from "@rayalaseema/db";
import { SITE } from "../src/lib/video-iq/chosen";
import { DAILY_BUDGET, unitsUsedToday } from "../src/lib/video-iq/quota";
import { siteLineFor, withSiteLine } from "../src/lib/video-iq/site-link";
import { getYouTube, youtubeDryRun } from "../src/lib/video-iq/youtube";

const arg = (n: string) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
const apply = process.argv.includes("--apply");
const limit = Number(arg("limit") ?? 80);
const keep = Number(arg("keep") ?? 3500);
const yt = getYouTube(prisma);

async function setDescription(id: string, description: string) {
  const v = (await yt.getVideos([id])).items?.[0];
  if (!v) throw new Error(`${id}: not found on YouTube`);
  const { title, tags, categoryId, defaultLanguage, defaultAudioLanguage } = v.snippet;
  await yt.write("PUT", "videos?part=snippet", { id, snippet: { title, description, tags, categoryId, defaultLanguage, defaultAudioLanguage } }, "videos.update");
}

async function undo(file: string) {
  const saved = readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { id: string; description: string });
  console.log(`${saved.length} descriptions in ${file}`);
  if (!apply) return console.log("Report only. Add --apply to put them back.");
  for (const s of saved) { await setDescription(s.id, s.description); console.log("restored", s.id); }
}

async function main() {
  if (youtubeDryRun()) console.log("YouTube dry-run is on: nothing will be written.");
  const districts = await prisma.district.findMany({ select: { slug: true, name: true, nameEn: true } });
  const pages = await prisma.content.findMany({ where: { type: "VIDEO", status: "PUBLISHED" }, select: { slug: true, payload: true } });
  const pageOf = new Map(pages.map((p) => [(p.payload as { videoId?: string } | null)?.videoId, p.slug]));
  const rows = await prisma.channelVideo.findMany({ where: { privacy: "public" }, orderBy: { views: "desc" }, select: { videoId: true, title: true, description: true, views: true } });
  const todo = rows
    .map((v) => ({ ...v, line: siteLineFor({ title: v.title, pageSlug: pageOf.get(v.videoId) }, districts, SITE) }))
    .filter((v) => withSiteLine(v.description ?? "", v.line, SITE) !== null);
  const used = await unitsUsedToday(prisma);
  const room = Math.max(0, Math.floor((DAILY_BUDGET - used - keep) / 51));
  const batch = todo.slice(0, Math.min(limit, room));
  console.log(`${rows.length} public videos, ${todo.length} without a site link; quota used today ${used}, room for ${room}; this run ${batch.length}`);
  for (const v of batch) console.log(`${String(v.views).padStart(7)}  ${v.videoId}  ${v.line}  <-  ${v.title.slice(0, 60)}`);
  if (!apply) return console.log("Report only. Add --apply to write.");

  const file = join(arg("undo-dir") ?? ".", `yt-site-links-undo-${new Date().toISOString().replace(/[:.]/g, "-")}.jsonl`);
  writeFileSync(file, "");
  let done = 0;
  for (const v of batch) {
    // Read the live text: the catalogue copy can be hours old.
    const live = (await yt.getVideos([v.videoId])).items?.[0];
    const next = live && withSiteLine(String(live.snippet.description ?? ""), v.line, SITE);
    if (!next) { console.log("skipped", v.videoId); continue; }
    appendFileSync(file, JSON.stringify({ id: v.videoId, description: live.snippet.description ?? "" }) + "\n");
    const { title, tags, categoryId, defaultLanguage, defaultAudioLanguage } = live.snippet;
    await yt.write("PUT", "videos?part=snippet", { id: v.videoId, snippet: { title, description: next, tags, categoryId, defaultLanguage, defaultAudioLanguage } }, "videos.update");
    if (!youtubeDryRun()) await prisma.channelVideo.update({ where: { videoId: v.videoId }, data: { description: next } });
    done++;
  }
  console.log(`${done} updated. Undo file: ${file}`);
}

const file = arg("undo");
await (file ? undo(file) : main()).finally(() => prisma.$disconnect());
