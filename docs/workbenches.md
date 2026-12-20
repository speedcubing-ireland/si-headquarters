# Project workbenches

## Purpose and scope

A project can host a live view of recurring work across competitions. Its editors choose **Add workbench → Certificates** once. The entire project sees the attachment, with rows limited by each viewer’s competition access. The same competition can appear in several projects. Adding a workbench creates no tasks, reminders or scheduled jobs. Removing it asks for confirmation and leaves tasks, designs and orders intact.

## What the standard template actually tracks

| Board column          | Source                                                                                        | Interaction                                                                                                                                                                              |
| --------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Competition and start | Competition name and primary start date                                                       | Open the certificate details and follow the competition link. Show the start date or date TBC.                                                                                           |
| Design                | Competitions team’s `design-certificate` step in the Finance-owned `podium-certificates` flow | Generate or open the linked `canva.certificates` design. Confirm manual sharing before requesting review. A generated file alone never completes design.                                 |
| Approval              | Design task reviewers (Graphics by default) and override                                      | Distinguish waiting for submission, pending review, approved, overridden and review not required. Use existing reviewer actions and task detail for changes.                             |
| Order by              | Due date on `certificates-ordered`                                                            | Edit the task date inline in detail. Sort by deadline, with undated work last. The template supplies no deadline. The old 18-day scan window was never a supplier lead time.             |
| Ordered               | Finance’s `certificates-ordered` step                                                         | Require completed design and a current, completable order step. Record an external purchase once for one or more competitions. Retain supplier, optional reference, timestamp and actor. |

Use stable keys scoped to the competition and verify the parent relationship. Renames have no effect. Skip cancelled and completed competitions. Include undated and past active competitions so outstanding work remains visible. Omit competitions without the keyed flow. Flag incomplete flows and link to the source instead of guessing by label or name. Never treat cancellation as approval or purchase.

## Choosing competitions

Each row shows the competition, date and current certificate status. Tick the competitions to print together and choose **Review batch** to see their saved artwork. The arrow opens a single certificate. Once a batch is active, it replaces the picker. Choose **Edit batch** to add or remove competitions without changing the linked task or losing artwork. Recorded orders stay in their batch. Select a thumbnail to open the certificate, or the batch name to open its task.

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

Select up to 20 competitions. Choose **Review batch** to confirm
the exact members, task name, project phase, assignee and due date before
saving. The current phase and earliest known member order deadline are useful
defaults. Projects without a phase can still record orders directly.

The task appears at the end of the chosen phase. Its description links to the batch on the workbench, where each viewer sees the competitions they can access. **Create certificate blanks** copies the Canva template for competitions that still need artwork. **Download PDFs** includes existing designs even before approval. Only approved, eligible competitions can be included in an order.

Marking the project task done hides the batch. Returning the task to To do restores its competitions unless they were moved into another batch or the workbench was detached. Cancelling a batch releases the competitions permanently.

**Record order** records a purchase already placed externally. Keep each confirmation within one batch or select only unbatched competitions. Confirm the exact competition set, supplier and optional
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

Page through the indexed competition flows, filtering inaccessible competitions server-side. Load successive pages automatically so the picker includes all eligible competitions. Recheck attachment, project update access, competition permissions, task identity and eligibility in mutations. Use the task status engine, review mutations, integration runner and existing notifications. Validate selections as a unit so stale or unauthorised rows cannot cause partial purchases. Test renamed and missing tasks, access boundaries, cancellation, pending reviews, generation conflicts, mixed batches, phase ownership, deletion and reattachment.
