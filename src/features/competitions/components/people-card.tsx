import type { CompetitionPageData } from "@/features/shared/page-data"
import { CompetitionPeopleCardFields } from "@/features/competitions/competition-people-selectors"
import { OrganiserInviteButton } from "@/features/competitions/components/organiser-invite-button"
import { api } from "@/convex/_generated/api"
import { Can } from "@/features/auth"
import { useQuery } from "convex/react"
import { UserIcon } from "lucide-react"
import {
  PageCard,
  PageCardContent,
  PageCardFooter,
} from "@/components/page-card"
import { isFeatureEnabled } from "@/config/lib/organisation"

export function CompetitionPeopleCard({ comp }: { comp: CompetitionPageData }) {
  const wcaLoginConfigured = useQuery(
    api.wcaLogin.queries.wcaLoginConfigured,
    isFeatureEnabled("organiserInvites") ? {} : "skip"
  )

  const { _id: competitionId, peopleDetails: people } = comp

  return (
    <PageCard title="People" icon={<UserIcon className="size-4" />}>
      <PageCardContent className="flex-1">
        <CompetitionPeopleCardFields
          competitionId={competitionId}
          compLeadId={comp.people.compLead}
          leadDelegateId={comp.people.leadDelegate}
          organiserIds={comp.people.organisers}
          compLead={people.compLead}
          leadDelegate={people.leadDelegate}
          organisers={people.organisers}
        />
      </PageCardContent>
      <Can I="manage" a="Competition">
        {isFeatureEnabled("organiserInvites") && wcaLoginConfigured === true ? (
          <PageCardFooter>
            <OrganiserInviteButton competitionId={competitionId} />
          </PageCardFooter>
        ) : null}
      </Can>
    </PageCard>
  )
}
