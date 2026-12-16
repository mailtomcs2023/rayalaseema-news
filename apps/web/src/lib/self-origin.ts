/**
 * This server's own address, for requests it makes to itself.
 *
 * Not `req.nextUrl.origin`: behind nginx that says https://localhost:3000, and
 * nothing answers https there, so every such request failed (the redirects set
 * in admin never took effect on the live site). Next sets PORT when it starts.
 */
export const selfOrigin = () => `http://127.0.0.1:${process.env.PORT || 3000}`;
