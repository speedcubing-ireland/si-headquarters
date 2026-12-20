import { Migrations } from "@convex-dev/migrations"
import { v } from "convex/values"
import { components } from "@/convex/_generated/api"
import type { DataModel } from "@/convex/_generated/dataModel"
import { internalQuery } from "@/convex/_generated/server"
import { reindexTask } from "@/convex/tasks/model"
import { taskIndexesReady } from "@/convex/tasks/readIndex"

const migrations = new Migrations<DataModel>(components.migrations)

export const backfillTaskIndexes = migrations.define({
  table: "tasks",
  batchSize: 10,
  migrateOne: async (ctx, task) => {
    await reindexTask(ctx, task)
  },
})

export const ready = internalQuery({
  args: {},
  returns: v.boolean(),
  handler: async (ctx) => await taskIndexesReady(ctx),
})
