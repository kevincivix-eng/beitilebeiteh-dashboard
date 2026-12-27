import { getStore } from "@netlify/blobs"

// Earlier versions of the drivers list, one blob each, named by the time they were kept.
// Not reachable from the web: only through the Netlify account (see README).
export const backupStore = (context: any) =>
  getStore({ name: context.deploy?.context === "production" ? "drivers-backup" : "drivers-backup-test", consistency: "strong" })

// a driver who asked to be removed must not stay in the copies for long
export const KEEP_DAYS = 30

export async function keep(context: any, list: unknown, now = new Date()) {
  await backupStore(context).setJSON(now.toISOString(), list)
}

/** Drops the copies older than KEEP_DAYS and says how many. */
export async function prune(context: any, now = new Date()) {
  const store = backupStore(context)
  const limit = new Date(now.getTime() - KEEP_DAYS * 86400_000).toISOString()
  const old = (await store.list()).blobs.filter((b) => b.key < limit)
  await Promise.all(old.map((b) => store.delete(b.key)))
  return old.length
}
