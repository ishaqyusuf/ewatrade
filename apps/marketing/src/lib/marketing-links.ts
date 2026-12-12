import { getDashboardLoginUrl } from "./auth-navigation"
import { getCreateStoreCta } from "./create-store-url"

export function getMarketingLinks(signupEnabled: boolean) {
  return {
    startHref: getCreateStoreCta(signupEnabled).href,
    loginHref: getDashboardLoginUrl(),
  }
}
