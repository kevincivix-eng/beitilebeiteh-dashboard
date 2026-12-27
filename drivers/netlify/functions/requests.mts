import type { Config, Context } from "@netlify/functions"
import { refuse } from "../lib/auth.mts"
import { REQUEST_ID, requestStore } from "../lib/requests.mts"

// The waiting requests, oldest first (GET), or dropping one (DELETE { id }),
// for whoever has the code. Approving is a POST to /api/manage with { request: id }.
export default async (req: Request, context: Context) => {
  const refused = refuse(req)
  if (refused) return refused
  const headers = { "Cache-Control": "private, no-store" }
  const store = requestStore(context)
  if (req.method === "DELETE") {
    const id = (await req.json().catch(() => null))?.id
    if (typeof id !== "string" || !REQUEST_ID.test(id)) return Response.json({ error: "id" }, { status: 400, headers })
    await store.delete(id)
  }
  const { blobs } = await store.list()
  const all = await Promise.all(blobs.map((b) => store.get(b.key, { type: "json" })))
  return Response.json(all.filter(Boolean).sort((a, b) => a.at.localeCompare(b.at)), { headers })
}

export const config: Config = {
  path: "/api/requests",
  method: ["GET", "DELETE"],
  rateLimit: { action: "rate_limit", aggregateBy: "ip", windowSize: 60, windowLimit: 60 },
}
