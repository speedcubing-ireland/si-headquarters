import { z } from "zod"

const jsonValue = z.json()
export type ParsedJson = z.infer<typeof jsonValue>
export type ParsedJsonRecord = Record<string, ParsedJson>

export function isParsedRecord(value: ParsedJson): value is ParsedJsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export function parseJson(text: string): ParsedJson | null {
  try {
    const result = jsonValue.safeParse(JSON.parse(text))
    return result.success ? result.data : null
  } catch {
    return null
  }
}
