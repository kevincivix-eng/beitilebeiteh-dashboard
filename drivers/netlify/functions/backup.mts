import type { Config, Context } from "@netlify/functions"
import { keep, prune } from "../lib/backup.mts"
import { driverStore } from "../lib/drivers.mts"

// Every night: a copy of the live list, and the end of the copies that are too old.
export default async (_req: Request, context: Context) => {
  const list = await driverStore(context).get("list", { type: "json" })
  if (Array.isArray(list) && list.length) await keep(context, list)
  const dropped = await prune(context)
  console.log(`kept ${Array.isArray(list) ? list.length : 0} drivers, dropped ${dropped} old copies`)
}

export const config: Config = { schedule: "0 1 * * *" }
