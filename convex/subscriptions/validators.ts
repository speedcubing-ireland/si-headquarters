import { v } from "convex/values"
import { commentTargetRef } from "@/convex/utils"

export const subscribableObjectRef = commentTargetRef

export const subscriptionsFields = {
  userId: v.id("users"),
  object: subscribableObjectRef,
}
