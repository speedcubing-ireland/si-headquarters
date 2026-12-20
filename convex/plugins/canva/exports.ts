"use node"

import { v } from "convex/values"
import { internal } from "@/convex/_generated/api"
import { action } from "@/convex/_generated/server"
import { unknownErrorMessage } from "@/convex/integrations/errorPayload"
import { resolveValidServiceToken } from "@/convex/integrations/tokens"
import {
  CanvaMissingScopeError,
  fetchCanvaDesignMetadata,
  fetchCanvaDesignPage,
  fetchCanvaDesignPages,
  runCanvaPdfExportJob,
  type CanvaDesignPageInfo,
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
          id: v.nullable(v.string()),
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
        pages: CanvaDesignPageInfo[]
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
    projectId: v.id("projects"),
    flowId: v.id("tasks"),
    expectedDesignId: v.string(),
    expectedPageNumber: v.number(),
    expectedPageId: v.optional(v.string()),
  },
  returns: v.union(
    v.object({
      success: v.literal(true),
      url: v.string(),
      filename: v.string(),
    }),
    v.object({
      success: v.literal(false),
      reviewPage: v.boolean(),
      message: v.string(),
    })
  ),
  handler: async (
    ctx,
    args
  ): Promise<
    | { success: true; url: string; filename: string }
    | { success: false; reviewPage: boolean; message: string }
  > => {
    const design = await ctx.runQuery(
      internal.plugins.certificates.queries.loadCertificatePdfPage,
      { projectId: args.projectId, flowId: args.flowId }
    )
    if (design === null) {
      return {
        success: false,
        reviewPage: true,
        message: "This certificate no longer has a design you can export.",
      }
    }
    const { designId, pageNumber, pageId } = design
    if (
      designId !== args.expectedDesignId ||
      pageNumber !== args.expectedPageNumber ||
      pageId !== (args.expectedPageId ?? null)
    ) {
      return {
        success: false,
        reviewPage: true,
        message:
          "The saved design or PDF page changed. Review it before exporting.",
      }
    }

    try {
      const accessToken = await resolveValidServiceToken(ctx, "canva")
      const metadata = await fetchCanvaDesignMetadata(
        accessToken,
        designId
      ).catch(() => null)
      if (
        metadata?.pageCount !== undefined &&
        pageNumber > metadata.pageCount
      ) {
        return {
          success: false,
          reviewPage: true,
          message: `Page ${String(pageNumber)} is no longer in Canva. Choose a new PDF page in certificate details.`,
        }
      }
      if (pageId !== null) {
        const page = await fetchCanvaDesignPage(
          accessToken,
          designId,
          pageNumber
        )
        if (page?.id !== pageId) {
          return {
            success: false,
            reviewPage: true,
            message:
              "Canva could not verify the saved artwork at this page. Review the page before exporting.",
          }
        }
      }
      const { urls } = await runCanvaPdfExportJob(accessToken, {
        designId,
        pageNumber,
        quality: "pro",
      })
      return {
        success: true,
        url: urls[0],
        filename: safePdfFilename(metadata?.title ?? "certificate", pageNumber),
      }
    } catch (caught) {
      return {
        success: false,
        reviewPage: false,
        message:
          caught instanceof CanvaMissingScopeError
            ? "Canva needs to be reconnected before this PDF can be exported."
            : unknownErrorMessage(caught, { includeConvexError: true }),
      }
    }
  },
})
