import type { Doc, Id, TableNames } from "@/convex/_generated/dataModel"
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server"
import { v, type Infer, type Validator } from "convex/values"

type DbReader = Pick<QueryCtx, "db">

export function cachedReader<Key, Value>(
  read: (key: Key) => Promise<Value>,
  cache = new Map<Key, Promise<Value>>()
) {
  return (key: Key) => {
    const existing = cache.get(key)
    if (existing) return existing
    const result = read(key)
    cache.set(key, result)
    return result
  }
}

export function normalizeIds<T extends TableNames>(
  ctx: DbReader,
  table: T,
  ids: string[]
): Id<T>[] {
  const normalized = new Set<Id<T>>()
  for (const id of ids) {
    const valid = ctx.db.normalizeId(table, id)
    if (valid !== null) normalized.add(valid)
  }
  return [...normalized]
}

export async function collectAll<T extends TableNames>(
  ctx: DbReader,
  table: T
): Promise<Doc<T>[]> {
  return ctx.db.query(table).collect()
}

export function objectRef<const TableName extends string>(
  tableName: TableName
) {
  return v.object({
    type: v.literal(tableName),
    id: v.id(tableName),
  })
}

export const competitionOrProjectRef = v.union(
  objectRef("competitions"),
  objectRef("projects")
)

export type CompetitionOrProjectRef = Infer<typeof competitionOrProjectRef>

export const commentTargetRef = v.union(
  objectRef("competitions"),
  objectRef("projects"),
  objectRef("tasks")
)

export type CommentTargetRef = Infer<typeof commentTargetRef>

export function objectRefKey(ref: { type: string; id: string }) {
  return `${ref.type}:${ref.id}`
}

export function normalizeNullableText(value: string | null | undefined) {
  const trimmed = value?.trim()
  return trimmed === undefined || trimmed.length === 0 ? null : trimmed
}

export function literalUnion<
  const Values extends readonly [string, ...string[]],
>(values: Values): Validator<Values[number]> {
  if (values.length === 1) {
    const validator: Validator<Values[number]> = v.literal(values[0])
    return validator
  }

  const [first, second, ...rest] = values
  const validator: Validator<Values[number]> = v.union(
    v.literal(first),
    v.literal(second),
    ...rest.map((value) => v.literal(value))
  )
  return validator
}

export function groupBy<T, K>(rows: readonly T[], keyOf: (row: T) => K) {
  const groups = new Map<K, T[]>()
  for (const row of rows) {
    const key = keyOf(row)
    const group = groups.get(key)
    if (group) group.push(row)
    else groups.set(key, [row])
  }
  return groups
}

export async function cancelScheduledFunction(
  ctx: Pick<MutationCtx, "scheduler">,
  id: Id<"_scheduled_functions"> | null | undefined
): Promise<void> {
  if (id === null || id === undefined) return
  try {
    await ctx.scheduler.cancel(id)
  } catch {
    // A completed or concurrently cancelled schedule needs no further cleanup.
  }
}
