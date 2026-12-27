import type { Config, Context } from "@netlify/functions"
import { driverStore, type Driver } from "../lib/drivers.mts"
import { checkFeedback, feedbackStore, MAX_FEEDBACK } from "../lib/feedback.mts"

// Takes feedback about a driver, from anyone. It is never shown on the site:
// only the management page reads it, through /api/feedback-list, with the code.
export default async (req: Request, context: Context) => {
  const headers = { "Cache-Control": "no-store" }
  const body = await req.json().catch(() => null)
  if (body?.website) return new Response(null, { status: 204, headers }) // a field people cannot see: a bot filled it
  const drivers = ((await driverStore(context).get("list", { type: "json" })) as Driver[]) ?? []
  const checked = checkFeedback(body, drivers, new Date())
  if ("bad" in checked) return Response.json({ error: checked.bad }, { status: 400, headers })
  const store = feedbackStore(context)
  if ((await store.list()).blobs.length >= MAX_FEEDBACK) return Response.json({ error: "full" }, { status: 503, headers })
  await store.setJSON(checked.ok.id, checked.ok)
  return new Response(null, { status: 204, headers })
}

export const config: Config = {
  path: "/api/feedback",
  method: "POST",
  rateLimit: { action: "rate_limit", aggregateBy: "ip", windowSize: 60, windowLimit: 5 },
}
