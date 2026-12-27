import type { Config, Context } from "@netlify/functions"
import { eventStore, summarize } from "../lib/events.mts"

// Public totals for the initiative's dashboard: { visits, users, daily: [...] }.
// Towns and drivers are not here; they are in /api/report, behind a code.
export default async (_req: Request, context: Context) => {
  const { blobs } = await eventStore(context).list({ prefix: "visit/" })
  return Response.json(summarize(blobs.map((b) => b.key)), {
    headers: {
      "Access-Control-Allow-Origin": "*", // the dashboard lives on another domain
      "Cache-Control": "public, max-age=60",
      "Netlify-CDN-Cache-Control": "public, max-age=600",
    },
  })
}

export const config: Config = { path: "/api/stats", method: "GET" }
