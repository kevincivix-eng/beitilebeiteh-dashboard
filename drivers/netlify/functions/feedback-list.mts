import type { Config, Context } from "@netlify/functions"
import { refuse } from "../lib/auth.mts"
import { FEEDBACK_ID, feedbackStore } from "../lib/feedback.mts"

// All the feedback, newest first (GET), or dropping one (DELETE { id }), for whoever has the code.
export default async (req: Request, context: Context) => {
  const refused = refuse(req)
  if (refused) return refused
  const headers = { "Cache-Control": "private, no-store" }
  const store = feedbackStore(context)
  if (req.method === "DELETE") {
    const id = (await req.json().catch(() => null))?.id
    if (typeof id !== "string" || !FEEDBACK_ID.test(id)) return Response.json({ error: "id" }, { status: 400, headers })
    await store.delete(id)
  }
  const { blobs } = await store.list()
  const all = await Promise.all(blobs.map((b) => store.get(b.key, { type: "json" })))
  return Response.json(all.filter(Boolean).sort((a, b) => b.at.localeCompare(a.at)), { headers })
}

export const config: Config = {
  path: "/api/feedback-list",
  method: ["GET", "DELETE"],
  rateLimit: { action: "rate_limit", aggregateBy: "ip", windowSize: 60, windowLimit: 60 },
}
