// /sitemap-stories.xml - the stories Google is offered right now: the last two
// weeks plus the ones an editor picked. Rule: packages/db/src/google-offer.ts

import { offeredToGoogle } from "@rayalaseema/db";
import { storySitemap } from "@/lib/story-sitemap";

export const revalidate = 300;

export async function GET() {
  const { xml, count } = await storySitemap(offeredToGoogle());
  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml",
      "Cache-Control": "public, max-age=300, s-maxage=300",
      "X-Sitemap-Urls": String(count),
    },
  });
}
