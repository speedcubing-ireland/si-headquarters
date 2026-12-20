import { describe, expect, expectTypeOf, test } from "vitest"
import {
  defineOrganisationConfig,
  type LoginProviderConfig,
  organisationConfigSchema,
} from "./organisation-schema"
import { createOrganisationAccessors } from "./organisation-accessors"
import organisationConfig from "../organisation-config"

function cloneConfig() {
  return organisationConfigSchema.parse(structuredClone(organisationConfig))
}

describe("organisation configuration", () => {
  test("accepts the default organisation manifest", () => {
    expect(organisationConfigSchema.parse(organisationConfig)).toEqual(
      organisationConfig
    )
  })

  test("keeps configured provider ids as literal types", () => {
    const providers = [
      { id: "wca-staff", audience: "staff", label: "WCA Staff" },
      {
        id: "google",
        audience: "staff",
        label: "Google",
        hostedDomain: "example.com",
      },
    ] as const satisfies readonly LoginProviderConfig[]

    type ProviderId = (typeof providers)[number]["id"]

    expectTypeOf<ProviderId>().toExtend<LoginProviderConfig["id"]>()
    expectTypeOf<ProviderId>().not.toEqualTypeOf<LoginProviderConfig["id"]>()
    expectTypeOf<ProviderId>().not.toEqualTypeOf<string>()
  })

  test("preflight requires both WCA integration and a review configuration", () => {
    const config = cloneConfig()
    config.wca = {
      countryIso2: "IE",
      scheduleTemplateCompetitionId: "Test2100",
    }
    config.features.wcaIntegration = true
    expect(createOrganisationAccessors(config).preflightConfig).toBeUndefined()
    config.wca.preflight = {
      model: "gemini-helium",
      thinkingLevel: "high",
      additionalChecks: [],
    }
    expect(createOrganisationAccessors(config).preflightConfig).toEqual(
      config.wca.preflight
    )
    config.features.wcaIntegration = false
    expect(createOrganisationAccessors(config).preflightConfig).toBeUndefined()
  })

  test("rejects invalid preflight thinking levels", () => {
    const config = cloneConfig()
    const result = organisationConfigSchema.safeParse({
      ...config,
      wca: {
        ...config.wca,
        preflight: {
          model: "gemini-helium",
          thinkingLevel: "ultra",
          additionalChecks: [],
        },
      },
    })
    expect(result.success).toBe(false)
  })

  test("accepts a minimal feature set", () => {
    const config = cloneConfig()
    config.features = {
      google: false,
      canva: false,
      discord: false,
      sponsors: false,
      socialMedia: false,
      records: false,
      wcaIntegration: false,
      wca2fa: false,
      organiserInvites: false,
      refunds: false,
      events: false,
    }
    config.auth.providers = config.auth.providers.filter(
      (provider) => provider.audience === "staff"
    )
    expect(() => defineOrganisationConfig(config)).not.toThrow()
  })

  test("rejects a wca block without a competition country", () => {
    // Required rather than optional: unset, it would silently disable the WCA
    // sync's "registration closed" milestone while the sync reported success.
    const { countryIso2, ...wcaWithoutCountry } = cloneConfig().wca ?? {}
    void countryIso2

    const result = organisationConfigSchema.safeParse({
      ...cloneConfig(),
      wca: wcaWithoutCountry,
    })

    expect(result.success).toBe(false)
  })

  test("rejects a malformed competition country", () => {
    const result = organisationConfigSchema.safeParse({
      ...cloneConfig(),
      wca: { ...cloneConfig().wca, countryIso2: "ireland" },
    })

    expect(result.success).toBe(false)
  })

  test("rejects duplicate providers", () => {
    const config = cloneConfig()
    const providers = config.auth.providers
    config.auth.providers = [...providers, ...providers]
    expect(() => defineOrganisationConfig(config)).toThrow(
      /Duplicate login provider/
    )
  })

  test("rejects unknown features", () => {
    const config = cloneConfig()
    const result = organisationConfigSchema.safeParse({
      ...config,
      features: { ...config.features, timeTravel: true },
    })
    expect(result.success).toBe(false)
  })

  test("requires WCA login when organiser invites are enabled", () => {
    const config = cloneConfig()
    config.features = { ...config.features, organiserInvites: true }
    config.auth.providers = config.auth.providers.filter(
      (provider) => provider.id !== "wca"
    )
    expect(() => defineOrganisationConfig(config)).toThrow(/require the WCA/)
  })

  test("requires WCA integration when organiser invites are enabled", () => {
    const config = cloneConfig()
    config.features = {
      ...config.features,
      organiserInvites: true,
      wcaIntegration: false,
    }
    expect(() => defineOrganisationConfig(config)).toThrow(
      /require WCA integration/
    )
  })

  test("requires WCA config when records are enabled", () => {
    const config = cloneConfig()
    config.features = {
      ...config.features,
      google: false,
      wcaIntegration: false,
      organiserInvites: false,
      events: false,
    }
    config.auth.providers = config.auth.providers.filter(
      (provider) => provider.id !== "wca"
    )
    delete config.wca

    const result = organisationConfigSchema.safeParse(config)

    expect(result.success).toBe(false)
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([["wca"]])
  })

  test("requires the social media feature when records are enabled", () => {
    const config = cloneConfig()
    const result = organisationConfigSchema.safeParse({
      ...config,
      features: { ...config.features, socialMedia: false, records: true },
    })

    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.path).toEqual(["features", "records"])
  })

  test("requires sponsorship config when sponsors are enabled", () => {
    const config = cloneConfig()
    config.features = { ...config.features, sponsors: true }
    delete config.sponsorship
    delete config.contacts.sponsorshipTeamEmail
    delete config.contacts.sponsorshipTeamName
    expect(() => defineOrganisationConfig(config)).toThrow(
      /require sponsorship configuration/
    )
  })

  test("rejects sponsor config missing required fields at the type level", () => {
    const invalid = {
      organisation: { name: "X", productName: "X" },
      branding: { notificationFooterText: "X", faviconPath: "/f.png" },
      regional: {
        locale: "en-GB",
        timeZone: "Europe/London",
        timeZoneLabel: "London",
        reminderHour: 8,
      },
      contacts: {},
      features: {
        google: false,
        canva: false,
        discord: false,
        sponsors: true,
        socialMedia: false,
        records: false,
        wcaIntegration: true,
        wca2fa: false,
        organiserInvites: false,
        refunds: false,
        events: false,
      },
      auth: {
        providers: [{ id: "wca-staff", audience: "staff", label: "X" }],
      },
    } as const

    expect(() =>
      // @ts-expect-error sponsors:true requires sponsorship + contacts fields
      defineOrganisationConfig(invalid)
    ).toThrow(/require sponsorship configuration/)
  })

  test("requires schedule transfer config when Google and WCA integration are enabled", () => {
    const config = cloneConfig()
    config.features = {
      ...config.features,
      google: true,
      wcaIntegration: true,
    }
    delete config.wca
    expect(() => defineOrganisationConfig(config)).toThrow(
      /requires WCA configuration/
    )
  })

  test("requires Google and WCA integration when events are enabled", () => {
    const config = cloneConfig()
    config.features = {
      ...config.features,
      events: true,
      google: false,
    }
    expect(() => defineOrganisationConfig(config)).toThrow(
      /Events require Google and WCA integration/
    )
  })

  test("allows omitting sponsor and schedule transfer config when features are disabled", () => {
    expect(() =>
      defineOrganisationConfig({
        organisation: { name: "UKCA", productName: "UKCA Panel" },
        branding: {
          notificationFooterText: "UKCA Panel",
          faviconPath: "/favicon.png",
        },
        regional: {
          locale: "en-GB",
          timeZone: "Europe/London",
          timeZoneLabel: "London",
          reminderHour: 8,
        },
        contacts: {},
        features: {
          google: false,
          canva: false,
          discord: false,
          sponsors: false,
          socialMedia: false,
          records: false,
          wcaIntegration: true,
          wca2fa: false,
          organiserInvites: false,
          refunds: false,
          events: false,
        },
        auth: {
          providers: [
            {
              id: "wca-staff",
              audience: "staff",
              label: "UKCA Volunteer (WCA)",
            },
          ],
        },
      })
    ).not.toThrow()
  })

  test("accepts wca-staff: 'staff' as the sole provider", () => {
    expect(() =>
      defineOrganisationConfig({
        organisation: { name: "Test Org", productName: "Test Product" },
        branding: {
          notificationFooterText: "Test Product",
          faviconPath: "/favicon.png",
        },
        regional: {
          locale: "en-GB",
          timeZone: "Europe/London",
          timeZoneLabel: "London",
          reminderHour: 8,
        },
        contacts: {
          sponsorshipTeamEmail: "sponsor@example.com",
          sponsorshipTeamName: "Sponsor Team",
        },
        sponsorship: {
          portalName: "Test Sponsor Portal",
          productionHost: "sponsors.example.com",
          defaultCurrency: "GBP",
        },
        wca: {
          scheduleTemplateCompetitionId: "TestTemplate2100",
          countryIso2: "GB",
        },
        features: {
          google: false,
          canva: false,
          discord: false,
          sponsors: false,
          socialMedia: false,
          records: false,
          wcaIntegration: false,
          wca2fa: false,
          organiserInvites: false,
          refunds: false,
          events: false,
        },
        auth: {
          providers: [
            { id: "wca-staff", audience: "staff", label: "WCA Staff" },
          ],
        },
      })
    ).not.toThrow()
  })
})
