import { permanentRedirect } from "next/navigation"

// next.config.ts sends "/" here with a 308 before this runs; this is the fallback if that rule is ever dropped.
export default function Page() {
  permanentRedirect("/dashboard")
}
