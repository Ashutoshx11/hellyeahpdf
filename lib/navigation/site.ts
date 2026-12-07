import type { Metadata } from "next"

import { BRAND } from "../registry/index.ts"

/** Where the site lives, for canonical links, the sitemap and social previews. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://hellyeahpdf.vercel.app").replace(/\/$/, "")

/** The picture shown when any page is shared. Made by scripts/generate-share-image.mjs. */
export const SHARE_IMAGE = { url: "/brand/og-image.png?v=2", width: 1200, height: 630, alt: `${BRAND.name}: ${BRAND.tagline}` }

/**
 * Open Graph and X (Twitter) tags for one page. Next replaces a layout's `openGraph` and `twitter` with a page's
 * rather than merging them, so every page sets all of them, site name and picture included.
 */
export function shareMetadata({ title, description, path }: { title: string; description: string; path?: string }): Pick<Metadata, "openGraph" | "twitter"> {
  return {
    openGraph: { siteName: BRAND.name, type: "website", title, description, url: path, images: [SHARE_IMAGE] },
    twitter: { card: "summary_large_image", title, description, images: [SHARE_IMAGE] },
  }
}
