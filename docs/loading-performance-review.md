# Loading performance review

## Backend follow-up, 19 December 2026

A sample of 1,000 production log entries before these changes included five uncached Home executions at 277–372 ms and 1,140–1,142 document reads each. Subtask views took 182–272 ms for 122 reads. The sample contained no board execution. Neither development nor production showed a Convex Insights threshold alert over 72 hours. Function times exclude network and rendering, and parallel executions overlap.

### Local comparison before the final cleanup

Measured the same seed against commit `9506feeb` and the revised readers after a local backfill using `convex-test`. One competition has ten phases of ten to-do tasks each. The viewer belongs to all nine built-in teams and is assigned to the ten tasks in the first phase. Those tasks share one label. The first phase is current. The detail case opens one of the assigned tasks, which has no children.

| Core query group                         | Convex queries before → after | Documents read before → after | Database queries before → after | Result JSON characters before → after |
| ---------------------------------------- | ----------------------------: | ----------------------------: | ------------------------------: | ------------------------------------: |
| Signed-in navigation                     |                         3 → 1 |                       76 → 19 |                         44 → 11 |                         1,622 → 1,609 |
| My Tasks and saved views                 |                         3 → 2 |                      190 → 54 |                         64 → 26 |                       17,078 → 13,603 |
| Board with a required first-phase filter |                         1 → 1 |                      151 → 43 |                         30 → 22 |                      134,151 → 13,601 |
| All Tasks board                          |                         1 → 1 |                     151 → 142 |                         30 → 29 |                     134,151 → 101,351 |
| Task details, dependencies and children  |                         9 → 2 |                      255 → 46 |                        169 → 38 |                         3,176 → 2,948 |
| Competition details, phases and tasks    |                         7 → 2 |                     314 → 163 |                        774 → 80 |                      120,167 → 85,409 |
| Home                                     |                         1 → 1 |                     152 → 132 |                         33 → 21 |                        18,449 → 5,189 |

Convex can batch several subscriptions into one network request. The query column counts logical subscriptions. Each query ran separately as the viewer with `ctx.runQuery` inside a fresh test transaction. The table sums `ctx.meta.getTransactionMetrics()` and `JSON.stringify(result).length` for each group. JSON length varies slightly with generated timestamps and excludes protocol framing and compression. The fixture measures backend work. Production latency still needs verification after deployment.

- Navigation includes the viewer, permissions and sidebar teams. The My Tasks group includes the board, saved views and the previous viewer-only chip query. The two other board cases measure the board alone. The older board applied the phase filter in the browser after receiving 100 rows. Both versions display ten matching rows.
- Task details include the page root, properties, parent, reviewers, reminders, nudge eligibility, watch state, blockers and subtasks. Competition details include the page root, properties, people, progress, phase editor, watch state and subtasks. Comments, updates, integrations and other independent widgets are excluded from both comparisons.
- The large membership count amplifies savings from sharing authorization. Other viewers and task distributions will differ. A single Convex query can still issue many database queries, including indexed lookups returning no documents.

### What the indexes changed

The first pass combined subscriptions and shared data within each query. That left two expensive operations. My Tasks still read every task to check an array, and competition trees performed up to five relationship lookups per task, even for empty results.

| Local measurement                                          | First pass | With indexes |
| ---------------------------------------------------------- | ---------: | -----------: |
| My Tasks and saved views, documents read                   |        134 |           54 |
| My Tasks and saved views, bytes read                       |     42,762 |       10,932 |
| Competition page, database queries                         |        530 |           80 |
| Competition page, documents read                           |        163 |          163 |
| Full-access Home, all 100 tasks active, documents read     |        132 |          132 |
| Full-access Home, new standard competition, documents read |         68 |           31 |

The last row uses a separate fixture with one standard competition, a competition manager and 38 of 40 tasks in future backlog. Comparing the same template with and without the future-phase shortcut, Home used 23 database queries instead of 20 and read about 10 KB instead of 28 KB. A compound index orders each phase by stored status, intent status and due date. When both ends have the same manual backlog status and no date, every task between them does too. Home can skip that future phase. Earlier phases can be overdue without dates. Active or dated phases still load in full, and dependencies in skipped phases resolve on demand.

- My Tasks uses one assignment row per distinct user and task to find phases. Task documents remain authoritative for assignment and access. Home and All Tasks can also find participant-only tasks by user and team ownership or review. Private root summaries still require root access.
- Phase indexes group reviews, overrides, labels and incoming blockers. Scoped boards also read outgoing edges to find tasks with dependents in other phases. Home and subtask trees skip that second lookup. Readers keep the complete sibling group for flow status. A phase with many unrelated siblings can still be expensive.
- This adds storage and transactional work on writes. Creation, template expansion, assignment changes, moves of entire subtrees and deletion maintain the derived rows. Moving a tree or backfilling it reads each task's relationships. Keeping the metadata on existing rows increases the bytes read by broad queries. In the 100-task fixture All Tasks grew from 44,159 to 47,179 database bytes after indexing.

### Participant reads after cleanup

A separate local regression fixture has 60 tasks across two phases, one reviewer per task and a viewer who can review just one task. The other 59 tasks share a different phase. With the same code and data before and after the local backfill, Home went from 65 document reads to 7, and All Tasks went from 124 to 6. Both returned identical results. The test allows fewer than 15 reads for each query. These counts describe the restricted viewer in this fixture. Full-access users still load broader data.

### Task pages and templates, 20 December 2026

A local fixture gives a task 40 children with different reviewer teams and one shared open blocker. It opens the parent’s child list and one child’s header separately. Both return identical data before and after the local backfill. The test also checks the child list after a partial batch.

| Query                 | Database queries before → after backfill | Documents read before → after backfill |
| --------------------- | ---------------------------------------: | -------------------------------------: |
| Parent’s related work |                                 212 → 13 |                              126 → 143 |
| Child’s page header   |                                 131 → 13 |                               87 → 104 |

For an indexed task, the reader checks up to 16 direct children or siblings. Below 16 it reuses that complete group. At 16 it attempts to load the phase, falling back to parent lookups above 200 tasks. The probe and phase read can fetch the same documents twice and include unrelated work. Headers only preload reviews for sibling status. Trees load labels and incoming blockers as well. The dependency card still resolves both directions for the open task.

Before removing board-only fields, the same child list needed 292 database queries, 166 document reads and roughly 28,500 JSON characters. The revised response is about 20,000 characters. Inline rows return open blocker names, while boards add dependency filters and pending reviewer teams. The frontend shares one set of typed field bindings for task edits.

Applying the standard template to an empty competition went from 81 database queries and 58 document reads to 43 and 20 in a local test. Each application now looks up a given user or team once across all phases. Template and manual creation share reviewer and blocker writes. Adding a dependency enforces the existing read limit of 50 incoming and 50 outgoing links per task. Retrying an existing link at the limit succeeds.

### Changes and tradeoffs

- A single session reader resolves the active viewer, permissions and navigation. Team authorization reuses the loaded memberships, including custom teams. My Tasks can start before that session finishes. Restoring a saved view skips the temporary default board.
- A required single phase or competition filter uses an existing index. Team boards expand only matching phases for hierarchy context. Authorization still selects individual tasks, and blockers in other phases resolve on demand. Inline rows omit detail-only status and review fields. Home uses the viewer’s loaded memberships and task IDs for classification. It skips assignee profiles, reviewer team names, labels and subtask summaries. It resolves blocker counts only for active tasks in the current phase of a readable competition or project.
- Home, task boards and subtask trees use one parent reference. Rows contain a task name and ID once, and the UI formats progress from the counts. Home and boards use a discriminated project or competition reference. Assignee counts and the first visible profile come from the returned arrays.
- Project cards use one scope-aware query. The parent picker loads one authorized list per scope and filters it locally. Changing the selected parent no longer restarts that query.
- The task header shares one access check and status loader across its cards. A second query loads dependencies and either flow steps or subtasks. Comments and integrations start in parallel with the header. Project and competition pages share people and watch data and derive the phase editor and direct-task progress from the tree. Independent comments, updates and project workflows start alongside the page root.
- A root with up to 200 tasks loads the tree in one indexed read. Larger roots repeat the bounded read per phase. A phase with over 200 tasks falls back to per-parent traversal. The probes add document reads on large trees. Complete, indexed trees share relationship data across rows. The 200-direct-child limit remains in place.
- Updates load the author's profile and viewer-specific reactions together. Workflow cards fetch only the most recent indexed run, fixing stale status after 20 runs. Workflow definitions and organiser invitations load on opening their controls. Calendar joins and independent Google and WCA report requests run concurrently.
- Home, task lists, project cards and the calendar use the existing live query cache for revisits. Idle subscriptions can stay active for up to 60 seconds with a 32-entry limit. This can increase background reads during edits. Combined query results also rerun when any of their inputs change. Long task lists defer offscreen editors while leaving task links available.
- Manual and template creation share one task insert. Assignment changes from the app and Discord update the task and its assignment rows in one transaction. Template blocker links use the task ID and phase recorded at insertion. A duplicate task key anywhere in a template now fails the transaction because blocker references span phases.
- Creating a task checks the selected parent against the requested scope without assembling the picker. A regression test compares the allowed parents with the picker for both project and task views, including a second project the same user can edit.

### Initial frontend bundle

The sidebar registry imported competition-only sponsor and WCA components on every route. Navigation now contains only route metadata and icons. The competition route imports the property rows, and the sponsor and winning bid share one subscription. Local production builds before and after this split referenced 22 and 13 JavaScript files respectively from the entry script and module preload tags in the generated HTML. Their total minified size fell from 943 KB to 759 KB, or 295 KB to 235 KB with each file gzipped separately. Route-specific imports, styles and fonts are excluded. This comparison measures the bundle split alone.

### Verification and rollout

The local tests compare task pages, boards, Home and trees across a dry run, a partial batch, resumption and a repeated backfill. They also exercise the component scheduler, private participant roles, moves, deletion, templates, dependencies, overdue work and query budgets. The 201-task fixture spans two phases and uses fewer than 30 database queries after backfill. An oversized single phase retains nested rows.

**No live backfill was run.** The following commands are for a later rollout on a chosen deployment. Confirm the CLI target first. The commands below use the configured development deployment by default.

1. Coordinate the backend and frontend release. The backend accepts existing documents without phase keys or a task version, but clients must use the new query contracts. Check external callers and plan for open tabs running older bundles. Project lists now call `projects/queries:listCards` with a scope. The task parent query accepts only `scope`. Home, board, task and subtask payloads have changed. Task ordering uses only `reorderTaskSections`. The old `setTaskOrder` and `reorderTasks` mutations were removed. Deploy the schema, migrations component, writers and readers together, followed by the matching frontend.
2. Run `bunx convex run tasks/migrations:backfillTaskIndexes '{"dryRun":true}'` in a test deployment. The component rolls back the batch and may log sample documents. Restrict access to those logs.
3. Start or resume with `bunx convex run tasks/migrations:backfillTaskIndexes`. The component saves progress in batches of ten. Check `bunx convex run --component migrations lib:getStatus` and `bunx convex run tasks/migrations:ready`. If a batch exceeds limits, resume with a smaller `batchSize`.
4. Assignment discovery and participant discovery switch when no unversioned task remains. A scoped board or subtask tree can use phase relationships independently once all tasks it loaded are versioned. An interrupted migration keeps the original read paths available. The readiness check tracks version coverage. It cannot detect direct edits that bypass the writers.
5. To pause, use `bunx convex run --component migrations lib:cancel '{"name":"tasks/migrations:backfillTaskIndexes"}'`. To roll back the reader optimization, retain the expanded schema and index-maintaining writers. Use readers that preserve the frontend contracts. Older readers must use the new compound indexes or have their original project scope, task phase and reviewer indexes restored first. Avoid reverting to a schema that rejects already migrated documents. After fixing any writer that bypassed index maintenance, keep the old readers active during a full repair with `bunx convex run tasks/migrations:backfillTaskIndexes '{"reset":true}'`. Verify results before re-enabling indexed readers.

After deployment, compare cold and warm visits separately for All Tasks, saved phase views, My Tasks, a competition and Home. Record time to usable rows, uncached function durations, documents and bytes read, response size and subscription reruns during edits.

## Earlier review, 7 October 2026

The original review covered Home, competition detail, task detail, global and team task lists, the competition calendar and their Convex readers.

### Findings and changes

| Surface                                    | Previous cost                                                                                                                                                         | Change                                                                                                                                                                                                            |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Home                                       | Loaded task trees from inaccessible roots before filtering, scanned every phase and subscription, and hydrated labels/subtask summaries for tasks that never appeared | Load live-root status context, apply canonical root/participant access, read only the viewer's task subscriptions, and initially hydrate only selected actions. The December reader skips this hydration entirely |
| Home work counts                           | Each competition/project scanned the entire task row array                                                                                                            | Group tasks by owner once, then count each owner's rows; the counting pass is linear in owners plus tasks                                                                                                         |
| Task board flow positions                  | Each flow child rebuilt status views for every sibling                                                                                                                | Reuse the already-built views for the entire sibling group; this removes the quadratic sibling-status work                                                                                                        |
| Team tasks                                 | Downloaded and hydrated the global task board, then filtered by team in React                                                                                         | Use the task owner index, authorize individual rows, retain complete sibling context, and hydrate only readable team-owned rows                                                                                   |
| My Tasks                                   | Downloaded and hydrated everyone's tasks before applying the preset                                                                                                   | Derive the viewer on the server, identify affected roots, retain complete hierarchy context, and hydrate only assigned rows                                                                                       |
| Status-constrained task views              | Hydrated and sent completed/future rows which the view would immediately discard                                                                                      | Push mandatory status constraints ahead of hydration, using effective status including flow positions; OR views retain broad queries                                                                              |
| Competition calendar                       | Scanned every phase and repeatedly fetched the same leads/organisers across competitions                                                                              | Fetch only distinct referenced current phases and cache user lookup promises for the duration of the query                                                                                                        |
| Competition/task detail                    | Properties and people/details requests waited for the page-root response                                                                                              | Start essential card queries and the competition subtask query alongside the page-root query, then pass their results into the content components                                                                 |
| Competition/task subtask trees             | Each sibling waited for the previous sibling's descendants and display joins                                                                                          | Resolve independent sibling branches concurrently and flatten in the original order                                                                                                                               |
| Task integration picker                    | Subscribed to available integrations on every page visit                                                                                                              | Load options when the picker opens, with explicit loading/empty states                                                                                                                                            |
| Competition sponsor picker                 | Loaded the sponsor administration list on each page visit solely to populate an editing dropdown                                                                      | Subscribe only while the dropdown is open; retain the current sponsor label from the competition property query                                                                                                   |
| Sponsor backend imports                    | Plain email copy formatting imported the React Email/Tailwind renderer into sponsor and contact readers                                                               | Put text formatting in a dependency-light module used by copy generation; keep renderer exports compatible                                                                                                        |
| Competition creation                       | The closed creation dialog subscribed to templates and all users on the calendar page                                                                                 | Fetch these only while the creation dialog is open, with a loading state for templates                                                                                                                            |
| Task breadcrumbs                           | Read the task again immediately after authorization loaded it                                                                                                         | Reuse the authorized task document                                                                                                                                                                                |
| Project access                             | Read membership rows before checking a volunteer's unconditional access to global projects                                                                            | Perform the unconditional check first; membership-based checks still apply to other scopes                                                                                                                        |
| Long task lists, kanban cards and subtasks | Browser laid out and painted every offscreen row                                                                                                                      | Use `content-visibility: auto` with remembered intrinsic-size estimates, while keeping all rows in the document                                                                                                   |

Live subscriptions, task status rules, saved views, and cross-root blocker resolution remain in use. Scoped boards now explicitly preserve global creation order. Task read permissions match the task page, including participants without root read access; private root summaries remain excluded. The October changes alone required no migration.

The task list pushes only constraints that every result must satisfy. Filters using “match any” cannot safely push one field independently. Overlay edits still use the loaded rows and do not trigger a new board request on every interaction. Named filter chips continue resolving entity names independently of the loaded board rows.

### Verification and evidence

- Convex CLI insights reported no production deployment health issues in the previous 72 hours. This is a health signal, not a page-latency benchmark.
- A 40-task regression fixture verifies that the summary pass queries neither labels nor label assignments. Hydrating one selected row performs one task-label-assignment query and one label document read, and produces the same row as full hydration.
- Scoped-board tests compare team results with filtering the full board, including parent context and completed/current/future flow siblings. An explicit status test ensures a future step with stored `to-do` status is excluded from the effective `to-do` results.
- A participant-access matrix checks assignees, user/team owners and user/team reviewers across private competition and project roots. Task page, board and Home agree; unrelated tasks and private root summaries remain excluded. It covers custom team memberships and combined team/assignment scope. The board keeps its labels while Home returns only the action fields.
- An interleaved fixture spanning two competitions and one project verifies that global, team, viewer-assignment and combined/status-constrained boards retain identical creation order.
- Query-filter tests cover conjunction, OR, multiple assignees, negation, and contradictory status filters.
- Parallel-child-query tests ensure a missing competition still renders its empty page and child errors surface after the parent exists.
- Existing home, calendar, nested-task, review, status, blocker, and access tests exercise the shared readers.
- Validation: all four typecheck projects, Oxlint, format check, the production build, and all tests across 137 files pass.

### October production baseline

Read production completion logs from `oceanic-scorpion-563`, including the user's visits on 7 October 2026 at 06:24–06:25 Europe/Dublin. These are individual Convex execution times on the existing deployed code, including database work. They exclude network transit, client waterfalls and browser rendering; parallel function times must not be added together as page latency. The capture contained 393 completion events and no task-board execution, so the task list has no runtime baseline here.

| Query                              | Execution | Documents read | Read payload | Returned payload |
| ---------------------------------- | --------: | -------------: | -----------: | ---------------: |
| Home `dashboard/queries:getHome`   |  465.6 ms |          1,258 |    454.5 KiB |          5.5 KiB |
| Competition subtasks, first visit  |  293.8 ms |            115 |     42.2 KiB |         28.1 KiB |
| Competition subtasks, second visit |  477.3 ms |            255 |    110.2 KiB |         76.5 KiB |
| Competition calendar               |  132.0 ms |            148 |     32.1 KiB |         11.3 KiB |
| Sponsor administration list        |  361.0 ms |             27 |      7.1 KiB |          0.5 KiB |
| Task page root                     |   62.8 ms |             25 |      6.3 KiB |          0.3 KiB |
| Task details                       |   95.3 ms |             23 |      5.3 KiB |          0.8 KiB |
| Task reviewers                     |  201.6 ms |             21 |      4.5 KiB |          0.1 KiB |
| Task properties                    |  216.2 ms |             26 |      6.2 KiB |          1.4 KiB |
| Task blockers                      |  221.1 ms |             21 |      4.5 KiB |         <0.1 KiB |
| Attached task integrations         |  228.4 ms |             21 |      4.5 KiB |         <0.1 KiB |
| Task flow                          |  257.3 ms |             28 |      6.5 KiB |          2.3 KiB |

The sponsor list spent 335.8 ms in user JavaScript despite its small read set. Tracing imports found `sponsors → email copy → email design → @react-email/components`. Removing that rendering dependency from copy generation reduced a local Bun bundle of the unchanged sponsor query entrypoint from 1,748,998 bytes / 648 modules to 999,129 bytes / 576 modules (42.9% fewer bytes). This supports module initialization as a contributor; it is not a measured production execution improvement. A subsequent cached sponsor query returned in 0 ms, which illustrates why an isolated warm visit cannot establish the uncached cost.

The typecheck script also now propagates a failure from any of its four parallel projects. Previously the final shell `wait` could return success after an earlier project failed.

## Remaining scaling costs

For users with access to all tasks, All Tasks and broad OR filters still read full task trees and relationships. Home still reads all reviewer, override and blocker rows for these users. Active phases for full-access users can dominate its cost. Template phase probes add queries when future work has already started. The calendar retains unscheduled and out-of-year competitions.

If the live measurements show the unfiltered board dominating, the next design to evaluate is server-side pagination with equivalent global filters, ordering and grouping. For Home, measure the share of relationship reads before introducing maintained summaries. No end-to-end speedup in milliseconds has been measured on the changed backend.

## Reference

The review follows [Convex's guidance on indexes and broad collections](https://docs.convex.dev/understanding/best-practices/), alongside the repository's generated Convex guidelines and performance skills.
