export function buildDomainCheckoutCallbackUrl(params: {
  baseUrl: string
  domainOrderId: string
  intentId?: string
}) {
  const url = new URL(params.baseUrl)
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("Domain checkout requires a website callback.")
  }
  url.searchParams.set("domainOrderId", params.domainOrderId)

  if (params.intentId) {
    url.searchParams.set("intent", params.intentId)
  } else {
    url.searchParams.set("domainMode", "progress")
  }

  return url.toString()
}
