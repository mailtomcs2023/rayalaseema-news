// Whole-word matching for Telugu names.
//
// Telugu writes case endings straight onto a name (కడపలో "in Kadapa"), so \b is
// no help, and a plain substring test matches inside other words: the place కోట
// in కోట్ల "crore", the crop వరి in వివరించారు "explained", the actor నాని in
// విమానానికి "to the plane". A name counts only when it starts a word and ends it,
// give or take a known ending.

export const TELUGU = "\\u0C00-\\u0C7F";
export const JOINER = "[\\u200C\\u200D]?";

/** Endings that attach to any name: in, of, to, from, with, on, as… */
export const CASE_ENDINGS = [
  "లోని", "లోనూ", "లోను", "లోనే", "లోకి", "లో", "కు", "కి", "కే", "కూ",
  "ని", "ను", "నే", "తో", "పై", "గా",
].join("|");

/** Not inside a word, and not after an initial: the కోట in వి.కోట (V. Kota) is a
 *  different place. */
export const WORD_START = `(?<![${TELUGU}])(?<!(?<![${TELUGU}])[${TELUGU}]{1,3}\\.\\s?)`;
export const WORD_END = `(?![${TELUGU}])`;

/** Text of a story body. Inline tags vanish without a space, because a link or
 *  bold tag can sit inside a word: <a>కడప</a>లో is one word. */
export const stripHtml = (s: string) =>
  s.replace(/<\/?(?:a|b|strong|i|em|u|span|mark)\b[^>]*>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Regex source for `name` as a whole word, in either script. For Telugu that
 * includes the plural (ఆరోపణలు, ఆరోపణలపై) and a trailing "-garu". The lookbehind runs
 * at every position, so test `text.includes(name)` first when scanning many names.
 */
export function wholeWord(name: string): string {
  if (/^[\x00-\x7f]+$/.test(name)) return `\\b${escapeRe(name)}\\b`;
  return `${WORD_START}${escapeRe(name)}${JOINER}(?:లు|ల)?(?:${CASE_ENDINGS}|తోపాటు|చే|గారు|గారి)?${WORD_END}`;
}
