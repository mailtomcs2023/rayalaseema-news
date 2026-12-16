// Spec #4 G1 (#231) - Location NER detector.
//
// Dictionary-based exact-token matcher across the District / Constituency /
// Mandal gazetteer. Designed to be cheap (a single pass per article body)
// and deterministic; no ML model + no external API. Accuracy bar per spec:
// 95% on a 100-article test set, which is feasible with a clean gazetteer
// because location names are proper nouns + distinctive in Telugu/English.
//
// Confidence rules:
//   HIGH    - match falls inside the headline OR the first 100 chars of body
//   MEDIUM  - match falls in chars 100..600 (the "lede" band)
//   LOW     - match falls anywhere later in the body
//
// Disambiguation:
//   - Same name appears at multiple location levels (e.g. "Nandyal" is a
//     District AND a Constituency). Pick the MORE-SPECIFIC level (Mandal >
//     Constituency > District) when both are mentioned in the same article.
//   - Same name across multiple sibling entities (e.g. two "Kondapuram"
//     mandals in different districts). Pick the one whose parent district
//     or constituency is ALSO mentioned in the article; fall back to first
//     match by character offset.
//
// Telugu matching (2026-12-16): whole words only. Telugu attaches case endings
// to the name (కడపలో "in Kadapa"), so this used to be a plain substring test -
// and the mandal కోట (Kota) matched inside కోట్ల "crore", కోటక్ and శ్రీహరికోట. It
// tagged 461 stories, film and cricket included, and gave 115 of them a Gudur
// address. A match must now start a word and end it, give or take a known case
// ending. "కడప జిల్లా" (Kadapa district) counts for the district, not the town.
//
// The detector does NOT mutate Prisma directly - the caller (admin publish
// hook in G2 #232) takes the NerResult + writes ContentLocation rows. This
// keeps the package portable and testable in isolation.

import type { LocationEntry, LocationMention, NerResult, Confidence, LocationKind } from "./types";
import { CASE_ENDINGS, JOINER, TELUGU, WORD_END, WORD_START, escapeRe, stripHtml } from "./telugu";

interface DetectArgs {
  /** Article headline. Title-matches always get HIGH confidence. */
  title: string;
  /** Article body - plain text OR HTML. We strip HTML tags before scanning. */
  body: string;
  /** Gazetteer fed from the District/Constituency/Mandal Prisma tables. */
  gazetteer: LocationEntry[];
}

const KIND_RANK: Record<LocationKind, number> = {
  MANDAL: 3,
  CONSTITUENCY: 2,
  DISTRICT: 1,
};

function bandConfidence(offset: number, titleLen: number): Confidence {
  // The combined "title + body" string is what we scan. Offsets within the
  // title portion (i.e. < titleLen) are HIGH; the first 100 body chars are
  // HIGH; chars 100..600 are MEDIUM; everything later is LOW.
  if (offset < titleLen + 100) return "HIGH";
  if (offset < titleLen + 600) return "MEDIUM";
  return "LOW";
}

function bestConfidence(a: Confidence, b: Confidence): Confidence {
  if (a === "HIGH" || b === "HIGH") return "HIGH";
  if (a === "MEDIUM" || b === "MEDIUM") return "MEDIUM";
  return "LOW";
}

const DISTRICT_WORD = "జిల్లా";

/** "…వాసి" is a resident of the place. */
const PLACE_ENDINGS = `${CASE_ENDINGS}|వాసి|వాసులు|వాసుల`;

/** Names in common use that no spelling rule would produce. */
const OTHER_NAMES: Record<string, string[]> = {
  "కోడూరు": ["రైల్వేకోడూరు"],
  "వై.యస్.ఆర్": ["కడప", "వైఎస్సార్", "వైఎస్ఆర్", "వైయస్సార్"],
  "శ్రీ సత్యసాయి": ["శ్రీసత్యసాయి", "సత్యసాయి"],
};

/** A mandal name this short is often an ordinary word or a surname too, so it
 *  counts only when the story also names its area (see hasArea). */
const SHORT_NAME = 6;

/** The listed name plus the other ways it is commonly spelled. */
function spellings(name: string): string[] {
  const out = new Set([name, ...(OTHER_NAMES[name] ?? [])]);
  for (const n of [...out]) {
    if (n.endsWith("లు")) out.add(`${n.slice(0, -2)}ల్`); // బద్వేలు / బద్వేల్
    if (n.endsWith("ల్")) out.add(`${n}లు`); // గుంతకల్ / గుంతకల్లు
    if (n.endsWith("రు")) out.add(`${n.slice(0, -1)}్`); // చిత్తూరు / చిత్తూర్
    if (n.endsWith("పల్లె")) out.add(`${n.slice(0, -1)}ి`); // మదనపల్లె / మదనపల్లి
    if (n.endsWith("పల్లి")) out.add(`${n.slice(0, -1)}ె`);
  }
  for (const n of [...out]) {
    out.add(n.replace(/ళ్ళ/g, "ళ్ల")); // సూళ్ళూరుపేట / సూళ్లూరుపేట
    out.add(n.replace(/ళ్ల/g, "ళ్ళ"));
  }
  return [...out];
}

interface Matcher {
  /** Plain strings, one of which must be present for `re` to have a chance. */
  needles: string[];
  re: RegExp;
}

/** Building the patterns costs more than running them, and the same gazetteer
 *  is used for every story. */
const matcherCache = new Map<string, Matcher>();

/**
 * Matcher for one place's Telugu name. `districtOnly` is for districts named
 * after a person (అన్నమయ్య, శ్రీ సత్యసాయి): the bare name is the person, so
 * "జిల్లా" must follow.
 */
function teluguMatcher(loc: LocationEntry, districtOnly: boolean): Matcher {
  const key = `${loc.kind}:${districtOnly}:${loc.name}`;
  const cached = matcherCache.get(key);
  if (cached) return cached;
  const names = spellings(loc.name);
  const forms = names.map((name) => {
    const n = escapeRe(name);
    if (districtOnly) return `${n}${JOINER}\\s*${DISTRICT_WORD}[${TELUGU}]*`;
    const notDistrict = loc.kind === "DISTRICT" ? "" : `(?!${JOINER}\\s*${DISTRICT_WORD})`;
    const plain = `${n}${notDistrict}${JOINER}(?:${PLACE_ENDINGS})?`;
    // అనంతపురం becomes అనంతపురానికి "to" and అనంతపురాన్ని (object).
    return name.endsWith("ం") ? `${plain}|${escapeRe(name.slice(0, -1))}ా(?:నికి|న్ని)` : plain;
  });
  const matcher = {
    needles: names.map((name) => (name.endsWith("ం") ? name.slice(0, -1) : name)),
    re: new RegExp(`${WORD_START}(?:${forms.join("|")})${WORD_END}`, "g"),
  };
  matcherCache.set(key, matcher);
  return matcher;
}

function englishMatcher(nameEn: string): Matcher {
  const key = `en:${nameEn}`;
  const cached = matcherCache.get(key);
  if (cached) return cached;
  const matcher = { needles: [nameEn.toLowerCase()], re: new RegExp(`\\b${escapeRe(nameEn)}\\b`, "gi") };
  matcherCache.set(key, matcher);
  return matcher;
}

/**
 * Find every mention of one place inside `haystack`. Returns first-offset +
 * occurrence-count, or null when there is none.
 */
function findMatches(
  haystack: string,
  lowered: string,
  loc: LocationEntry,
  districtOnly: boolean,
): { firstOffset: number; occurrences: number; matched: string } | null {
  let firstOffset = Infinity;
  let occurrences = 0;
  let matched = "";
  const matchers: [string, Matcher][] = [];
  if (loc.nameEn && loc.nameEn.length >= 3) matchers.push([loc.nameEn, englishMatcher(loc.nameEn)]);
  if (loc.name && loc.name.length >= 3) matchers.push([loc.name, teluguMatcher(loc, districtOnly)]);
  for (const [name, { needles, re }] of matchers) {
    if (!needles.some((n) => lowered.includes(n))) continue;
    const matches = [...haystack.matchAll(re)];
    if (matches.length === 0) continue;
    occurrences += matches.length;
    if (matches[0].index! < firstOffset) {
      firstOffset = matches[0].index!;
      matched = name;
    }
  }
  if (occurrences === 0) return null;
  return { firstOffset, occurrences, matched };
}

/** The slug a gazetteer entry goes by in parentDistrictSlug. */
const slugOf = (loc: LocationEntry) => loc.nameEn.toLowerCase().replace(/[^a-z0-9]+/g, "-");

/** Does the story name the mandal's district, a constituency in that district,
 *  or call it a mandal outright ("కోట మండలంలో")? */
function hasArea(loc: LocationEntry, haystack: string, matched: LocationEntry[]): boolean {
  if (matched.some((m) =>
    (m.kind === "DISTRICT" && slugOf(m) === loc.parentDistrictSlug) ||
    (m.kind === "CONSTITUENCY" && m.parentDistrictSlug === loc.parentDistrictSlug))) return true;
  return new RegExp(`${WORD_START}${escapeRe(loc.name)}${JOINER}\\s*మండల`).test(haystack);
}

/**
 * Pick the strongest mention to use as the article's primary location.
 * Rules: highest confidence first, then most-specific kind, then earliest
 * offset. Mandal > Constituency > District on ties.
 */
function pickPrimary(mentions: LocationMention[]): LocationMention | null {
  if (mentions.length === 0) return null;
  const ranked = [...mentions].sort((a, b) => {
    const confDiff = confidenceRank(b.confidence) - confidenceRank(a.confidence);
    if (confDiff !== 0) return confDiff;
    const kindDiff = KIND_RANK[b.kind] - KIND_RANK[a.kind];
    if (kindDiff !== 0) return kindDiff;
    return a.firstOffset - b.firstOffset;
  });
  return ranked[0];
}

function confidenceRank(c: Confidence): number {
  return c === "HIGH" ? 3 : c === "MEDIUM" ? 2 : 1;
}

/**
 * Disambiguate sibling collisions: when multiple gazetteer entries share a
 * name (e.g. two mandals named "Kondapuram"), keep the one whose parent
 * (district or constituency) is also mentioned elsewhere in the same text.
 * Falls back to keeping all matches when no parent context exists.
 */
function disambiguate(mentions: LocationMention[], gazetteer: LocationEntry[]): LocationMention[] {
  const byKey = new Map<string, LocationMention[]>();
  for (const m of mentions) {
    const loc = gazetteer.find((g) => g.id === m.locationId);
    if (!loc) continue;
    const key = `${loc.kind}:${loc.nameEn.toLowerCase()}`;
    const arr = byKey.get(key) ?? [];
    arr.push(m);
    byKey.set(key, arr);
  }
  const mentionedDistrictSlugs = new Set(
    mentions
      .map((m) => gazetteer.find((g) => g.id === m.locationId))
      .filter((g): g is LocationEntry => !!g && g.kind === "DISTRICT")
      .map(slugOf),
  );
  const result: LocationMention[] = [];
  for (const group of byKey.values()) {
    if (group.length === 1) {
      result.push(group[0]);
      continue;
    }
    // Multiple sibling matches - prefer one whose parent district is in the text.
    const preferred = group.find((m) => {
      const loc = gazetteer.find((g) => g.id === m.locationId);
      return loc?.parentDistrictSlug && mentionedDistrictSlugs.has(loc.parentDistrictSlug);
    });
    if (preferred) {
      result.push(preferred);
    } else {
      // Keep the first-occurrence one and drop the others - conservative.
      const earliest = [...group].sort((a, b) => a.firstOffset - b.firstOffset)[0];
      result.push(earliest);
    }
  }
  return result;
}

/**
 * Detect location mentions in an article. Pure function; the caller wires
 * the result into ContentLocation rows.
 */
export function detectLocations(args: DetectArgs): NerResult {
  const title = (args.title || "").trim();
  const body = stripHtml(args.body || "");
  // Combined haystack - title is at offset 0, body starts at title.length+1.
  const haystack = `${title} \n ${body}`;
  const lowered = haystack.toLowerCase();
  const titleLen = title.length + 3; // include the "\n " spacer

  // A district that shares its name with a town (కర్నూలు) matches on the name
  // alone; the rest are named after people.
  const towns = new Set(args.gazetteer.filter((g) => g.kind !== "DISTRICT").map((g) => g.name));
  const hits = args.gazetteer.flatMap((loc) => {
    const hit = findMatches(haystack, lowered, loc, loc.kind === "DISTRICT" && !towns.has(loc.name));
    return hit ? [{ loc, hit }] : [];
  });
  const matched = hits.map((h) => h.loc);

  const all: LocationMention[] = [];
  for (const { loc, hit } of hits) {
    if (loc.kind === "MANDAL" && loc.name.length <= SHORT_NAME && !hasArea(loc, haystack, matched)) continue;
    all.push({
      locationId: loc.id,
      kind: loc.kind,
      confidence: bandConfidence(hit.firstOffset, titleLen),
      matchedTerm: hit.matched,
      firstOffset: hit.firstOffset,
      occurrences: hit.occurrences,
    });
  }

  const disambiguated = disambiguate(all, args.gazetteer);
  // Merge same-location duplicates that the disambiguator allowed (different
  // kinds, e.g. Nandyal-District + Nandyal-Constituency): keep both but make
  // sure confidence reflects the highest band any kind saw.
  const merged = new Map<string, LocationMention>();
  for (const m of disambiguated) {
    const key = `${m.kind}:${m.locationId}`;
    const prev = merged.get(key);
    if (!prev) {
      merged.set(key, m);
    } else {
      merged.set(key, {
        ...prev,
        confidence: bestConfidence(prev.confidence, m.confidence),
        occurrences: prev.occurrences + m.occurrences,
        firstOffset: Math.min(prev.firstOffset, m.firstOffset),
      });
    }
  }
  const mentions = [...merged.values()];
  return {
    mentions,
    primary: pickPrimary(mentions),
  };
}
