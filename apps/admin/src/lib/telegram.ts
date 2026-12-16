// Posts a newly published local story to our public Telegram channel, once.
//
// Does nothing until "Telegram Bot Token" and "Telegram Channel ID" are filled
// in on the admin Settings page. The token is part of the request address, so
// it must never reach a log line or the social_posts table.

import type { prisma } from "@rayalaseema/db";
import { articlePath } from "./article-path";

type Db = Pick<typeof prisma, "siteConfig" | "content" | "socialPost">;

const SUMMARY_CHARS = 600;

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Accepts what people paste: a t.me link, a bare name, "@name" or a numeric id. */
export function channelId(value = ""): string {
  const name = value.trim().replace(/^(https?:\/\/)?t\.me\//, "");
  return /^[a-z]/i.test(name) ? `@${name}` : name;
}

export function telegramMessage({ title, summary, url }: { title: string; summary?: string | null; url: string }): string {
  let text = (summary ?? "").trim();
  if (text.length > SUMMARY_CHARS) text = `${text.slice(0, SUMMARY_CHARS).replace(/\s+\S*$/, "")}…`;
  return [`<b>${escapeHtml(title.trim())}</b>`, escapeHtml(text), `పూర్తి వార్త: ${url}`].filter(Boolean).join("\n\n");
}

export async function postStoryToTelegram(
  db: Db,
  contentId: string,
  // An importer adding old stories must not flood the channel, hence the age limit.
  { siteUrl, maxAgeHours = 48, now = new Date(), fetchImpl = fetch }:
    { siteUrl: string; maxAgeHours?: number; now?: Date; fetchImpl?: typeof fetch },
): Promise<"posted" | "skipped" | "failed"> {
  const settings = await db.siteConfig.findMany({ where: { key: { in: ["telegram_bot_token", "telegram_channel_id"] } } });
  const setting = (key: string) => settings.find((s) => s.key === key)?.value.trim();
  const token = setting("telegram_bot_token");
  const chatId = channelId(setting("telegram_channel_id"));
  if (!token || !chatId) return "skipped";

  const story = await db.content.findUnique({
    where: { id: contentId },
    select: {
      type: true, status: true, slug: true, title: true, summary: true, indexTier: true, publishedAt: true,
      constituency: { select: { slug: true, district: { select: { slug: true } } } },
    },
  });
  // Local stories only, and only ones that search engines may list.
  if (story?.status !== "PUBLISHED" || story.type !== "ARTICLE" || story.indexTier === "BRIEF") return "skipped";
  if (!story.slug || !story.constituency || !story.publishedAt) return "skipped";
  if (now.getTime() - story.publishedAt.getTime() > maxAgeHours * 3_600_000) return "skipped";

  // One row per story is allowed, so whoever writes it first does the posting.
  const key = { contentId, platform: "TELEGRAM" as const };
  const { count: claimed } = await db.socialPost.createMany({ data: [key], skipDuplicates: true });
  if (!claimed) {
    const { count: retrying } = await db.socialPost.updateMany({ where: { ...key, status: "FAILED" }, data: { status: "QUEUED", error: null } });
    if (!retrying) return "skipped";
  }

  const url = `${siteUrl}${articlePath({ slug: story.slug, constituency: story.constituency })}`;
  const reply = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text: telegramMessage({ title: story.title, summary: story.summary, url }),
      parse_mode: "HTML",
      link_preview_options: { url, prefer_large_media: true },
    }),
    signal: AbortSignal.timeout(20_000),
  })
    .then((r) => r.json() as Promise<{ ok: boolean; description?: string; result?: { message_id: number; chat: { username?: string } } }>)
    .catch(() => ({ ok: false, description: "No answer from Telegram", result: undefined }));

  const { message_id, chat } = reply.result ?? {};
  await db.socialPost.update({
    where: { contentId_platform: key },
    data: reply.ok
      ? { status: "POSTED", postedAt: now, postUrl: chat?.username ? `https://t.me/${chat.username}/${message_id}` : null }
      : { status: "FAILED", error: reply.description ?? "Telegram refused the message" },
  });
  return reply.ok ? "posted" : "failed";
}
