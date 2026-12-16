// Month arithmetic for the archive pages and the per-month sitemap files.

/** Publish months are bucketed in IST - this is an Indian newsroom, and a
 *  22:00 IST publish is "today" to the desk but "yesterday" in UTC. */
const BUCKET_TZ = "Asia/Kolkata";

/** Matches the `YYYY-MM` portion of /sitemap-YYYY-MM.xml. */
export const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The in-progress month, `YYYY-MM` in IST. */
export function currentMonth(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: BUCKET_TZ,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(now);
  const year = parts.find((p) => p.type === "year")!.value;
  const mon = parts.find((p) => p.type === "month")!.value;
  return `${year}-${mon}`;
}

/**
 * Half-open UTC instant range `[start, end)` covering the given IST month.
 *
 * IST is a fixed +05:30 offset with no daylight saving, so the boundary is a
 * constant shift and can be built directly rather than round-tripped through a
 * timezone library.
 */
export function monthRangeUtc(month: string): { start: Date; end: Date } {
  const [year, mon] = month.split("-").map(Number);
  const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
  const start = new Date(Date.UTC(year, mon - 1, 1) - IST_OFFSET_MS);
  const end = new Date(Date.UTC(mon === 12 ? year + 1 : year, mon === 12 ? 0 : mon, 1) - IST_OFFSET_MS);
  return { start, end };
}

/** Escapes text for inclusion in an XML text node. */
export function escXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}
