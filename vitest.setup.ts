process.env.SITE_URL ??= "http://localhost:5173"
process.env.SPONSOR_SITE_URL ??= "http://localhost:5174"
process.env.RESEND_TEST_MODE ??= "true"

process.env.CONVEX_SITE_URL ??= "http://localhost:3210"
process.env.DISCORD_BOT_TOKEN ??= "test-discord-bot-token"
process.env.DISCORD_ACTION_SECRET ??= "test-discord-action-secret"
process.env.DEPLOYMENT_CONTEXT ??= "production"

const originalFetch = globalThis.fetch.bind(globalThis)
let nextMessageId = 1

globalThis.fetch = async (
  input: string | URL | Request,
  init?: RequestInit
): Promise<Response> => {
  const url = input instanceof Request ? input.url : input.toString()
  if (!url.includes("discord.com/api")) {
    return originalFetch(input, init)
  }
  if (url.endsWith("/users/@me/channels")) {
    return Response.json({ id: "test-discord-channel" })
  }
  if (url.includes("/channels/") && url.includes("/messages")) {
    const method =
      init?.method ?? (input instanceof Request ? input.method : "GET")
    if (method === "POST" && url.endsWith("/messages")) {
      return Response.json({ id: `test-message-${String(nextMessageId++)}` })
    }
    return new Response(null, { status: 204 })
  }
  return new Response(null, { status: 404 })
}
