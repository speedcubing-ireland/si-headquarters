import { internalQuery } from "@/convex/_generated/server"
import {
  buildPrincipalForUserId,
  canAccessSponsorPortalAdminForUser,
  requireUserManagement,
  requireSocialMediaDashboardAccess,
  requireWca2faAccess,
} from "@/convex/permissions/principal"
import { v } from "convex/values"

export const assertUserManagement = internalQuery({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await requireUserManagement(ctx)
    return null
  },
})

export const canAccessSponsorPortalAdminForUserId = internalQuery({
  args: { userId: v.id("users") },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const principal = await buildPrincipalForUserId(ctx, args.userId)
    if (principal === null) {
      return false
    }
    return canAccessSponsorPortalAdminForUser(principal)
  },
})

export const assertWca2faAccess = internalQuery({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await requireWca2faAccess(ctx)
    return null
  },
})

export const assertSocialMediaDashboardAccess = internalQuery({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await requireSocialMediaDashboardAccess(ctx)
    return null
  },
})
