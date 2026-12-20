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

## Certificate queue

The project opens on a single responsive list. Use competition start dates to
orient the list and the separate order-by dates to signal urgency. Use the
standard list, selection, status, and dialog controls. Search and filters affect
the queue, not access to existing print batches.

Competition details hold the artwork, approval and order actions. Use the
existing task integration to generate or link a design, confirm sharing, and
request approval. A generated PDF does not satisfy the design or order step.

Choose the Canva page in competition details. Downloads show the saved page
without editing it. If the selection is unsaved, stale or unavailable, return
to details instead of downloading different artwork. A preview must not pass a
generic design cover off as the selected page. When Canva supplies a stable
page ID, saving the page also saves that ID. A changed ID at the saved page
position requires reselecting the artwork rather than downloading a different
page. Older selections and designs without page IDs use the saved page number.

## Plan and record print orders

**Create print batch** is optional. Select up to 20 competitions and confirm
the exact members, task name, project phase, assignee and due date before
saving. The current phase and earliest known member order deadline are useful
defaults. Projects without a phase can still record orders directly.

Each print batch has one ordinary project task. Open the batch or its project
task to see where work went and what remains. Batch membership is independent
of filters on the queue. Resolve member names and purchase details using each
viewer's access rather than copying that information onto a more widely visible
task. Do not represent a permission-limited view as the whole batch.

**Record order** records a purchase already placed externally; it does not
contact suppliers. Confirm the exact competition set, supplier and optional
reference. An order for a subset keeps the other members outstanding. If the
last outstanding order can close or submit the coordination task for review,
use the existing task status rules. If the task is blocked, retain the
purchase record and leave the task open with its blocker. A manually completed
project task is not evidence that an order was placed.

Cancelling or deleting the planning task releases its reservation without
removing purchases already recorded. Detaching the workbench also releases
its reservations; reattaching it does not revive them. Reopening an order
restores outstanding work without making an old receipt evidence of a new
purchase.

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
