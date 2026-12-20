import { describe, expect, test } from "vitest"
import { deriveDependencyStatuses } from "./dependency"

describe("deriveDependencyStatuses", () => {
  test("returns no-dependencies when task has no blocker relationships", () => {
    expect(
      deriveDependencyStatuses(
        { isBlocked: false, hasDependents: false },
        "to-do"
      )
    ).toEqual(["no-dependencies"])
  })

  test("returns blocked when task has open incoming blockers", () => {
    expect(
      deriveDependencyStatuses(
        { isBlocked: true, hasDependents: false },
        "to-do"
      )
    ).toEqual(["blocked"])
  })

  test("returns blocking when open task has outgoing blocker edges", () => {
    expect(
      deriveDependencyStatuses(
        { isBlocked: false, hasDependents: true },
        "in-progress"
      )
    ).toEqual(["blocking"])
  })

  test("returns both blocked and blocking when task is simultaneously blocking others and blocked itself", () => {
    expect(
      deriveDependencyStatuses(
        { isBlocked: true, hasDependents: true },
        "to-do"
      )
    ).toEqual(["blocked", "blocking"])
  })

  test("returns no-dependencies when all incoming blockers are resolved", () => {
    expect(
      deriveDependencyStatuses(
        { isBlocked: false, hasDependents: false },
        "in-progress"
      )
    ).toEqual(["no-dependencies"])
  })

  test("returns no-dependencies for a terminal-complete task even if it has outgoing blocker edges", () => {
    expect(
      deriveDependencyStatuses(
        { isBlocked: false, hasDependents: true },
        "done"
      )
    ).toEqual(["no-dependencies"])
  })

  test("returns no-dependencies for a cancelled task even if it has outgoing blocker edges", () => {
    expect(
      deriveDependencyStatuses(
        { isBlocked: false, hasDependents: true },
        "cancelled"
      )
    ).toEqual(["no-dependencies"])
  })

  test("a completed task that is also blocked returns only blocked (not blocking)", () => {
    expect(
      deriveDependencyStatuses({ isBlocked: true, hasDependents: true }, "done")
    ).toEqual(["blocked"])
  })
})
