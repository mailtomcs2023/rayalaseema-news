#!/usr/bin/env bun
/**
 * Daily Search Console check. Runs on the server from
 * .github/workflows/seo-daily-check.yml.
 *
 *  1. Every sitemap file we publish is registered in Search Console; a missing
 *     one is submitted. From September to mid-December 2026 Google never
 *     fetched a new monthly file and nobody could see it. This is the check
 *     that would have shown it.
 *  2. How Google sees a sample of pages from each file. One line a day is added
 *     to --log, so progress is a number and not an impression.
 *  3. The move off the old domain. Google kept our stories filed under
 *     www.rayalaseemaexpress.com. The pages those old addresses lead to should
 *     turn into "Submitted and indexed".
 *
 * Exits 1, which makes GitHub send mail, when a file cannot be submitted,
 * Google has stopped reading it, or the old domain no longer sends visitors on.
 *
 *   bun scripts/google/gsc-daily.ts [--log=FILE] [--resubmit]
 *
 * --resubmit submits every file again, not only the missing ones. Never delete
 * the files from Search Console to "clean up" the list: that caused the gap.
 */
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { api } from "./auth";

const SITE = "https://rayalaseemanews.com";
const PROP = "sc-domain:rayalaseemanews.com";
const OLD_ADDRESSES = join(import.meta.dir, "../../infra/old-domain/moved-addresses.xml");
const OWNER_FILE = "https://www.rayalaseemaexpress.com/google738da02e558dc7b4.html";
const SCOPES = ["https://www.googleapis.com/auth/webmasters"];
const SAMPLE = 60; // pages per file; the API allows 2,000 a day
const STALE_DAYS = 10;

const logFile = process.argv.find((a) => a.startsWith("--log="))?.slice(6);
const resubmit = process.argv.includes("--resubmit");
const problems: string[] = [];

const gsc = (path: string, init?: RequestInit) => api(`https://searchconsole.googleapis.com/${path}`, SCOPES, init);
const daysSince = (iso?: string) => (iso ? (Date.now() - Date.parse(iso)) / 86_400_000 : Infinity);
const short = (url: string) => url.replace(SITE, "");

const parseLocs = (xml: string) => [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);

async function locs(url: string): Promise<string[]> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return parseLocs(await res.text());
}

/** What Search Console says about one address, e.g. "Submitted and indexed". */
const inspect = (url: string): Promise<string> =>
  gsc("v1/urlInspection/index:inspect", {
    method: "POST",
    body: JSON.stringify({ inspectionUrl: url, siteUrl: PROP }),
  })
    .then((r): string => r.inspectionResult?.indexStatusResult?.coverageState ?? "no answer")
    .catch(() => "no answer");

function tally(states: string[]): Record<string, number> {
  const n: Record<string, number> = {};
  for (const s of states) n[s] = (n[s] ?? 0) + 1;
  return n;
}
const listed = (n: Record<string, number>) => Object.entries(n).map(([s, c]) => `${c} ${s}`).join("; ");

const base = `webmasters/v3/sites/${encodeURIComponent(PROP)}/sitemaps`;
const index = `${SITE}/sitemap-index.xml`;
const children = await locs(index);
const known = new Map<string, any>(((await gsc(base)).sitemap ?? []).map((s: any) => [s.path, s]));

console.log("## Sitemap files in Search Console");
for (const path of [index, ...children]) {
  const s = known.get(path);
  if (!s || resubmit) {
    try {
      await gsc(`${base}/${encodeURIComponent(path)}`, { method: "PUT" });
      console.log(`- ${short(path)}: submitted`);
    } catch (e) {
      problems.push(`could not submit ${short(path)}: ${(e as Error).message.slice(0, 200)}`);
    }
    continue;
  }
  const read = s.lastDownloaded ? `read ${daysSince(s.lastDownloaded).toFixed(1)} days ago` : "not read yet";
  const pages = (s.contents ?? []).map((c: any) => `${c.submitted} ${c.type}`).join(", ");
  console.log(`- ${short(path)}: ${read}${pages && `, ${pages}`}`);
  if (Math.min(daysSince(s.lastDownloaded), daysSince(s.lastSubmitted)) > STALE_DAYS) {
    problems.push(`Google has not read ${short(path)} for ${STALE_DAYS} days`);
  }
}

console.log(`\n## How Google sees ${SAMPLE} pages from each file`);
const seen: string[] = [];
for (const file of children.filter((c) => !/news-sitemap|video-sitemap/.test(c))) {
  const urls = await locs(file);
  const step = Math.max(1, Math.floor(urls.length / SAMPLE));
  const sample = urls.filter((_, i) => i % step === 0).slice(0, SAMPLE);
  const answers: string[] = [];
  for (let i = 0; i < sample.length; i += 8) answers.push(...(await Promise.all(sample.slice(i, i + 8).map(inspect))));
  seen.push(...answers);
  console.log(`- ${short(file)} (${urls.length} pages): ${listed(tally(answers))}`);
}
console.log(`\nAll sampled pages: ${listed(tally(seen))}`);

console.log("\n## Move from the old domain");
const old = parseLocs(readFileSync(OLD_ADDRESSES, "utf8"));
const moved: string[] = [];
const broken: string[] = [];
const queue = [...old];
await Promise.all(
  Array.from({ length: 8 }, async () => {
    for (let from = queue.shift(); from; from = queue.shift()) {
      const res = await fetch(from, { redirect: "manual" }).catch(() => null);
      const to = res?.headers.get("location");
      if (to?.startsWith(SITE)) moved.push(await inspect(to));
      else broken.push(from);
    }
  }),
);
console.log(`- ${old.length} old addresses, ${broken.length} without a redirect`);
console.log(`- the pages they lead to: ${listed(tally(moved))}`);
// A few failed requests are the network; more means the redirects are gone.
if (broken.length > 5) problems.push(`${broken.length} old addresses no longer redirect, e.g. ${broken[0]}`);
const owner = await fetch(OWNER_FILE, { redirect: "manual" }).catch(() => null);
if (owner?.status !== 200) {
  problems.push(`${OWNER_FILE} is gone. Google needs it to accept the site move (infra/nginx/rsn-moved-domain.conf)`);
}

if (logFile) {
  const line = { at: new Date().toISOString(), sample: tally(seen), moved: tally(moved) };
  appendFileSync(logFile, `${JSON.stringify(line)}\n`);
}

if (problems.length) {
  console.log(`\n## Needs attention\n${problems.map((p) => `- ${p}`).join("\n")}`);
  process.exit(1);
}
