// What a stored video row gives the reader: something to play and something to
// read. The video page, the cards and both sitemaps all ask here, so they
// cannot disagree about a video.
//
// Rows arrive in three shapes. The channel import stores `videoId`. The admin
// editor stores only the link the desk pasted in `videoUrl`. Clips uploaded to
// our own media store keep the file address in `videoUrl`.

import { stripYouTubeBoilerplate, youtubeIdFrom } from "@rayalaseema/db";

const VIDEO_FILE = /^https:\/\/[^\s?]+\.(mp4|m4v|webm|mov)(\?\S*)?$/i;

const filled = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

export function videoSource(row: { body?: string | null; summary?: string | null; payload?: unknown }) {
  const p = (row.payload as Record<string, unknown> | null) || {};
  const link = filled(p.videoUrl);
  const videoId = filled(p.videoId) ?? (link ? youtubeIdFrom(link) : null);
  // Some desks typed the whole story into the summary box. Show it as the story.
  const text = filled(row.body) ?? stripYouTubeBoilerplate(row.summary);
  const transcript = filled(p.transcript);
  return {
    videoId,
    /** A clip on our own media store. Null when the video is on YouTube. */
    fileUrl: !videoId && link && VIDEO_FILE.test(link) ? link : null,
    text,
    transcript,
    /** A page with a player and no words is not worth a place in Google's queue. */
    indexable: Boolean(text || transcript),
  };
}
