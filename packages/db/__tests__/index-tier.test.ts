// Index tiering - which stories we offer to Google.
//   bun test packages/db/__tests__/index-tier.test.ts
//
// Titles below are real headlines from production, because the rules match on
// Telugu word stems and a made-up title would prove nothing.
import { describe, test, expect } from "bun:test";
import { deriveIndexTier, resolveIndexTier } from "../src/index-tier";
import { planTierChanges, type TierRow } from "../src/index-tier-sweep";

describe("deriveIndexTier", () => {
  test("a local crime story is offered to Google", () => {
    expect(
      deriveIndexTier("కడప జిల్లాలో ఎర్రచందనం స్మగ్లర్లపై పోలీసుల దాడి.. 17 మంది అరెస్టు", "district-news", { isLocal: true }),
    ).toBe("STANDARD");
  });

  test("an out-of-region story in a commodity section is readers-only, even with a demand keyword", () => {
    // "కోర్టు" is a demand keyword. It used to rescue this story, but it ran on
    // every national outlet, so a copy here cannot win a search.
    expect(deriveIndexTier("పెండింగ్ ఈ-చలాన్లపై సుప్రీంకోర్టు కఠిన ఆదేశాలు", "national", { isLocal: false })).toBe("BRIEF");
  });

  test("a commodity-section story tagged to our region still competes", () => {
    expect(deriveIndexTier("కడప యువకుడికి జాతీయ జట్టులో చోటు", "sports", { isLocal: true })).toBe("STANDARD");
  });

  test("crime outside the region is readers-only; the same section competes when local", () => {
    const title = "లాడ్జి గదిలో వ్యక్తి హత్య";
    expect(deriveIndexTier(title, "crime", { isLocal: false })).toBe("BRIEF");
    expect(deriveIndexTier(title, "crime", { isLocal: true })).toBe("STANDARD");
  });

  test("business, film reviews and lifestyle copy is readers-only unless it is about our region", () => {
    expect(deriveIndexTier("స్వల్ప లాభాల్లో దేశీయ స్టాక్ మార్కెట్లు", "market")).toBe("BRIEF");
    expect(deriveIndexTier("రివ్యూ : అనుమాన పక్షి", "movie-reviews")).toBe("BRIEF");
    expect(deriveIndexTier("గ్రీన్ టీ vs బ్లాక్ టీ: రక్తంలో షుగర్ కంట్రోల్‌కి ఏది ఎక్కువ ఉపయోగం?", "health")).toBe("BRIEF");
    expect(deriveIndexTier("కొప్పర్తి పారిశ్రామిక వాడలో కొత్త పరిశ్రమ", "business", { isLocal: true })).toBe("STANDARD");
  });

  test("state politics is our beat and competes without a constituency tag", () => {
    expect(deriveIndexTier("ఏపీ స్థానిక సంస్థల ఎన్నికలు సెప్టెంబర్‌లోనేనా?", "politics", { isLocal: false })).toBe("STANDARD");
  });

  test("ceremony and diary items stay readers-only", () => {
    expect(deriveIndexTier("లబ్ధిదారులకు సీఎంఆర్‌ఎఫ్‌ చెక్కుల పంపిణీ", "district-news", { isLocal: true })).toBe("BRIEF");
  });

  test("a demand keyword beats a diary keyword for a local story", () => {
    // Contains both పర్యటన (diary) and ప్రమాద (demand).
    expect(deriveIndexTier("మంత్రి పర్యటనలో రోడ్డు ప్రమాదం", "district-news", { isLocal: true })).toBe("STANDARD");
  });

  test("callers that pass only a title and section keep working", () => {
    expect(deriveIndexTier("బాలీవుడ్ నటి కొత్త సినిమా", "bollywood")).toBe("BRIEF");
    expect(deriveIndexTier("ప్రొద్దుటూరులో దొంగ అరెస్టు", "district-news")).toBe("STANDARD");
    expect(deriveIndexTier("ప్రొద్దుటూరులో దొంగ అరెస్టు")).toBe("STANDARD");
  });
});

describe("resolveIndexTier", () => {
  const diary = { title: "ఘనంగా జయంతి వేడుకలు", categorySlug: "district-news", isLocal: true };

  test("AUTO follows the rule and is not marked as an editor's choice", () => {
    expect(resolveIndexTier("AUTO", diary)).toEqual({ indexTier: "BRIEF", indexTierManual: false });
  });

  test("no choice at all behaves like AUTO", () => {
    expect(resolveIndexTier(undefined, diary)).toEqual({ indexTier: "BRIEF", indexTierManual: false });
  });

  test("an editor's explicit choice wins and is remembered as manual", () => {
    expect(resolveIndexTier("STANDARD", diary)).toEqual({ indexTier: "STANDARD", indexTierManual: true });
    expect(resolveIndexTier("FLAGSHIP", diary)).toEqual({ indexTier: "FLAGSHIP", indexTierManual: true });
  });
});

describe("planTierChanges", () => {
  const row = (over: Partial<TierRow>): TierRow => ({
    id: "x",
    title: "ప్రొద్దుటూరులో దొంగ అరెస్టు",
    indexTier: "STANDARD",
    categorySlug: "district-news",
    isLocal: true,
    ...over,
  });

  test("reports only the rows whose tier is wrong, in both directions", () => {
    const plan = planTierChanges([
      row({ id: "already-right" }),
      row({ id: "demote", categorySlug: "national", isLocal: false }),
      row({ id: "promote", indexTier: "BRIEF" }),
    ]);
    expect(plan).toEqual({ toBrief: ["demote"], toStandard: ["promote"] });
  });

  test("nothing to do on an empty list", () => {
    expect(planTierChanges([])).toEqual({ toBrief: [], toStandard: [] });
  });
});
