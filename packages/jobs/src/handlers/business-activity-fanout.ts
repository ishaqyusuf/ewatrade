import { prisma } from "@ewatrade/db/client"
import {
  claimBusinessNotificationFanout,
  fanoutBusinessNotifications,
  releaseFailedBusinessNotificationFanout,
} from "@ewatrade/db/queries"

/** Existing shared cadence consumes only notification types released by the DB policy. */
export async function runBusinessActivityFanout() {
  const claims = await claimBusinessNotificationFanout(prisma, {
    limit: 5,
    leaseSeconds: 300,
  })
  const result = { claimed: claims.length, completed: 0, failed: 0, created: 0 }
  for (const claim of claims) {
    try {
      const page = await fanoutBusinessNotifications(prisma, claim)
      result.created += page.created
      if (!page.more) result.completed++
    } catch {
      await releaseFailedBusinessNotificationFanout(prisma, claim)
      result.failed++
    }
  }
  return result
}
