// Which stories Google is offered right now.
//   bun test packages/db/__tests__/google-offer.test.ts
import { describe, test, expect } from "bun:test";
import { GOOGLE_WINDOW_DAYS, isOfferedToGoogle, offeredToGoogle } from "../src/google-offer";

const NOW = new Date("2026-12-16T12:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);
const story = (over = {}) => ({ indexTier: "STANDARD", indexTierManual: false, publishedAt: daysAgo(1), ...over });

describe("isOfferedToGoogle", () => {
  test("a recent story is offered, an old one is not", () => {
    expect(isOfferedToGoogle(story(), NOW)).toBe(true);
    expect(isOfferedToGoogle(story({ publishedAt: daysAgo(GOOGLE_WINDOW_DAYS + 1) }), NOW)).toBe(false);
  });

  test("a story an editor picked stays offered however old it is", () => {
    const old = { publishedAt: daysAgo(400) };
    expect(isOfferedToGoogle(story({ ...old, indexTierManual: true }), NOW)).toBe(true);
    expect(isOfferedToGoogle(story({ ...old, indexTier: "FLAGSHIP" }), NOW)).toBe(true);
  });

  test("a readers-only story is never offered, picked or not", () => {
    expect(isOfferedToGoogle(story({ indexTier: "BRIEF" }), NOW)).toBe(false);
    expect(isOfferedToGoogle(story({ indexTier: "BRIEF", indexTierManual: true }), NOW)).toBe(false);
  });

  test("a story without a publish date is not offered", () => {
    expect(isOfferedToGoogle(story({ publishedAt: null }), NOW)).toBe(false);
  });
});

describe("offeredToGoogle", () => {
  test("the database filter uses the same cut-off and exceptions", () => {
    expect(offeredToGoogle(NOW)).toEqual({
      type: "ARTICLE", status: "PUBLISHED", deletedAt: null,
      indexTier: { not: "BRIEF" },
      OR: [{ indexTier: "FLAGSHIP" }, { indexTierManual: true }, { publishedAt: { gte: daysAgo(GOOGLE_WINDOW_DAYS) } }],
    });
  });
});
