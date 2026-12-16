// Robots rules for pages that only list stories: home, districts, sections,
// constituencies, the gallery and video fronts.
//
// The pages stay open to Google; the pictures on them do not. Image search sends
// a visitor to the page the picture was found on, and on a list page that story
// has moved down or gone by the time the visitor arrives - which is what happened
// on the home page until 2026-12-17. The same picture on the story's own page is
// still open, so a picture can only lead to its own story.
//
// A page-level `robots` REPLACES the site-wide default in app/layout.tsx, so its
// values are repeated here.
import type { Metadata } from "next";

export const LIST_PAGE_ROBOTS: Metadata["robots"] = {
  index: true,
  follow: true,
  "max-image-preview": "large",
  "max-snippet": -1,
  "max-video-preview": -1,
  googleBot: {
    index: true,
    follow: true,
    noimageindex: true,
    "max-image-preview": "large",
    "max-snippet": -1,
    "max-video-preview": -1,
  },
};
