import { z } from "zod"

export const requirementsUrl =
  "https://raw.githubusercontent.com/thewca/wca-documents/refs/heads/master/documents/policies/external/Competition%20Requirements.md"

export const regulationsUrl =
  "https://raw.githubusercontent.com/thewca/wca-regulations/official/wca-regulations.md"

export const PREFLIGHT_CATEGORIES = [
  "naming",
  "venue",
  "events",
  "schedule",
  "registration",
  "tabs",
  "policy",
] as const

export type PreflightCategory = (typeof PREFLIGHT_CATEGORIES)[number]

export const PREFLIGHT_WCA_AREAS = [
  "edit",
  "events",
  "schedule",
  "tabs",
  "none",
] as const

export type PreflightWcaArea = (typeof PREFLIGHT_WCA_AREAS)[number]

export const PREFLIGHT_FINDING_SOURCES = ["auto", "ai"] as const

export type PreflightFindingSource = (typeof PREFLIGHT_FINDING_SOURCES)[number]

const findingDescriptions = {
  severity:
    "Use error only for a clear breach of an applicable requirement or demonstrable contradiction; warning for likely mistakes and recommendations; manual for material checks that require human verification.",
  category: "Primary preflight area this finding belongs to.",
  wcaArea:
    "Which WCA competition editor page fixes or verifies this finding: edit (main competition settings, including main event and Information), events, schedule, tabs, or none.",
  title: "Short, specific action-oriented headline (ideally under 70 chars).",
  location:
    "Concise exact field, event, round code, or exact competition tab title (e.g. 'Groups tab', 'T-shirts tab'; never just 'Tabs').",
  evidence:
    "One crisp plain-English sentence stating the observed fact (readable dates, no raw API field names or ISO timestamps; don't repeat the title).",
  reference:
    "Exact policy section/item, verbatim WCA Regulation (Articles 1, 9, A1a, H), or additional check name.",
  recommendation:
    "One concrete, actionable fix or verification step (include exact suggested value when applicable).",
  summary:
    "At most 2 short plain-English sentences (target under 240 chars): overall readiness verdict and top blockers.",
} as const

// Schema sent to Gemini's constrained-decoding engine: intentionally omits
// array/string length bounds (large maxItems blows up the grammar state
// machine and minLength/maxLength are ignored). Bounds are enforced by Zod
// via `aiPreflightReport` after parsing.
export const geminiPreflightReport = z.strictObject({
  summary: z.string().describe(findingDescriptions.summary),
  findings: z.array(
    z.strictObject({
      severity: z
        .enum(["error", "warning", "manual"])
        .describe(findingDescriptions.severity),
      category: z
        .enum(PREFLIGHT_CATEGORIES)
        .describe(findingDescriptions.category),
      wcaArea: z
        .enum(PREFLIGHT_WCA_AREAS)
        .describe(findingDescriptions.wcaArea),
      title: z.string().describe(findingDescriptions.title),
      location: z.string().describe(findingDescriptions.location),
      evidence: z.string().describe(findingDescriptions.evidence),
      reference: z.string().describe(findingDescriptions.reference),
      recommendation: z.string().describe(findingDescriptions.recommendation),
    })
  ),
})

export const aiPreflightFinding = z.strictObject({
  severity: z
    .enum(["error", "warning", "manual"])
    .describe(findingDescriptions.severity),
  category: z.enum(PREFLIGHT_CATEGORIES).describe(findingDescriptions.category),
  wcaArea: z.enum(PREFLIGHT_WCA_AREAS).describe(findingDescriptions.wcaArea),
  title: z.string().trim().min(1).max(160).describe(findingDescriptions.title),
  location: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .describe(findingDescriptions.location),
  evidence: z
    .string()
    .trim()
    .min(1)
    .max(800)
    .describe(findingDescriptions.evidence),
  reference: z
    .string()
    .trim()
    .min(1)
    .max(240)
    .describe(findingDescriptions.reference),
  recommendation: z
    .string()
    .trim()
    .min(1)
    .max(600)
    .describe(findingDescriptions.recommendation),
})

// Runtime-validated AI output (server stamps `source: "ai"`).
export const aiPreflightReport = z.strictObject({
  summary: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .describe(findingDescriptions.summary),
  findings: z.array(aiPreflightFinding).max(40),
})

export const preflightFinding = aiPreflightFinding.extend({
  source: z.enum(PREFLIGHT_FINDING_SOURCES).optional(),
})

export type PreflightFinding = z.infer<typeof preflightFinding>
export type AiPreflightFinding = z.infer<typeof aiPreflightFinding>

// Stored/display report schema. New fields remain optional on Convex validators
// so previously saved reports stay valid.
export const preflightReport = z.strictObject({
  summary: z.string().trim().min(1).max(1000),
  findings: z.array(preflightFinding).max(60),
  passedChecks: z.array(z.string().trim().min(1).max(160)).max(30).optional(),
})

export type PreflightReport = z.infer<typeof preflightReport>
