import { createHash } from "node:crypto"
import { getStore } from "@netlify/blobs"
import { checkDriver, cleanPhone, type Driver } from "./drivers.mts"

export type JoinRequest = Omit<Driver, "id"> & { id: string; at: string }

// One blob per request, readable only through /api/requests, with the code.
export const requestStore = (context: any) =>
  getStore({ name: context.deploy?.context === "production" ? "requests" : "requests-test", consistency: "strong" })

export const MAX_WAITING = 300
export const REQUEST_ID = /^[0-9a-f]{16}$/

/**
 * Asks Netlify Forms to email the initiative (the address is set on Netlify, see README).
 * Carries the town only: name and phone stay behind the code. Never fails the request itself.
 */
export async function announce(town: string, siteUrl: string) {
  try {
    const res = await fetch(siteUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        "form-name": "join-notice",
        subject: `בקשת הצטרפות חדשה למאגר השליחות: ${town}`, // Netlify does not fill in the form's own value
        town,
        manage: `${siteUrl}/report.html`,
      }).toString(),
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) console.error("join notice not sent:", res.status)
  } catch (error) {
    console.error("join notice not sent:", error)
  }
}

// ten digits that nobody has: 7 times the same one, or counting up or down
const MADE_UP = /(\d)\1{6}$|(0123456|1234567|2345678|3456789|9876543|8765432|7654321|6543210)$/

/** A request to keep, or the name of the first field that is wrong. */
export function checkRequest(input: any, now: Date): { ok: JoinRequest } | { bad: string } {
  if (MADE_UP.test(cleanPhone(input?.phone))) return { bad: "phone" }
  const checked = checkDriver({ ...input, nameAr: "", sizes: undefined }) // the form does not ask for sizes
  if ("bad" in checked) return checked
  if (input.consent !== true) return { bad: "consent" }
  // from the phone: sending the form again replaces the earlier request
  const id = createHash("sha256").update(checked.ok.phone).digest("hex").slice(0, 16)
  return { ok: { id, at: now.toISOString(), ...checked.ok } }
}
