import type { Config, Context } from "@netlify/functions"
import { refuse } from "../lib/auth.mts"
import { eventStore, israelDay, report } from "../lib/events.mts"

// The full report, for whoever has the code in the REPORT_KEY variable.
export default async (req: Request, context: Context) => {
  const refused = refuse(req)
  if (refused) return refused
  const days = Number(new URL(req.url).searchParams.get("days")) || 0
  const since = days ? israelDay(new Date(Date.now() - (days - 1) * 86400_000)) : ""
  const { blobs } = await eventStore(context).list()
  return Response.json(report(blobs.map((b) => b.key), since), { headers: { "Cache-Control": "private, no-store" } })
}

export const config: Config = {
  path: "/api/report",
  method: "GET",
  rateLimit: { action: "rate_limit", aggregateBy: "ip", windowSize: 60, windowLimit: 30 },
}
