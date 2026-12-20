import { afterEach, beforeEach, vi } from "vitest"

interface FakeConvexTimersOptions {
  /** Also fake `Date` so tests can pin the clock with `vi.setSystemTime`. */
  fakeDate?: boolean
}

/**
 * convex-test runs scheduled functions with real timers by default. Fake the
 * timer APIs in suites that trigger scheduling so functions only run when a
 * test explicitly advances timers, and no timers leak past the test.
 *
 * This is installed per suite rather than in vitest.setup.ts because some
 * suites intentionally wait on real timers. Only setTimeout is faked unless
 * `fakeDate` is requested, so tests keep using the real clock by default.
 */
export function installFakeConvexTimers(
  options: FakeConvexTimersOptions = {}
): void {
  const toFake: ("Date" | "setTimeout" | "clearTimeout")[] =
    options.fakeDate === true
      ? ["Date", "setTimeout", "clearTimeout"]
      : ["setTimeout", "clearTimeout"]

  beforeEach(() => {
    vi.useFakeTimers({ toFake })
  })

  afterEach(() => {
    vi.clearAllTimers()
    vi.useRealTimers()
  })
}
