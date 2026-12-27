import type { Config, Context } from "@netlify/functions"
import { eventStore, eventKey } from "../lib/events.mts"

// Records one action: { type, id, target }. id is random, made up by the
// browser. No IP address, typed text or name is stored.
export default async (req: Request, context: Context) => {
  if (/googlebot|bingbot|crawler|spider|headless/i.test(req.headers.get("user-agent") || ""))
    return new Response(null, { status: 204 })
  const key = eventKey(new Date(), await req.json().catch(() => null))
  if (!key) return new Response("bad event", { status: 400 })
  await eventStore(context).set(key, "")
  return new Response(null, { status: 204 })
}

export const config: Config = {
  path: "/api/event",
  method: "POST",
  // generous: phones on one mobile network can share an address
  rateLimit: { action: "rate_limit", aggregateBy: "ip", windowSize: 60, windowLimit: 200 },
}
