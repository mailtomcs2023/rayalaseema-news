import { describe, expect, it } from "bun:test";
import { finalAddress, pagePath, type Step } from "../src/lib/old-address";

const SITE = ["https://rayalaseemanews.com", "http://localhost:3000"];

/** A pretend site: path -> where it redirects, or a status code. */
function site(map: Record<string, string | number>): Step & { asked: string[] } {
  const asked: string[] = [];
  const step = async (path: string) => {
    asked.push(path);
    const hit = map[path] ?? 404;
    return typeof hit === "number" ? { status: hit, location: null } : { status: 308, location: hit };
  };
  return Object.assign(step, { asked });
}

describe("finalAddress", () => {
  it("walks every redirect and returns only the last address", async () => {
    const step = site({
      "/article/dam-bus": "http://localhost:3000/telugu-news/dam-bus",
      "/telugu-news/dam-bus": "/telugu-news/nandyal/srisailam/dam-bus",
      "/telugu-news/nandyal/srisailam/dam-bus": 200,
    });
    expect(await finalAddress("/article/dam-bus", step, SITE)).toBe("/telugu-news/nandyal/srisailam/dam-bus");
  });

  it("returns an address that has not changed as it is, query included", async () => {
    expect(await finalAddress("/cinema?t=bollywood", site({ "/cinema?t=bollywood": 200 }), SITE)).toBe("/cinema?t=bollywood");
  });

  it("accepts redirects written with the public address", async () => {
    const step = site({ "/district/kurnool": "https://rayalaseemanews.com/kurnool", "/kurnool": 200 });
    expect(await finalAddress("/district/kurnool", step, SITE)).toBe("/kurnool");
  });

  it("gives up on a page that is gone, a loop, an error and a redirect off the site", async () => {
    expect(await finalAddress("/news/deleted-ab12cd34", site({}), SITE)).toBeNull();
    expect(await finalAddress("/a", site({ "/a": "/b", "/b": "/a" }), SITE)).toBeNull();
    expect(await finalAddress("/a", site({ "/a": 500 }), SITE)).toBeNull();
    expect(await finalAddress("/a", site({ "/a": "https://example.com/a" }), SITE)).toBeNull();
  });

  it("stops after a handful of steps", async () => {
    const step: Step = async (p) => ({ status: 308, location: `${p}x` });
    expect(await finalAddress("/a", step, SITE)).toBeNull();
  });

  it("keeps Telugu addresses encoded", async () => {
    const step = site({ "/tag/x": "/tag/కడప", "/tag/%E0%B0%95%E0%B0%A1%E0%B0%AA": 200 });
    expect(await finalAddress("/tag/x", step, SITE)).toBe("/tag/%E0%B0%95%E0%B0%A1%E0%B0%AA");
  });
});

describe("pagePath", () => {
  it("passes page addresses through", () => {
    expect(pagePath("/")).toBe("/");
    expect(pagePath("/news/some-story-ab12cd34")).toBe("/news/some-story-ab12cd34");
    expect(pagePath("/cinema?t=bollywood")).toBe("/cinema?t=bollywood");
    expect(pagePath("/apiary")).toBe("/apiary");
  });

  it("refuses anything that is not a page on this site", () => {
    for (const bad of [null, "", "news/x", "//evil.com/x", "/\\evil.com", "/api/redirects", "/api", "/_next/static/a", "/logo.png", "/rss/all.xml"]) {
      expect(pagePath(bad)).toBeNull();
    }
  });
});
