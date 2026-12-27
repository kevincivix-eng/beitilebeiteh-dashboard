import type { Config, Context } from "@netlify/functions"
import { refuse } from "../lib/auth.mts"
import { eventStore, reportFor } from "../lib/events.mts"

// The full report, for whoever has the code in the REPORT_KEY variable.
export default async (req: Request, context: Context) => {
  const refused = refuse(req)
  if (refused) return refused
  const days = Number(new URL(req.url).searchParams.get("days")) || 0
  const { blobs } = await eventStore(context).list()
  return Response.json(reportFor(blobs.map((b) => b.key), days), { headers: { "Cache-Control": "private, no-store" } })
}

export const config: Config = {
  path: "/api/report",
  method: "GET",
  rateLimit: { action: "rate_limit", aggregateBy: "ip", windowSize: 60, windowLimit: 30 },
}
