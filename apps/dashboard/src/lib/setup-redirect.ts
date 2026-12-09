/**
 * Where the shell sends an Owner whose setup isn't finished. A domain picked
 * on the website (`?domain=&intent=`, "Use it for my business") rides along
 * so `/setup` can claim it instead of losing it on the redirect.
 */
export function setupRedirectPath(search: string | null | undefined) {
  const params = new URLSearchParams(search ?? "")
  const domain = params.get("domain")?.trim()
  const intent = params.get("intent")?.trim()
  if (!domain || !intent) return "/setup"
  const carry = new URLSearchParams({ domain, intent })
  return `/setup?${carry.toString()}`
}
