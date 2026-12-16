const YT_ID = /^[A-Za-z0-9_-]{11}$/;

/** The 11-character video ID from a YouTube link of any shape, or from a bare ID. */
export function youtubeIdFrom(input: string): string | null {
  const s = input.trim();
  if (YT_ID.test(s)) return s;
  const m = s.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return m?.[1] ?? null;
}
