// First run for a newly connected Telegram channel: checks the bot may post,
// puts our address in an empty channel description and posts the newest local
// stories. Later stories post themselves when they are published.
//
//   cd apps/admin
//   bun --env-file=.env scripts/telegram-start.ts                  report only
//   bun --env-file=.env scripts/telegram-start.ts --limit=20 --apply

import { setTimeout as sleep } from "node:timers/promises";
import { prisma } from "@rayalaseema/db";
import { channelId, postStoryToTelegram } from "../src/lib/telegram";

const apply = process.argv.includes("--apply");
const limit = Number(process.argv.find((a) => a.startsWith("--limit="))?.slice(8) ?? 20);

const settings = Object.fromEntries(
  (await prisma.siteConfig.findMany({
    where: { key: { in: ["telegram_bot_token", "telegram_channel_id", "site_url", "site_description"] } },
  })).map((s) => [s.key, s.value.trim()]),
);
const { telegram_bot_token: token, site_url: siteUrl, site_description: about } = settings;
const chatId = channelId(settings.telegram_channel_id);
if (!token || !chatId) throw new Error("Fill in Telegram Bot Token and Telegram Channel ID on the admin Settings page first.");
if (!siteUrl) throw new Error("site_url is missing from the settings.");

/** Errors name the method only: the request address contains the token. */
async function telegram<T>(method: string, body: object = {}): Promise<T> {
  const reply = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).then((r) => r.json()).catch(() => ({ ok: false, description: "no answer" }));
  if (!reply.ok) throw new Error(`Telegram ${method}: ${reply.description}`);
  return reply.result;
}

const bot = await telegram<{ id: number; username: string }>("getMe");
const channel = await telegram<{ title: string; username?: string; description?: string }>("getChat", { chat_id: chatId });
const rights = await telegram<{ status: string; can_post_messages?: boolean; can_change_info?: boolean }>("getChatMember", { chat_id: chatId, user_id: bot.id });
console.log(`Channel "${channel.title}" ${channel.username ? `https://t.me/${channel.username}` : "(private: search engines cannot see it)"}`);
console.log(`Bot @${bot.username}: ${rights.status}, may post: ${!!rights.can_post_messages}, may edit the description: ${!!rights.can_change_info}`);
if (!rights.can_post_messages) throw new Error("Make the bot an administrator of the channel with the right to post.");

const stories = await prisma.content.findMany({
  where: {
    type: "ARTICLE", status: "PUBLISHED", indexTier: { not: "BRIEF" }, constituencyId: { not: null },
    socialPosts: { none: { platform: "TELEGRAM", status: "POSTED" } },
  },
  select: { id: true, title: true },
  orderBy: { publishedAt: "desc" },
  take: limit,
});
console.log(`${stories.length} stories to post${apply ? "" : " (report only, add --apply)"}`);

if (apply && !channel.description && rights.can_change_info) {
  const description = [about?.slice(0, 250 - siteUrl.length), siteUrl].filter(Boolean).join("\n\n");
  await telegram("setChatDescription", { chat_id: chatId, description });
  console.log("Channel description set.");
}
// Oldest first, so the newest story ends up at the bottom of the channel.
for (const story of stories.reverse()) {
  const result = apply ? await postStoryToTelegram(prisma, story.id, { siteUrl, maxAgeHours: Infinity }) : "would post";
  console.log(`${result}: ${story.title}`);
  if (apply) await sleep(3500); // Telegram allows about 20 messages a minute per channel
}
await prisma.$disconnect();
