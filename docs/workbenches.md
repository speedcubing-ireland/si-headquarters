# Project workbenches

## Purpose and scope

A project can host a live view of recurring work across competitions. Its editors choose **Add workbench → Certificates** once. The entire project sees the attachment, with rows limited by each viewer’s competition access. The same competition can appear in several projects. Adding a workbench creates no tasks, reminders or scheduled jobs. Removing it asks for confirmation and leaves tasks, designs and orders intact.

## What the standard template actually tracks

| Board column          | Source                                                                                        | Interaction                                                                                                                                                                              |
| --------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Competition and start | Competition name and primary start date                                                       | Open the competition. Show days remaining, today, elapsed days or date TBC in the organisation’s time zone.                                                                              |
| Design                | Competitions team’s `design-certificate` step in the Finance-owned `podium-certificates` flow | Generate or open the linked `canva.certificates` design. Confirm manual sharing before requesting review. A generated file alone never completes design.                                 |
| Approval              | Design task reviewers (Graphics by default) and override                                      | Distinguish waiting for submission, pending review, approved, overridden and review not required. Use existing reviewer actions and task detail for changes.                             |
| Order by              | Due date on `certificates-ordered`                                                            | Edit the task date inline in detail. Highlight missing, overdue and imminent dates. The template supplies no deadline. The old 18-day scan window was never a supplier lead time.        |
| Ordered               | Finance’s `certificates-ordered` step                                                         | Require completed design and a current, completable order step. Record an external purchase once for one or more competitions. Retain supplier, optional reference, timestamp and actor. |

Use stable keys scoped to the competition and verify the parent relationship. Renames have no effect. Skip cancelled and completed competitions. Include undated and past active competitions so outstanding work remains visible. Omit competitions without the keyed flow. Flag incomplete flows and link to the source instead of guessing by label or name. Never treat cancellation as approval or purchase.

## Interaction design

- A full-width section on the project page opens directly on the live queue. Use the existing card, typography, focus, dialog and colour conventions. A compact header shows the count and removal control. Filter by attention, review, ready to order and ordered. Search by competition or supplier. Sort by start date with undated competitions last. Attention puts overdue orders first, followed by deadlines within seven days, missing dates and setup or generation failures.
- Desktop rows align milestones vertically for quick scanning. On narrow screens reflow each row into a labelled group with the same actions. Use text and symbols together. Name checkboxes and icon controls for assistive technology. Keep the selection count and actions close to the rows. Clear hidden selections when filters change.
- Open a competition’s detail without losing the list. Show source task links, design actions, reviewers, deadline and order. Preserve form input on failure and expose the reason. Show loading, empty, filtered-empty and read-only states explicitly.
- Limit batches to 20 competitions. Confirm the exact names before queuing Canva generation. Only idle or failed integrations with no existing output qualify. The task integration owns scheduling, timeout, errors and retries. A team member still shares the design and explicitly submits it. Manual designs remain possible without Canva.
- **Plan batch** is optional. Select competitions, choose the project phase (default to the current phase), and create one ordinary “Order batch certificates” task. Default its due date to the earliest known order deadline. Planning may precede approval. A project without a phase can still use direct order recording. Never create coordination tasks on attachment or page load.
- Show a planned batch link on each member. Recording the last outstanding order closes its coordination task in the same transaction or submits it to any reviewers added to that task. A manually completed coordination task never implies that purchases happened. Cancelling or deleting the planning task releases its reservation. An open plan reserves orders only while the project has the workbench attached. An order can be recorded directly without planning. Recording never sends anything to a supplier.
- Show order details across attached projects. A reopened order ceases to count as ordered. The final milestone is the purchase.

## Implementation and release checks

Store a bounded set of workbench IDs on each project. Use a typed frontend registry to mount lazy plugin components. Keep certificate reads and writes in the certificate plugin. Store only facts missing from core tasks in task-scoped workbench records. Remove these with the task. Avoid exposing another project’s planning task or supplier information to unauthorised viewers.

Page through the indexed competition flows, filtering inaccessible competitions server-side. Load successive pages automatically so the list can sort and search across them. Recheck attachment, project update access, competition permissions, task identity and eligibility in mutations. Use the task status engine, review mutations, integration runner and existing notifications. Validate selections as a unit so stale or unauthorised rows cannot cause partial purchases. Test renamed and missing tasks, access boundaries, cancellation, pending reviews, generation conflicts, mixed batches, phase ownership, deletion and reattachment.

Retire the scanner, run tables from the active schema, run APIs, cron and attention event. Preserve existing database history outside the active model. Before rollout export enabled certificate installation project IDs. Import those IDs with the internal migration after deployment. An explicit attachment choice wins on reruns. Disabled installations stay detached. Do not infer purchases from scan summaries. Let any old scheduled scan jobs finish before switching over. Keep the export for rollback.

## Existing installations

The following example targets the current development deployment. Use the same explicit deployment selection for export and import if operating on another environment. Skip the import on a fresh deployment.

1. Before upgrading, save the old installation list outside version control. Check for truncation and increase the limit if the export reaches it.

   ```sh
   mkdir -p data
   bunx convex data projectWorkflows --format jsonArray --limit 1000 > data/installations.json
   jq '[.[] | select(.enabled and .workflowId == "certificates.ordering") | .projectId] | unique' data/installations.json > data/certificate-projects.json
   ```

2. After deploying, preview the count in groups of up to 100. Verify the target deployment and count before applying. Run the preview again to confirm zero remaining imports.

   ```sh
   jq -c 'range(0;length;100) as $i | {projectIds: .[$i:$i+100], dryRun: true}' data/certificate-projects.json |
     while read -r args; do
       bunx convex run workbenches/mutations:importCertificateProjects "$args" || exit 1
     done
   ```

   To apply, use the same command with `dryRun: false`. Importing touches only projects with no explicit choice. Restore the prior application version and retain the original installation data if a rollback is needed.
