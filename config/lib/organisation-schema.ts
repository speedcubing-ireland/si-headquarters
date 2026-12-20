import { z } from "zod"

export const FEATURE_IDS = [
  "google",
  "canva",
  "discord",
  "sponsors",
  "socialMedia",
  "records",
  "wcaIntegration",
  "wca2fa",
  "organiserInvites",
  "refunds",
  "events",
] as const

export type FeatureId = (typeof FEATURE_IDS)[number]

const nonEmptyString = z.string().trim().min(1)

export const ORGANISATION_LOCALES = ["en-GB", "en-IE"] as const
export type OrganisationLocale = (typeof ORGANISATION_LOCALES)[number]
const organisationLocaleSchema = z.enum(ORGANISATION_LOCALES)

const featureSchemaShape = {
  google: z.boolean(),
  canva: z.boolean(),
  discord: z.boolean(),
  sponsors: z.boolean(),
  socialMedia: z.boolean(),
  records: z.boolean(),
  wcaIntegration: z.boolean(),
  wca2fa: z.boolean(),
  organiserInvites: z.boolean(),
  refunds: z.boolean(),
  events: z.boolean(),
} satisfies Record<FeatureId, z.ZodBoolean>

const featureSchema = z.object(featureSchemaShape).strict()

export type FeatureConfig = z.infer<typeof featureSchema>

export const scheduleTransferEnabled = (features: FeatureConfig) =>
  features.google && features.wcaIntegration

export const sponsorshipEnabled = (features: FeatureConfig) => features.sponsors

/** Features that send email through Resend and so need its API key. */
export const emailEnabled = (features: FeatureConfig) =>
  features.sponsors || features.records

// This provider must have the hostedDomain, this is what gates users when logging in not any of our own checks
// (i.e. any user with their company email can make an account)
const googleProviderSchema = z
  .object({
    id: z.literal("google"),
    audience: z.literal("staff"),
    label: nonEmptyString,
    hostedDomain: nonEmptyString,
  })
  .strict()

// This provider requires users to be already existing in the database (via the invite system)
const wcaProviderSchema = z
  .object({
    id: z.literal("wca"),
    audience: z.literal("organiser"),
    label: nonEmptyString,
  })
  .strict()

// This provider requires users to be already existing in the database (via manual addition)
const wcaStaffProviderSchema = z
  .object({
    id: z.literal("wca-staff"),
    audience: z.literal("staff"),
    label: nonEmptyString,
  })
  .strict()

export const loginProviderSchema = z.discriminatedUnion("id", [
  googleProviderSchema,
  wcaStaffProviderSchema,
  wcaProviderSchema,
])

export type LoginProviderConfig = z.infer<typeof loginProviderSchema>

const sponsorshipSchema = z
  .object({
    portalName: nonEmptyString,
    productionHost: nonEmptyString,
    defaultCurrency: nonEmptyString,
  })
  .strict()

// Walkthrough videos are hosted wherever the organisation already keeps them
// (an unlisted YouTube or Vimeo upload, say) rather than uploaded here — the
// app has no file storage, and a screencast is not worth introducing one for.
// This goes straight into an iframe `src`, so it must be the host's embed URL
// (`youtube.com/embed/<id>`), not the share link you get from the share button.
const helpSchema = z
  .object({
    gettingStartedVideoUrl: z.url(),
  })
  .strict()

export const PREFLIGHT_THINKING_LEVELS = [
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
] as const

export type PreflightThinkingLevel = (typeof PREFLIGHT_THINKING_LEVELS)[number]

const wcaSchema = z
  .object({
    scheduleTemplateCompetitionId: nonEmptyString,
    preflight: z
      .strictObject({
        model: nonEmptyString,
        thinkingLevel: z.enum(PREFLIGHT_THINKING_LEVELS).optional(),
        additionalChecks: z.array(nonEmptyString),
      })
      .optional(),
    // Two-letter country the organisation runs competitions in. Lets the phase
    // sync pull local competitions' registration dates in one public request
    // instead of one per competition. Required rather than optional: an unset
    // value would silently disable the "registration closed" milestone while
    // the sync still reported success.
    countryIso2: z
      .string()
      .trim()
      .regex(/^[A-Z]{2}$/, "Must be a two-letter uppercase ISO 3166-1 code."),
  })
  .strict()

function requireConfig(
  ctx: z.RefinementCtx,
  value: string | object | undefined | null,
  path: (string | number)[],
  message: string
): void {
  if (
    value === undefined ||
    value === null ||
    (typeof value === "string" && value === "")
  ) {
    ctx.addIssue({
      code: "custom",
      message,
      path,
    })
  }
}

export const organisationConfigSchema = z
  .object({
    organisation: z
      .object({
        name: nonEmptyString,
        productName: nonEmptyString,
      })
      .strict(),

    branding: z
      .object({
        notificationFooterText: nonEmptyString,
        faviconPath: z.string().trim().startsWith("/"),
      })
      .strict(),

    regional: z
      .object({
        locale: organisationLocaleSchema,
        timeZone: nonEmptyString,
        timeZoneLabel: nonEmptyString,
        reminderHour: z.number().int().min(0).max(23),
      })
      .strict(),

    contacts: z
      .object({
        sponsorshipTeamEmail: z.email().optional(),
        sponsorshipTeamName: nonEmptyString.optional(),
      })
      .strict(),

    sponsorship: sponsorshipSchema.optional(),

    help: helpSchema.optional(),

    wca: wcaSchema.optional(),

    features: featureSchema,

    auth: z
      .object({
        providers: z.array(loginProviderSchema),
      })
      .strict(),
  })
  .strict()
  .superRefine((config, ctx) => {
    const providerIds = new Set<string>()

    for (const [index, provider] of config.auth.providers.entries()) {
      if (providerIds.has(provider.id)) {
        ctx.addIssue({
          code: "custom",
          message: `Duplicate login provider: ${provider.id}`,
          path: ["auth", "providers", index, "id"],
        })
      }

      providerIds.add(provider.id)
    }

    if (
      !config.auth.providers.some((provider) => provider.audience === "staff")
    ) {
      ctx.addIssue({
        code: "custom",
        message: "At least one staff login provider is required.",
        path: ["auth", "providers"],
      })
    }

    if (config.features.organiserInvites && !providerIds.has("wca")) {
      ctx.addIssue({
        code: "custom",
        message: "Organiser invites require the WCA login provider.",
        path: ["features", "organiserInvites"],
      })
    }

    if (config.features.organiserInvites && !config.features.wcaIntegration) {
      ctx.addIssue({
        code: "custom",
        message: "Organiser invites require WCA integration.",
        path: ["features", "organiserInvites"],
      })
    }

    if (
      config.features.events &&
      (!config.features.google || !config.features.wcaIntegration)
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Events require Google and WCA integration.",
        path: ["features", "events"],
      })
    }

    if (scheduleTransferEnabled(config.features)) {
      requireConfig(
        ctx,
        config.wca,
        ["wca"],
        "Schedule transfer requires WCA configuration."
      )

      requireConfig(
        ctx,
        config.wca?.scheduleTemplateCompetitionId,
        ["wca", "scheduleTemplateCompetitionId"],
        "Schedule transfer requires a WCA schedule template competition ID."
      )
    }

    if (config.features.records) {
      if (!config.features.socialMedia) {
        ctx.addIssue({
          code: "custom",
          message: "Records require the social media feature.",
          path: ["features", "records"],
        })
      }

      requireConfig(
        ctx,
        config.wca,
        ["wca"],
        "Records require WCA configuration."
      )
    }

    if (sponsorshipEnabled(config.features)) {
      requireConfig(
        ctx,
        config.contacts.sponsorshipTeamEmail,
        ["contacts", "sponsorshipTeamEmail"],
        "Sponsor features require a sponsorship team email."
      )

      requireConfig(
        ctx,
        config.contacts.sponsorshipTeamName,
        ["contacts", "sponsorshipTeamName"],
        "Sponsor features require a sponsorship team name."
      )

      requireConfig(
        ctx,
        config.sponsorship,
        ["sponsorship"],
        "Sponsor features require sponsorship configuration."
      )
    }
  })

export type OrganisationConfig = z.infer<typeof organisationConfigSchema>

type ReadonlyDeep<T> = T extends (...args: never[]) => infer Return
  ? (...args: never[]) => Return
  : T extends readonly (infer Value)[]
    ? readonly ReadonlyDeep<Value>[]
    : T extends object
      ? { readonly [Key in keyof T]: ReadonlyDeep<T[Key]> }
      : T

export type OrganisationConfigDefinition = ReadonlyDeep<OrganisationConfig>

export interface SponsorshipConfigRequirements {
  contacts: { sponsorshipTeamEmail: string; sponsorshipTeamName: string }
  sponsorship: NonNullable<OrganisationConfig["sponsorship"]>
}

export interface ScheduleTransferConfigRequirements {
  wca: NonNullable<OrganisationConfigDefinition["wca"]>
}

export interface RecordsConfigRequirements {
  wca: NonNullable<OrganisationConfigDefinition["wca"]>
}

// `object` is the intersection identity for a config (Config & object = Config),
// so disabled features add no requirements. The constraint only fires for
// literal-`true` flags, i.e. real `as const` manifests.
type FeatureConfigRequirements<F extends FeatureConfig> =
  (F["sponsors"] extends true ? SponsorshipConfigRequirements : object) &
    (F["records"] extends true ? RecordsConfigRequirements : object) &
    (F["google"] extends true
      ? F["wcaIntegration"] extends true
        ? ScheduleTransferConfigRequirements
        : object
      : object)

// When organiserInvites is enabled, enforce that the wca auth provider is present.
type OrganiserInvitesAuthRequirements<
  Config extends OrganisationConfigDefinition,
> = Config["features"]["organiserInvites"] extends true
  ? Extract<Config["auth"]["providers"][number], { id: "wca" }> extends never
    ? {
        auth: {
          providers: readonly [
            ...Config["auth"]["providers"],
            Extract<LoginProviderConfig, { id: "wca" }>,
          ]
        }
      }
    : object
  : object

export function defineOrganisationConfig<
  const Config extends OrganisationConfigDefinition,
>(
  config: Config &
    FeatureConfigRequirements<Config["features"]> &
    OrganiserInvitesAuthRequirements<Config>
): Config {
  organisationConfigSchema.parse(config)
  return config
}
