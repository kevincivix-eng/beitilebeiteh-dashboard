import { getStore } from "@netlify/blobs"

// One empty blob per event, everything in the key:
//   "<type>/2026-12-22/<target>/<visitor>/<ms>"
// Appending keys instead of raising counters means simultaneous events can
// never overwrite each other. target is a town, a region id or "all" for
// searches, a driver id for the rest, and "-" for visits.
export const eventStore = (context: any) =>
  getStore(context.deploy?.context === "production" ? "events" : "events-test")

const DRIVER = /^[0-9a-f]{8}$/
const TARGET: Record<string, RegExp> = {
  visit: /^-$/,
  search: /^[a-z\u05D0-\u05EA ()׳״\-]{2,40}$/,
  reveal: DRIVER,
  call: DRIVER,
  whatsapp: DRIVER,
}

// Hebrew in a key can come back percent-encoded, so town names are kept as base64url
const pack = (s: string) => Buffer.from(s).toString("base64url")
const unpack = (s: string) => Buffer.from(s, "base64url").toString()

const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" })
export const israelDay = (d: Date) => day.format(d)

/** The key for an event, or null when it is not one we know. */
export function eventKey(now: Date, body: any): string | null {
  const { type, id, target = "-" } = body ?? {}
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/.test(id)) return null
  if (typeof type !== "string" || typeof target !== "string") return null
  if (!Object.hasOwn(TARGET, type) || !TARGET[type].test(target)) return null
  return `${type}/${israelDay(now)}/${type === "search" ? pack(target) : target}/${id}/${now.getTime()}`
}

/** Visits and users only: safe to show publicly. */
export function summarize(keys: string[], now = new Date()) {
  const users = new Set<string>()
  const days = new Map<string, { visits: number; users: Set<string> }>()
  let visits = 0
  for (const key of keys) {
    const [type, date, , id] = key.split("/")
    if (type !== "visit") continue
    visits++
    users.add(id)
    if (!days.has(date)) days.set(date, { visits: 0, users: new Set() })
    const d = days.get(date)!
    d.visits++
    d.users.add(id)
  }
  return {
    updated: now.toISOString(), visits, users: users.size,
    daily: [...days].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, d]) => ({ date, visits: d.visits, users: d.users.size })),
  }
}

/** Everything, per town and per driver. since: first Israeli day to include, or "". */
export function report(allKeys: string[], since = "", now = new Date()) {
  const keys = allKeys.filter((k) => k.split("/")[1] >= since)
  const towns = new Map<string, { count: number; people: Set<string> }>()
  const drivers = new Map<string, { reveal: number; call: number; whatsapp: number; people: Set<string> }>()
  const revealed = new Set<string>(), contacted = new Set<string>()
  const totals = { reveal: 0, call: 0, whatsapp: 0 }
  for (const key of keys) {
    const [type, , target, id] = key.split("/")
    if (type === "search") {
      if (!towns.has(target)) towns.set(target, { count: 0, people: new Set() })
      const t = towns.get(target)!
      t.count++
      t.people.add(id)
    } else if (type === "reveal" || type === "call" || type === "whatsapp") {
      if (!drivers.has(target)) drivers.set(target, { reveal: 0, call: 0, whatsapp: 0, people: new Set() })
      const d = drivers.get(target)!
      d[type]++
      totals[type]++
      if (type === "reveal") revealed.add(id)
      else { d.people.add(id); contacted.add(id) }
    }
  }
  return {
    ...summarize(keys, now), totals, revealed: revealed.size, contacted: contacted.size,
    towns: [...towns].map(([target, t]) => ({ target: unpack(target), count: t.count, people: t.people.size })).sort((a, b) => b.count - a.count),
    drivers: Object.fromEntries([...drivers].map(([id, d]) => [id, { ...d, people: d.people.size }])),
  }
}
