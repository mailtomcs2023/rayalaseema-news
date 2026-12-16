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
 *
 * Exits 1, which makes GitHub send mail, when a file cannot be submitted or
 * Google has stopped reading it.
 *
 *   bun scripts/google/gsc-daily.ts [--log=FILE] [--resubmit]
 *
 * --resubmit submits every file again, not only the missing ones. Never delete
 * the files from Search Console to "clean up" the list: that caused the gap.
 */
import { appendFileSync } from "node:fs";
import { api } from "./auth";

const SITE = "https://rayalaseemanews.com";
const PROP = "sc-domain:rayalaseemanews.com";
const SCOPES = ["https://www.googleapis.com/auth/webmasters"];
const SAMPLE = 8; // pages per file; the API allows 2,000 a day
const STALE_DAYS = 10;

const logFile = process.argv.find((a) => a.startsWith("--log="))?.slice(6);
const resubmit = process.argv.includes("--resubmit");
const problems: string[] = [];

const gsc = (path: string, init?: RequestInit) => api(`https://searchconsole.googleapis.com/${path}`, SCOPES, init);
const daysSince = (iso?: string) => (iso ? (Date.now() - Date.parse(iso)) / 86_400_000 : Infinity);
const short = (url: string) => url.replace(SITE, "");

async function locs(url: string): Promise<string[]> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return [...(await res.text()).matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
}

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
const totals: Record<string, number> = {};
for (const file of children.filter((c) => !/news-sitemap|video-sitemap/.test(c))) {
  const urls = await locs(file);
  const step = Math.max(1, Math.floor(urls.length / SAMPLE));
  const answers = await Promise.all(
    urls.filter((_, i) => i % step === 0).slice(0, SAMPLE).map((url) =>
      gsc("v1/urlInspection/index:inspect", {
        method: "POST",
        body: JSON.stringify({ inspectionUrl: url, siteUrl: PROP }),
      })
        .then((r): string => r.inspectionResult?.indexStatusResult?.coverageState ?? "no answer")
        .catch(() => "no answer"),
    ),
  );
  const states: Record<string, number> = {};
  for (const state of answers) {
    states[state] = (states[state] ?? 0) + 1;
    totals[state] = (totals[state] ?? 0) + 1;
  }
  console.log(`- ${short(file)} (${urls.length} pages): ${Object.entries(states).map(([s, n]) => `${n} ${s}`).join("; ")}`);
}
console.log(`\nAll sampled pages: ${JSON.stringify(totals)}`);
if (logFile) appendFileSync(logFile, JSON.stringify({ at: new Date().toISOString(), ...totals }) + "\n");

if (problems.length) {
  console.log(`\n## Needs attention\n${problems.map((p) => `- ${p}`).join("\n")}`);
  process.exit(1);
}
