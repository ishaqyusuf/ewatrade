import { getQaPolicyEnvironment } from "@ewatrade/utils/qa-policy-server"
import {
  type QaProviderDecision,
  evaluateQaProviderPolicy,
} from "@ewatrade/utils/qa-provider-policy"
import { getEmailDomain, parseQaDomainRoutes } from "./qa-email-routing"

/**
 * A QA business may email only addresses that reach a tester inbox (a
 * configured QA domain). A real customer address typed into QA data is never
 * mailed, whatever surface or staff action sends it.
 */
export async function evaluateQaCustomerEmail(
  input: {
    recipient: string
    tenantDataClassification: "LIVE" | "QA"
  },
  env: Record<string, string | undefined> = process.env,
): Promise<QaProviderDecision> {
  if (input.tenantDataClassification === "LIVE")
    return evaluateQaProviderPolicy({
      operation: "email",
      tenantDataClassification: "LIVE",
    })
  const domain = getEmailDomain(input.recipient.trim())
  const routes = parseQaDomainRoutes(
    (await getQaPolicyEnvironment(env)).EMAIL_QA_DOMAIN_ROUTES,
  )
  return evaluateQaProviderPolicy({
    operation: "email",
    qaEmailRouted: domain.endsWith(".test") && routes.has(domain),
    tenantDataClassification: "QA",
  })
}
