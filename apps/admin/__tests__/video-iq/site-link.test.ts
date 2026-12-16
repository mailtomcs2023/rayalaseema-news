import { describe, expect, it } from "bun:test";
import { siteLineFor, withSiteLine, type DistrictRow } from "../../src/lib/video-iq/site-link";

const SITE = "https://rayalaseemanews.com";
const districts: DistrictRow[] = [
  { slug: "ysr-kadapa", name: "వై.యస్.ఆర్", nameEn: "YSR Kadapa" },
  { slug: "ananthapuramu", name: "అనంతపురం", nameEn: "Ananthapuramu" },
  { slug: "chittoor", name: "చిత్తూరు", nameEn: "Chittoor" },
];

describe("siteLineFor", () => {
  it("links the video's own page when we have one", () => {
    expect(siteLineFor({ title: "కడప", pageSlug: "some-video" }, districts, SITE)).toBe(`పూర్తి వార్త: ${SITE}/videos/some-video`);
  });
  it("links the district page when the title names a place", () => {
    expect(siteLineFor({ title: "ప్రొద్దుటూరులో వర్షం" }, districts, SITE)).toBe(`కడప జిల్లా వార్తలు: ${SITE}/ysr-kadapa`);
    expect(siteLineFor({ title: "చిత్తూరు జిల్లాలో సంచలనం" }, districts, SITE)).toBe(`చిత్తూరు జిల్లా వార్తలు: ${SITE}/chittoor`);
  });
  it("maps the spelling used by the gazetteer to the districts table", () => {
    expect(siteLineFor({ title: "అనంతపురం వార్తలు" }, districts, SITE)).toContain(`${SITE}/ananthapuramu`);
  });
  it("falls back to the front page", () => {
    expect(siteLineFor({ title: "పవన్ కళ్యాణ్ ప్రకటన" }, districts, SITE)).toBe(`పూర్తి వార్తల కోసం: ${SITE}`);
  });
});

describe("withSiteLine", () => {
  const line = `పూర్తి వార్తల కోసం: ${SITE}`;
  it("inserts after the first two lines and keeps the rest", () => {
    expect(withSiteLine("a\nb\nc\nd", line, SITE)).toBe(`a\nb\n${line}\nc\nd`);
  });
  it("handles short and empty descriptions", () => {
    expect(withSiteLine("a", line, SITE)).toBe(`a\n${line}`);
    expect(withSiteLine("", line, SITE)).toBe(line);
  });
  it("leaves a description that already links to the site", () => {
    expect(withSiteLine("see rayalaseemanews.com", line, SITE)).toBeNull();
  });
  it("refuses to go over YouTube's 5,000 byte limit", () => {
    expect(withSiteLine("క".repeat(1660), line, SITE)).toBeNull();
  });
});
