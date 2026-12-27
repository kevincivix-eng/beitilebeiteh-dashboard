import { randomBytes } from "node:crypto"
import { getStore } from "@netlify/blobs"

export type Feedback = { id: string; at: string; driver: string; stars: number; text?: string }

// One blob per feedback, readable only through /api/feedback-list, with the code. Never public.
export const feedbackStore = (context: any) =>
  getStore({ name: context.deploy?.context === "production" ? "feedback" : "feedback-test", consistency: "strong" })

export const MAX_FEEDBACK = 1000
export const FEEDBACK_ID = /^[0-9a-f]{16}$/

/** Feedback to keep, or the name of the first field that is wrong. Says nothing about who wrote it. */
export function checkFeedback(input: any, drivers: { id: string }[], now: Date): { ok: Feedback } | { bad: string } {
  const driver = drivers.find((d) => d.id === input?.driver)
  if (!driver) return { bad: "driver" }
  if (![1, 2, 3, 4, 5].includes(input.stars)) return { bad: "stars" }
  const text = typeof input.text === "string" ? input.text.trim() : ""
  if (text.length > 500) return { bad: "text" }
  return { ok: { id: randomBytes(8).toString("hex"), at: now.toISOString(), driver: driver.id, stars: input.stars, ...(text && { text }) } }
}
