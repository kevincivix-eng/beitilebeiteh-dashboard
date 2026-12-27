import { createHash, randomBytes } from "node:crypto"
import { getStore } from "@netlify/blobs"

export type Driver = { id: string; name: string; nameAr?: string; phone: string; home: string; areas: string[]; vehicle: "private" | "commercial"; sizes?: string[] }

// The whole list is one JSON blob, "list": a few dozen rows, always read together.
export const driverStore = (context: any) =>
  getStore({ name: context.deploy?.context === "production" ? "drivers" : "drivers-test", consistency: "strong" })

const text = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "")
// what she can carry; missing for drivers nobody has asked yet
const SIZES = ["small", "medium", "large"]
// a town's Hebrew name or a region id; the page offers only the ones in towns.js
const PLACE = /^[a-z\u05D0-\u05EA ()׳״\-]{2,40}$/

/** The cleaned fields, or the name of the first one that is wrong. */
export function checkDriver(input: any): { ok: Omit<Driver, "id"> } | { bad: string } {
  const name = text(input?.name), nameAr = text(input?.nameAr), home = text(input?.home)
  let phone = text(input?.phone).replace(/\D/g, "").replace(/^972/, "0")
  if (/^5\d{8}$/.test(phone)) phone = "0" + phone
  const areas = Array.isArray(input?.areas) ? [...new Set<string>(input.areas.map(text))] : []
  if (name.length < 2 || name.length > 60) return { bad: "name" }
  if (nameAr.length > 60) return { bad: "nameAr" }
  if (!/^05\d{8}$/.test(phone)) return { bad: "phone" }
  if (!PLACE.test(home)) return { bad: "home" }
  if (!areas.length || areas.length > 40 || !areas.every((a) => PLACE.test(a))) return { bad: "areas" }
  if (input.vehicle !== "private" && input.vehicle !== "commercial") return { bad: "vehicle" }
  const sizes = SIZES.filter((s) => Array.isArray(input.sizes) && input.sizes.includes(s))
  return { ok: { name, ...(nameAr && { nameAr }), phone, home, areas, vehicle: input.vehicle, ...(sizes.length && { sizes }) } }
}

// Clicks are counted under the id. It comes from the phone, as in build-data.cjs,
// so a driver who is removed and added again gets her counts back.
const newId = (phone: string, list: Driver[]) => {
  const id = createHash("sha256").update(phone).digest("hex").slice(0, 8)
  return list.some((d) => d.id === id) ? randomBytes(4).toString("hex") : id
}

/** The list after one change, or { status, error }. An edit keeps the id, even with a new phone. */
export function applyChange(list: Driver[], method: string, body: any): Driver[] | { status: number; error: string } {
  const at = list.findIndex((d) => d.id === body?.id)
  if (method !== "POST" && at < 0) return { status: 404, error: "gone" }
  if (method === "DELETE") return list.filter((_, i) => i !== at)
  const checked = checkDriver(body?.driver)
  if ("bad" in checked) return { status: 400, error: checked.bad }
  const twin = list.find((d, i) => d.phone === checked.ok.phone && (method === "POST" || i !== at))
  if (twin) return { status: 409, error: twin.name }
  if (method === "POST") return [...list, { id: newId(checked.ok.phone, list), ...checked.ok }]
  return list.map((d, i) => (i === at ? { id: d.id, ...checked.ok } : d))
}
