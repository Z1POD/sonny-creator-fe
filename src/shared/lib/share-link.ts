/**
 * Public product links must open a route the market app supports: `/product/<slug>` (also `/p/<slug>`).
 * The base is VITE_MARKET_APP_URL; without it we keep the backend `public_link` but rewrite its path
 * to `/product/<slug>` so a differently-shaped backend link still lands on a real page.
 */
const BUYER = ((import.meta.env.VITE_MARKET_APP_URL as string | undefined) || "").replace(/\/+$/, "");

export function buildProductShareLink(p: { slug?: string | null; public_link?: string | null }): string {
  const slug = p.slug?.trim();
  if (BUYER && slug) return `${BUYER}/product/${encodeURIComponent(slug)}`;
  const raw = p.public_link?.trim();
  if (!raw) return "";
  if (!slug) return raw;
  try {
    const u = new URL(raw);
    if (/^\/(product|p)\/[^/]+\/?$/.test(u.pathname)) return raw;
    return `${u.origin}/product/${encodeURIComponent(slug)}`;
  } catch {
    return raw;
  }
}
