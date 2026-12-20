"use node"

import { v } from "convex/values"
import { internal } from "@/convex/_generated/api"
import { action } from "@/convex/_generated/server"
import { unknownErrorMessage } from "@/convex/integrations/errorPayload"
import { resolveValidServiceToken } from "@/convex/integrations/tokens"
import {
  CanvaMissingScopeError,
  fetchCanvaDesignMetadata,
  fetchCanvaDesignPages,
  runCanvaPdfExportJob,
} from "@/convex/plugins/canva/helpers"

function safePdfFilename(title: string, pageNumber: number) {
  const base = title
    .trim()
    .replace(/[^A-Za-z0-9._ -]+/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 80)
  return `${base || "certificate"}-p${String(pageNumber)}.pdf`
}

export const getDesignPages = action({
  args: { id: v.id("taskIntegrations") },
  returns: v.union(
    v.object({
      success: v.literal(true),
      pageCount: v.nullable(v.number()),
      pages: v.array(
        v.object({
          pageNumber: v.number(),
          thumbnailUrl: v.nullable(v.string()),
        })
      ),
    }),
    v.object({
      success: v.literal(false),
      missingScope: v.boolean(),
      message: v.string(),
    })
  ),
  handler: async (
    ctx,
    args
  ): Promise<
    | {
        success: true
        pageCount: number | null
        pages: { pageNumber: number; thumbnailUrl: string | null }[]
      }
    | { success: false; missingScope: boolean; message: string }
  > => {
    const design: { designId: string } | null = await ctx.runQuery(
      internal.plugins.canva.mutations.loadDesignForThumbnailRefresh,
      { integrationRowId: args.id }
    )
    if (design === null) {
      return {
        success: false,
        missingScope: false,
        message: "No Canva design linked.",
      }
    }
    try {
      const accessToken = await resolveValidServiceToken(ctx, "canva")
      const pages = await fetchCanvaDesignPages(accessToken, design.designId)
      return { success: true, pageCount: pages.length, pages }
    } catch (caught) {
      return {
        success: false,
        missingScope: caught instanceof CanvaMissingScopeError,
        message: unknownErrorMessage(caught, { includeConvexError: true }),
      }
    }
  },
})

export const exportPdf = action({
  args: {
    id: v.id("taskIntegrations"),
    pageNumber: v.number(),
    quality: v.optional(v.union(v.literal("pro"), v.literal("regular"))),
  },
  returns: v.union(
    v.object({
      success: v.literal(true),
      urls: v.array(v.string()),
      filename: v.string(),
    }),
    v.object({
      success: v.literal(false),
      missingScope: v.boolean(),
      message: v.string(),
    })
  ),
  handler: async (
    ctx,
    args
  ): Promise<
    | { success: true; urls: string[]; filename: string }
    | { success: false; missingScope: boolean; message: string }
  > => {
    const design: { designId: string } | null = await ctx.runQuery(
      internal.plugins.canva.mutations.loadDesignForThumbnailRefresh,
      { integrationRowId: args.id }
    )
    if (design === null) {
      return {
        success: false,
        missingScope: false,
        message: "This task does not have a linked Canva design to export.",
      }
    }
    try {
      const accessToken = await resolveValidServiceToken(ctx, "canva")
      const [metadata, result] = await Promise.all([
        fetchCanvaDesignMetadata(accessToken, design.designId).catch(() => ({
          title: "certificate",
        })),
        runCanvaPdfExportJob(accessToken, {
          designId: design.designId,
          pageNumber: args.pageNumber,
          quality: args.quality ?? "pro",
        }),
      ])
      return {
        success: true,
        urls: result.urls,
        filename: safePdfFilename(metadata.title, args.pageNumber),
      }
    } catch (caught) {
      return {
        success: false,
        missingScope: caught instanceof CanvaMissingScopeError,
        message: unknownErrorMessage(caught, { includeConvexError: true }),
      }
    }
  },
})
