// Answers page requests for the old domain. nginx sends them here with the
// requested address in X-Old-Uri (infra/nginx/rsn-moved-domain.conf); if this
// route is down nginx falls back to swapping the domain only.
import { NextResponse, type NextRequest } from "next/server";
import { finalAddress, pagePath } from "@/lib/old-address";
import { selfOrigin } from "@/lib/self-origin";

export const dynamic = "force-dynamic";

const SITE_URL = process.env.SITE_URL || "https://rayalaseemanews.com";

async function askSite(path: string) {
  const res = await fetch(selfOrigin() + path, {
    method: "HEAD",
    redirect: "manual",
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  });
  return { status: res.status, location: res.headers.get("location") };
}

export async function GET(req: NextRequest) {
  const asked = pagePath(req.headers.get("x-old-uri"));
  if (!asked) return new NextResponse(null, { status: 404 });

  // The site writes its redirects with any of these in front of the path.
  const origins = [new URL(SITE_URL).origin, selfOrigin(), req.nextUrl.origin];
  const live = await finalAddress(asked, askSite, origins).catch(() => null);

  // No live page: keep the address, so the visitor gets our own "not found" page.
  return NextResponse.redirect(new URL(live ?? asked, SITE_URL), 301);
}
