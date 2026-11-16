import { ConnectedBankingDomainError } from "@ewatrade/db/connected-banking"
import { isConnectedBankingEnabledForTenant } from "@ewatrade/db/connected-banking-launch-gate"
import { ruleRejectedError } from "@ewatrade/errors"
import { createConnectedBankingProvider } from "@ewatrade/payments/connected-banking"
import { TRPCError } from "@trpc/server"
import {
  type ConnectedBankingService,
  createConnectedBankingService,
} from "../../banking/connected-banking-service"
import {
  connectedBankingConnectSchema,
  connectedBankingConnectionIdSchema,
  connectedBankingConnectionsSchema,
  connectedBankingMarkNotEligibleSchema,
  connectedBankingProviderInputSchema,
  connectedBankingReplaceSchema,
  connectedBankingSaveSetupStepSchema,
  connectedBankingTransactionsSchema,
} from "../../schemas/connected-banking"
import { type TRPCContext, createTRPCRouter, protectedProcedure } from "../init"

/**
 * Connected business banking (Kuda Business, Monnify). Preview-only: every
 * procedure except `availability` answers NOT_FOUND unless the launch gate
 * enables this business. Credential inputs are never echoed or logged; these
 * paths are excluded from dashboard analytics and assistant event capture.
 */
const errorCode: Record<
  ConnectedBankingDomainError["code"],
  TRPCError["code"]
> = {
  FORBIDDEN: "FORBIDDEN",
  NOT_FOUND: "NOT_FOUND",
  BAD_REQUEST: "BAD_REQUEST",
  CONNECTION_EXISTS: "CONFLICT",
  SOURCE_ALREADY_CONNECTED: "CONFLICT",
  SOURCE_MISMATCH: "CONFLICT",
  ENVIRONMENT_MISMATCH: "BAD_REQUEST",
  STALE_CONNECTION: "CONFLICT",
  NOT_CONNECTED: "CONFLICT",
  VAULT_UNAVAILABLE: "PRECONDITION_FAILED",
}

export function connectedBankingTrpcError(error: ConnectedBankingDomainError) {
  return new TRPCError({
    code: errorCode[error.code],
    message: error.message,
    cause: ruleRejectedError(
      new Error(error.message),
      `connectedBanking.${error.code}`,
    ),
  })
}

async function mapped<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation()
  } catch (error) {
    if (error instanceof ConnectedBankingDomainError)
      throw connectedBankingTrpcError(error)
    throw error
  }
}

type TenantCtx = {
  tenantContext: NonNullable<TRPCContext["tenantContext"]>
  session: { user: { id: string } }
}
const actor = (ctx: TenantCtx) => ({
  tenantId: ctx.tenantContext.tenant.id,
  actorUserId: ctx.session.user.id,
  role: String(ctx.tenantContext.membership.role),
})

export const CONNECTED_BANKING_PROVIDERS = ["KUDA", "MONNIFY"] as const

export function createConnectedBankingRouter(
  service: (ctx: Pick<TRPCContext, "db">) => ConnectedBankingService,
  isEnabled: (tenantId: string) => boolean = isConnectedBankingEnabledForTenant,
) {
  const gated = protectedProcedure.use(({ ctx, next }) => {
    if (!isEnabled(ctx.tenantContext.tenant.id))
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "Connected bank accounts aren’t available yet.",
      })
    return next()
  })

  return createTRPCRouter({
    /** Lets the apps hide connected banking before calling anything else. */
    availability: protectedProcedure.query(({ ctx }) => ({
      enabled: isEnabled(ctx.tenantContext.tenant.id),
      providers: [...CONNECTED_BANKING_PROVIDERS],
    })),
    connections: gated
      .input(connectedBankingConnectionsSchema)
      .query(({ ctx, input }) =>
        mapped(() => service(ctx).listConnections(actor(ctx), input)),
      ),
    setupProgress: gated.query(({ ctx }) =>
      mapped(() => service(ctx).setupProgress(actor(ctx))),
    ),
    saveSetupStep: gated
      .input(connectedBankingSaveSetupStepSchema)
      .mutation(({ ctx, input }) =>
        mapped(() => service(ctx).saveSetupStep(actor(ctx), input)),
      ),
    markNotEligible: gated
      .input(connectedBankingMarkNotEligibleSchema)
      .mutation(({ ctx, input }) =>
        mapped(() => service(ctx).markNotEligible(actor(ctx), input)),
      ),
    clearNotEligible: gated
      .input(connectedBankingProviderInputSchema)
      .mutation(({ ctx, input }) =>
        mapped(() => service(ctx).clearNotEligible(actor(ctx), input)),
      ),
    connect: gated
      .input(connectedBankingConnectSchema)
      .mutation(({ ctx, input }) =>
        mapped(() => service(ctx).connect(actor(ctx), input)),
      ),
    replaceCredentials: gated
      .input(connectedBankingReplaceSchema)
      .mutation(({ ctx, input }) =>
        mapped(() => service(ctx).replaceCredentials(actor(ctx), input)),
      ),
    disconnect: gated
      .input(connectedBankingConnectionIdSchema)
      .mutation(({ ctx, input }) =>
        mapped(() => service(ctx).disconnect(actor(ctx), input)),
      ),
    refreshBalance: gated
      .input(connectedBankingConnectionIdSchema)
      .mutation(({ ctx, input }) =>
        mapped(() => service(ctx).refreshBalance(actor(ctx), input)),
      ),
    // User-triggered provider read: POST keeps private continuation out of URLs.
    listTransactions: gated
      .input(connectedBankingTransactionsSchema)
      .mutation(({ ctx, input }) =>
        mapped(() => service(ctx).listTransactions(actor(ctx), input)),
      ),
  })
}

let defaultService: ConnectedBankingService | null = null
export const connectedBankingRouter = createConnectedBankingRouter((ctx) => {
  defaultService ??= createConnectedBankingService({
    db: ctx.db,
    createProvider: createConnectedBankingProvider,
  })
  return defaultService
})
