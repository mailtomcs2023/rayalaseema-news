// Automatic IndexTier classification (2026-08-21).
//
// Which articles compete for Google's index. Readers see every tier; BRIEF
// is noindex,follow and excluded from sitemaps. Rationale (GSC audit
// 2026-08-20): a 3-month-old domain submitting thousands of uniform commodity
// rewrites and diary items profiles as scaled content abuse. The index bid is
// limited to articles where the site can actually win: local demand stories.
//
// 2026-12-16: local-first. ~6,700 stories were on offer while Google opened
// only a few new pages a day, and about 40% of them were not district news. A
// commodity section now competes only when the story is tagged to a place we
// cover; a demand keyword alone no longer rescues a national or film story
// that every larger outlet also ran.
//
// Rule order: out-of-region commodity > demand keyword > diary keyword >
// default. An awareness-rally item filed under Crime still doesn't compete, and
// a road accident during a minister's visit still does.

export type DerivedIndexTier = "STANDARD" | "BRIEF";

// ---------------------------------------------------------------------------
// Tag slug quality gate. Moved here from apps/web/src/lib/tag-indexing.ts
// (2026-08-25) so the admin internal-linker can use the same junk test when
// choosing tag anchor-link targets. See that file's comments for history.

const DOUBLED_VOWEL_ALLOWLIST = new Set([
  "bollywood", "tollywood", "hollywood", "kollywood",
  "food", "school", "schools", "google", "free", "book", "books",
  "career", "careers", "football", "weekend", "coffee", "committee",
  "engineering", "employee", "employees", "street", "green", "screen",
]);

const ACRONYM_ALLOWLIST = new Set([
  "ycp", "tdp", "cbi", "bjp", "dmk", "trs", "brs", "cpm", "cpi",
  "ttd", "ntr", "ysr", "kcr", "ktr", "mla", "mlc", "gst", "drdo", "bsnl",
]);

/** Auto-transliterated Telugu tag slugs are unreadable junk - see the
 *  2026-08-20 GSC audit. Kept in sync with isTagIndexable via re-export. */
export function isJunkTagSlug(slug: string): boolean {
  if (/[ఀ-౿]/.test(slug)) return true;
  if (/-\d+$/.test(slug)) return true;
  const tokens = slug.split("-");
  for (const t of tokens) {
    if (DOUBLED_VOWEL_ALLOWLIST.has(t)) continue;
    if (/(aa|ii|uu|ee|oo)/.test(t)) return true;
    if (!/[aeiou]/.test(t) && t.length >= 3 && !ACRONYM_ALLOWLIST.has(t)) return true;
    const vowels = (t.match(/[aeiouy]/g) ?? []).length;
    if (t.length >= 6 && vowels <= 1) return true;
  }
  return false;
}

// Category slugs whose content is commodity coverage: the same story exists
// on dozens of higher-authority sites, so a standalone URL here never wins.
// Exception: a story tagged to a Rayalaseema location (see TierFacts.isLocal).
const BRIEF_CATEGORY_SLUGS = new Set([
  "national", "international", "entertainment", "tollywood", "bollywood",
  "hollywood", "south-cinema", "tv", "ott", "sports", "cricket", "ipl",
  "telangana", "tamil-nadu", "karnataka", "technology", "social-media",
  // Added 2026-12-16: markets, film reviews, motoring, health tips, recipes and
  // other lifestyle copy. Every larger paper runs the same items.
  "business", "economy", "market", "automobile", "movie-reviews", "health",
  "recipes", "nri", "features", "good-news", "fact-check", "sunday-magazine",
  // Crime from elsewhere is wire copy; crime here is tagged to a place.
  "crime",
  // One dated horoscope per day. /horoscope is the page that should rank.
  "rasi-phalalu",
]);

// Telugu title markers of real search demand - crime, accidents, water,
// jobs, courts, scams. These always earn an index bid.
const DEMAND_PATTERNS: RegExp[] = [
  /అరెస్ట|కేసు|నింది|కోర్టు|తీర్పు|రిమాండ్|జైలు/,
  /మృతి|మృతదేహ|హత్య|ఆత్మహత్య|బలవన్మరణ/,
  /ప్రమాద|గాయ|దాడి|కాల్పులు|అగ్నిప్రమాద|మంటలు/,
  /వరద|భారీ వర్ష|నీటి విడుదల|కాలువ|జలాశయ|రిజర్వాయర్|డ్యామ్|ప్రాజెక్ట/,
  /ఉద్యోగ|నోటిఫికేషన్|డీఎస్సీ|DSC|నియామక|ఖాళీ/i,
  /స్కామ్|కుంభకోణ|అవినీతి|అక్రమ|మోసం|రాకెట్|స్వాధీన/,
  /రిజర్వేషన్|జీవో|GO \d/i,
  /ఎన్నిక|పోలింగ్|ఫలితా/,
];

// Telugu title markers of diary/ceremony copy - programs, rallies,
// inspections, felicitations. Zero query demand; publish for readers,
// keep out of the index bid.
const DIARY_PATTERNS: RegExp[] = [
  /ర్యాలీ|అవగాహన|సదస్సు|శిబిర|కార్యక్రమ|వేడుక|సంబరా/,
  /సందర్శ|తనిఖీ|సమీక్ష|పర్యటన/,
  /వినతిపత్ర|మెమోరాండ|డిమాండ్ చేశారు|కోరారు|విజ్ఞప్తి/,
  /జయంతి|వర్ధంతి|నివాళి|సంతాప/,
  /సన్మాన|అభినందన|ఘనంగా|ప్రారంభోత్సవ|శంకుస్థాపన|ఆవిష్కరణ/,
  /పంపిణీ|శిక్షణ|పోటీలు|విజేత|ప్రతిభ/,
  /ఆధ్వర్యంలో|హాజరు|పాల్గొ/,
];

/** What the rule needs to know beyond the headline. All optional so callers
 *  that classify wire copy before it is tagged can pass just title + section. */
export interface TierFacts {
  /** Filed under a constituency we cover, or names one of our places near the
   *  top. A passing mention at the end of a national story does not count. */
  isLocal?: boolean;
}

/**
 * Derive the index tier for an article.
 * Never returns FLAGSHIP - that is an editor-only promotion.
 */
export function deriveIndexTier(
  title: string,
  categorySlug?: string | null,
  facts: TierFacts = {},
): DerivedIndexTier {
  if (categorySlug && BRIEF_CATEGORY_SLUGS.has(categorySlug) && !facts.isLocal) return "BRIEF";
  if (DEMAND_PATTERNS.some((re) => re.test(title))) return "STANDARD";
  if (DIARY_PATTERNS.some((re) => re.test(title))) return "BRIEF";
  return "STANDARD";
}

/** What the editor can send. AUTO (the default) follows the rule above. */
export const INDEX_TIER_CHOICES = ["AUTO", "FLAGSHIP", "STANDARD", "BRIEF"] as const;
export type IndexTierChoice = (typeof INDEX_TIER_CHOICES)[number];

/**
 * Turn an editor's choice into the two stored columns. An explicit choice is
 * remembered as manual so the scheduled sweep never overrides it.
 *
 * The editor used to send STANDARD on every save whether or not anyone had
 * touched the field, which silently switched the rule off from 2026-09-01 to
 * 2026-12-16 (0 of 3,253 stories classified). AUTO exists so "nobody chose"
 * and "someone chose STANDARD" are different things.
 */
export function resolveIndexTier(
  choice: IndexTierChoice | undefined,
  story: { title: string; categorySlug?: string | null } & TierFacts,
): { indexTier: Exclude<IndexTierChoice, "AUTO">; indexTierManual: boolean } {
  if (choice && choice !== "AUTO") return { indexTier: choice, indexTierManual: true };
  return { indexTier: deriveIndexTier(story.title, story.categorySlug, story), indexTierManual: false };
}
