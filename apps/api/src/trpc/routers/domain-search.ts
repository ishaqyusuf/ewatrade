import {
  consumeDomainPublicBudget,
  isWebsiteDomainsLaunchApproved,
} from "@ewatrade/db/queries"
import { TRPCError } from "@trpc/server"

import {
  type DomainSearchResponse,
  domainSearchClientFromEnv,
  searchDomains,
} from "../../domains/domain-search"
import { domainSearchInputSchema } from "../../schemas/domain-intent"
import { createTRPCRouter, publicProcedure } from "../init"

/** Per trusted network per minute; an unknown network shares one bucket. */
const SEARCH_LIMIT = 30
const UNKNOWN_NETWORK_LIMIT = 600

export const domainSearchRouter = createTRPCRouter({
  /**
   * Public marketing search. Gated by the website-domains launch approval
   * ("disabled" when off), rate-limited per IP on the shared rate bucket
   * table, answered only by the domain search service (never providers).
   */
  search: publicProcedure
    .input(domainSearchInputSchema)
    .query(async ({ ctx, input }): Promise<DomainSearchResponse> => {
      if (!isWebsiteDomainsLaunchApproved()) return { status: "disabled" }
      const allowed = await consumeDomainPublicBudget(ctx.db, {
        limitPerMinute: ctx.privacyClientIp
          ? SEARCH_LIMIT
          : UNKNOWN_NETWORK_LIMIT,
        network: ctx.privacyClientIp,
        scope: "domain-search",
      })
      if (!allowed) {
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: "Too many searches. Try again in a minute.",
        })
      }
      return searchDomains(domainSearchClientFromEnv(), input)
    }),
})
