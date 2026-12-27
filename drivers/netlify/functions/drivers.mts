import type { Config, Context } from "@netlify/functions"
import { driverStore, type Driver } from "../lib/drivers.mts"

// The published list, as the search page shows it. Drivers on a break and
// email addresses are left out;
// the management page gets them from /api/manage, with the code.
export default async (_req: Request, context: Context) => {
  const list = ((await driverStore(context).get("list", { type: "json" })) as Driver[]) ?? []
  // no caching: a driver who is removed must disappear at once
  return Response.json(list.filter((d) => !d.hidden).map(({ email, ...shown }) => shown), { headers: { "Cache-Control": "no-store" } })
}

export const config: Config = { path: "/api/drivers", method: "GET" }
