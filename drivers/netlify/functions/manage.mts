import type { Config, Context } from "@netlify/functions"
import { refuse } from "../lib/auth.mts"
import { keep } from "../lib/backup.mts"
import { applyChange, driverStore, type Driver } from "../lib/drivers.mts"
import { REQUEST_ID, requestStore } from "../lib/requests.mts"

// The whole list, hidden drivers included (GET), for whoever has the code. Adds
// (POST { driver }), edits (PUT { id, driver }), hides or shows (PUT { id, hidden })
// or removes (DELETE { id }) one driver, and answers with the new list. An add
// with { request: id } approves that request, which then stops waiting.
export default async (req: Request, context: Context) => {
  const refused = refuse(req)
  if (refused) return refused
  const headers = { "Cache-Control": "private, no-store" }
  const store = driverStore(context)
  if (req.method === "GET") return Response.json((await store.get("list", { type: "json" })) ?? [], { headers })
  const body = await req.json().catch(() => null)

  // written only if nobody else changed the list in between; otherwise start over
  for (let i = 0; i < 4; i++) {
    let now = await store.getWithMetadata("list", { type: "json" })
    let etag = now?.etag
    if (now && !etag) {
      // the local dev server only gives versions in listings. Version first, content
      // second: a change in between then fails the check below instead of being lost
      etag = (await store.list({ prefix: "list" })).blobs.find((b) => b.key === "list")?.etag
      now = await store.getWithMetadata("list", { type: "json" })
    }
    const next = applyChange((now?.data as Driver[]) ?? [], req.method, body)
    if (!Array.isArray(next)) return Response.json({ error: next.error }, { status: next.status, headers })
    const { modified } = await store.setJSON("list", next, etag ? { onlyIfMatch: etag } : { onlyIfNew: true })
    if (modified) {
      // the list as it was a moment ago, so that a mistake can be undone; never blocks the change
      if (now) await keep(context, now.data).catch((error) => console.error("no copy kept:", error))
      // she is on the site either way; a request left behind can be dropped by hand
      if (req.method === "POST" && REQUEST_ID.test(body.request)) await requestStore(context).delete(body.request).catch(() => {})
      return Response.json(next, { headers })
    }
  }
  return Response.json({ error: "busy" }, { status: 503, headers })
}

export const config: Config = {
  path: "/api/manage",
  method: ["GET", "POST", "PUT", "DELETE"],
  rateLimit: { action: "rate_limit", aggregateBy: "ip", windowSize: 60, windowLimit: 60 },
}
