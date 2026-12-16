// Adds a link to our own site to a YouTube description that has none.
// Used by scripts/yt-site-links.ts for videos uploaded outside the studio,
// which never went through buildDescription().
import { detectPlace } from "@rayalaseema/youtube";

export type DistrictRow = { slug: string; name: string; nameEn: string | null };

// The YouTube gazetteer and the districts table spell two names differently.
const SAME_DISTRICT: Record<string, string> = { Kadapa: "YSR Kadapa", Anantapur: "Ananthapuramu" };

/** The most useful page we have for this video: its own page, its district, or the front page. */
export function siteLineFor(v: { title: string; pageSlug?: string | null }, districts: DistrictRow[], site: string): string {
  if (v.pageSlug) return `పూర్తి వార్త: ${site}/videos/${v.pageSlug}`;
  const place = detectPlace(v.title);
  const en = place && (SAME_DISTRICT[place.district] ?? place.district);
  const d = en ? districts.find((x) => x.nameEn === en) : undefined;
  if (place && d) return `${place.districtTe} జిల్లా వార్తలు: ${site}/${d.slug}`;
  return `పూర్తి వార్తల కోసం: ${site}`;
}

/**
 * Puts the line after the first two lines, where viewers see it without
 * opening the description. Returns null when there is nothing to do: the
 * description already links to the site, or the result would be too long.
 */
export function withSiteLine(description: string, line: string, site: string): string | null {
  if (description.includes(new URL(site).host)) return null;
  const lines = description.split("\n");
  const next = description.trim() ? [...lines.slice(0, 2), line, ...lines.slice(2)].join("\n") : line;
  return new TextEncoder().encode(next).length <= 5000 ? next : null;
}
