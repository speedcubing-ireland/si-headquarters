import { z } from "zod"

export const requirementsUrl =
  "https://raw.githubusercontent.com/thewca/wca-documents/refs/heads/master/documents/policies/external/Competition%20Requirements.md"

export const regulationsUrl =
  "https://raw.githubusercontent.com/thewca/wca-regulations/official/wca-regulations.md"

const finding = z.strictObject({
  severity: z.enum(["error", "warning", "manual"]),
  title: z.string().trim().min(1).max(160),
  location: z.string().trim().min(1).max(200),
  evidence: z.string().trim().min(1).max(800),
  reference: z.string().trim().min(1).max(240),
  recommendation: z.string().trim().min(1).max(600),
})

// The same shape drives OpenRouter structured output and runtime validation.
export const preflightReport = z.strictObject({
  summary: z.string().trim().min(1).max(1000),
  findings: z.array(finding).max(40),
})
