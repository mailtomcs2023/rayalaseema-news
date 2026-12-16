// Where a page of the old domain (rayalaseemaexpress.com) lives now.
//
// The site has moved its own addresses since then (/news/x-ab12cd34 became
// /telugu-news/..., /district/x became /x), so swapping only the domain sent
// Google through two or three redirects per page. It fetches each one
// separately, often hours apart. Walking them here lets the old address answer
// with a single redirect to the live page.

/** Asks this site for `path` without following redirects. */
export type Step = (path: string) => Promise<{ status: number; location: string | null }>;

const MAX_STEPS = 5;
const SELF = "http://self.invalid";

/** `raw` if it is the address of a page on this site, otherwise null. */
export function pagePath(raw: string | null): string | null {
  if (!raw || !/^\/(?![/\\])/.test(raw)) return null;
  const path = raw.split(/[?#]/)[0];
  if (/^\/(api|_next)(\/|$)/.test(path) || path.includes(".")) return null;
  return raw;
}

/**
 * Follows the site's own redirects from `start` and returns the address of the
 * live page, or null when there is none (deleted, erroring, looping, or sent to
 * another site). `siteOrigins` are the origins that count as this site.
 */
export async function finalAddress(start: string, step: Step, siteOrigins: string[]): Promise<string | null> {
  const seen = new Set<string>();
  let path = start;
  while (seen.size <= MAX_STEPS && !seen.has(path)) {
    seen.add(path);
    const { status, location } = await step(path);
    if (status === 200) return path;
    if (status < 300 || status > 399 || !location) return null;
    const next = new URL(location, SELF);
    if (next.origin !== SELF && !siteOrigins.includes(next.origin)) return null;
    path = next.pathname + next.search;
  }
  return null;
}
