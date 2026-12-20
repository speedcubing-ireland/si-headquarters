"use node"

import { v } from "convex/values"
import { internal } from "@/convex/_generated/api"
import { action, type ActionCtx } from "@/convex/_generated/server"
import type { Id } from "@/convex/_generated/dataModel"
import { resolveValidServiceToken } from "@/convex/integrations/tokens"
import {
  fetchCanvaDesignMetadata,
  fetchCanvaDesignPage,
  fetchCanvaThumbnailUrl,
  parseCanvaDesignUrl,
} from "@/convex/plugins/canva/helpers"

const THUMBNAIL_REFRESH_AFTER_MS = 14 * 60 * 1000

const canvaDesignCandidate = v.object({
  designId: v.string(),
  designUrl: v.string(),
  title: v.string(),
  thumbnailUrl: v.optional(v.string()),
})

async function validateDesignCandidate(
  ctx: ActionCtx,
  args: {
    id: Id<"taskIntegrations">
    designUrl: string
  }
) {
  await ctx.runQuery(internal.access.authorize.assertTaskIntegrationAccess, {
    integrationRowId: args.id,
  })

  const parsed = parseCanvaDesignUrl(args.designUrl)
  const accessToken = await resolveValidServiceToken(ctx, "canva")
  const metadata = await fetchCanvaDesignMetadata(accessToken, parsed.designId)
  return {
    designId: parsed.designId,
    designUrl: parsed.designUrl,
    title: metadata.title,
    thumbnailUrl: metadata.thumbnailUrl,
  }
}

export const validateDesign = action({
  args: {
    id: v.id("taskIntegrations"),
    designUrl: v.string(),
  },
  returns: canvaDesignCandidate,
  handler: async (ctx, args) => {
    return await validateDesignCandidate(ctx, args)
  },
})

export const linkDesign = action({
  args: {
    id: v.id("taskIntegrations"),
    designUrl: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const design = await validateDesignCandidate(ctx, args)

    await ctx.runMutation(
      internal.plugins.canva.mutations.applyLinkedCanvaDesign,
      {
        integrationRowId: args.id,
        designId: design.designId,
        designUrl: design.designUrl,
      }
    )
    return null
  },
})

export const refreshThumbnail = action({
  args: {
    id: v.id("taskIntegrations"),
    pageNumber: v.optional(v.number()),
    pageId: v.optional(v.string()),
  },
  returns: v.union(
    v.object({
      success: v.literal(true),
      thumbnailUrl: v.string(),
      refreshAfterMs: v.number(),
    }),
    v.object({ success: v.literal(false), message: v.string() })
  ),
  handler: async (
    ctx,
    args
  ): Promise<
    | { success: true; thumbnailUrl: string; refreshAfterMs: number }
    | { success: false; message: string }
  > => {
    const design: { designId: string } | null = await ctx.runQuery(
      internal.plugins.canva.mutations.loadDesignForThumbnailRefresh,
      { integrationRowId: args.id }
    )
    if (design === null) {
      return {
        success: false,
        message: "This integration does not have a Canva design to preview.",
      }
    }

    const accessToken = await resolveValidServiceToken(ctx, "canva")
    const page =
      args.pageNumber === undefined
        ? null
        : await fetchCanvaDesignPage(
            accessToken,
            design.designId,
            args.pageNumber
          )
    if (args.pageId !== undefined && page?.id !== args.pageId)
      return {
        success: false,
        message:
          "The saved page changed. Review the design in certificate details.",
      }
    const thumbnailUrl =
      args.pageNumber === undefined
        ? await fetchCanvaThumbnailUrl(accessToken, design.designId)
        : page?.thumbnailUrl
    if (thumbnailUrl == null) {
      return {
        success: false,
        message:
          args.pageNumber !== undefined
            ? `Canva did not provide a preview for page ${String(args.pageNumber)}.`
            : "Canva did not provide a thumbnail.",
      }
    }
    return {
      success: true,
      thumbnailUrl,
      refreshAfterMs: THUMBNAIL_REFRESH_AFTER_MS,
    }
  },
})
