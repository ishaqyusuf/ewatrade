const TOKEN = /^[A-Za-z0-9_-]{43}$/

/** Store links come from env and only count when they point at the real stores. */
export function shoppingAppStoreLinks(
  environment: Readonly<Record<string, string | undefined>> = process.env,
) {
  const link = (value: string | undefined, hosts: readonly string[]) => {
    try {
      const url = new URL(value?.trim() ?? "")
      return url.protocol === "https:" && hosts.includes(url.hostname)
        ? url.toString()
        : null
    } catch {
      return null
    }
  }
  return {
    ios: link(environment.EWATRADE_IOS_APP_STORE_URL, ["apps.apple.com"]),
    android: link(environment.EWATRADE_ANDROID_PLAY_STORE_URL, [
      "play.google.com",
    ]),
  }
}

/** Custom-scheme link that opens the installed app on the same code. */
export function shoppingCodeAppUrl(
  token: string,
  environment: Readonly<Record<string, string | undefined>> = process.env,
) {
  if (!TOKEN.test(token)) return null
  const scheme =
    environment.EWATRADE_MOBILE_SCHEME?.trim() === "ewatrade-dev"
      ? "ewatrade-dev"
      : "ewatrade"
  return `${scheme}://s/${token}`
}
