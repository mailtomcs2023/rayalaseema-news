/** @type {import('next').NextConfig} */
// Spec #4 E4 (#223) - caching strategy:
//   - sitemap.xml / news-sitemap.xml / sitemap-index.xml / rss/* routes
//     use `export const revalidate = N` so the edge caches a single
//     copy per N seconds; the Prisma query no longer fires on every
//     crawler request.
//   - Full Cache Components opt-in (cacheLife profiles + cacheTag +
//     updateTag) deferred to a focused migration sprint - it changes
//     default rendering behaviour across the whole app and needs its
//     own QA pass. Tracked as a follow-up to E4.

// Security headers for the public web. Slightly looser than admin since
// reader-facing pages need third-party embeds (YouTube, social cards,
// AdSense once enabled). HSTS prod-only; clickjacking + sniffing locked
// down; Permissions-Policy denies invasive features by default.
const securityHeaders = [
  ...(process.env.NODE_ENV === "production"
    ? [
        {
          key: "Strict-Transport-Security",
          value: "max-age=31536000; includeSubDomains; preload",
        },
      ]
    : []),
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
  },
];

// Listing pages held back from Google (2026-12-16): ~600 topic pages, the month
// archive, "older stories" pages, mandal pages and one-line news flashes. They
// only repeat links found elsewhere, and Google opens a handful of pages here a
// day. Readers and other search engines are unaffected. Part of the same rule as
// packages/db/src/google-offer.ts; delete this list to reopen them.
const NOT_FOR_GOOGLE = [
  "/tag/:path*",
  "/archive/:path*",
  "/:hub/page/:n(\\d+)",
  "/:district/:constituency/page/:n(\\d+)",
  "/:district/:constituency/mandal/:slug",
  "/breaking-news/:id",
];

const nextConfig = {
  typescript: { ignoreBuildErrors: true },
  transpilePackages: ["@rayalaseema/ui", "@rayalaseema/db", "@rayalaseema/seo-schema"],
  // inlineCss is ON, and it only works because the CSS is route-split.
  //
  // History, because the two changes look contradictory: this was turned OFF
  // on 2026-08-06 when every component's CSS lived in one globals.css - back
  // then inlining meant ~239 KB of <style> in every document, serialised again
  // into the flight payload. Splitting the CSS per component (2026-08-08)
  // fixed the size but created a new problem: PSI measured SIX separate
  // render-blocking stylesheet requests, 740 ms of savings, and a 2,663 ms
  // longest chain. On a high-latency 4G connection the round trips cost far
  // more than the bytes - LCP was 4.7 s with ~3.3 s of it pure render delay.
  //
  // With the CSS split, each route now inlines only its own small slice, so
  // inlining costs a few KB of HTML (brotli'd) and removes every blocking
  // request. The two changes are complements, not opposites.
  experimental: { inlineCss: true },
  images: {
    // Modern formats - Next.js negotiates the best one the browser
    // supports. AVIF is ~30% smaller than WebP and ~50% smaller than JPEG
    // at the same visual quality; major editorial-traffic win.
    formats: ["image/avif", "image/webp"],
    // 1-year CDN cache on the optimized variants. Source URL is part of
    // the cache key so swapping a featured image bypasses immediately.
    minimumCacheTTL: 60 * 60 * 24 * 365,
    // Quality whitelist (Next 16). Any `quality=` value not in this list
    // is rejected with 400, which is why we keep 75 (Next's historical
    // default) alongside our news-photo target of 55-60. PSI flagged
    // 221 KiB savings by dropping quality from 75 → 60 on the featured
    // carousel + district thumbs; news photos look identical at 60.
    qualities: [50, 55, 60, 65, 70, 75, 80, 85],
    remotePatterns: [
      // CDNs we've shipped with.
      { protocol: "https", hostname: "res.cloudinary.com" },
      { protocol: "https", hostname: "images.unsplash.com" },
      { protocol: "http", hostname: "localhost" },
      // Azure Blob - primary upload destination. Allows any account name
      // under the `*.blob.core.windows.net` wildcard so deploys to a new
      // storage account don't need a config change.
      { protocol: "https", hostname: "**.blob.core.windows.net" },
      // Own media store (MinIO/Silo via Cloudflare) since the Nov-2026 move off Azure.
      { protocol: "https", hostname: "media.rayalaseemanews.com" },
      // Free-image-search picks (Pexels, Pixabay, iStock CDN). When the
      // editor inserts an image via the search modal it lands as one of
      // these direct URLs.
      { protocol: "https", hostname: "images.pexels.com" },
      { protocol: "https", hostname: "pixabay.com" },
      { protocol: "https", hostname: "cdn.pixabay.com" },
      { protocol: "https", hostname: "media.istockphoto.com" },
      // Sakshi / Eenadu / common wire-image hosts that the auto-fetch
      // pipeline ingests as og:image. Add more here if a publisher gets
      // through the scraper but their image host is blocked.
      { protocol: "https", hostname: "**.gumlet.io" },
      { protocol: "https", hostname: "**.akamaized.net" },
      { protocol: "https", hostname: "**.cloudfront.net" },
      { protocol: "https", hostname: "**.eenadu.net" },
      { protocol: "https", hostname: "**.sakshi.com" },
      // Google image-search thumbnail CDNs - editor pastes these via the
      // image-search modal. Without the whitelist next/image 400s the
      // request, leaving the article hero broken until we rehost it.
      { protocol: "https", hostname: "encrypted-tbn0.gstatic.com" },
      { protocol: "https", hostname: "encrypted-tbn1.gstatic.com" },
      { protocol: "https", hostname: "encrypted-tbn2.gstatic.com" },
      { protocol: "https", hostname: "encrypted-tbn3.gstatic.com" },
      { protocol: "https", hostname: "**.gstatic.com" },
      { protocol: "https", hostname: "**.googleusercontent.com" },
      // Common Telugu/Indian news image hosts the editor pastes via
      // image-search or external article ingest. ensureBlobHosted now
      // rehosts on save - this list keeps already-saved external URLs
      // from 400ing in next/image until backfill runs.
      { protocol: "https", hostname: "**.cricbuzz.com" },
      { protocol: "https", hostname: "**.hmtvlive.com" },
      { protocol: "https", hostname: "**.10tv.in" },
      { protocol: "https", hostname: "**.asianetnews.com" },
      { protocol: "https", hostname: "**.telugutimes.net" },
      { protocol: "https", hostname: "**.siasat.com" },
      { protocol: "https", hostname: "**.t2blive.com" },
      { protocol: "https", hostname: "**.langimg.com" },
      { protocol: "https", hostname: "**.probatsman.com" },
      { protocol: "https", hostname: "**.deccanchronicle.com" },
      { protocol: "https", hostname: "**.licdn.com" },
      { protocol: "https", hostname: "i.ytimg.com" },
    ],
  },
  async headers() {
    // The page-builder template editor lives on the admin subdomain and
    // iframes the live preview from THIS (web) origin: admin.rayalaseemanews.com
    // framing rayalaseemanews.com is cross-origin, so a blanket
    // X-Frame-Options: SAMEORIGIN blocks it (blank frame). For the preview
    // route only, drop X-Frame-Options and use CSP frame-ancestors (the modern,
    // multi-origin replacement) to allow the admin editor - prod + local dev.
    // Every other route keeps SAMEORIGIN unchanged.
    const previewHeaders = [
      ...securityHeaders.filter((h) => h.key !== "X-Frame-Options"),
      {
        key: "Content-Security-Policy",
        value:
          "frame-ancestors 'self' https://admin.rayalaseemanews.com http://localhost:3001",
      },
    ];
    return [
      { source: "/page-builder/preview/:path*", headers: previewHeaders },
      // Negative lookahead so this blanket rule does NOT also match the preview
      // route above (otherwise both header sets would apply and the SAMEORIGIN
      // here would re-block the iframe).
      { source: "/((?!page-builder/preview).*)", headers: securityHeaders },
      ...NOT_FOR_GOOGLE.map((source) => ({
        source,
        headers: [{ key: "X-Robots-Tag", value: "googlebot: noindex, nofollow" }],
      })),
    ];
  },
  async rewrites() {
    return [
      // Monthly sitemap shards are served at literal file names
      // (/sitemap-2026-08.xml) because that is what a sitemap index should
      // reference. The App Router cannot express a dynamic segment inside a
      // partial file name (`sitemap-[month].xml` is not a valid segment), so
      // the public path is rewritten onto a normal dynamic route. The inline
      // \d{4}-\d{2} constraint keeps this from swallowing /sitemap-sections.xml
      // or /sitemap-index.xml, which are real routes of their own.
      {
        source: "/sitemap-:month(\\d{4}-\\d{2}).xml",
        destination: "/api/sitemap-month/:month",
      },
      // IndexNow key file at the site ROOT.
      //
      // The protocol scopes a key to the directory it is served from and
      // everything beneath it. Serving it only at /.well-known/<key>.txt
      // therefore authorises just /.well-known/* - submitting article URLs
      // returned 422 "One or more URLs are not related to your site verified
      // through the keylocation parameter" for every batch. Serving the same
      // key at / authorises the whole site. The .well-known path keeps working
      // via its own route; this is an additional, broader location.
      {
        source: "/:key([0-9a-f]{32}).txt",
        destination: "/.well-known/:key",
      },
    ];
  },
  async redirects() {
    // Categories moved from /category/<slug> to bare root slugs (Eenadu-style:
    // /business, /sports). Permanent (308) redirect preserves SEO equity for
    // every already-indexed /category/* URL. RSS lives at /rss/category/* and
    // is unaffected (different prefix).
    return [
      { source: "/category/:slug", destination: "/:slug", permanent: true },
      // Districts also moved to bare root slugs (/kurnool). The :slug pattern is
      // single-segment, so article permalinks /[district]/[constituency]/...
      // (multi-segment) are unaffected.
      { source: "/district/:slug", destination: "/:slug", permanent: true },
      // One address per video. The older /video and /reel pages showed the same
      // rows as /videos and each named itself the original. The reader app
      // still shares /reel links.
      { source: "/video/:slug", destination: "/videos/:slug", permanent: true },
      { source: "/reel/:slug", destination: "/videos/:slug", permanent: true },
      // Common alias spellings for the trust pages. Directories, AdSense
      // reviewers, and Google News quality raters probe these exact paths;
      // /privacy-policy 404ing reads as "no privacy policy".
      { source: "/privacy-policy", destination: "/privacy", permanent: true },
      { source: "/about-us", destination: "/about", permanent: true },
      { source: "/contact-us", destination: "/contact", permanent: true },
      // The flat 4,000-URL /sitemap.xml was replaced by /sitemap-sections.xml
      // plus the monthly shards. Anything still referencing the old path -
      // external directories, aggregators, a stale GSC submission - is sent to
      // the index, which Google and Bing both follow for sitemap URLs.
      { source: "/sitemap.xml", destination: "/sitemap-index.xml", permanent: true },
    ];
  },
};

module.exports = nextConfig;
