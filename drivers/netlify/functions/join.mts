import type { Config, Context } from "@netlify/functions"
import { announce, checkRequest, MAX_WAITING, requestStore } from "../lib/requests.mts"

// Takes a request to join the directory. Nothing here reaches the site:
// it waits until someone with the code approves it on the management page.
export default async (req: Request, context: Context) => {
  const headers = { "Cache-Control": "no-store" }
  const body = await req.json().catch(() => null)
  if (body?.website) return new Response(null, { status: 204, headers }) // a field people cannot see: a bot filled it
  const checked = checkRequest(body, new Date())
  if ("bad" in checked) return Response.json({ error: checked.bad }, { status: 400, headers })
  const store = requestStore(context)
  const { blobs } = await store.list()
  const waiting = blobs.some((b) => b.key === checked.ok.id)
  if (blobs.length >= MAX_WAITING && !waiting)
    return Response.json({ error: "full" }, { status: 503, headers })
  await store.setJSON(checked.ok.id, checked.ok)
  // a corrected form replaces a request that was already announced
  if (!waiting && context.deploy?.context === "production") context.waitUntil(announce(checked.ok.home, context.site.url!))
  return new Response(null, { status: 204, headers })
}

export const config: Config = {
  path: "/api/join",
  method: "POST",
  rateLimit: { action: "rate_limit", aggregateBy: "ip", windowSize: 60, windowLimit: 10 },
}
