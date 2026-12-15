import type { TestConvex } from "convex-test"
import { internal } from "@/convex/_generated/api"
import type schema from "@/convex/schema"
import type { NotificationEvent } from "@/convex/notifications/validators"

type Harness = TestConvex<typeof schema>

/**
 * Run the daily due scan and every scan step it schedules, without running any
 * other scheduled work (such as notification dispatch), so tests can inspect
 * the notification events it queued.
 */
export async function runDueScanToCompletion(t: Harness, nowMs: number) {
  await t.mutation(internal.notifications.due.runDueScan, { nowMs })

  const executedJobIds = new Set<string>()
  for (let iteration = 0; iteration < 500; iteration++) {
    const job = await t.run(async (ctx) => {
      const scheduled = await ctx.db.system
        .query("_scheduled_functions")
        .collect()
      return (
        scheduled.find(
          (entry) =>
            entry.name.includes("due:_") && !executedJobIds.has(entry._id)
        ) ?? null
      )
    })
    if (job === null) return

    executedJobIds.add(job._id)
    const args = (job.args as [object])[0]
    if (job.name.includes("_continueDueSoonScan")) {
      await t.mutation(
        internal.notifications.due._continueDueSoonScan,
        args as never
      )
      continue
    }
    if (job.name.includes("_selectOverdueOwner")) {
      await t.mutation(
        internal.notifications.due._selectOverdueOwner,
        args as never
      )
      continue
    }
    if (job.name.includes("_scanOverdueOwnerTasks")) {
      await t.mutation(
        internal.notifications.due._scanOverdueOwnerTasks,
        args as never
      )
      continue
    }
    throw new Error(`Unexpected due scan scheduled job: ${job.name}`)
  }

  throw new Error("due scan did not finish scheduled work")
}

/** Notification events queued for dispatch and not yet run. */
export async function getScheduledNotificationEvents(
  t: Harness
): Promise<NotificationEvent[]> {
  return t.run(async (ctx) => {
    const scheduled = await ctx.db.system
      .query("_scheduled_functions")
      .collect()
    return scheduled
      .filter((entry) => entry.name.includes("dispatchEvent"))
      .map((entry) => (entry.args as [{ event: NotificationEvent }])[0].event)
  })
}
