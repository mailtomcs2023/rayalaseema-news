// Spec #4 G1 (#231) - detectLocations unit tests.

import { describe, test, expect } from "bun:test";
import { detectLocations, type LocationEntry } from "../src";

const GAZ: LocationEntry[] = [
  { id: "d-kurnool", kind: "DISTRICT", name: "కర్నూలు", nameEn: "Kurnool" },
  { id: "d-nandyal", kind: "DISTRICT", name: "నంద్యాల", nameEn: "Nandyal" },
  { id: "d-tirupati", kind: "DISTRICT", name: "తిరుపతి", nameEn: "Tirupati" },
  { id: "c-nandyal", kind: "CONSTITUENCY", name: "నంద్యాల", nameEn: "Nandyal", parentDistrictSlug: "nandyal" },
  { id: "c-chandragiri", kind: "CONSTITUENCY", name: "చంద్రగిరి", nameEn: "Chandragiri", parentDistrictSlug: "tirupati" },
  { id: "m-chandragiri", kind: "MANDAL", name: "చంద్రగిరి", nameEn: "Chandragiri", parentConstituencySlug: "chandragiri-166", parentDistrictSlug: "tirupati" },
];

describe("detectLocations", () => {
  test("title match → HIGH confidence", () => {
    const r = detectLocations({
      title: "Kurnool collector announces road project",
      body: "<p>Officials inspected the site today.</p>",
      gazetteer: GAZ,
    });
    expect(r.primary?.locationId).toBe("d-kurnool");
    expect(r.primary?.confidence).toBe("HIGH");
  });

  test("lede match → MEDIUM, body-only → LOW", () => {
    const padding = "x".repeat(200);
    const r = detectLocations({
      title: "Road project",
      body: `<p>Officials met yesterday in their office. ${padding} The Tirupati team also weighed in.</p>`,
      gazetteer: GAZ,
    });
    const tirupati = r.mentions.find((m) => m.locationId === "d-tirupati");
    expect(tirupati).toBeTruthy();
    expect(tirupati!.confidence === "MEDIUM" || tirupati!.confidence === "LOW").toBeTrue();
  });

  test("most-specific kind wins on tie (Mandal > Constituency)", () => {
    const r = detectLocations({
      title: "Chandragiri news roundup",
      body: "<p>Chandragiri news.</p>",
      gazetteer: GAZ,
    });
    // Both c-chandragiri and m-chandragiri match the same offset. Mandal wins.
    expect(r.primary?.kind).toBe("MANDAL");
    expect(r.primary?.locationId).toBe("m-chandragiri");
  });

  test("Telugu script matching", () => {
    const r = detectLocations({
      title: "నంద్యాల జిల్లాలో కొత్త ప్రాజెక్ట్",
      body: "<p>నంద్యాల జిల్లా అధికారులు రోడ్డు పనులు మొదలుపెట్టారు.</p>",
      gazetteer: GAZ,
    });
    // Nandyal appears both as District + Constituency in gazetteer. Primary
    // is the disambiguator's pick - Constituency wins over District by kind
    // rank when both match at HIGH offset.
    expect(r.primary?.locationId === "c-nandyal" || r.primary?.locationId === "d-nandyal").toBeTrue();
  });

  test("no match → primary is null", () => {
    const r = detectLocations({
      title: "Mumbai news",
      body: "<p>Delhi too.</p>",
      gazetteer: GAZ,
    });
    expect(r.primary).toBeNull();
    expect(r.mentions).toHaveLength(0);
  });
});

// 2026-12-16: the mandal కోట (Kota) matched inside కోట్ల "crore", so 461 stories -
// film, cricket, national - were tagged to it and 115 got a Gudur address.
describe("Telugu names match whole words only", () => {
  const PLACES: LocationEntry[] = [
    { id: "d-tirupati", kind: "DISTRICT", name: "తిరుపతి", nameEn: "Tirupati" },
    { id: "d-annamayya", kind: "DISTRICT", name: "అన్నమయ్య", nameEn: "Annamayya" },
    { id: "c-tirupati", kind: "CONSTITUENCY", name: "తిరుపతి", nameEn: "Tirupati", parentDistrictSlug: "tirupati" },
    { id: "c-gudur", kind: "CONSTITUENCY", name: "గూడూరు", nameEn: "Gudur", parentDistrictSlug: "tirupati" },
    { id: "c-badvel", kind: "CONSTITUENCY", name: "బద్వేలు", nameEn: "Badvel", parentDistrictSlug: "ysr-kadapa" },
    { id: "c-kadapa", kind: "CONSTITUENCY", name: "కడప", nameEn: "Kadapa", parentDistrictSlug: "ysr-kadapa" },
    { id: "c-guntakal", kind: "CONSTITUENCY", name: "గుంతకల్", nameEn: "Guntakal", parentDistrictSlug: "ananthapuramu" },
    { id: "c-madanapalle", kind: "CONSTITUENCY", name: "మదనపల్లె", nameEn: "Madanapalle", parentDistrictSlug: "annamayya" },
    { id: "c-sullurpeta", kind: "CONSTITUENCY", name: "సూళ్ళూరుపేట", nameEn: "Sullurpeta", parentDistrictSlug: "tirupati" },
    { id: "c-kodur", kind: "CONSTITUENCY", name: "కోడూరు", nameEn: "Kodur", parentDistrictSlug: "annamayya" },
    { id: "m-anantapur", kind: "MANDAL", name: "అనంతపురం", nameEn: "Anantapur", parentConstituencySlug: "anantapur-urban", parentDistrictSlug: "ananthapuramu" },
    { id: "m-kota", kind: "MANDAL", name: "కోట", nameEn: "Kota", parentConstituencySlug: "gudur", parentDistrictSlug: "tirupati" },
    { id: "m-porumamilla", kind: "MANDAL", name: "పోరుమామిళ్ల", nameEn: "Porumamilla", parentConstituencySlug: "badvel", parentDistrictSlug: "ysr-kadapa" },
  ];
  const found = (title: string, body = "") =>
    detectLocations({ title, body, gazetteer: PLACES }).mentions.map((m) => m.locationId).sort();

  test("a name inside another word is not a mention", () => {
    expect(found("రూ.680 కోట్ల వ్యాపార సామ్రాజ్యం")).toEqual([]); // crores
    expect(found("కోటక్ మహీంద్రా బ్యాంకు సేవలు నిలిచిపోయాయి")).toEqual([]); // Kotak bank
    expect(found("రూ. కోటి ప్రమాద బీమా, ఒలింపిక్స్ కోటా")).toEqual([]); // one crore, quota
    expect(found("శ్రీహరికోట నుంచి రాకెట్, కంచుకోటలో ఎగిరిన జెండా")).toEqual([]); // Sriharikota, bastion
  });

  test("case endings still count", () => {
    expect(found("కడపలోని ఆసుపత్రి")).toEqual(["c-kadapa"]);
    expect(found("తిరుపతికి ప్రత్యేక రైళ్లు")).toEqual(["c-tirupati", "d-tirupati"]);
    expect(found("అనంతపురానికి కొత్త బస్సులు")).toEqual(["m-anantapur"]);
    expect(found("బద్వేల్‌లో చోరీ")).toEqual(["c-badvel"]); // zero-width joiner before the ending
  });

  test("spellings our reporters use", () => {
    expect(found("బద్వేల్ యువకుడి సత్తా")).toEqual(["c-badvel"]);
    expect(found("గుంతకల్లులో రైలు ప్రమాదం")).toEqual(["c-guntakal"]);
    expect(found("మదనపల్లిలో ధర్నా")).toEqual(["c-madanapalle"]);
    expect(found("సూళ్లూరుపేటలో వర్షం")).toEqual(["c-sullurpeta"]);
    expect(found("రైల్వేకోడూరులో అగ్నిప్రమాదం")).toEqual(["c-kodur"]);
  });

  test("a short mandal name needs its area named too", () => {
    expect(found("కోటలో భారీ చోరీ")).toEqual([]); // also means "in the fort"
    expect(found("గూడూరు నియోజకవర్గం కోటలో భారీ చోరీ")).toEqual(["c-gudur", "m-kota"]);
    expect(found("కోట మండలంలో భారీ చోరీ")).toEqual(["m-kota"]);
    expect(found("పోరుమామిళ్లలో వీధిలైట్ల సమస్య")).toEqual(["m-porumamilla"]); // long and unmistakable
  });

  test("initials belong to a different place", () => {
    expect(found("వి.కోట మండలంలో ప్రమాదం")).toEqual([]);
    expect(found("ఆయన తెలిపారు.కడపలో సభ జరిగింది")).toEqual(["c-kadapa"]); // just a missing space
  });

  test("a district named after a person needs the word district", () => {
    expect(found("తాళ్లపాక అన్నమయ్య సంకీర్తనలు")).toEqual([]);
    expect(found("అన్నమయ్య జిల్లాలో వర్షాలు")).toEqual(["d-annamayya"]);
  });

  test("\"Tirupati district\" is the district, not the town", () => {
    expect(found("తిరుపతి జిల్లాలో భారీ వర్షాలు")).toEqual(["d-tirupati"]);
    expect(found("తిరుపతిలో జిల్లా కలెక్టర్ సమావేశం")).toEqual(["c-tirupati", "d-tirupati"]);
  });

  test("the story that went to Gudur goes to Badvel", () => {
    const r = detectLocations({
      title: "బద్వేల్ యువకుడి సత్తా: ఐఐటీ మద్రాస్‌లో చదువుతూ రూ.2.25 కోట్ల భారీ ప్యాకేజీ",
      body: "",
      gazetteer: PLACES,
    });
    expect(r.primary?.locationId).toBe("c-badvel");
  });
});

test("an inline tag does not split a word", () => {
  const gaz: LocationEntry[] = [
    { id: "gudur", kind: "CONSTITUENCY", name: "గూడూరు", nameEn: "Gudur", parentDistrictSlug: "tirupati" },
    { id: "kadapa", kind: "CONSTITUENCY", name: "కడప", nameEn: "Kadapa", parentDistrictSlug: "ysr-kadapa" },
  ];
  const ids = (body: string) => detectLocations({ title: "వార్త", body, gazetteer: gaz }).mentions.map((m) => m.locationId);
  expect(ids('<p>అడ్డ<a href="/x">గూడూరు</a> పోలీసులు</p>')).toEqual([]); // Addagudur, in Telangana
  expect(ids("<p><b>కడప</b>లో వర్షం</p>")).toEqual(["kadapa"]);
});
