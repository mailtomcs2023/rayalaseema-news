#!/usr/bin/env bun
/**
 * Submit every child of sitemap-index.xml to GSC directly, as well as the index.
 *
 * Why: with only the index submitted (2026-08-21 cleanup) Google reported
 * submitted=103 for the whole index - just the news child - and never tracked
 * the monthly shards. 59/63 sampled URLs were "URL is unknown to Google" on
 * 2026-12-15. Direct submission forces each shard to be fetched and counted.
 * Do NOT run gsc-resubmit-sitemaps.ts afterwards: it deletes these again.
 *
 * Run: bun scripts/google/gsc-submit-shards.ts
 */
import { api } from "./auth";

const SITE = "https://rayalaseemanews.com";
const PROP = "sc-domain:rayalaseemanews.com";
const SCOPES = ["https://www.googleapis.com/auth/webmasters"];
const enc = encodeURIComponent(PROP);
const base = `https://searchconsole.googleapis.com/webmasters/v3/sites/${enc}/sitemaps`;

const xml = await (await fetch(`${SITE}/sitemap-index.xml`)).text();
const children = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
for (const path of [`${SITE}/sitemap-index.xml`, ...children]) {
  try {
    await api(`${base}/${encodeURIComponent(path)}`, SCOPES, { method: "PUT" });
    console.log("submitted:", path);
  } catch (e: any) {
    console.log("FAILED:", path, String(e.message).slice(0, 160));
  }
}

const after = await api(base, SCOPES);
console.log("\nnow in GSC:");
for (const s of after.sitemap ?? []) {
  const c = (s.contents ?? []).map((x: any) => `${x.type}=${x.submitted}`).join(" ");
  console.log(` ${s.path} pending=${s.isPending} downloaded=${s.lastDownloaded ?? "not yet"} ${c}`);
}
