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
      model: "gemini-helium",
      thinkingLevel: "high",
      additionalChecks: [
        "Naming & locational identifiers: Review name, short name, and ID together (including sponsor additions or contract terms, year, and lowercase articles/prepositions like by, the, with, of, in, for, to, and, at, on, a, an). Flag ambiguous, distant, abbreviated (e.g. 'KK'), or generic/unqualified locational identifiers (e.g. 'Coole', 'Rebel', 'The Cats', 'Royal County'). Note past approval or a local nickname alone does not guarantee WCAT approval. Check town-vs-nearby-city choices.",
        "Venue & pins: Check venue details, address clarity, and neutral/official-residence pin exceptions where relevant. For multi-location competitions (such as simultaneous FMC), verify separate venues, schedules, per-location Delegates, and that capacity is not incorrectly applied as a single-venue cap.",
        "Main event: Check main event wording against the event list, rounds, advancement, and championship rules (policy 9.1.6: only 3x3x3 Cube for Main Championships; none for Quiet/FMC Championships). Ask for confirmation and clear explanation when an unexpected main event (such as 3BLD) is chosen.",
        "Registration, payments & deadlines: Confirm payment instructions match the fee and payment integration (including Stripe where applicable). Check refund, waiting list, and event-change policy wording for contradictions with structured dates. Remind delegates to communicate announcement/opening times in UTC (never local time alone) and leave buffer beyond :00 seconds for coordinated announcements. Note religious observance/Shabbat requests are ineligible for spot-hold exceptions (Policy 6.1.4.2.3).",
        "Guests, qualifications & restrictions: Compare guest and spectator wording (including companion-only wording) against guests_enabled, guest_entry_status, guests_per_registration_limit, and fees. Confirm qualification requirements (Policy 5.1) and event restrictions (e.g. Favourites format) are clearly explained and accurate.",
        "Tabs, templates & links: Check scoretaking software against live results and groups links (especially ILR vs WCA Live, and external groups links alongside ILR). Flag leftover template text (e.g. unoffered events like Multi-Blind or Square-1, previous competition names/years), typos, missing FAQ question prefixes, missing WCA account creation or regulation links, image-only tabs lacking accessible text, and suspicious or placeholder Discord/external invites (never claim to have visited links).",
        "Sponsors, charity & logo rights: Check sponsorship links/copy against Policy 9 (no specific product/service ads or endorsements, no competing speedcubing leagues), charity disclosures against Policy 10, and flag any mention of joke or potentially copyrighted logos for website use.",
        "Schedule & Multi-Blind: Review round coverage, overlaps, and cutoffs in later rounds/finals (permitted, but generally not recommended). For Multi-Blind, verify puzzle submission slot placement before attempts, conflicts with One-Handed or 3x3-using events between submission and attempt, and remind delegates to verify the early puzzle submission checkbox (not exposed in the API).",
        "WCAT process (only when directly triggered by the data): Note 24-48 hour votes for event restrictions, extra queue margin on Friday/weekend submissions when timing is tight, explicit notes and listing eligibility for pre-registered organizers/delegates (<=20% cap per Policy 6.2.2.1), Senior Delegate approval for Lead Delegate changes, and avoiding bumping WCAT threads within 48 hours as it resets queue position.",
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
