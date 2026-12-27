import { createHash, timingSafeEqual } from "node:crypto"

const hash = (s: string) => createHash("sha256").update(s).digest()

/** Null when the request carries the code in REPORT_KEY, otherwise the refusal to send back. */
export function refuse(req: Request): Response | null {
  const headers = { "Cache-Control": "private, no-store" }
  const key = Netlify.env.get("REPORT_KEY")
  if (!key) return new Response("REPORT_KEY is not set", { status: 503, headers })
  const given = (req.headers.get("authorization") || "").replace(/^Bearer /, "")
  return timingSafeEqual(hash(given), hash(key)) ? null : new Response("wrong code", { status: 401, headers })
}
