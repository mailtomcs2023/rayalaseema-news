// Spec topic-tagging - Entity NER detector.
//
// Dictionary-based matcher against a gazetteer of tagged entities (people,
// orgs, etc). Same structure/conventions as location-ner.ts: strip HTML,
// scan title+body, band confidence by offset, whole-word match in both scripts
// (see ./telugu). Portable / Prisma-free - caller passes gazetteer data in and
// writes results out.

import type { Confidence } from "./types";
import { stripHtml, wholeWord } from "./telugu";

export interface EntityEntry {
  tagId: string;
  name: string; // canonical Telugu
  nameEn?: string | null;
  aliases: { alias: string; script: string }[];
}

export interface EntityMention {
  tagId: string;
  confidence: Confidence;
  matchedTerm: string;
  occurrences: number;
}

interface DetectArgs {
  title: string;
  body: string;
  gazetteer: EntityEntry[];
}

function bandConfidence(offset: number, titleLen: number): Confidence {
  if (offset < titleLen + 100) return "HIGH";
  if (offset < titleLen + 600) return "MEDIUM";
  return "LOW";
}

function bestConfidence(a: Confidence, b: Confidence): Confidence {
  if (a === "HIGH" || b === "HIGH") return "HIGH";
  if (a === "MEDIUM" || b === "MEDIUM") return "MEDIUM";
  return "LOW";
}

/** Find all whole-word matches for one entity's name forms inside `haystack`. */
function findMatches(haystack: string, lowered: string, entry: EntityEntry): { firstOffset: number; occurrences: number; matched: string } | null {
  const variants = [entry.name, entry.nameEn, ...entry.aliases.map((a) => a.alias)].filter(Boolean) as string[];
  let firstOffset = Infinity;
  let occurrences = 0;
  let matched = "";
  for (const v of variants) {
    if (v.length < 3 || !lowered.includes(v.toLowerCase())) continue;
    const matches = [...haystack.matchAll(new RegExp(wholeWord(v), "gi"))];
    if (matches.length > 0) {
      occurrences += matches.length;
      const firstHere = matches[0].index ?? Infinity;
      if (firstHere < firstOffset || (firstHere === firstOffset && v.length > matched.length)) {
        firstOffset = firstHere;
        if (v.length >= matched.length) matched = v;
      }
    }
  }
  if (occurrences === 0) return null;
  return { firstOffset, occurrences, matched };
}

/**
 * Detect entity mentions in an article. Pure function; caller writes results
 * as ContentTag rows.
 */
export function detectEntities(args: DetectArgs): EntityMention[] {
  const title = (args.title || "").trim();
  const body = stripHtml(args.body || "");
  const haystack = `${title} \n ${body}`;
  const lowered = haystack.toLowerCase();
  const titleLen = title.length + 3;

  // Merge by tagId: multiple gazetteer entries (or repeated aliases) can
  // share one tagId. Keep the best confidence, the longest matched term,
  // summed occurrences, and the earliest offset for final sort order.
  const merged = new Map<string, { mention: EntityMention; offset: number }>();
  for (const entry of args.gazetteer) {
    const hit = findMatches(haystack, lowered, entry);
    if (!hit) continue;
    const confidence = bandConfidence(hit.firstOffset, titleLen);
    const prev = merged.get(entry.tagId);
    if (!prev) {
      merged.set(entry.tagId, {
        mention: { tagId: entry.tagId, confidence, matchedTerm: hit.matched, occurrences: hit.occurrences },
        offset: hit.firstOffset,
      });
    } else {
      merged.set(entry.tagId, {
        mention: {
          tagId: entry.tagId,
          confidence: bestConfidence(prev.mention.confidence, confidence),
          matchedTerm: hit.matched.length > prev.mention.matchedTerm.length ? hit.matched : prev.mention.matchedTerm,
          occurrences: prev.mention.occurrences + hit.occurrences,
        },
        offset: Math.min(prev.offset, hit.firstOffset),
      });
    }
  }

  return [...merged.values()]
    .sort((a, b) => a.offset - b.offset)
    .map((x) => x.mention);
}

/** Auto-apply rule: HIGH/MEDIUM confidence AND matched term length >= 4. */
export function isAutoApply(m: EntityMention, matchedLen: number): boolean {
  return matchedLen >= 4 && m.confidence !== "LOW";
}
