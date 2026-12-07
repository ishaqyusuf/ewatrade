const TOKEN = /^[A-Za-z0-9_-]{43}$/

function customerChatHost() {
  return (
    process.env.EXPO_PUBLIC_CUSTOMER_CHAT_HOST?.trim().toLowerCase() ||
    "chat.ewatrade.com"
  )
}

/**
 * Shopping code token from `https://<chat host>/s/<token>` or
 * `ewatrade://s/<token>`; null for anything else.
 */
export function shoppingCodeTokenFromUrl(
  path: string,
  host = customerChatHost(),
) {
  try {
    const url = new URL(path, `https://${host}`)
    let token: string | null = null
    if (url.protocol === "https:" && url.hostname.toLowerCase() === host)
      token = url.pathname.match(/^\/s\/([^/]+)\/?$/)?.[1] ?? null
    else if (
      (url.protocol === "ewatrade:" || url.protocol === "ewatrade-dev:") &&
      url.hostname === "s"
    )
      token = url.pathname.match(/^\/([^/]+)\/?$/)?.[1] ?? null
    return token && TOKEN.test(token) ? token : null
  } catch {
    return null
  }
}

/** In-app route for a scanned or opened shopping code link, when Shopping is on. */
export function resolveShoppingCodeLink(
  path: string,
  options: { enabled: boolean; host?: string },
) {
  if (!options.enabled) return null
  const token = shoppingCodeTokenFromUrl(path, options.host)
  return token ? `/shopping-join?token=${token}` : null
}
