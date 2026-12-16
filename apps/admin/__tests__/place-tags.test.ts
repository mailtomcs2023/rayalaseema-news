// Where a story is filed, and the links put into its body.
//   bun test apps/admin/__tests__/place-tags.test.ts
import { describe, expect, test } from "bun:test";
import type { LocationEntry } from "@rayalaseema/nlp";
import { planPlaceTags } from "../src/lib/location-ner-hook";
import { insertFirstLink } from "../src/lib/internal-linker";

const GAZ: LocationEntry[] = [
  { id: "d-ysr", kind: "DISTRICT", name: "వై.యస్.ఆర్", nameEn: "YSR Kadapa", constituencyId: "c-kadapa" },
  { id: "d-annamayya", kind: "DISTRICT", name: "అన్నమయ్య", nameEn: "Annamayya" },
  { id: "c-kadapa", kind: "CONSTITUENCY", name: "కడప", nameEn: "Kadapa", parentDistrictSlug: "ysr-kadapa", constituencyId: "c-kadapa" },
  { id: "c-proddatur", kind: "CONSTITUENCY", name: "ప్రొద్దుటూరు", nameEn: "Proddatur", parentDistrictSlug: "ysr-kadapa", constituencyId: "c-proddatur" },
  { id: "c-nandyal", kind: "CONSTITUENCY", name: "నంద్యాల", nameEn: "Nandyal", parentDistrictSlug: "nandyal", constituencyId: "c-nandyal" },
  { id: "c-gudur", kind: "CONSTITUENCY", name: "గూడూరు", nameEn: "Gudur", parentDistrictSlug: "tirupati", constituencyId: "c-gudur" },
  { id: "m-kota", kind: "MANDAL", name: "కోట", nameEn: "Kota", parentConstituencySlug: "gudur", parentDistrictSlug: "tirupati", constituencyId: "c-gudur" },
];
const filed = (title: string, constituencyId: string | null = null, previousPlaceId?: string) =>
  planPlaceTags({ title, body: "", constituencyId, previousPlaceId }, GAZ).constituencyId;

describe("planPlaceTags", () => {
  test("a story with no place gets the town it names", () => {
    expect(filed("ప్రొద్దుటూరులో దొంగ అరెస్టు")).toBe("c-proddatur");
  });

  test("an editor's choice stands when the text names somewhere else", () => {
    // నంద్యాల is this Proddatur MLA's family name.
    expect(filed("వేడుకల్లో పాల్గొన్న ఎమ్మెల్యే నంద్యాల వరదరాజులరెడ్డి", "c-proddatur")).toBe("c-proddatur");
    expect(filed("జిల్లాలో భారీ వర్షాలు", "c-kadapa")).toBe("c-kadapa");
  });

  test("a place this code got wrong before is corrected", () => {
    const crore = "రూ.5 కోట్ల మోసం"; // కోట inside కోట్ల, "crore"
    expect(filed(crore, "c-gudur", "m-kota")).toBeNull();
    expect(filed(`కడపలో ${crore}`, "c-gudur", "m-kota")).toBe("c-kadapa");
  });

  test("a district story goes under the town the district is named after", () => {
    expect(filed("కడప జిల్లాలో కరువు మండలాలు")).toBe("c-kadapa");
    expect(filed("అన్నమయ్య జిల్లాలో కరువు మండలాలు")).toBeNull();
  });
});

describe("insertFirstLink", () => {
  const nani = { name: "నాని", nameEn: "", href: "/telugu-news/tollywood/nani" };

  test("links a whole word and leaves it readable", () => {
    expect(insertFirstLink("<p>హీరో నాని కొత్త సినిమా</p>", nani).body)
      .toBe('<p>హీరో <a href="/telugu-news/tollywood/nani">నాని</a> కొత్త సినిమా</p>');
    expect(insertFirstLink("<p>నిన్న కడపలో వర్షం</p>", { name: "కడప", nameEn: "Kadapa", href: "/ysr-kadapa/kadapa" }).body)
      .toBe('<p>నిన్న <a href="/ysr-kadapa/kadapa">కడపలో</a> వర్షం</p>');
  });

  test("never cuts a word in two", () => {
    expect(insertFirstLink("<p>విమానానికి బెదిరింపు</p>", nani).changed).toBe(false);
  });
});
