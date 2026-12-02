import type { MetadataRoute } from "next"

import { SITE_URL } from "@/lib/navigation/site"

export const dynamic = "force-static"

export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: "*", allow: "/", disallow: ["/recent-files", "/starred"] }], sitemap: `${SITE_URL}/sitemap.xml` }
}
