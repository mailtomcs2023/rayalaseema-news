import { describe, expect, it } from "bun:test";
import { channelId, postStoryToTelegram, telegramMessage } from "../src/lib/telegram";
import { articlePath } from "../src/lib/article-path";

const URL = "https://rayalaseemanews.com/telugu-news/ysr-kadapa/proddatur/some-story";
const PRODDATUR = { slug: "proddatur", district: { slug: "ysr-kadapa" } };
const NOW = new Date("2026-12-16T12:00:00Z");
const READY = { telegram_bot_token: "T0KEN", telegram_channel_id: "@chan" };

type Row = Record<string, unknown>;

/** Only what the poster touches, with the table's one-row-per-story rule. */
function fakeDb(over: Row = {}, settings: Record<string, string> = READY) {
  const db = {
    row: null as Row | null,
    siteConfig: { findMany: async () => Object.entries(settings).map(([key, value]) => ({ key, value })) },
    content: {
      findUnique: async () => ({
        type: "ARTICLE", status: "PUBLISHED", slug: "some-story", title: "A < B", summary: "x & y",
        indexTier: "STANDARD", publishedAt: new Date("2026-12-16T11:00:00Z"), constituency: PRODDATUR, ...over,
      }),
    },
    socialPost: {
      createMany: async ({ data }: { data: Row[] }) => {
        if (db.row) return { count: 0 };
        db.row = { status: "QUEUED", ...data[0] };
        return { count: 1 };
      },
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        if (db.row?.status !== where.status) return { count: 0 };
        Object.assign(db.row!, data);
        return { count: 1 };
      },
      update: async ({ data }: { data: Row }) => Object.assign(db.row!, data),
    },
  };
  return db;
}

function fakeTelegram(reply: unknown = { ok: true, result: { message_id: 7, chat: { username: "chan" } } }) {
  const sent: Row[] = [];
  const fetchImpl = (async (_url: string, init: { body: string }) => {
    sent.push(JSON.parse(init.body));
    return { json: async () => reply };
  }) as unknown as typeof fetch;
  return { sent, fetchImpl };
}

const post = (db: unknown, fetchImpl: typeof fetch) =>
  postStoryToTelegram(db as never, "id1", { siteUrl: "https://rayalaseemanews.com", now: NOW, fetchImpl });

describe("channelId", () => {
  it("accepts a link, a bare name, an @name and a numeric id", () => {
    for (const typed of ["https://t.me/chan", "t.me/chan", "chan", " @chan "]) expect(channelId(typed)).toBe("@chan");
    expect(channelId("-1001234567890")).toBe("-1001234567890");
    expect(channelId(undefined)).toBe("");
  });
});

describe("telegramMessage", () => {
  it("escapes the text and writes the address out in full", () => {
    expect(telegramMessage({ title: "A < B", summary: "x & y", url: URL })).toBe(`<b>A &lt; B</b>\n\nx &amp; y\n\nపూర్తి వార్త: ${URL}`);
  });
  it("leaves out an empty summary", () => {
    expect(telegramMessage({ title: "T", summary: " ", url: URL })).toBe(`<b>T</b>\n\nపూర్తి వార్త: ${URL}`);
  });
  it("shortens a long summary at a space and stays under Telegram's 4,096 characters", () => {
    expect(telegramMessage({ title: "T", summary: "వార్త ".repeat(500), url: URL })).toContain("వార్త…\n\n");
    expect(telegramMessage({ title: "T", summary: "&".repeat(9000), url: URL }).length).toBeLessThanOrEqual(4096);
  });
});

describe("postStoryToTelegram", () => {
  it("posts the story's own address once and remembers where", async () => {
    const db = fakeDb(), { fetchImpl, sent } = fakeTelegram();
    expect(await post(db, fetchImpl)).toBe("posted");
    expect(sent[0]).toMatchObject({ chat_id: "@chan", parse_mode: "HTML", link_preview_options: { url: URL } });
    expect(sent[0].text).toContain(URL);
    expect(db.row).toMatchObject({ contentId: "id1", platform: "TELEGRAM", status: "POSTED", postUrl: "https://t.me/chan/7" });
    expect(await post(db, fetchImpl)).toBe("skipped");
    expect(sent.length).toBe(1);
  });
  it("posts once when two publishes run at the same moment", async () => {
    const db = fakeDb(), { fetchImpl, sent } = fakeTelegram();
    expect((await Promise.all([post(db, fetchImpl), post(db, fetchImpl)])).sort()).toEqual(["posted", "skipped"]);
    expect(sent.length).toBe(1);
  });
  it("does nothing until the channel is set up", async () => {
    const { fetchImpl, sent } = fakeTelegram();
    const incomplete: Record<string, string>[] = [{}, { telegram_bot_token: "T0KEN" }, { telegram_bot_token: "T0KEN", telegram_channel_id: " " }];
    for (const settings of incomplete) expect(await post(fakeDb({}, settings), fetchImpl)).toBe("skipped");
    expect(sent.length).toBe(0);
  });
  it("skips drafts, videos, noindex stories, old stories and stories with no place", async () => {
    const { fetchImpl, sent } = fakeTelegram();
    for (const over of [{ status: "DRAFT" }, { type: "VIDEO" }, { indexTier: "BRIEF" }, { publishedAt: new Date("2026-12-10T00:00:00Z") }, { constituency: null }])
      expect(await post(fakeDb(over), fetchImpl)).toBe("skipped");
    expect(sent.length).toBe(0);
  });
  it("records a refusal and can be tried again", async () => {
    const db = fakeDb();
    expect(await post(db, fakeTelegram({ ok: false, description: "chat not found" }).fetchImpl)).toBe("failed");
    expect(db.row).toMatchObject({ status: "FAILED", error: "chat not found" });
    expect(await post(db, fakeTelegram().fetchImpl)).toBe("posted");
    expect(db.row).toMatchObject({ status: "POSTED", error: null });
  });
  it("never stores the bot token when the network fails", async () => {
    const db = fakeDb();
    const down = (async () => { throw new Error("https://api.telegram.org/botT0KEN/sendMessage failed"); }) as unknown as typeof fetch;
    expect(await post(db, down)).toBe("failed");
    expect(JSON.stringify(db.row)).not.toContain("T0KEN");
  });
});

describe("articlePath", () => {
  it("matches articleHref() on the public site", () => {
    expect(articlePath({ slug: "s", constituency: PRODDATUR })).toBe("/telugu-news/ysr-kadapa/proddatur/s");
    expect(articlePath({ slug: "s", constituency: { slug: "kurnool", district: { slug: "kurnool" } } })).toBe("/telugu-news/kurnool/s");
    expect(articlePath({ slug: "s", category: { slug: "sports" } })).toBe("/telugu-news/sports/s");
    expect(articlePath({ slug: "s" })).toBe("/telugu-news/s");
  });
});
