import type { QueryCtx } from "@/convex/_generated/server"
import { localToday } from "@/convex/notifications/localTime"
import { loadAppSetting } from "@/convex/settings/model"
import type { DiscordPauseSettings } from "@/convex/settings/validators"

type ReadCtx = Pick<QueryCtx, "db">

export async function loadDiscordPause(
  ctx: ReadCtx
): Promise<DiscordPauseSettings | null> {
  return await loadAppSetting(ctx, "discordPause")
}

/** Whether a pause covers `nowMs`. Both of its days are included. */
export async function isDiscordPaused(
  ctx: ReadCtx,
  nowMs = Date.now()
): Promise<boolean> {
  const pause = await loadDiscordPause(ctx)
  if (pause === null) return false
  const today = localToday(nowMs)
  return pause.startDate <= today && today <= pause.endDate
}
