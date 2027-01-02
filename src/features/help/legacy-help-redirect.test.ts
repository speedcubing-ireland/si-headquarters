import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router"
import { describe, expect, it } from "vitest"
import { redirectLegacyHelpHash } from "@/features/help/legacy-help-redirect"
import { Route as HelpIndexRoute } from "@/routes/help/index"

/**
 * The help routes as the app lays them out, with no components. A redirect
 * done during render never runs here, so these fail if the legacy redirect is
 * moved back into the page, which is what once made topic links hang.
 */
function helpRouter(initialEntry: string) {
  const root = createRootRoute()
  const help = createRoute({ getParentRoute: () => root, path: "/help" })
  const index = createRoute({
    getParentRoute: () => help,
    path: "/",
    beforeLoad: redirectLegacyHelpHash,
  })
  const section = createRoute({
    getParentRoute: () => help,
    path: "$section",
  })

  return createRouter({
    routeTree: root.addChildren([help.addChildren([index, section])]),
    history: createMemoryHistory({ initialEntries: [initialEntry] }),
    // The test environment has no window, which the router would otherwise
    // take for server rendering; these tests are about client navigation.
    isServer: false,
  })
}

async function landOn(initialEntry: string) {
  const router = helpRouter(initialEntry)
  await router.load()
  const { pathname, hash } = router.state.location
  return { router, pathname, hash }
}

describe("legacy /help#<topic> links", () => {
  it("are redirected before the /help/ route loads, not while it renders", () => {
    expect(HelpIndexRoute.options.beforeLoad).toBe(redirectLegacyHelpHash)
  })

  it("leaves the overview alone when there is no hash", async () => {
    expect(await landOn("/help")).toMatchObject({
      pathname: "/help",
      hash: "",
    })
  })

  it("sends an old topic link to its section page, keeping the topic", async () => {
    expect(
      await landOn("/help#getting-started--starting-a-competition")
    ).toMatchObject({
      pathname: "/help/getting-started",
      hash: "getting-started--starting-a-competition",
    })
  })

  it("sends an old section link to its section page", async () => {
    expect(await landOn("/help#records")).toMatchObject({
      pathname: "/help/records",
      hash: "",
    })
  })

  it("lets a topic link from the overview settle on its section", async () => {
    const { router } = await landOn("/help")
    let navigations = 0
    const unsubscribe = router.subscribe("onBeforeNavigate", () => {
      navigations++
    })

    await router.navigate({
      to: "/help/$section",
      params: { section: "getting-started" },
      hash: "getting-started--starting-a-competition",
    })
    unsubscribe()

    expect(router.state.location).toMatchObject({
      pathname: "/help/getting-started",
      hash: "getting-started--starting-a-competition",
    })
    expect(router.state.status).toBe("idle")
    expect(navigations).toBe(1)
  })
})
