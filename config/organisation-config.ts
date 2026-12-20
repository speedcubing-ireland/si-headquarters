import {
  defineOrganisationConfig,
  type OrganisationConfigDefinition,
} from "./lib/organisation-schema"

// This non-secret manifest is the only file an organisation fork should need to
// edit. OAuth secrets and API credentials remain in the deployment environment.
const organisationConfig = {
  organisation: {
    name: "Speedcubing Ireland",
    productName: "Headquarters",
  },
  branding: {
    notificationFooterText: "SI Headquarters",
    faviconPath: "/favicon.png",
  },
  regional: {
    locale: "en-IE",
    timeZone: "Europe/Dublin",
    timeZoneLabel: "Dublin",
    reminderHour: 8,
  },
  contacts: {
    sponsorshipTeamEmail: "sponsorship@speedcubingireland.com",
    sponsorshipTeamName: "Sponsorship Team",
  },
  sponsorship: {
    portalName: "Speedcubing Ireland Sponsor Portal",
    productionHost: "sponsors.speedcubingireland.com",
    defaultCurrency: "EUR",
  },
  help: {
    gettingStartedVideoUrl: "https://www.youtube.com/embed/NOPMOq2mAP0",
  },
  wca: {
    scheduleTemplateCompetitionId: "IrelandTemplate2100",
    countryIso2: "IE",
    preflight: {
      model: "~z-ai/glm-latest:free",
      additionalChecks: [
        "Check the name, short name and ID together, including sponsor changes, year, articles and prepositions (by, the, with). Flag ambiguous, distant, abbreviated or generic location references for review. A nickname or past approval alone is inconclusive.",
        "Check city whitespace, address, venue details and pin placement. Compare the main pin in degrees to the schedule in microdegrees. For multiple locations, check separate venues and schedules, neutral pins where appropriate, and how capacity is applied.",
        "Check the main event against the event list, rounds, advancement and championship exceptions. Ask for confirmation of an unexpected choice such as 3BLD or an unexplained omission.",
        "Check registration, payment integration (including Stripe where relevant), payment instructions, refunds and deadlines. Calculate the 48-hour announcement interval in UTC, allowing for summer time and a buffer for coordinated announcements. If unannounced, use now only as the earliest possible announcement.",
        "Compare guest and spectator wording, companion restrictions, limits and fees. Check that event restrictions and qualification requirements are clearly explained.",
        "Compare the selected scoretaking software with live results and groups links, especially integrated live results (ILR) versus WCA Live. Look for stale competition references, template text about unoffered events such as Multi-Blind or Square-1, typos, missing FAQ questions, relevant regulation and account links, suspicious Discord invites and possible logo rights issues.",
        "Match every round to scheduled activities and dates, checking stage coverage, overlaps, advancement, time limits and cutoffs. Later-round or final cutoffs deserve review even when permitted. Check apparently empty stages with the delegates.",
        "For Multi-Blind, look for a dedicated puzzle submission slot before attempts, clashes with One-Handed or other events, and the early submission setting. This includes checks that other events using the 3x3 cube won't occur in the time between submission and the attempt. Ask for manual confirmation when the setting or use of a shared slot is unclear.",
        "Only where relevant, prompt delegates to verify pre-registration eligibility and notes for listed organisers or delegates, lead delegate changes, special registration requests, and approval of restrictions. Allow time for votes and weekend queues. Avoid bumping a WCAT thread within 48 hours as it resets queue position.",
      ],
    },
  },
  features: {
    google: true,
    canva: true,
    discord: true,
    sponsors: true,
    socialMedia: true,
    records: true,
    wcaIntegration: true,
    wca2fa: true,
    organiserInvites: true,
    refunds: true,
    events: true,
  },
  auth: {
    providers: [
      {
        id: "google",
        audience: "staff",
        label: "Speedcubing Ireland Volunteer (GSuite)",
        hostedDomain: "speedcubingireland.com",
      },
      {
        id: "wca",
        audience: "organiser",
        label: "External Organiser (WCA)",
      },
    ],
  },
} as const satisfies OrganisationConfigDefinition

export default defineOrganisationConfig(organisationConfig)
