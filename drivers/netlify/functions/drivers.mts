import type { Config, Context } from "@netlify/functions"
import { driverStore } from "../lib/drivers.mts"

// The published list, as the search page shows it.
export default async (_req: Request, context: Context) => {
  const list = await driverStore(context).get("list", { type: "json" })
  // no caching: a driver who is removed must disappear at once
  return Response.json(list ?? [], { headers: { "Cache-Control": "no-store" } })
}

export const config: Config = { path: "/api/drivers", method: "GET" }
