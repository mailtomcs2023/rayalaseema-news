import { NextResponse } from "next/server";
import { getSiteConfig } from "@/lib/db-queries";

// GET /api/config - site settings for the browser, without the private ones
export async function GET() {
  return NextResponse.json(await getSiteConfig());
}
